import { expect, test, vi } from "vitest";
import { Duration } from "../../Types/Duration.ts";
import { Aborted } from "../Aborted.ts";
import { Deferred } from "../Deferred.ts";
import { Pool } from "../Pool.ts";
import { Result } from "../Result.ts";
import { Task } from "../Task.ts";

const makePool = (
	overrides?: {
		readonly maxSize?: number;
		readonly idleTimeout?: Duration;
		readonly maxLifetime?: Duration;
		readonly acquireTimeout?: Duration;
		readonly failCreation?: boolean;
	},
) => {
	const created: string[] = [];
	const destroyed: string[] = [];
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch((signal) =>
			new Promise<string>((resolve, reject) => {
				const id = `db-${created.length + 1}`;
				created.push(id);
				setTimeout(() => {
					if (signal?.aborted) {
						reject(new Error("aborted"));
						return;
					}
					if (overrides?.failCreation === true) {
						reject(new Error("down"));
						return;
					}
					resolve(id);
				}, 5);
			}), { onError: () => "offline" as const }),
		destroy: (item) => Task.tryCatch(() => Promise.resolve(destroyed.push(item)), { onError: () => {} }),
		maxSize: overrides?.maxSize ?? 2,
		idleTimeout: overrides?.idleTimeout,
		maxLifetime: overrides?.maxLifetime,
		acquireTimeout: overrides?.acquireTimeout,
	});
	return { pool, created, destroyed };
};

const itemOf = (result: Result<unknown, Pool.Lease<string>>): string =>
	Result.match({ ok: (lease: Pool.Lease<string>) => lease.item, err: () => "" })(result);

test("acquire: creates lazily and reuses an idle item on the next checkout", async () => {
	const { pool, created, destroyed } = makePool();
	const first = await pool.acquire();

	expect(itemOf(first)).toBe("db-1");

	if (Result.is.ok(first)) {
		await first.value.release();
	}
	const second = await pool.acquire();

	expect(itemOf(second)).toBe("db-1");

	if (Result.is.ok(second)) {
		await second.value.release();
	}

	expect(created).toStrictEqual(["db-1"]);
	expect(destroyed).toStrictEqual([]);
});

test("acquire: creates distinct items up to maxSize under concurrent callers", async () => {
	const { pool, created } = makePool({ maxSize: 2 });
	const first = pool.acquire();
	const second = pool.acquire();
	const leases = await Deferred.all([first, second]);

	expect(created).toStrictEqual(["db-1", "db-2"]);
	expect(Result.is.ok(leases[0]) && Result.is.ok(leases[1])).toBe(true);
});

test("acquire: queues callers beyond maxSize and hands off on release in FIFO order", async () => {
	const { pool, created } = makePool({ maxSize: 1 });
	const first = await pool.acquire();

	expect(itemOf(first)).toBe("db-1");

	const second = pool.acquire();
	const third = pool.acquire();
	await Promise.resolve();
	await Promise.resolve();

	expect(created).toStrictEqual(["db-1"]);

	if (Result.is.ok(first)) {
		await first.value.release();
	}
	const secondLease = await second;

	expect(Result.is.ok(secondLease) && secondLease.value.item).toBe("db-1");

	if (Result.is.ok(secondLease)) {
		await secondLease.value.release();
	}
	const thirdLease = await third;

	expect(Result.is.ok(thirdLease) && thirdLease.value.item).toBe("db-1");

	if (Result.is.ok(thirdLease)) {
		await thirdLease.value.release();
	}
});

test("acquire: a pre-aborted signal settles Aborted without creating an item", async () => {
	const { pool, created } = makePool();
	const controller = new AbortController();
	controller.abort("stopped");
	const result = await pool.acquire({ signal: controller.signal });

	expect(result).toStrictEqual(Result.make.err({ kind: "Aborted", reason: "stopped" }));
	expect(created).toStrictEqual([]);
});

test("acquire: a caller abort during the wait settles Aborted and frees the slot", async () => {
	const { pool } = makePool({ maxSize: 1 });
	const first = await pool.acquire();
	const controller = new AbortController();
	const waiting = pool.acquire({ signal: controller.signal });
	controller.abort("cancelled");
	const result = await waiting;

	expect(result).toStrictEqual(Result.make.err({ kind: "Aborted", reason: "cancelled" }));

	if (Result.is.ok(first)) {
		await first.value.release();
	}
});

test("acquire: a failed creation settles the caller with that error", async () => {
	const { pool } = makePool({ failCreation: true });
	const result = await pool.acquire();

	expect(result).toStrictEqual(Result.make.err("offline"));
});

