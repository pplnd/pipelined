import { expect, test, vi } from "vitest";
import { Duration } from "../../Types/Duration.ts";
import { RepeatPolicy } from "../../Types/RepeatPolicy.ts";
import { type RetryPolicy, RetryPolicy as CoreRetryPolicy } from "../../Types/RetryPolicy.ts";
import { Deferred } from "../Deferred.ts";
import { Maybe } from "../Maybe.ts";
import { Result } from "../Result.ts";
import { Supervisor } from "../Supervisor.ts";
import { Task } from "../Task.ts";

const withFakeTimers = async (run: () => Promise<void>): Promise<void> => {
	vi.useFakeTimers();
	try {
		await run();
	} finally {
		vi.useRealTimers();
	}
};

const makeControlledTask = <E>() => {
	let settle = (_result: Result<E, void>): void => undefined;
	let received: AbortSignal | undefined;
	const task = (signal?: AbortSignal) => {
		received = signal;
		return Deferred.from.Promise(new Promise<Result<E, void>>((resolve) => {
			settle = resolve;
		}));
	};
	return { task, settle: (result: Result<E, void>) => settle(result), signal: () => received };
};

test("run: settles with a completed lifetime when the task succeeds", async () => {
	const supervisor = Supervisor.make(Task.from.sync(() => Result.make.ok(undefined)), {
		restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
	});

	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorIdle" });

	const lifetime = supervisor.run();

	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 0 });
	await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "completed" }));
	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorStopped", reason: "completed" });
});

test("run: restarts a failed attempt after the policy delay", async () => {
	await withFakeTimers(async () => {
		const retries: number[] = [];
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return calls === 1 ? Result.make.err("boom") : Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({
				attempts: 2,
				delay: Duration.milliseconds(50),
				onRetry: (metadata) => retries.push(metadata.attempt),
			}),
		});

		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		expect(supervisor.state()).toStrictEqual({
			kind: "SupervisorBackingOff",
			attempt: 1,
			delay: Duration.milliseconds(50),
			error: "boom",
		});

		await vi.advanceTimersByTimeAsync(50);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "completed" }));
		expect(calls).toBe(2);
		expect(retries).toStrictEqual([1]);
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: settles with the error when attempts are exhausted", async () => {
	await withFakeTimers(async () => {
		const supervisor = Supervisor.make(Task.from.sync(() => Result.make.err("boom")), {
			restart: CoreRetryPolicy.constant({ attempts: 2, delay: Duration.milliseconds(10) }),
		});
		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(1_000);

		await expect(lifetime).resolves.toStrictEqual(Result.make.err("boom"));
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 2, error: "boom" });
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: settles with the error when the policy rejects it", async () => {
	const supervisor = Supervisor.make(Task.from.sync(() => Result.make.err("fatal")), {
		restart: CoreRetryPolicy.constant({ attempts: 5, delay: Duration.milliseconds(10), when: () => false }),
	});

	await expect(supervisor.run()).resolves.toStrictEqual(Result.make.err("fatal"));
	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 1, error: "fatal" });
});

test("run: settles with the error when the restart budget is exhausted", async () => {
	const supervisor = Supervisor.make(Task.from.sync(() => Result.make.err("boom")), {
		restart: CoreRetryPolicy.constant({
			attempts: 5,
			delay: Duration.milliseconds(100),
			budget: Duration.milliseconds(0),
		}),
	});

	await expect(supervisor.run()).resolves.toStrictEqual(Result.make.err("boom"));
	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 1, error: "boom" });
});

test("run: settles with the error when the restart delay is infinite", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		let retryEvents = 0;
		const task = Task.from.sync(() => {
			calls++;
			return Result.make.err("boom");
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({
				attempts: 5,
				delay: Duration.milliseconds(Number.POSITIVE_INFINITY),
				onRetry: () => {
					retryEvents++;
				},
			}),
		});
		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		await expect(lifetime).resolves.toStrictEqual(Result.make.err("boom"));
		expect(calls).toBe(1);
		expect(retryEvents).toBe(0);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 1, error: "boom" });
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: an exponential delay that overflows to +Infinity stops instead of arming a timer", async () => {
	let calls = 0;
	const task = Task.from.sync(() => {
		calls++;
		return Result.make.err("boom");
	});
	const supervisor = Supervisor.make(task, {
		restart: CoreRetryPolicy.exponential({
			attempts: 10,
			initial: Duration.milliseconds(Number.MIN_VALUE),
			factor: 1e308,
		}),
	});

	// Sub-millisecond delays 1 and 2 fire immediately; delay 3 overflows to +Infinity and must
	// stop the lifetime instead of arming the platform-capped infinite timer.
	await expect(supervisor.run()).resolves.toStrictEqual(Result.make.err("boom"));
	expect(calls).toBe(3);
	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 3, error: "boom" });
});

test("run: repeats after success when a repeat policy is set", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 3, delay: Duration.milliseconds(10) }),
			repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(100) }),
		});

		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		expect(calls).toBe(1);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 1 });

		await vi.advanceTimersByTimeAsync(100);

		expect(calls).toBe(2);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 2 });

		supervisor.abort();

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test("run: the restart budget resets for each repeat cycle", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return calls === 1 ? Result.make.ok(undefined) : Result.make.err(`fail-${calls}`);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({
				attempts: 3,
				delay: Duration.milliseconds(1),
				budget: Duration.milliseconds(20),
			}),
			repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(50) }),
		});
		const lifetime = supervisor.run();

		await vi.advanceTimersByTimeAsync(0);

		expect(calls).toBe(1);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 1 });

		// The repeat delay exceeds the budget; the failure after it still starts a fresh sequence.
		await vi.advanceTimersByTimeAsync(50);

		expect(calls).toBe(2);
		expect(supervisor.state().kind).toBe("SupervisorBackingOff");

		await vi.advanceTimersByTimeAsync(1);

		expect(calls).toBe(3);

		await vi.advanceTimersByTimeAsync(1);

		expect(calls).toBe(4);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 3, error: "fail-4" });
		await expect(lifetime).resolves.toStrictEqual(Result.make.err("fail-4"));
	});
});

test("run: resets the restart counter after a successful attempt under repeat", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return calls === 1 ? Result.make.err("boom") : Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 3, delay: Duration.milliseconds(10) }),
			repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(20) }),
		});

		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		expect(supervisor.state().kind).toBe("SupervisorBackingOff");

		await vi.advanceTimersByTimeAsync(10);
		await vi.advanceTimersByTimeAsync(20);

		expect(calls).toBe(3);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 2 });

		supervisor.abort();

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test("abort: clears the armed repeat timer and settles as aborted", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(0) }),
			repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(50) }),
		});

		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);
		supervisor.abort();

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));

		await vi.advanceTimersByTimeAsync(100);

		expect(calls).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: treats a non-integer attempt limit as one attempt", async () => {
	const policy: RetryPolicy<"boom"> = { attempts: Number.NaN, getDelay: () => Duration.milliseconds(0) };
	const supervisor = Supervisor.make(Task.from.sync(() => Result.make.err("boom")), { restart: policy });

	await expect(supervisor.run()).resolves.toStrictEqual(Result.make.err("boom"));
	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorFailed", attempts: 1, error: "boom" });
});

test("run: returns the same deferred while the lifetime is active", () => {
	const controlled = makeControlledTask<"offline">();
	const supervisor = Supervisor.make(controlled.task, {
		restart: CoreRetryPolicy.constant({ attempts: 2, delay: Duration.milliseconds(10) }),
	});
	const first = supervisor.run();
	const second = supervisor.run();

	expect(second).toBe(first);

	supervisor.abort();
	controlled.settle(Result.make.err("offline"));
});