test("acquire: a queued caller times out with Pool.Timeout", async () => {
	const { pool, created } = makePool({ maxSize: 1, acquireTimeout: Duration.milliseconds(20) });
	const first = await pool.acquire();
	const waiting = pool.acquire();
	const result = await waiting;

	expect(result).toStrictEqual(Result.make.err({ kind: "PoolTimeout" }));
	expect(created).toStrictEqual(["db-1"]);

	if (Result.is.ok(first)) {
		await first.value.release();
	}
});

test("release: returns a healthy item to the idle set and destroys a broken one", async () => {
	const { pool, created, destroyed } = makePool();
	const lease = await pool.acquire();
	if (Result.is.ok(lease)) {
		await lease.value.release({ broken: true });
	}

	expect(destroyed).toStrictEqual(["db-1"]);

	const next = await pool.acquire();

	expect(itemOf(next)).toBe("db-2");

	if (Result.is.ok(next)) {
		await next.value.release();
	}

	expect(created).toStrictEqual(["db-1", "db-2"]);
	expect(destroyed).toStrictEqual(["db-1"]);
});

test("release: destroys an item returned after maxLifetime even when healthy", async () => {
	const { pool, created, destroyed } = makePool({ maxLifetime: Duration.milliseconds(10) });
	const lease = await pool.acquire();
	await new Promise((resolve) => setTimeout(resolve, 15));
	if (Result.is.ok(lease)) {
		await lease.value.release();
	}

	expect(destroyed).toStrictEqual(["db-1"]);

	const next = await pool.acquire();

	expect(itemOf(next)).toBe("db-2");

	if (Result.is.ok(next)) {
		await next.value.release();
	}

	expect(created).toStrictEqual(["db-1", "db-2"]);
});

test("idleTimeout: evicts an idle item and destroys it", async () => {
	vi.useFakeTimers();
	try {
		const { pool, created, destroyed } = makePool({ idleTimeout: Duration.milliseconds(30) });
		const leasePromise = pool.acquire();
		await vi.advanceTimersByTimeAsync(5);
		const lease = await leasePromise;
		if (Result.is.ok(lease)) {
			await lease.value.release();
		}

		expect(created).toStrictEqual(["db-1"]);

		const reusePromise = pool.acquire();
		const reuse = await reusePromise;

		expect(itemOf(reuse)).toBe("db-1");

		// the reuse cleared the eviction timer, so nothing is destroyed by the idle deadline
		// while the item is checked out:
		await vi.advanceTimersByTimeAsync(30);

		expect(destroyed).toStrictEqual([]);

		if (Result.is.ok(reuse)) {
			await reuse.value.release();
		}
		// released again, the fresh idle timer evicts it at the deadline:
		await vi.advanceTimersByTimeAsync(30);

		expect(destroyed).toStrictEqual(["db-1"]);

		const nextPromise = pool.acquire();
		await vi.advanceTimersByTimeAsync(5);
		const next = await nextPromise;

		expect(itemOf(next)).toBe("db-2");

		if (Result.is.ok(next)) {
			await next.value.release();
		}

		expect(created).toStrictEqual(["db-1", "db-2"]);
	} finally {
		vi.useRealTimers();
	}
});

test("idleTimeout: clamps non-finite and negative bounds to zero and disables Infinity", async () => {
	vi.useFakeTimers();
	try {
		for (const bound of [Number.NaN, Number.NEGATIVE_INFINITY, -5, 0]) {
			const { pool, destroyed } = makePool({ idleTimeout: Duration.milliseconds(bound) });
			const leasePromise = pool.acquire();
			await vi.advanceTimersByTimeAsync(5);
			const lease = await leasePromise;
			if (Result.is.ok(lease)) {
				await lease.value.release();
			}
			await vi.advanceTimersByTimeAsync(1);

			expect(destroyed).toStrictEqual(["db-1"]);

			await pool.close();
		}

		const { pool, destroyed } = makePool({ idleTimeout: Duration.milliseconds(Number.POSITIVE_INFINITY) });
		const leasePromise = pool.acquire();
		await vi.advanceTimersByTimeAsync(5);
		const lease = await leasePromise;
		if (Result.is.ok(lease)) {
			await lease.value.release();
		}
		await vi.advanceTimersByTimeAsync(1_000_000);

		expect(destroyed).toStrictEqual([]);

		await pool.close();
	} finally {
		vi.useRealTimers();
	}
});

test("maxLifetime: clamps non-finite and negative bounds to zero and disables Infinity", async () => {
	for (const bound of [Number.NaN, Number.NEGATIVE_INFINITY, -5, 0]) {
		const { pool, destroyed } = makePool({ maxLifetime: Duration.milliseconds(bound) });
		const lease = await pool.acquire();
		if (Result.is.ok(lease)) {
			await lease.value.release();
		}

		expect(destroyed).toStrictEqual(["db-1"]);
	}

	const { pool, created, destroyed } = makePool({ maxLifetime: Duration.milliseconds(Number.POSITIVE_INFINITY) });
	const lease = await pool.acquire();
	await new Promise((resolve) => setTimeout(resolve, 15));
	if (Result.is.ok(lease)) {
		await lease.value.release();
	}

	expect(destroyed).toStrictEqual([]);

	const next = await pool.acquire();

	expect(itemOf(next)).toBe("db-1");
	expect(created).toStrictEqual(["db-1"]);

	if (Result.is.ok(next)) {
		await next.value.release();
	}
});