test("run: starts a new lifetime after the previous one ended", async () => {
	let calls = 0;
	const supervisor = Supervisor.make(
		Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		}),
		{ restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }) },
	);
	const first = supervisor.run();
	await first;
	const second = supervisor.run();
	await second;

	expect(calls).toBe(2);
	expect(second).not.toBe(first);
});

test("run: a non-positive repeat delay completes the lifetime instead of arming a zero-delay loop", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
			repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(0) }),
		});

		const lifetime = supervisor.run();

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "completed" }));
		expect(calls).toBe(1);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorStopped", reason: "completed" });

		await vi.advanceTimersByTimeAsync(1_000);

		expect(calls).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: a cadence policy with a non-positive every completes the lifetime", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
			repeat: RepeatPolicy.cadence({ every: Duration.milliseconds(0) }),
		});

		const lifetime = supervisor.run();

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "completed" }));
		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(1_000);

		expect(calls).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: resets the repeat counter when a new lifetime starts", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
			repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(20) }),
		});

		const first = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(20);

		expect(calls).toBe(2);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 2 });

		supervisor.abort();

		await expect(first).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));

		const second = supervisor.run();

		// The counter starts at zero for the new lifetime — synchronously, before the first
		// attempt settles; without the per-session counter it would carry the stale value 2.
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 0 });

		await vi.advanceTimersByTimeAsync(0);

		expect(calls).toBe(3);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorRunning", restarts: 0, completed: 1 });

		supervisor.abort();

		await expect(second).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test("abort: waits for the running attempt before settling", async () => {
	const controlled = makeControlledTask<"offline">();
	const supervisor = Supervisor.make(controlled.task, {
		restart: CoreRetryPolicy.constant({ attempts: 3, delay: Duration.milliseconds(10) }),
	});
	const lifetime = supervisor.run();
	let settled = false;
	void lifetime.then(() => {
		settled = true;
	});

	supervisor.abort();

	expect(controlled.signal()?.aborted).toBe(true);

	await Promise.resolve();

	expect(settled).toBe(false);

	controlled.settle(Result.make.err("offline"));

	await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	expect(settled).toBe(true);
});

test("abort: cancels a pending backoff immediately", async () => {
	await withFakeTimers(async () => {
		const supervisor = Supervisor.make(Task.from.sync(() => Result.make.err("boom")), {
			restart: CoreRetryPolicy.constant({ attempts: 5, delay: Duration.milliseconds(100) }),
		});
		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		expect(supervisor.state().kind).toBe("SupervisorBackingOff");
		expect(vi.getTimerCount()).toBe(1);

		supervisor.abort();

		expect(vi.getTimerCount()).toBe(0);
		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));

		await vi.advanceTimersByTimeAsync(1_000);

		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorStopped", reason: "aborted" });
	});
});

test("abort: is a no-op before the lifetime starts and while already aborting", async () => {
	const controlled = makeControlledTask<"offline">();
	const supervisor = Supervisor.make(controlled.task, {
		restart: CoreRetryPolicy.constant({ attempts: 2, delay: Duration.milliseconds(10) }),
	});
	supervisor.abort();

	expect(supervisor.state()).toStrictEqual({ kind: "SupervisorIdle" });

	const lifetime = supervisor.run();
	supervisor.abort();
	supervisor.abort();
	controlled.settle(Result.make.ok(undefined));

	await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
});

test("run: a caller signal stops the lifetime", async () => {
	const controlled = makeControlledTask<"offline">();
	const supervisor = Supervisor.make(controlled.task, {
		restart: CoreRetryPolicy.constant({ attempts: 2, delay: Duration.milliseconds(10) }),
	});
	const controller = new AbortController();
	const lifetime = supervisor.run({ signal: controller.signal });
	controller.abort();

	expect(controlled.signal()?.aborted).toBe(true);

	controlled.settle(Result.make.err("offline"));

	await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
});

test("run: an already-aborted signal settles without starting the task", async () => {
	const controller = new AbortController();
	controller.abort();
	let calls = 0;
	const supervisor = Supervisor.make(
		Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		}),
		{ restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }) },
	);

	await expect(supervisor.run({ signal: controller.signal })).resolves.toStrictEqual(
		Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }),
	);
	expect(calls).toBe(0);
});