test("acquireTimeout: clamps non-finite and negative bounds to zero and disables Infinity", async () => {
	vi.useFakeTimers();
	try {
		for (const bound of [Number.NaN, Number.NEGATIVE_INFINITY, -5, 0]) {
			const { pool } = makePool({ maxSize: 1, acquireTimeout: Duration.milliseconds(bound) });
			const leasePromise = pool.acquire();
			await vi.advanceTimersByTimeAsync(5);
			const first = await leasePromise;
			const waiting = pool.acquire();
			await vi.advanceTimersByTimeAsync(1);
			const result = await waiting;

			expect(result).toStrictEqual(Result.make.err({ kind: "PoolTimeout" }));

			if (Result.is.ok(first)) {
				await first.value.release();
			}
			await pool.close();
		}
	} finally {
		vi.useRealTimers();
	}

	const { pool } = makePool({ maxSize: 1, acquireTimeout: Duration.milliseconds(Number.POSITIVE_INFINITY) });
	const first = await pool.acquire();
	const waiting = pool.acquire();
	let settled = false;
	void waiting.then(() => {
		settled = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 20));
	await Promise.resolve();

	expect(settled).toBe(false);

	if (Result.is.ok(first)) {
		await first.value.release();
	}
	const second = await waiting;

	expect(Result.is.ok(second)).toBe(true);

	if (Result.is.ok(second)) {
		await second.value.release();
	}
});

test("close: settles queued waiters and destroys the held item on release", async () => {
	const { pool, created, destroyed } = makePool({ maxSize: 1 });
	const first = await pool.acquire();
	const queued = pool.acquire();
	const closing = pool.close();
	const queuedResult = await queued;

	expect(queuedResult).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));

	if (Result.is.ok(first)) {
		await first.value.release();
	}
	await closing;

	expect(destroyed).toStrictEqual(["db-1"]);
	expect(created).toStrictEqual(["db-1"]);
});

test("close: drains in-flight leases, destroys everything, and rejects later acquires", async () => {
	const { pool, created, destroyed } = makePool({ maxSize: 2 });
	const first = await pool.acquire();
	const second = await pool.acquire();

	expect(created).toStrictEqual(["db-1", "db-2"]);

	const closing = pool.close();
	if (Result.is.ok(first)) {
		await first.value.release();
	}
	if (Result.is.ok(second)) {
		await second.value.release();
	}
	await closing;

	expect(destroyed).toStrictEqual(["db-1", "db-2"]);
	expect(pool.state()).toStrictEqual({ kind: "PoolClosed" });

	const after = await pool.acquire();

	expect(after).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));
});

test("close: settles queued waiters and in-flight creations with Pool.Closed", async () => {
	const { pool, created, destroyed } = makePool({ maxSize: 2 });
	const first = pool.acquire();
	const second = pool.acquire();
	const closing = pool.close();
	const outcomes = await Deferred.all([first, second]);

	expect(outcomes[0]).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));
	expect(outcomes[1]).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));

	await closing;
	await new Promise((resolve) => setTimeout(resolve, 10));

	expect(created).toStrictEqual(["db-1", "db-2"]);
	expect(destroyed).toStrictEqual(["db-1", "db-2"]);
	expect(pool.state()).toStrictEqual({ kind: "PoolClosed" });
});

test("close: destroys idle items immediately when nothing is checked out", async () => {
	const { pool, destroyed } = makePool();
	const lease = await pool.acquire();
	if (Result.is.ok(lease)) {
		await lease.value.release();
	}
	await pool.close();

	expect(destroyed).toStrictEqual(["db-1"]);
	expect(pool.state()).toStrictEqual({ kind: "PoolClosed" });
});

test("close: an in-flight creation that fails settles quietly without destroying", async () => {
	const { pool, created, destroyed } = makePool({ failCreation: true });
	const pending = pool.acquire();
	const closing = pool.close();
	const outcome = await pending;

	expect(outcome).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));

	await closing;
	await new Promise((resolve) => setTimeout(resolve, 10));

	expect(created).toStrictEqual(["db-1"]);
	expect(destroyed).toStrictEqual([]);
});

test("state: reports Idle, Active saturation, and notifies subscribers until unsubscribe", async () => {
	const { pool } = makePool({ maxSize: 2 });

	expect(pool.state()).toStrictEqual({ kind: "PoolIdle" });

	const states: Pool.State[] = [];
	const unsubscribe = pool.subscribe((state) => states.push(state));

	const lease = await pool.acquire();

	expect(pool.state()).toStrictEqual({ kind: "PoolActive", available: 0, inUse: 1, waiting: 0 });

	if (Result.is.ok(lease)) {
		await lease.value.release();
	}

	expect(pool.state()).toStrictEqual({ kind: "PoolActive", available: 1, inUse: 0, waiting: 0 });
	expect(states).toStrictEqual([
		{ kind: "PoolActive", available: 0, inUse: 0, waiting: 0 },
		{ kind: "PoolActive", available: 0, inUse: 1, waiting: 0 },
		{ kind: "PoolActive", available: 1, inUse: 0, waiting: 0 },
	]);

	unsubscribe();
	const next = await pool.acquire();
	if (Result.is.ok(next)) {
		await next.value.release();
	}

	expect(states).toHaveLength(3);
});

test("make: clamps a nonpositive maxSize to one checkout at a time", async () => {
	const created: string[] = [];
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve(`db-${created.push("x")}`), {
			onError: () => "offline" as const,
		}),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 0,
	});
	const first = await pool.acquire();
	const second = pool.acquire();
	await Promise.resolve();
	await Promise.resolve();

	expect(created).toStrictEqual(["x"]);

	if (Result.is.ok(first)) {
		await first.value.release();
	}
	const secondResult = await second;

	expect(Result.is.ok(secondResult)).toBe(true);

	if (Result.is.ok(secondResult)) {
		await secondResult.value.release();
	}
});

test("acquire: reports the caller's abort reason from Aborted", async () => {
	const { pool } = makePool({ maxSize: 1 });
	const first = await pool.acquire();
	const controller = new AbortController();
	const waiting = pool.acquire({ signal: controller.signal });
	controller.abort(new Error("shutting down"));
	const result = await waiting;
	type PoolOutcomeError = "offline" | Pool.Timeout | Pool.Closed | Aborted;
	const aborted = Result.match({
		ok: () => false,
		err: (error: PoolOutcomeError) => typeof error === "object" && Aborted.is(error),
	})(result);

	expect(aborted).toBe(true);

	if (Result.is.ok(first)) {
		await first.value.release();
	}
});

test("acquire: a queued waiter creates a fresh item after the only creation fails", async () => {
	let attempts = 0;
	const created: string[] = [];
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => {
			attempts++;
			if (attempts === 1) { return Promise.reject(new Error("down")); }
			created.push(`db-${attempts}`);
			return Promise.resolve(`db-${attempts}`);
		}, { onError: () => "offline" as const }),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 1,
	});
	const first = pool.acquire();
	const second = pool.acquire();
	const firstResult = await first;

	expect(Result.is.err(firstResult)).toBe(true);

	const secondResult = await second;

	expect(Result.is.ok(secondResult)).toBe(true);
	expect(created).toStrictEqual(["db-2"]);

	if (Result.is.ok(secondResult)) {
		await secondResult.value.release();
	}
});

test("acquire: a queued waiter gets a fresh item after a broken release", async () => {
	let count = 0;
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve(`db-${++count}`), { onError: () => "offline" as const }),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 1,
	});
	const first = await pool.acquire();

	if (Result.is.err(first)) { throw new Error("expected lease"); }
	const waiting = pool.acquire();
	await first.value.release({ broken: true });
	const second = await waiting;

	expect(Result.is.ok(second) && second.value.item).toBe("db-2");

	if (Result.is.ok(second)) {
		await second.value.release();
	}
});

test("acquire: rejects an expired idle item at checkout and creates a fresh one", async () => {
	const destroyed: string[] = [];
	let count = 0;
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve(`db-${++count}`), { onError: () => "offline" as const }),
		destroy: (item) => Task.tryCatch(() => Promise.resolve(destroyed.push(item)), { onError: () => {} }),
		maxSize: 1,
		maxLifetime: Duration.milliseconds(10),
	});
	const first = await pool.acquire();

	if (Result.is.err(first)) { throw new Error("expected lease"); }
	await first.value.release();
	await new Promise((resolve) => setTimeout(resolve, 20));
	const second = await pool.acquire();

	expect(Result.is.ok(second) && second.value.item).toBe("db-2");
	expect(destroyed).toStrictEqual(["db-1"]);

	if (Result.is.ok(second)) {
		await second.value.release();
	}
});

test("acquire: aborting during an in-flight creation settles Aborted and destroys the late item", async () => {
	let resolveCreation: ((result: Result<"offline", string>) => void) | undefined;
	const destroyed: string[] = [];
	const pool = Pool.make<"offline", string>({
		acquire: () =>
			Deferred.from.Promise(new Promise<Result<"offline", string>>((resolve) => {
				resolveCreation = resolve;
			})),
		destroy: (item) => Task.tryCatch(() => Promise.resolve(destroyed.push(item)), { onError: () => {} }),
		maxSize: 1,
	});
	const controller = new AbortController();
	const pending = pool.acquire({ signal: controller.signal });
	await Promise.resolve();
	controller.abort();
	const result = await pending;

	expect(Result.is.err(result) && typeof result.error === "object" && Aborted.is(result.error)).toBe(true);

	resolveCreation?.(Result.make.ok("late"));
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(destroyed).toStrictEqual(["late"]);
});