test("subscribe: reports transitions and stops after unsubscribe", async () => {
	const supervisor = Supervisor.make(Task.from.sync(() => Result.make.ok(undefined)), {
		restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
	});
	const states: string[] = [];
	const unsubscribe = supervisor.subscribe((state) => states.push(state.kind));
	const lifetime = supervisor.run();
	await lifetime;
	unsubscribe();
	await supervisor.run();

	expect(states).toStrictEqual(["SupervisorRunning", "SupervisorStopped"]);
});

test("run: aborting during the BackingOff notification never runs a zombie attempt", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.from.sync(() => {
			calls++;
			return calls === 1 ? Result.make.err("boom") : Result.make.ok(undefined);
		});
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 2, delay: Duration.milliseconds(50) }),
		});
		supervisor.subscribe((state) => {
			if (state.kind === "SupervisorBackingOff") {
				supervisor.abort();
			}
		});

		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
		expect(calls).toBe(1);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorStopped", reason: "aborted" });

		await vi.advanceTimersByTimeAsync(200);

		expect(calls).toBe(1);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorStopped", reason: "aborted" });
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: aborting inside onRetry never publishes BackingOff after Stopped", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const supervisor = Supervisor.make(
			Task.from.sync(() => {
				calls++;
				return calls === 1 ? Result.make.err("boom") : Result.make.ok(undefined);
			}),
			{
				restart: CoreRetryPolicy.constant({
					attempts: 2,
					delay: Duration.milliseconds(50),
					onRetry: () => supervisor.abort(),
				}),
			},
		);
		const kinds: string[] = [];
		supervisor.subscribe((state) => kinds.push(state.kind));

		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
		expect(calls).toBe(1);
		expect(supervisor.state()).toStrictEqual({ kind: "SupervisorStopped", reason: "aborted" });
		expect(kinds).not.toContain("SupervisorBackingOff");

		await vi.advanceTimersByTimeAsync(200);

		expect(calls).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("subscribe: a listener unsubscribed during a notification is skipped", async () => {
	const supervisor = Supervisor.make(Task.from.sync(() => Result.make.ok(undefined)), {
		restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
	});
	const second: string[] = [];
	const secondSub: { unsubscribe?: () => void; } = {};
	supervisor.subscribe((state) => {
		if (state.kind === "SupervisorRunning") { secondSub.unsubscribe?.(); }
	});
	secondSub.unsubscribe = supervisor.subscribe((state) => second.push(state.kind));
	const lifetime = supervisor.run();

	await lifetime;

	expect(second).toStrictEqual([]);
});

test("subscribe: a listener never receives a stale state after a newer one was delivered", async () => {
	await withFakeTimers(async () => {
		const supervisor = Supervisor.make(Task.from.sync(() => Result.make.ok(undefined)), {
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
		});
		let restarted = false;
		const second: string[] = [];
		supervisor.subscribe((state) => {
			if (!restarted && state.kind === "SupervisorStopped") {
				restarted = true;
				supervisor.run(); // re-enters during the Stopped notification
			}
		});
		supervisor.subscribe((state) => second.push(state.kind));

		await supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		// The re-entrant run() delivered Running to every listener; the outer notification
		// must not follow it with the stale Stopped snapshot it started with.
		expect(second.filter((kind) => kind === "SupervisorStopped")).toHaveLength(1);
		expect(second[second.length - 1]).toBe("SupervisorStopped");
	});
});