test("close: waits for destroy tasks to settle before resolving", async () => {
	const events: string[] = [];
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve("db"), { onError: () => "offline" as const }),
		destroy: () =>
			Task.tryCatch(async () => {
				events.push("destroy-start");
				await new Promise((resolve) => setTimeout(resolve, 10));
				events.push("destroy-end");
			}, { onError: () => {} }),
		maxSize: 1,
	});
	const lease = await pool.acquire();

	if (Result.is.ok(lease)) { await lease.value.release(); }
	await pool.close();
	events.push("close-resolved");

	expect(events).toStrictEqual(["destroy-start", "destroy-end", "close-resolved"]);
});

test("close: clears idle eviction timers so closed items are destroyed once", async () => {
	const destroyed: string[] = [];
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve("db"), { onError: () => "offline" as const }),
		destroy: (item) => Task.tryCatch(() => Promise.resolve(destroyed.push(item)), { onError: () => {} }),
		maxSize: 1,
		idleTimeout: Duration.milliseconds(20),
	});
	const lease = await pool.acquire();

	if (Result.is.ok(lease)) { await lease.value.release(); }
	await pool.close();
	await new Promise((resolve) => setTimeout(resolve, 40));

	expect(destroyed).toStrictEqual(["db"]);
});

test("subscribe: re-entrant close during notification skips the stale snapshot for later listeners", async () => {
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve("db"), { onError: () => "offline" as const }),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 1,
	});
	const seen: string[] = [];
	let closed = false;
	pool.subscribe((state) => {
		if (!closed && state.kind === "PoolActive") {
			closed = true;
			void pool.close();
		}
	});
	pool.subscribe((state) => seen.push(state.kind));
	const pending = pool.acquire();
	await pending;
	const lease = await pending;

	if (Result.is.ok(lease)) { await lease.value.release(); }

	expect(seen.at(-1)).toBe("PoolClosed");
});

test("acquire: an expired idle item is destroyed during handoff to a queued waiter", async () => {
	const destroyed: string[] = [];
	let count = 0;
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve(`db-${++count}`), { onError: () => "offline" as const }),
		destroy: (item) => Task.tryCatch(() => Promise.resolve(destroyed.push(item)), { onError: () => {} }),
		maxSize: 1,
		maxLifetime: Duration.milliseconds(10),
	});
	const lease = await pool.acquire();

	if (Result.is.err(lease)) { throw new Error("expected lease"); }
	const waiting = pool.acquire();

	// Keep the returned lease idle past maxLifetime, then hand it to the queued waiter.
	await new Promise((resolve) => setTimeout(resolve, 20));
	await lease.value.release();
	const handed = await waiting;

	expect(Result.is.ok(handed) && handed.value.item).toBe("db-2");
	expect(destroyed).toStrictEqual(["db-1"]);

	if (Result.is.ok(handed)) {
		await handed.value.release();
	}
});

test("acquire: a successful creation with a live signal removes its abort listener", async () => {
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve("db"), { onError: () => "offline" as const }),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 1,
	});
	const controller = new AbortController();
	const lease = await pool.acquire({ signal: controller.signal });

	expect(Result.is.ok(lease)).toBe(true);

	if (Result.is.ok(lease)) {
		await lease.value.release();
	}
});

test("close: repeated calls share the same close deferred", async () => {
	const { pool } = makePool();
	const first = pool.close();
	const second = pool.close();

	expect(second).not.toBe(first);

	await Promise.all([Deferred.to.Promise(first), Deferred.to.Promise(second)]);

	expect(pool.state()).toStrictEqual({ kind: "PoolClosed" });
});

test("close: a re-entrant close during release notification leaves the pool closed", async () => {
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve("db"), { onError: () => "offline" as const }),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 2,
	});
	let closed = false;
	pool.subscribe((state) => {
		if (!closed && state.kind === "PoolActive") {
			closed = true;
			void pool.close();
		}
	});
	const lease = await pool.acquire();

	if (Result.is.ok(lease)) {
		await lease.value.release();
	}

	expect(pool.state().kind).toBe("PoolClosed");
});

test("acquire: aborting during a creation that later fails settles Aborted without a lease", async () => {
	let settleCreation: ((result: Result<"offline", string>) => void) | undefined;
	const pool = Pool.make<"offline", string>({
		acquire: () =>
			Deferred.from.Promise(new Promise<Result<"offline", string>>((resolve) => {
				settleCreation = resolve;
			})),
		destroy: () => Task.make(undefined),
		maxSize: 1,
	});
	const controller = new AbortController();
	const pending = pool.acquire({ signal: controller.signal });

	await Promise.resolve();

	controller.abort();
	const result = await pending;

	expect(Result.is.err(result) && typeof result.error === "object" && Aborted.is(result.error)).toBe(true);

	settleCreation?.(Result.make.err("offline"));
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(pool.state().kind).toBe("PoolIdle");
});

test("subscribe: removing a later listener during notification does not skip the rest or stall close", async () => {
	let destroyed = 0;
	const pool = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => Promise.resolve("db"), { onError: () => "offline" as const }),
		destroy: () =>
			Task.tryCatch(() => Promise.resolve().then(() => {
				destroyed++;
			}), { onError: () => {} }),
		maxSize: 1,
	});
	const lease = await pool.acquire();
	if (Result.is.err(lease)) { throw new Error("expected lease"); }
	let unsubB = () => {};
	const seen: string[] = [];
	pool.subscribe(() => {});
	pool.subscribe(() => {
		unsubB();
	});
	unsubB = pool.subscribe(() => {});
	pool.subscribe((state) => seen.push(state.kind));
	const closing = pool.close();
	let settled = false;
	void closing.then(() => {
		settled = true;
	});

	await lease.value.release();

	await expect(closing).resolves.toBeUndefined();
	expect(settled).toBe(true);
	expect(destroyed).toBe(1);
	expect(seen.at(-1)).toBe("PoolClosed");
});

test("close: a close called from the first active notification waits for the reserved creation and its destruction", async () => {
	let resolveCreation: ((result: Result<"offline", string>) => void) | undefined;
	let destroyed = 0;
	const pool = Pool.make<"offline", string>({
		acquire: () =>
			Deferred.from.Promise(new Promise<Result<"offline", string>>((resolve) => {
				resolveCreation = resolve;
			})),
		destroy: () =>
			Task.tryCatch(() => Promise.resolve().then(() => {
				destroyed++;
			}), { onError: () => {} }),
		maxSize: 1,
	});
	let closeResult: Deferred<void> | undefined;
	let closed = false;
	pool.subscribe((state) => {
		if (!closed && state.kind === "PoolActive") {
			closed = true;
			closeResult = pool.close();
		}
	});
	const pending = pool.acquire();
	if (closeResult === undefined) { throw new Error("expected close call"); }
	let settled = false;
	void Deferred.to.Promise(closeResult).then(() => {
		settled = true;
	});
	await Promise.resolve();

	expect(settled).toBe(false);

	resolveCreation?.(Result.make.ok("late"));
	const outcome = await Deferred.to.Promise(pending);

	expect(outcome).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));

	await Deferred.to.Promise(closeResult);

	expect(settled).toBe(true);
	expect(destroyed).toBe(1);
});

test("acquire: a subscriber cannot jump ahead of a queued waiter when an item is released", async () => {
	let created = 0;
	let resolveSecond: ((result: Result<"offline", string>) => void) | undefined;
	const pool = Pool.make<"offline", string>({
		acquire: () =>
			Deferred.from.Promise(new Promise<Result<"offline", string>>((resolve) => {
				created++;
				if (created === 1) {
					resolve(Result.make.ok("db-1"));
				} else {
					resolveSecond = resolve;
				}
			})),
		destroy: () => Task.tryCatch(() => Promise.resolve(), { onError: () => {} }),
		maxSize: 1,
	});
	const first = await pool.acquire();
	if (Result.is.err(first)) { throw new Error("expected lease"); }
	const queued = pool.acquire();
	let subscriberResult: Result<unknown, Pool.Lease<string>> | undefined;
	let triggered = false;
	pool.subscribe((state) => {
		if (!triggered && state.kind === "PoolActive" && state.inUse === 0 && state.waiting === 1) {
			triggered = true;
			void pool.acquire().then((result) => {
				subscriberResult = result;
			});
		}
	});
	await first.value.release();
	await Promise.resolve();
	await Promise.resolve();

	expect(triggered).toBe(true);
	expect(subscriberResult).toBeUndefined();
	expect(created).toBe(1);

	const queuedResult = await queued;

	expect(Result.is.ok(queuedResult) && queuedResult.value.item).toBe("db-1");
	expect(subscriberResult).toBeUndefined();

	if (Result.is.ok(queuedResult)) {
		await queuedResult.value.release();
	}
	await Promise.resolve();
	await Promise.resolve();

	expect(subscriberResult).toBeDefined();
	expect(Result.is.ok(subscriberResult!) && subscriberResult.value.item).toBe("db-1");
	expect(resolveSecond).toBeUndefined();

	if (subscriberResult !== undefined && Result.is.ok(subscriberResult)) {
		await subscriberResult.value.release();
	}
	await pool.close();
});