test("run: cadence schedules the next attempt at the next grid boundary", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const supervisor = Supervisor.make(
			Task.from.sync(() => {
				calls++;
				return Result.make.ok(undefined);
			}),
			{
				restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
				repeat: RepeatPolicy.cadence({ every: Duration.milliseconds(50) }),
			},
		);

		const lifetime = supervisor.run();

		await vi.advanceTimersByTimeAsync(0);

		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(49);

		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(1);

		expect(calls).toBe(2);

		supervisor.abort();
		await vi.advanceTimersByTimeAsync(0);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test("run: cadence skips a tick missed during an overrun and resumes on the grid", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const task = Task.Result.tryCatch(() => {
			calls++;
			if (calls === 1) {
				return new Promise<undefined>((resolve) => {
					setTimeout(() => resolve(undefined), 75);
				});
			}
			return Promise.resolve(undefined);
		}, { onError: () => "boom" as const });
		const supervisor = Supervisor.make(task, {
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
			repeat: RepeatPolicy.cadence({ every: Duration.milliseconds(50) }),
		});

		const lifetime = supervisor.run();

		await vi.advanceTimersByTimeAsync(75);

		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(24);

		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(1);

		expect(calls).toBe(2);

		supervisor.abort();
		await vi.advanceTimersByTimeAsync(0);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test("run: repeat policy returning None ends the lifetime after the first success", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const supervisor = Supervisor.make(
			Task.from.sync(() => {
				calls++;
				return Result.make.ok(undefined);
			}),
			{
				restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
				repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(0) }),
			},
		);

		const lifetime = supervisor.run();

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "completed" }));
		expect(calls).toBe(1);
	});
});

test("run: aborting inside the repeat-success notification arms no further timer", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const supervisor = Supervisor.make(
			Task.from.sync(() => {
				calls++;
				return Result.make.ok(undefined);
			}),
			{
				restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
				repeat: RepeatPolicy.spacing({ every: Duration.milliseconds(40) }),
			},
		);
		let aborted = false;
		supervisor.subscribe((state) => {
			if (!aborted && state.kind === "SupervisorRunning" && state.completed >= 1) {
				aborted = true;
				supervisor.abort();
			}
		});
		const lifetime = supervisor.run();

		await vi.advanceTimersByTimeAsync(200);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
		expect(calls).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

test("run: a signal passed to a second run call aborts the shared lifetime", async () => {
	const controlled = makeControlledTask<"boom">();
	const supervisor = Supervisor.make(controlled.task, {
		restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
	});
	const first = supervisor.run();
	const controller = new AbortController();
	const second = supervisor.run({ signal: controller.signal });

	expect(second).toBe(first);

	controller.abort();

	controlled.settle(Result.make.ok(undefined));

	await expect(first).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
});

test("run: a pre-aborted signal passed to a second run call stops the shared lifetime", async () => {
	const controlled = makeControlledTask<"boom">();
	const supervisor = Supervisor.make(controlled.task, {
		restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
	});
	const first = supervisor.run();
	const controller = new AbortController();

	controller.abort();

	const second = supervisor.run({ signal: controller.signal });

	expect(second).toBe(first);

	controlled.settle(Result.make.ok(undefined));

	await expect(first).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
});

test("run: fractional jitter schedules one attempt per cadence boundary", async () => {
	await withFakeTimers(async () => {
		const random = vi.spyOn(Math, "random").mockReturnValue(0.217);
		try {
			const starts: number[] = [];
			const t0 = Date.now();
			const supervisor = Supervisor.make(
				Task.Result.tryCatch(() => {
					starts.push(Date.now() - t0);
					return Promise.resolve(undefined);
				}, { onError: () => "boom" as const }),
				{
					restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
					repeat: RepeatPolicy.cadence({ every: Duration.milliseconds(100), jitter: true }),
				},
			);
			const lifetime = supervisor.run();

			await vi.advanceTimersByTimeAsync(260);
			supervisor.abort();
			await vi.advanceTimersByTimeAsync(0);
			await lifetime;

			expect(starts).toStrictEqual([0, 22, 122, 222]);
		} finally {
			random.mockRestore();
		}
	});
});

test("run: a repeat interval above the native timer maximum fires only at the full interval", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const supervisor = Supervisor.make(
			Task.from.sync(() => {
				calls++;
				return Result.make.ok(undefined);
			}),
			{
				restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
				repeat: RepeatPolicy.spacing({ every: Duration.days(30) }),
			},
		);
		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);

		expect(calls).toBe(1);

		// Just short of 30 days: the old clamped timer would have fired more than once by now.
		await vi.advanceTimersByTimeAsync(2_592_000_000 - 1);

		expect(calls).toBe(1);

		await vi.advanceTimersByTimeAsync(1);

		expect(calls).toBe(2);

		supervisor.abort();
		await vi.advanceTimersByTimeAsync(0);

		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test("run: aborting during a long repeat wait cancels the chained timer", async () => {
	await withFakeTimers(async () => {
		let calls = 0;
		const supervisor = Supervisor.make(
			Task.from.sync(() => {
				calls++;
				return Result.make.ok(undefined);
			}),
			{
				restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(10) }),
				repeat: RepeatPolicy.spacing({ every: Duration.days(30) }),
			},
		);
		const lifetime = supervisor.run();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(2_147_483_647);

		expect(calls).toBe(1);

		supervisor.abort();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(2_592_000_000);

		expect(calls).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
		await expect(lifetime).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
	});
});