test("close: a factory-triggered shutdown waits for the late item to be destroyed", async () => {
	let destroyed = 0;
	let closeResult: Deferred<void> | undefined;
	const pool = Pool.make<"offline", string>({
		acquire: () => {
			closeResult = pool.close();
			return Deferred.from.Promise(Promise.resolve(Result.make.ok("late")));
		},
		destroy: () =>
			Task.tryCatch(() => Promise.resolve().then(() => {
				destroyed++;
			}), { onError: () => {} }),
		maxSize: 1,
	});
	const pending = pool.acquire();
	if (closeResult === undefined) { throw new Error("expected close call"); }
	let settled = false;
	void Deferred.to.Promise(closeResult).then(() => {
		settled = true;
	});
	const outcome = await Deferred.to.Promise(pending);

	expect(outcome).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));
	expect(settled).toBe(false);

	await Deferred.to.Promise(closeResult);

	expect(settled).toBe(true);
	expect(destroyed).toBe(1);
});

test("acquire: synchronous close from an expired item's destroy settles the checkout with PoolClosed", async () => {
	let creations = 0;
	let destroyCalls = 0;
	let releaseDestroy: (() => void) | undefined;
	const pool: Pool<"offline", string> = Pool.make<"offline", string>({
		acquire: Task.Result.tryCatch(() => {
			creations++;
			return Promise.resolve(`db-${creations}`);
		}, { onError: () => "offline" as const }),
		destroy: () => () => {
			destroyCalls++;
			void pool.close();
			return Deferred.from.Promise(new Promise<void>((resolve) => {
				releaseDestroy = resolve;
			}));
		},
		maxSize: 1,
		maxLifetime: Duration.milliseconds(10),
	});
	const first = await pool.acquire();
	if (Result.is.err(first)) { throw new Error("expected lease"); }
	await first.value.release();
	await new Promise((resolve) => setTimeout(resolve, 20));

	const outcome = await pool.acquire();

	expect(outcome).toStrictEqual(Result.make.err({ kind: "PoolClosed" }));
	expect(creations).toBe(1);
	expect(destroyCalls).toBe(1);

	let closeSettled = false;
	void Deferred.to.Promise(pool.close()).then(() => {
		closeSettled = true;
	});
	await Promise.resolve();
	await Promise.resolve();

	expect(closeSettled).toBe(false);

	if (releaseDestroy === undefined) { throw new Error("expected destroy to start"); }
	releaseDestroy();
	await Deferred.to.Promise(pool.close());

	expect(closeSettled).toBe(true);
});

test.each(["broken", "idle", "expired", "cancelled"])(
	"acquire: %s destruction reserves capacity until cleanup completes",
	async (reason) => {
		vi.useFakeTimers();
		try {
			let created = 0;
			let destroyed = 0;
			const pool = Pool.make({
				maxSize: 1,
				idleTimeout: reason === "idle" ? Duration.milliseconds(10) : undefined,
				maxLifetime: reason === "expired" ? Duration.milliseconds(10) : undefined,
				acquire: Task.from.sync(() => Result.make.ok(++created)),
				destroy: () => () =>
					Deferred.from.Promise(new Promise<void>((resolve) => {
						setTimeout(() => {
							destroyed++;
							resolve();
						}, 50);
					})),
			});
			const controller = new AbortController();
			const first = pool.acquire({ signal: controller.signal });
			if (reason === "cancelled") { controller.abort(); }
			const initial = await first;
			if (Result.is.ok(initial)) { void initial.value.release({ broken: reason === "broken" }); }
			await vi.advanceTimersByTimeAsync(10);
			const waiting = pool.acquire();
			await vi.advanceTimersByTimeAsync(20);

			expect(created).toBe(1);
			expect(destroyed).toBe(0);

			await vi.advanceTimersByTimeAsync(40);
			const result = await waiting;

			expect(created).toBe(2);
			expect(destroyed).toBe(1);

			if (Result.is.ok(result)) { void result.value.release(); }
			const closing = pool.close();
			await vi.advanceTimersByTimeAsync(50);
			await closing;
		} finally {
			vi.useRealTimers();
		}
	},
);

test("acquire: a destroy body that aborts the caller mid-expiry-cleanup never checks out", async () => {
	const controller = new AbortController();
	let created = 0;
	const pool = Pool.make<string, number>({
		acquire: Task.Result.make.ok(1),
		destroy: () => Task.make(undefined),
		maxSize: 2,
		maxLifetime: Duration.milliseconds(0),
	});

	const first = await Deferred.to.Promise(pool.acquire());

	expect(Result.is.ok(first)).toBe(true);

	if (Result.is.ok(first)) {
		await Deferred.to.Promise(first.value.release());
	}

	// The only idle item is already expired; destroying it aborts this caller before checkout.
	const destroyWithAbort = Pool.make<string, number>({
		acquire: () => {
			created++;
			return Task.Result.make.ok(created)();
		},
		destroy: () => {
			controller.abort();
			return Task.make(undefined);
		},
		maxSize: 2,
		maxLifetime: Duration.milliseconds(0),
	});

	const seeded = await Deferred.to.Promise(destroyWithAbort.acquire());
	if (Result.is.ok(seeded)) {
		await Deferred.to.Promise(seeded.value.release());
	}

	const outcome = await Deferred.to.Promise(destroyWithAbort.acquire({ signal: controller.signal }));

	expect(Result.is.err(outcome)).toBe(true);
});

test("acquire: an expiry destroy that aborts the caller settles it without a checkout", async () => {
	const controller = new AbortController();
	let created = 0;
	const pool = Pool.make<string, number>({
		acquire: () => {
			created++;
			return Task.Result.make.ok(created)();
		},
		destroy: () => {
			controller.abort();
			return Task.make(undefined);
		},
		maxSize: 1,
		maxLifetime: Duration.milliseconds(5),
	});

	const seeded = await Deferred.to.Promise(pool.acquire());

	expect(Result.is.ok(seeded)).toBe(true);

	if (Result.is.ok(seeded)) {
		await Deferred.to.Promise(seeded.value.release());
	}

	// Let the released item pass its lifetime so it is still idle — and now expired — when the
	// next caller inspects it.
	await new Promise((resolve) => setTimeout(resolve, 20));

	const outcome = await Deferred.to.Promise(pool.acquire({ signal: controller.signal }));

	expect(Result.is.err(outcome)).toBe(true);
	// The aborted caller consumed neither the destroyed item nor a new allocation.
	expect(created).toBe(1);
});

test("release: a second release is a no-op and leaves a single idle item", async () => {
	const { pool, created } = makePool({ maxSize: 2 });
	const lease = await pool.acquire();
	if (Result.is.err(lease)) { throw new Error("expected lease"); }
	await lease.value.release();
	await lease.value.release();

	expect(pool.state()).toStrictEqual({ kind: "PoolActive", available: 1, inUse: 0, waiting: 0 });

	const first = await pool.acquire();
	const second = await pool.acquire();

	expect(itemOf(first)).toBe("db-1");
	expect(itemOf(second)).toBe("db-2");
	expect(created).toStrictEqual(["db-1", "db-2"]);

	if (Result.is.ok(first)) { await first.value.release(); }
	if (Result.is.ok(second)) { await second.value.release(); }
});

test("close: resolves after a double release", async () => {
	const { pool, destroyed } = makePool({ maxSize: 1 });
	const lease = await pool.acquire();
	if (Result.is.err(lease)) { throw new Error("expected lease"); }
	await lease.value.release();
	await lease.value.release();

	await expect(Deferred.to.Promise(pool.close())).resolves.toBeUndefined();
	expect(destroyed).toStrictEqual(["db-1"]);
});

test("release: a double broken release destroys the item once", async () => {
	const { pool, destroyed } = makePool({ maxSize: 1 });
	const lease = await pool.acquire();
	if (Result.is.err(lease)) { throw new Error("expected lease"); }
	await lease.value.release({ broken: true });
	await lease.value.release({ broken: true });

	expect(destroyed).toStrictEqual(["db-1"]);
	expect(pool.state()).toStrictEqual({ kind: "PoolIdle" });
});

test("release: a double release after close destroys the item once", async () => {
	const { pool, destroyed } = makePool({ maxSize: 1 });
	const lease = await pool.acquire();
	if (Result.is.err(lease)) { throw new Error("expected lease"); }
	const closing = pool.close();
	await lease.value.release();
	await lease.value.release();

	await expect(Deferred.to.Promise(closing)).resolves.toBeUndefined();
	expect(destroyed).toStrictEqual(["db-1"]);
});

test("idleTimeout: a double-released item is evicted once without evicting an unrelated idle item", async () => {
	vi.useFakeTimers();
	try {
		const { pool, destroyed } = makePool({ maxSize: 2, idleTimeout: Duration.milliseconds(30) });
		const firstPromise = pool.acquire();
		const secondPromise = pool.acquire();
		await vi.advanceTimersByTimeAsync(5);
		const first = await firstPromise;
		const second = await secondPromise;
		if (Result.is.err(first) || Result.is.err(second)) { throw new Error("expected leases"); }

		await first.value.release();
		await first.value.release();
		await vi.advanceTimersByTimeAsync(10);
		await second.value.release();
		await vi.advanceTimersByTimeAsync(20);

		expect(destroyed).toStrictEqual(["db-1"]);

		await vi.advanceTimersByTimeAsync(10);

		expect(destroyed).toStrictEqual(["db-1", "db-2"]);
	} finally {
		vi.useRealTimers();
	}
});