test.each(["repeat", "when", "stop", "delay", "retry", "running"])(
	"run: replacing a lifetime from %s cannot revive the old one",
	async (hook) => {
		await withFakeTimers(async () => {
			const work = makeControlledTask<"failure">();
			let runs = 0;
			let replacement: Deferred<Result<"failure", Supervisor.Stopped>> | undefined;
			const callbacks: { replace?: () => void; } = {};
			const supervisor: Supervisor<"failure"> = Supervisor.make((signal) => {
				runs++;
				if (runs > 1 || hook === "running") { return work.task(signal); }
				return hook === "repeat" ? Task.Result.make.ok(undefined)() : Task.Result.make.err("failure")();
			}, {
				restart: {
					attempts: 2,
					when: () => {
						if (hook === "when" || hook === "stop") {
							callbacks.replace?.();
						}
						return hook !== "stop";
					},
					getDelay: () => {
						if (hook === "delay") {
							callbacks.replace?.();
						}
						return Duration.seconds(1);
					},
					onRetry: () => {
						if (hook === "retry") {
							callbacks.replace?.();
						}
					},
				},
				repeat: {
					getDelay: () => {
						callbacks.replace?.();
						return Maybe.make.some(Duration.seconds(1));
					},
				},
			});
			callbacks.replace = () => {
				supervisor.abort();
				replacement = supervisor.run();
			};
			let initial = true;
			supervisor.subscribe((state) => {
				if (initial && hook === "running" && state.kind === "SupervisorRunning") {
					initial = false;
					callbacks.replace?.();
				}
			});
			const first = supervisor.run();
			await vi.advanceTimersByTimeAsync(2000);

			await expect(first).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
			expect(runs).toBe(hook === "running" ? 1 : 2);
			expect(supervisor.state().kind).toBe("SupervisorRunning");
			expect(vi.getTimerCount()).toBe(0);

			supervisor.abort();

			expect(work.signal()?.aborted).toBe(true);

			work.settle(Result.make.ok(undefined));

			await expect(replacement).resolves.toStrictEqual(Result.make.ok({ kind: "SupervisorStopped", reason: "aborted" }));
		});
	},
);

test("run: a zero repeat delay schedules the next attempt before None completes it", async () => {
	let calls = 0;
	const supervisor = Supervisor.make(
		Task.from.sync(() => {
			calls++;
			return Result.make.ok(undefined);
		}),
		{
			restart: CoreRetryPolicy.constant({ attempts: 1, delay: Duration.milliseconds(1) }),
			repeat: { getDelay: ({ tick }) => tick === 1 ? Maybe.make.some(Duration.milliseconds(0)) : Maybe.make.none() },
		},
	);

	await expect(supervisor.run()).resolves.toStrictEqual(
		Result.make.ok({ kind: "SupervisorStopped", reason: "completed" }),
	);
	expect(calls).toBe(2);
});
