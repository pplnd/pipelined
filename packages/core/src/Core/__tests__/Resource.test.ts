import { constTruthyBool } from "#test-utils";
import { expect, expectTypeOf, test, vi } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Deferred } from "../Deferred.ts";
import { Resource } from "../Resource.ts";
import { Result } from "../Result.ts";
import { Task } from "../Task.ts";

test("use: starts immediately and each use has its own scope", async () => {
	let acquisitions = 0;
	let releases = 0;
	const resource = Resource.make(
		Task.Result.from.Task(() => {
			acquisitions++;
			return Task.make(acquisitions)();
		}),
		() => {
			releases++;
			return Task.make(undefined);
		},
	);

	const first = Resource.use(resource, { run: (value: number) => Task.Result.make.ok(value) });
	const second = Resource.use(resource, { run: (value: number) => Task.Result.make.ok(value) });

	expect(acquisitions).toBe(2);

	const firstResult = await first;
	const secondResult = await second;

	expect(firstResult).toStrictEqual({ kind: "Ok", value: 1 });
	expect(secondResult).toStrictEqual({ kind: "Ok", value: 2 });
	expect(releases).toBe(2);
});

// ---------------------------------------------------------------------------
// make
// ---------------------------------------------------------------------------

test("make: creates a resource with the given acquire and release", async () => {
	const resource = Resource.make(Task.Result.make.ok(42), (_n) => Task.make(undefined));
	const result = await Resource.use(resource, { run: (n: number) => Task.Result.make.ok(n) });

	expect(result).toStrictEqual({ kind: "Ok", value: 42 });
});

// ---------------------------------------------------------------------------
// fromTask
// ---------------------------------------------------------------------------

test("from.Task: wraps an infallible Task as a successful acquire", async () => {
	const resource = Resource.make(Task.Result.from.Task(Task.make(7)), (_n) => Task.make(undefined));
	const result = await Resource.use(resource, { run: (n: number) => Task.Result.make.ok(n) });

	expect(result).toStrictEqual({ kind: "Ok", value: 7 });

	expectTypeOf(resource).toEqualTypeOf<Resource<never, number>>();
});

// ---------------------------------------------------------------------------
// use — happy path
// ---------------------------------------------------------------------------

test("use: passes the acquired value to the function", async () => {
	const resource = Resource.make(Task.Result.make.ok(10), (_n) => Task.make(undefined));
	const result = await Resource.use(resource, { run: (n: number) => Task.Result.make.ok(`value: ${n}`) });

	expect(result).toStrictEqual({ kind: "Ok", value: "value: 10" });
});

test("use: calls release after the function succeeds", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.make.ok(1), (_n) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	await Resource.use(resource, { run: (_n: number) => Task.Result.make.ok(undefined) });

	expect(released).toBe(true);
});

test("use: calls release with the acquired value", async () => {
	let releasedWith: number | null = null;
	const resource = Resource.make(Task.Result.make.ok(99), (n) =>
		Task.tryCatch(() => {
			releasedWith = n;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	await Resource.use(resource, { run: (_n: number) => Task.Result.make.ok(undefined) });

	expect(releasedWith).toBe(99);
});

// ---------------------------------------------------------------------------
// use — error paths
// ---------------------------------------------------------------------------

test("use: calls release even when the function returns Err", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.make.ok(5), (_n) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const result = await Resource.use(resource, { run: (_n: number) => Task.Result.make.err("something went wrong") });

	expect(released).toBe(true);
	expect(result).toStrictEqual({ kind: "Err", error: "something went wrong" });
});

test("use: does not call release when acquire fails", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.make.err("cannot connect"), (_n) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const result = await Resource.use(resource, { run: (_n: never) => Task.Result.make.ok(undefined) });

	expect(released).toBe(false);
	expect(result).toStrictEqual({ kind: "Err", error: "cannot connect" });
});

test("use: does not call the function when acquire fails", async () => {
	let called = false;
	const resource = Resource.make(Task.Result.make.err("cannot connect"), (_n) => Task.make(undefined));
	await Resource.use(resource, {
		run: (_n: never) => {
			called = true;
			return Task.Result.make.ok(undefined);
		},
	});

	expect(called).toBe(false);
});

test("use: propagates acquire error unchanged", async () => {
	const resource = Resource.make(Task.Result.make.err("auth failed"), (_n) => Task.make(undefined));
	const result = await Resource.use(resource, { run: (_n: never) => Task.Result.make.ok(undefined) });

	expect(result).toStrictEqual({ kind: "Err", error: "auth failed" });
});

test("use: infers union error type E1 | E2 without type annotations", async () => {
	const acquireTask: Task.Result<"acquire-err", number> = Task.Result.make.ok(42);
	const resource = Resource.make(acquireTask, (_n) => Task.make(undefined));
	const resultTask = Resource.use(resource, {
		run: (n: number): Task.Result<"use-err", string> => Task.Result.make.ok(`val: ${n}`),
	});
	const result = await resultTask;

	expect(result).toStrictEqual({ kind: "Ok", value: "val: 42" });

	expectTypeOf(result).toEqualTypeOf<Result<"acquire-err" | "use-err", string>>();
});

// ---------------------------------------------------------------------------
// combine
// ---------------------------------------------------------------------------

test("combine: presents both acquired values as a tuple", async () => {
	const rA = Resource.make(Task.Result.make.ok(1), (_n) => Task.make(undefined));
	const rB = Resource.make(Task.Result.make.ok("x"), (_s) => Task.make(undefined));
	const result = await Resource.use(Resource.combine(rA, rB), {
		run: ([n, s]: readonly [number, string]) => Task.Result.make.ok(`${n}+${s}`),
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "1+x" });
});

test("combine: releases second resource before first", async () => {
	const order: string[] = [];
	const rA = Resource.make(Task.Result.make.ok("A"), (_s) =>
		Task.tryCatch(() => {
			order.push("release-A");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const rB = Resource.make(Task.Result.make.ok("B"), (_s) =>
		Task.tryCatch(() => {
			order.push("release-B");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	await Resource.use(Resource.combine(rA, rB), {
		run: (_pair: readonly [string, string]) => Task.Result.make.ok(undefined),
	});

	expect(order).toStrictEqual(["release-B", "release-A"]);
});

test("combine: releases first resource when second acquire fails", async () => {
	let releasedA = false;
	const rA = Resource.make(Task.Result.make.ok("A"), (_s) =>
		Task.tryCatch(() => {
			releasedA = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const rB = Resource.make(Task.Result.make.err("B failed"), (_s) => Task.make(undefined));
	const result = await Resource.use(Resource.combine(rA, rB), {
		run: (_pair: readonly [string, never]) => Task.Result.make.ok(undefined),
	});

	expect(releasedA).toBe(true);
	expect(result).toStrictEqual({ kind: "Err", error: "B failed" });
});

test("combine: does not call resourceB acquire when resourceA acquire fails", async () => {
	let calledB = false;
	const rA = Resource.make(Task.Result.make.err("A failed"), (_s) => Task.make(undefined));
	const rB = Resource.make(
		Task.Result.tryCatch(() => {
			calledB = true;
			return Promise.resolve("B");
		}, { onError: () => "B error" }),
		(_s) => Task.make(undefined),
	);

	const result = await Resource.use(Resource.combine(rA, rB), {
		run: (_pair: readonly [never, string]) => Task.Result.make.ok(undefined),
	});

	expect(calledB).toBe(false);
	expect(result).toStrictEqual({ kind: "Err", error: "A failed" });
});

test("combine: infers union error type E1 | E2 for disparate error types", async () => {
	const acquireA: Task.Result<"errA", number> = Task.Result.make.ok(1);
	const acquireB: Task.Result<"errB", string> = Task.Result.make.ok("x");
	const rA = Resource.make(acquireA, (_n) => Task.make(undefined));
	const rB = Resource.make(acquireB, (_s) => Task.make(undefined));
	const combined = Resource.combine(rA, rB);

	expectTypeOf(combined).toEqualTypeOf<Resource<"errA" | "errB", readonly [number, string]>>();

	const result = await Resource.use(combined, { run: (pair: readonly [number, string]) => Task.Result.make.ok(pair) });

	expect(result).toStrictEqual({ kind: "Ok", value: [1, "x"] });
});

test("combine: does not call the function when first acquire fails", async () => {
	let called = false;
	const rA = Resource.make(Task.Result.make.err("A failed"), (_s) => Task.make(undefined));
	const rB = Resource.make(Task.Result.make.ok("B"), (_s) => Task.make(undefined));
	await Resource.use(Resource.combine(rA, rB), {
		run: (_pair: readonly [never, string]) => {
			called = true;
			return Task.Result.make.ok(undefined);
		},
	});

	expect(called).toBe(false);
});

// ---------------------------------------------------------------------------
// pipe composition
// ---------------------------------------------------------------------------

test("pipe: composes with Task.Result operations inside use", async () => {
	const resource = Resource.make(Task.Result.make.ok(5), (_n) => Task.make(undefined));
	const result = await Resource.use(resource, {
		run: (n: number) =>
			pipe(
				Task.Result.make.ok(n),
				Task.Result.map((x) => x * 2),
				Task.Result.chain((x) => x > 5 ? Task.Result.make.ok(x) : Task.Result.make.err("too small")),
			),
	});

	expect(result).toStrictEqual({ kind: "Ok", value: 10 });
});

test("use: works with fromTask resource", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.from.Task(Task.make("handle")), (_s) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const result = await Resource.use(resource, { run: (handle: string) => Task.Result.make.ok(`used: ${handle}`) });

	expect(result).toStrictEqual({ kind: "Ok", value: "used: handle" });
	expect(released).toBe(true);
});

// ---------------------------------------------------------------------------
// abort propagation
// ---------------------------------------------------------------------------

test("use: propagates AbortSignal down to acquire f and release", async () => {
	let acquireSignal: AbortSignal | undefined;
	let fSignal: AbortSignal | undefined;
	let releaseSignal: AbortSignal | undefined;

	const resource = Resource.make((signal) => {
		acquireSignal = signal;
		return Task.Result.make.ok(42)(signal);
	}, (_n) => (signal) => {
		releaseSignal = signal;
		return Task.make(undefined)(signal);
	});

	const controller = new AbortController();
	const result = await Resource.use(resource, {
		run: (n: number) => (signal) => {
			fSignal = signal;
			return Task.Result.make.ok(`val: ${n}`)(signal);
		},
		signal: controller.signal,
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "val: 42" });
	expect(acquireSignal).toBe(controller.signal);
	expect(fSignal).toBe(controller.signal);
	expect(releaseSignal).toBe(controller.signal);
});

test("combine: propagates AbortSignal down to both acquisitions and releases", async () => {
	let acquireASignal: AbortSignal | undefined;
	let acquireBSignal: AbortSignal | undefined;
	let releaseASignal: AbortSignal | undefined;
	let releaseBSignal: AbortSignal | undefined;

	const resourceA = Resource.make((signal) => {
		acquireASignal = signal;
		return Task.Result.make.ok("A")(signal);
	}, (_s) => (signal) => {
		releaseASignal = signal;
		return Task.make(undefined)(signal);
	});

	const resourceB = Resource.make((signal) => {
		acquireBSignal = signal;
		return Task.Result.make.ok("B")(signal);
	}, (_s) => (signal) => {
		releaseBSignal = signal;
		return Task.make(undefined)(signal);
	});

	const controller = new AbortController();
	const combined = Resource.combine(resourceA, resourceB);

	const result = await Resource.use(combined, {
		run: ([a, b]: readonly [string, string]) => Task.Result.make.ok(`${a}+${b}`),
		signal: controller.signal,
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "A+B" });
	expect(acquireASignal).toBe(controller.signal);
	expect(acquireBSignal).toBe(controller.signal);
	expect(releaseASignal).toBe(controller.signal);
	expect(releaseBSignal).toBe(controller.signal);
});

// ---------------------------------------------------------------------------
// map
// ---------------------------------------------------------------------------

test("map: transforms the acquired value and runs release when use completes", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.make.ok({ host: "db.local", port: 5432 }), (_cfg) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const mapped = pipe(resource, Resource.map((cfg) => cfg.port));

	const result = await Resource.use(mapped, { run: (port: number) => Task.Result.make.ok(`connected to ${port}`) });

	expect(result).toStrictEqual({ kind: "Ok", value: "connected to 5432" });
	expect(released).toBe(true);
});

test("map: runs release even when consume returns Err", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.make.ok(42), (_n) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const mapped = pipe(resource, Resource.map((n) => `num:${n}`));

	const result = await Resource.use(mapped, { run: (_s: string) => Task.Result.make.err("work failed") });

	expect(result).toStrictEqual({ kind: "Err", error: "work failed" });
	expect(released).toBe(true);
});

test("map: chains multiple transforms in pipeline", async () => {
	let released = false;
	const resource = Resource.make(Task.Result.make.ok(10), (_n) =>
		Task.tryCatch(() => {
			released = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const mapped = pipe(resource, Resource.map((n) => n * 2), Resource.map((n) => `final:${n}`));

	const result = await Resource.use(mapped, { run: (s: string) => Task.Result.make.ok(s) });

	expect(result).toStrictEqual({ kind: "Ok", value: "final:20" });
	expect(released).toBe(true);
});

test("map: does not call transform or release when acquire fails", async () => {
	let called = false;
	let released = false;
	const resource = Resource.make(
		constTruthyBool() ? Task.Result.make.err("acquire failed") : Task.Result.make.ok("sample"),
		(_s) =>
			Task.tryCatch(() => {
				released = true;
				return Promise.resolve(undefined);
			}, { onError: () => {} }),
	);

	const mapped = pipe(
		resource,
		Resource.map((s) => {
			called = true;
			return s.toUpperCase();
		}),
	);

	const result = await Resource.use(mapped, { run: (s: string) => Task.Result.make.ok(s) });

	expect(result).toStrictEqual({ kind: "Err", error: "acquire failed" });
	expect(called).toBe(false);
	expect(released).toBe(false);
});

test("map: a synchronous throw in transform rejects the containing promise and skips release", async () => {
	const released: string[] = [];
	const resource = Resource.make(
		Task.Result.make.ok("a"),
		(value) => Task.tryCatch(() => Promise.resolve(released.push(value)), { onError: () => undefined }),
	);
	const failing = pipe(
		resource,
		Resource.map((_value: string): string => {
			throw new Error("transform failed");
		}),
	);
	const ignored: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		ignored.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	try {
		void Deferred.to.Promise(Resource.use(failing, { run: (_value: string) => Task.Result.make.ok("unreachable") }));
		await new Promise((resolve) => setTimeout(resolve, 10));
	} finally {
		process.off("unhandledRejection", onUnhandled);
	}

	expect(released).toStrictEqual([]);
	expect(ignored.length).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// chain
// ---------------------------------------------------------------------------

test("chain: sequences dependent acquisition and releases in strict reverse LIFO order", async () => {
	const order: string[] = [];
	const openTunnel = Resource.make(Task.Result.make.ok({ port: 9000 }), (_t) =>
		Task.tryCatch(() => {
			order.push("close-tunnel");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const connectDb = (port: number) =>
		Resource.make(Task.Result.make.ok(`db-conn-on-${port}`), (_db) =>
			Task.tryCatch(() => {
				order.push("close-db");
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const chained = pipe(openTunnel, Resource.chain((tunnel) => connectDb(tunnel.port)));

	const result = await Resource.use(chained, {
		run: (db: string) => {
			order.push(`use:${db}`);
			return Task.Result.make.ok("success");
		},
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "success" });
	expect(order).toStrictEqual(["use:db-conn-on-9000", "close-db", "close-tunnel"]);
});

test("chain: partial acquisition rollback releases outer resource when inner acquire fails", async () => {
	let tunnelReleased = false;
	const openTunnel = Resource.make(Task.Result.make.ok({ port: 9000 }), (_t) =>
		Task.tryCatch(() => {
			tunnelReleased = true;
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const connectDb = (_port: number) =>
		Resource.make(Task.Result.make.err("db auth failed"), (_db) => Task.make(undefined));

	const chained = pipe(openTunnel, Resource.chain((tunnel) => connectDb(tunnel.port)));

	let workCalled = false;
	const result = await Resource.use(chained, {
		run: (_db: never) => {
			workCalled = true;
			return Task.Result.make.ok("not reached");
		},
	});

	expect(result).toStrictEqual({ kind: "Err", error: "db auth failed" });
	expect(workCalled).toBe(false);
	expect(tunnelReleased).toBe(true);
});

test("chain: runs both releases in reverse LIFO order when consume returns Err", async () => {
	const order: string[] = [];
	const openOuter = Resource.make(Task.Result.make.ok("outer"), (_o) =>
		Task.tryCatch(() => {
			order.push("rel-outer");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const openInner = (o: string) =>
		Resource.make(Task.Result.make.ok(`${o}-inner`), (_i) =>
			Task.tryCatch(() => {
				order.push("rel-inner");
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const chained = pipe(openOuter, Resource.chain((o) => openInner(o)));

	const result = await Resource.use(chained, { run: (_val: string) => Task.Result.make.err("work failed") });

	expect(result).toStrictEqual({ kind: "Err", error: "work failed" });
	expect(order).toStrictEqual(["rel-inner", "rel-outer"]);
});

test("chain: sequences three dependent resources in LIFO order", async () => {
	const order: string[] = [];
	const r1 = Resource.make(Task.Result.make.ok(1), (_n) =>
		Task.tryCatch(() => {
			order.push("rel-1");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const r2 = (n: number) =>
		Resource.make(Task.Result.make.ok(n + 1), (_n) =>
			Task.tryCatch(() => {
				order.push("rel-2");
				return Promise.resolve(undefined);
			}, { onError: () => {} }));
	const r3 = (n: number) =>
		Resource.make(Task.Result.make.ok(n * 10), (_n) =>
			Task.tryCatch(() => {
				order.push("rel-3");
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const chained = pipe(r1, Resource.chain(r2), Resource.chain(r3));

	const result = await Resource.use(chained, { run: (n: number) => Task.Result.make.ok(`val:${n}`) });

	expect(result).toStrictEqual({ kind: "Ok", value: "val:20" });
	expect(order).toStrictEqual(["rel-3", "rel-2", "rel-1"]);
});

test("chain: does not invoke transform or inner acquire when outer acquire fails", async () => {
	let transformCalled = false;
	const openOuter = Resource.make(Task.Result.make.err("outer failed"), (_o) => Task.make(undefined));

	const chained = pipe(
		openOuter,
		Resource.chain((_o) => {
			transformCalled = true;
			return Resource.make(Task.Result.make.ok(42), () => Task.make(undefined));
		}),
	);

	const result = await Resource.use(chained, { run: (n: number) => Task.Result.make.ok(n) });

	expect(result).toStrictEqual({ kind: "Err", error: "outer failed" });
	expect(transformCalled).toBe(false);
});

// ---------------------------------------------------------------------------
// all — tuple
// ---------------------------------------------------------------------------

test("all: acquires a tuple of resources sequentially and releases in reverse order", async () => {
	const order: string[] = [];
	const r1 = Resource.make(Task.Result.make.ok(1), (_n) =>
		Task.tryCatch(() => {
			order.push("rel-1");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const r2 = Resource.make(Task.Result.make.ok("two"), (_s) =>
		Task.tryCatch(() => {
			order.push("rel-2");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const r3 = Resource.make(Task.Result.make.ok(true), (_b) =>
		Task.tryCatch(() => {
			order.push("rel-3");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const allTuple = Resource.all([r1, r2, r3]);

	const result = await Resource.use(allTuple, {
		run: ([one, two, three]: readonly [number, string, boolean]) => {
			order.push(`use:${one},${two},${three}`);
			return Task.Result.make.ok("done");
		},
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "done" });
	expect(order).toStrictEqual(["use:1,two,true", "rel-3", "rel-2", "rel-1"]);
});

test("all: rolls back already-acquired tuple resources in reverse order if a middle resource fails", async () => {
	const order: string[] = [];
	const r1 = Resource.make(Task.Result.make.ok(1), (_n) =>
		Task.tryCatch(() => {
			order.push("rel-1");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const r2 = Resource.make(Task.Result.make.ok(2), (_n) =>
		Task.tryCatch(() => {
			order.push("rel-2");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const r3 = Resource.make(Task.Result.make.err("r3 failed"), (_s) =>
		Task.tryCatch(() => {
			order.push("rel-3");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	let r4Called = false;
	const r4 = Resource.make(
		Task.Result.tryCatch(() => {
			r4Called = true;
			return Promise.resolve(4);
		}, { onError: () => "r4 error" }),
		() => Task.make(undefined),
	);

	const allTuple = Resource.all([r1, r2, r3, r4]);

	const result = await Resource.use(allTuple, {
		run: (_items: readonly [number, number, never, number]) => Task.Result.make.ok("unreachable"),
	});

	expect(result).toStrictEqual({ kind: "Err", error: "r3 failed" });
	expect(r4Called).toBe(false);
	expect(order).toStrictEqual(["rel-2", "rel-1"]);
});

test("all: releases all tuple resources in reverse order when consume returns Err", async () => {
	const order: string[] = [];
	const r1 = Resource.make(Task.Result.make.ok(1), (_n) =>
		Task.tryCatch(() => {
			order.push("rel-1");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const r2 = Resource.make(Task.Result.make.ok(2), (_n) =>
		Task.tryCatch(() => {
			order.push("rel-2");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const allTuple = Resource.all([r1, r2]);

	const result = await Resource.use(allTuple, {
		run: (_items: readonly [number, number]) => Task.Result.make.err("work error"),
	});

	expect(result).toStrictEqual({ kind: "Err", error: "work error" });
	expect(order).toStrictEqual(["rel-2", "rel-1"]);
});

test("all: empty tuple acquires empty array without error", async () => {
	const empty = Resource.all([]);
	const result = await Resource.use(empty, { run: (items: readonly []) => Task.Result.make.ok(items.length) });

	expect(result).toStrictEqual({ kind: "Ok", value: 0 });
});

// ---------------------------------------------------------------------------
// all — named record
// ---------------------------------------------------------------------------

test("all: acquires record resources in key order and releases in reverse LIFO order", async () => {
	const order: string[] = [];
	const db = Resource.make(Task.Result.make.ok("db-handle"), (_d) =>
		Task.tryCatch(() => {
			order.push("rel-db");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const redis = Resource.make(Task.Result.make.ok("redis-handle"), (_r) =>
		Task.tryCatch(() => {
			order.push("rel-redis");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const s3 = Resource.make(Task.Result.make.ok("s3-handle"), (_s) =>
		Task.tryCatch(() => {
			order.push("rel-s3");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const appInfra = Resource.all({ db, redis, s3 });

	const result = await Resource.use(appInfra, {
		run: ({ db: d, redis: r, s3: s }: { readonly db: string; readonly redis: string; readonly s3: string; }) => {
			order.push(`use:${d},${r},${s}`);
			return Task.Result.make.ok("ok");
		},
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "ok" });
	expect(order).toStrictEqual(["use:db-handle,redis-handle,s3-handle", "rel-s3", "rel-redis", "rel-db"]);
});

test("all: rolls back already-acquired record resources in reverse order when a record field fails", async () => {
	const order: string[] = [];
	const db = Resource.make(Task.Result.make.ok("db-handle"), (_d) =>
		Task.tryCatch(() => {
			order.push("rel-db");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const redis = Resource.make(Task.Result.make.err("redis connection refused"), (_r) =>
		Task.tryCatch(() => {
			order.push("rel-redis");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	let s3Acquired = false;
	const s3 = Resource.make(
		Task.Result.tryCatch(() => {
			s3Acquired = true;
			return Promise.resolve("s3-handle");
		}, { onError: () => "s3 err" }),
		() => Task.make(undefined),
	);

	const appInfra = Resource.all({ db, redis, s3 });

	const result = await Resource.use(appInfra, {
		run: (_infra: { readonly db: string; readonly redis: never; readonly s3: string; }) =>
			Task.Result.make.ok("never reached"),
	});

	expect(result).toStrictEqual({ kind: "Err", error: "redis connection refused" });
	expect(s3Acquired).toBe(false);
	expect(order).toStrictEqual(["rel-db"]);
});

test("all: releases all record resources in reverse order when consume returns Err", async () => {
	const order: string[] = [];
	const resA = Resource.make(Task.Result.make.ok("A"), () =>
		Task.tryCatch(() => {
			order.push("rel-A");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));
	const resB = Resource.make(Task.Result.make.ok("B"), () =>
		Task.tryCatch(() => {
			order.push("rel-B");
			return Promise.resolve(undefined);
		}, { onError: () => {} }));

	const appInfra = Resource.all({ a: resA, b: resB });

	const result = await Resource.use(appInfra, {
		run: (_infra: { readonly a: string; readonly b: string; }) => Task.Result.make.err("work error"),
	});

	expect(result).toStrictEqual({ kind: "Err", error: "work error" });
	expect(order).toStrictEqual(["rel-B", "rel-A"]);
});

// ---------------------------------------------------------------------------
// end-to-end multi-resource pipeline
// ---------------------------------------------------------------------------

test("pipe: end-to-end multi-layer infrastructure pipeline", async () => {
	const lifecycle: string[] = [];

	const openSshTunnel = (host: string) =>
		Resource.make(Task.Result.make.ok({ host, localPort: 5433 }), (t) =>
			Task.tryCatch(() => {
				lifecycle.push(`close-tunnel:${t.localPort}`);
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const connectPostgres = (opts: { host: string; port: number; }) =>
		Resource.make(Task.Result.make.ok({ client: `pg-${opts.host}:${opts.port}` }), (db) =>
			Task.tryCatch(() => {
				lifecycle.push(`close-pg:${db.client}`);
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const acquireAdvisoryLock = (db: { client: string; }, lockName: string) =>
		Resource.make(Task.Result.make.ok({ lockName, heldOn: db.client }), (lock) =>
			Task.tryCatch(() => {
				lifecycle.push(`release-lock:${lock.lockName}`);
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const migrationResource = pipe(
		openSshTunnel("bastion.prod.internal"),
		Resource.chain((tunnel) =>
			pipe(
				connectPostgres({ host: "127.0.0.1", port: tunnel.localPort }),
				Resource.chain((db) => pipe(acquireAdvisoryLock(db, "migrations"), Resource.map((lock) => ({ tunnel, db, lock })))),
			)
		),
	);

	const connectRedis = (url: string) =>
		Resource.make(Task.Result.make.ok({ redis: url }), (r) =>
			Task.tryCatch(() => {
				lifecycle.push(`close-redis:${r.redis}`);
				return Promise.resolve(undefined);
			}, { onError: () => {} }));

	const appInfra = Resource.all({ migration: migrationResource, redis: connectRedis("redis://127.0.0.1:6379") });

	const result = await Resource.use(appInfra, {
		run: (
			{ migration, redis }: {
				readonly migration: {
					readonly tunnel: { readonly host: string; readonly localPort: number; };
					readonly db: { readonly client: string; };
					readonly lock: { readonly lockName: string; readonly heldOn: string; };
				};
				readonly redis: { readonly redis: string; };
			},
		) => {
			lifecycle.push(`run-migration:${migration.db.client}-${redis.redis}`);
			return Task.Result.make.ok("migrated_successfully");
		},
	});

	expect(result).toStrictEqual({ kind: "Ok", value: "migrated_successfully" });
	expect(lifecycle).toStrictEqual([
		"run-migration:pg-127.0.0.1:5433-redis://127.0.0.1:6379",
		"close-redis:redis://127.0.0.1:6379",
		"release-lock:migrations",
		"close-pg:pg-127.0.0.1:5433",
		"close-tunnel:5433",
	]);
});

function deferredResource(released: string[]) {
	const settles: Array<(result: Result<string, string>) => void> = [];
	const resource = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			settles.push(resolve);
		})), (value) => {
		released.push(value);
		return Task.make(undefined);
	});
	// Acquire tasks are invoked on a microtask (the scope's FIFO queue), so settling waits
	// until the requested invocation's resolver exists instead of racing a fixed hop count.
	const settle = async (index: number, value: string) => {
		while (settles.length <= index) {
			await Promise.resolve();
		}
		settles[index]?.(Result.make.ok(value));
	};
	return { resource, settle };
}

test("Scope: acquires into a scope and releases LIFO on dispose", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const scope = Resource.Scope.make();
	const first = Resource.acquire(resource, scope);
	const second = Resource.acquire(resource, scope);
	await Promise.resolve();
	await settle(0, "db");
	await settle(1, "redis");
	const outcomes = await Promise.all([Deferred.to.Promise(first), Deferred.to.Promise(second)]);

	expect(outcomes.map((outcome) => (Result.is.ok(outcome) ? outcome.value : null))).toStrictEqual(["db", "redis"]);
	expect(released).toStrictEqual([]);

	await Deferred.to.Promise(scope.dispose());

	expect(released).toStrictEqual(["redis", "db"]);
});

test("Scope: double dispose is a no-op and finalizers run once", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await Promise.resolve();
	await settle(0, "db");
	await Deferred.to.Promise(acquired);

	await Deferred.to.Promise(scope.dispose());
	await Deferred.to.Promise(scope.dispose());

	expect(released).toStrictEqual(["db"]);
});

test("Scope: supports `using` where Symbol.asyncDispose is missing", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);

	// Node 18.0 to 18.17 ship no Symbol.asyncDispose. A newer Node cannot remove the well-known symbol, so
	// the global is swapped for a copy of Symbol without it, and the compiled `using` below resolves the
	// registered symbol the way a consumer's build does on those Node versions.
	const native = Symbol;
	const statics: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(native);
	delete statics.asyncDispose;
	vi.stubGlobal("Symbol", Object.defineProperties((description?: string) => native(description), statics));
	try {
		{
			await using scope = Resource.Scope.make();
			const acquired = Resource.acquire(resource, scope);
			await Promise.resolve();
			await settle(0, "db");
			await Deferred.to.Promise(acquired);
		}

		expect(released).toStrictEqual(["db"]);
	} finally {
		vi.unstubAllGlobals();
	}
});

test("Scope: disposal waits for an in-flight acquisition, then releases it", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await Promise.resolve();

	// Disposal serializes behind the admitted acquisition: a parent must stay alive until the
	// children that depend on it have finished acquiring and releasing.
	let disposed = false;
	const disposal = Deferred.to.Promise(scope.dispose()).then(() => {
		disposed = true;
	});
	await Promise.resolve();

	expect(disposed).toBe(false);
	expect(released).toStrictEqual([]);

	await settle(0, "late");
	await disposal;
	const outcome = await Deferred.to.Promise(acquired);

	expect(Result.is.ok(outcome)).toBe(true);
	expect(released).toStrictEqual(["late"]);
});

test("acquire: disposal never releases a parent before its dependent child", async () => {
	const events: string[] = [];
	let releaseParent!: () => void;
	let acquireChild!: () => void;
	const parent = Resource.make(
		Task.Result.make.ok("parent"),
		() => () =>
			Deferred.from.Promise(new Promise<void>((resolve) => {
				events.push("release:parent:start");
				releaseParent = () => {
					events.push("release:parent:end");
					resolve();
				};
			})),
	);
	const child = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			events.push("acquire:child:start");
			acquireChild = () => {
				events.push("acquire:child:end");
				resolve(Result.make.ok("child"));
			};
		})), () => () => {
		events.push("release:child");
		return Task.make(undefined)();
	});
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(Resource.chain(() => child)(parent), scope);
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(events).toStrictEqual(["acquire:child:start"]);

	let disposed = false;
	const disposal = Deferred.to.Promise(scope.dispose()).then(() => {
		disposed = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 0));

	// The parent must stay alive while the child that depends on it is still acquiring.
	expect(disposed).toBe(false);
	expect(events).toStrictEqual(["acquire:child:start"]);

	acquireChild();
	const outcome = await Deferred.to.Promise(acquired);
	// Let the drain reach the parent, then unblock its release.
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(events).toStrictEqual(["acquire:child:start", "acquire:child:end", "release:child", "release:parent:start"]);

	releaseParent();
	await disposal;

	expect(Result.is.ok(outcome)).toBe(true);
	// The child releases before the parent, and the parent is released exactly once.
	expect(events).toStrictEqual([
		"acquire:child:start",
		"acquire:child:end",
		"release:child",
		"release:parent:start",
		"release:parent:end",
	]);
});

test("Scope: disposal waits for a finalizer registered while it is draining", async () => {
	const released: string[] = [];
	const scope = Resource.Scope.make();
	const late = Resource.make(Task.Result.make.ok("late"), (value) => {
		released.push(value);
		return Task.make(undefined);
	});
	const first = Resource.make(Task.Result.make.ok("first"), (value) =>
		Task.tryCatch(async () => {
			released.push(value);
			// Register another resource while disposal is already draining. It is not awaited
			// here — a finalizer that awaited its own queued release would deadlock the chain.
			void Deferred.to.Promise(Resource.acquire(late, scope));
			await Promise.resolve();
			await Promise.resolve();
		}, { onError: () => undefined }));

	await Deferred.to.Promise(Resource.acquire(first, scope));
	await Deferred.to.Promise(scope.dispose());

	expect(released).toStrictEqual(["first", "late"]);
});

test("Scope: concurrent disposal calls share one completion", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await Promise.resolve();

	let firstSettled = false;
	let secondSettled = false;
	const first = Deferred.to.Promise(scope.dispose()).then(() => {
		firstSettled = true;
	});
	const second = Deferred.to.Promise(scope.dispose()).then(() => {
		secondSettled = true;
	});
	await Promise.resolve();

	// Both calls wait on the same admitted acquisition.
	expect(firstSettled).toBe(false);
	expect(secondSettled).toBe(false);

	await settle(0, "shared");
	await Promise.all([first, second]);
	const outcome = await Deferred.to.Promise(acquired);

	expect(firstSettled).toBe(true);
	expect(secondSettled).toBe(true);
	expect(Result.is.ok(outcome)).toBe(true);
	// One acquisition, one release — disposal never runs twice.
	expect(released).toStrictEqual(["shared"]);
});

test("Scope: acquisitions into one scope serialize FIFO", async () => {
	const released: string[] = [];
	const invocations: Array<() => void> = [];
	let started = 0;
	const resource = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			started += 1;
			invocations.push(() => resolve(Result.make.ok(`v${started}`)));
		})), (value) => {
		released.push(value);
		return Task.make(undefined);
	});
	const scope = Resource.Scope.make();
	const first = Resource.acquire(resource, scope);
	const second = Resource.acquire(resource, scope);
	await Promise.resolve();

	expect(started).toBe(1);

	invocations[0]?.();
	const outcomeFirst = await Deferred.to.Promise(first);

	expect(started).toBe(2);

	invocations[1]?.();
	await Deferred.to.Promise(second);

	expect(Result.is.ok(outcomeFirst)).toBe(true);

	await Deferred.to.Promise(scope.dispose());

	expect(released).toStrictEqual(["v2", "v1"]);
});

test("Scope: acquire after dispose settles and releases immediately", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const scope = Resource.Scope.make();
	await Deferred.to.Promise(scope.dispose());

	expect(released).toStrictEqual([]);

	const acquired = Resource.acquire(resource, scope);
	await settle(0, "after");
	const outcome = await Deferred.to.Promise(acquired);

	expect(Result.is.ok(outcome)).toBe(true);
	expect(released).toStrictEqual(["after"]);
});

test("Scope: failed acquisition registers no finalizer and releases nothing on dispose", async () => {
	const released: string[] = [];
	const settles: Array<(result: Result<string, string>) => void> = [];
	const resource = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			settles.push(resolve);
		})), (value) => {
		released.push(value);
		return Task.make(undefined);
	});
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await Promise.resolve();
	settles[0]?.(Result.make.err("db down"));
	const outcome = await Deferred.to.Promise(acquired);

	expect(Result.is.err(outcome)).toBe(true);
	expect(released).toStrictEqual([]);

	await Deferred.to.Promise(scope.dispose());

	expect(released).toStrictEqual([]);
});

test("Scope: dispose forwards its signal to release finalizers", async () => {
	const released: string[] = [];
	const seenSignals: Array<AbortSignal | undefined> = [];
	const settles: Array<(result: Result<string, string>) => void> = [];
	const resource = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			settles.push(resolve);
		})), (value) => {
		released.push(value);
		return Task.tryCatch((signal) => {
			seenSignals.push(signal);
			return Promise.resolve(undefined);
		}, { onError: () => undefined });
	});
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await Promise.resolve();
	settles[0]?.(Result.make.ok("db"));
	await Deferred.to.Promise(acquired);

	const controller = new AbortController();
	controller.abort();
	await Deferred.to.Promise(scope.dispose({ signal: controller.signal }));

	expect(released).toStrictEqual(["db"]);
	expect(seenSignals[0]).toBe(controller.signal);
});

test("Scope: the async-disposal protocol releases LIFO and is idempotent", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await settle(0, "db");
	await Deferred.to.Promise(acquired);

	expect(released).toStrictEqual([]);

	await scope[Symbol.asyncDispose]();

	expect(released).toStrictEqual(["db"]);

	await scope[Symbol.asyncDispose]();

	expect(released).toStrictEqual(["db"]);
});

test("Scope: supports await using via Symbol.asyncDispose", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	let acquiredOk = false;
	{
		await using scope = Resource.Scope.make();
		const acquired = Resource.acquire(resource, scope);
		await Promise.resolve();
		await settle(0, "db");
		const outcome = await Deferred.to.Promise(acquired);
		acquiredOk = Result.is.ok(outcome);

		expect(released).toStrictEqual([]);
	}

	expect(acquiredOk).toBe(true);
	expect(released).toStrictEqual(["db"]);
});

test("Scope: a second dispose call waits for an in-flight disposal to finish", async () => {
	const events: string[] = [];
	const resource = Resource.make(Task.Result.make.ok("db"), () =>
		Task.tryCatch(async () => {
			events.push("release-start");
			await new Promise((resolve) => setTimeout(resolve, 15));
			events.push("release-end");
			return undefined;
		}, { onError: () => undefined }));
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(resource, scope);
	await Deferred.to.Promise(acquired);
	const first = scope.dispose();
	const second = scope.dispose();
	await Promise.all([Deferred.to.Promise(first), Deferred.to.Promise(second)]);
	events.push("both-disposed");

	expect(events).toStrictEqual(["release-start", "release-end", "both-disposed"]);
});

test("Scope: a late finalizer after dispose runs in the disposal chain and is awaited by acquire", async () => {
	const events: string[] = [];
	const { resource, settle } = deferredResource(events);
	const scope = Resource.Scope.make();
	const first = Resource.acquire(resource, scope);
	await settle(0, "first");
	await Deferred.to.Promise(first);
	const slow = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			resolve(Result.make.ok("late"));
		})), (value) =>
		Task.tryCatch(async () => {
			events.push(`release:${value}:start`);
			await new Promise((resolve) => setTimeout(resolve, 10));
			events.push(`release:${value}:end`);
			return undefined;
		}, { onError: () => undefined }));
	const lateAcquire = Resource.acquire(slow, scope);
	const dispose = scope.dispose();
	await Deferred.to.Promise(dispose);
	const lateOutcome = await Deferred.to.Promise(lateAcquire);
	events.push(`late-acquire:${lateOutcome.kind === "Ok" ? "ok" : "err"}`);

	expect(events.indexOf("release:late:end")).toBeLessThan(events.indexOf("late-acquire:ok"));
});

test("acquire: a failed composite acquisition rolls back the resources it already acquired", async () => {
	const released: string[] = [];
	const ok = Resource.make(
		Task.Result.make.ok("a"),
		(value) => Task.tryCatch(() => Promise.resolve(released.push(value)), { onError: () => undefined }),
	);
	const failing = Resource.make(Task.Result.make.err("b-err"), () => Task.make(undefined));
	const scope = Resource.Scope.make();
	const outcome = await Deferred.to.Promise(Resource.acquire(Resource.combine(ok, failing), scope));

	expect(Result.is.err(outcome)).toBe(true);
	expect(released).toStrictEqual(["a"]);
});

test("use: a synchronous throw in run skips release and leaves the use unsettled", async () => {
	const released: string[] = [];
	const resource = Resource.make(
		Task.Result.make.ok("a"),
		(value) => Task.tryCatch(() => Promise.resolve(released.push(value)), { onError: () => undefined }),
	);
	const ignored: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		ignored.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	try {
		void Deferred.to.Promise(Resource.use(resource, {
			run: () => {
				throw new Error("boom");
			},
		}));
		await new Promise((resolve) => setTimeout(resolve, 10));
	} finally {
		process.off("unhandledRejection", onUnhandled);
	}

	expect(released).toStrictEqual([]);
});

test("acquire: rollback of a failing composite completes when the scope is disposed meanwhile", async () => {
	let settleSecond: ((result: Result<string, string>) => void) | undefined;
	const released: string[] = [];
	const ok = Resource.make(
		Task.Result.make.ok("a"),
		(value) => Task.tryCatch(() => Promise.resolve(released.push(value)), { onError: () => undefined }),
	);
	const pending = Resource.make(() =>
		Deferred.from.Promise(new Promise<Result<string, string>>((resolve) => {
			settleSecond = resolve;
		})), () => Task.make(undefined));
	const scope = Resource.Scope.make();
	const acquired = Resource.acquire(Resource.combine(ok, pending), scope);
	await new Promise((resolve) => setTimeout(resolve, 0));

	// The first step succeeded; the second is still pending when the scope is disposed. Disposal
	// waits for the admitted acquisition, so its rollback runs to completion instead of being
	// skipped.
	let disposed = false;
	const disposal = Deferred.to.Promise(scope.dispose()).then(() => {
		disposed = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(disposed).toBe(false);

	settleSecond?.(Result.make.err("failed"));
	const outcome = await Deferred.to.Promise(acquired);
	await disposal;

	expect(Result.is.err(outcome)).toBe(true);
	expect(released).toStrictEqual(["a"]);
});

test("acquire: scope disposal drains the remaining finalizers after an in-progress rollback", async () => {
	const events: string[] = [];
	let finishSecondChild!: () => void;
	const parent = Resource.make(Task.Result.make.ok("parent"), (value) =>
		Task.tryCatch(() => {
			events.push(`release:${value}`);
			return Promise.resolve();
		}, { onError: () => undefined }));
	const firstChild = Resource.make(Task.Result.make.ok("first"), (value) =>
		Task.tryCatch(() => {
			events.push(`release:${value}`);
			return Promise.resolve();
		}, { onError: () => undefined }));
	const middleChild = Resource.make(Task.Result.make.ok("middle"), (value) =>
		Task.tryCatch(() => {
			events.push(`release:${value}`);
			return Promise.resolve();
		}, { onError: () => undefined }));
	const secondChild = Resource.make(Task.Result.make.ok("second"), (value) =>
		Task.tryCatch(() => {
			events.push(`start:${value}`);
			return new Promise<void>((resolve) => {
				finishSecondChild = () => {
					events.push(`end:${value}`);
					resolve();
				};
			});
		}, { onError: () => undefined }));
	const failing = Resource.make(Task.Result.make.err("boom"), () => Task.make(undefined));
	const scope = Resource.Scope.make();
	const parentOutcome = await Deferred.to.Promise(Resource.acquire(parent, scope));

	expect(Result.is.ok(parentOutcome)).toBe(true);

	const composite = Resource.acquire(Resource.all([firstChild, middleChild, secondChild, failing]), scope);
	await new Promise((resolve) => setTimeout(resolve, 0));

	let disposed = false;
	const disposal = Deferred.to.Promise(scope.dispose()).then(() => {
		disposed = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(disposed).toBe(false);
	expect(events).toStrictEqual(["start:second"]);

	finishSecondChild();
	await disposal;
	const outcome = await Deferred.to.Promise(composite);

	expect(Result.is.err(outcome)).toBe(true);
	expect(events).toStrictEqual(["start:second", "end:second", "release:middle", "release:first", "release:parent"]);
});

test("acquire: scope disposal waits for an in-progress rollback release to finish", async () => {
	const events: string[] = [];
	let finishChildRelease!: () => void;
	const parent = Resource.make(Task.Result.make.ok("parent"), (value) =>
		Task.tryCatch(() => {
			events.push(`release:${value}`);
			return Promise.resolve();
		}, { onError: () => undefined }));
	const child = Resource.make(Task.Result.make.ok("child"), (value) =>
		Task.tryCatch(() => {
			events.push(`start:${value}`);
			return new Promise<void>((resolve) => {
				finishChildRelease = () => {
					events.push(`end:${value}`);
					resolve();
				};
			});
		}, { onError: () => undefined }));
	const failing = Resource.make(Task.Result.make.err("boom"), () => Task.make(undefined));
	const scope = Resource.Scope.make();
	const parentOutcome = await Deferred.to.Promise(Resource.acquire(parent, scope));

	expect(Result.is.ok(parentOutcome)).toBe(true);

	const composite = Resource.acquire(Resource.all([child, failing]), scope);
	await new Promise((resolve) => setTimeout(resolve, 0));

	let disposed = false;
	const disposal = Deferred.to.Promise(scope.dispose()).then(() => {
		disposed = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(disposed).toBe(false);
	expect(events).toStrictEqual(["start:child"]);

	finishChildRelease();
	await disposal;
	const outcome = await Deferred.to.Promise(composite);

	expect(Result.is.err(outcome)).toBe(true);
	expect(events).toStrictEqual(["start:child", "end:child", "release:parent"]);
});

test("acquire: disposal triggered by a finalizer waits for the parent release", async () => {
	const events: string[] = [];
	const scope = Resource.Scope.make();
	let releaseParent!: () => void;
	const parent = Resource.make(
		Task.Result.make.ok("parent"),
		() => () =>
			Deferred.from.Promise(new Promise<void>((resolve) => {
				events.push("start:parent");
				releaseParent = () => {
					events.push("end:parent");
					resolve();
				};
			})),
	);
	const child = Resource.make(Task.Result.make.ok("child"), () => () => {
		events.push("start:child");
		void scope.dispose();
		events.push("end:child");
		return Task.make(undefined)();
	});
	const failing = Resource.make(Task.Result.make.err("boom"), () => Task.make(undefined));
	const parentOutcome = await Deferred.to.Promise(Resource.acquire(parent, scope));

	expect(Result.is.ok(parentOutcome)).toBe(true);

	const composite = Resource.acquire(Resource.all([child, failing]), scope);
	await new Promise((resolve) => setTimeout(resolve, 0));
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(events).toStrictEqual(["start:child", "end:child", "start:parent"]);

	let outerSettled = false;
	const outer = Deferred.to.Promise(scope.dispose()).then(() => {
		outerSettled = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 0));

	expect(outerSettled).toBe(false);

	releaseParent();
	await outer;

	expect(events).toStrictEqual(["start:child", "end:child", "start:parent", "end:parent"]);

	const outcome = await Deferred.to.Promise(composite);

	expect(Result.is.err(outcome)).toBe(true);
});

test("Scope: dispose runs every finalizer when one throws and schedules one microtask rethrow", async () => {
	const events: string[] = [];
	const boom = new Error("middle release failed");
	const make = (name: string, failWith?: Error) =>
		Resource.make(Task.Result.make.ok(name), (value) => {
			events.push(value);
			if (failWith !== undefined) {
				throw failWith;
			}
			return Task.make(undefined);
		});
	const scope = Resource.Scope.make();
	for (const resource of [make("bottom"), make("middle", boom), make("top")]) {
		await Deferred.to.Promise(Resource.acquire(resource, scope));
	}
	const scheduled: Array<() => void> = [];
	const ignored: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		ignored.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	vi.stubGlobal("queueMicrotask", (task: () => void) => {
		scheduled.push(task);
	});
	try {
		const outcome = await Deferred.to.Promise(scope.dispose());

		expect(outcome).toBeUndefined();
		expect(events).toStrictEqual(["top", "middle", "bottom"]);
		expect(scheduled).toHaveLength(1);
		expect(() => scheduled[0]?.()).toThrow(boom);

		await new Promise((resolve) => setTimeout(resolve, 10));
	} finally {
		vi.unstubAllGlobals();
		process.off("unhandledRejection", onUnhandled);
	}

	expect(ignored).toStrictEqual([]);
});

test("Scope: a disposal with a throwing release leaves the queue moving for a later acquisition", async () => {
	const events: string[] = [];
	const boom = new Error("release failed");
	const scope = Resource.Scope.make();
	const first = Resource.make(Task.Result.make.ok("first"), (value) => {
		events.push(value);
		throw boom;
	});
	await Deferred.to.Promise(Resource.acquire(first, scope));
	const scheduled: Array<() => void> = [];
	const ignored: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		ignored.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	vi.stubGlobal("queueMicrotask", (task: () => void) => {
		scheduled.push(task);
	});
	try {
		await Deferred.to.Promise(scope.dispose());

		expect(scheduled).toHaveLength(1);
		expect(() => scheduled[0]?.()).toThrow(boom);

		const later = Resource.make(Task.Result.make.ok("later"), (value) => {
			events.push(value);
			return Task.make(undefined);
		});
		const outcome = await Deferred.to.Promise(Resource.acquire(later, scope));

		expect(outcome).toStrictEqual({ kind: "Ok", value: "later" });
		expect(events).toStrictEqual(["first", "later"]);

		const secondDispose = await Deferred.to.Promise(scope.dispose());

		expect(secondDispose).toBeUndefined();
		expect(events).toStrictEqual(["first", "later"]);
		expect(scheduled).toHaveLength(1);

		await new Promise((resolve) => setTimeout(resolve, 10));
	} finally {
		vi.unstubAllGlobals();
		process.off("unhandledRejection", onUnhandled);
	}

	expect(ignored).toStrictEqual([]);
});

test("acquire: composite rollback runs every finalizer past a throwing release and rethrows it asynchronously", async () => {
	const events: string[] = [];
	const boom = new Error("middle rollback failed");
	const make = (name: string, failWith?: Error) =>
		Resource.make(Task.Result.make.ok(name), (value) => {
			events.push(value);
			if (failWith !== undefined) {
				throw failWith;
			}
			return Task.make(undefined);
		});
	const scope = Resource.Scope.make();
	const composite = Resource.combine(
		Resource.combine(make("bottom"), make("middle", boom)),
		Resource.make(Task.Result.make.err("acquire failed"), () => Task.make(undefined)),
	);
	const scheduled: Array<() => void> = [];
	const ignored: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		ignored.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	vi.stubGlobal("queueMicrotask", (task: () => void) => {
		scheduled.push(task);
	});
	try {
		const outcome = await Deferred.to.Promise(Resource.acquire(composite, scope));

		expect(outcome).toStrictEqual({ kind: "Err", error: "acquire failed" });
		expect(events).toStrictEqual(["middle", "bottom"]);
		expect(scheduled).toHaveLength(1);
		expect(() => scheduled[0]?.()).toThrow(boom);

		await new Promise((resolve) => setTimeout(resolve, 10));
	} finally {
		vi.unstubAllGlobals();
		process.off("unhandledRejection", onUnhandled);
	}

	expect(ignored).toStrictEqual([]);
});

test("Scope: a throwing late finalizer schedules one microtask rethrow and the chain continues", async () => {
	const events: string[] = [];
	const boom = new Error("late release failed");
	const scope = Resource.Scope.make();
	const lateThrow = Resource.make(Task.Result.make.ok("late-throw"), (value) => {
		events.push(value);
		throw boom;
	});
	const lateAfter = Resource.make(Task.Result.make.ok("late-after"), (value) => {
		events.push(value);
		return Task.make(undefined);
	});
	const first = Resource.make(Task.Result.make.ok("first"), (value) => {
		events.push(value);
		// Both resources register their finalizers after disposal has closed the scope.
		void Deferred.to.Promise(Resource.acquire(lateThrow, scope));
		void Deferred.to.Promise(Resource.acquire(lateAfter, scope));
		return Task.make(undefined);
	});
	await Deferred.to.Promise(Resource.acquire(first, scope));
	const scheduled: Array<() => void> = [];
	const ignored: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		ignored.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	vi.stubGlobal("queueMicrotask", (task: () => void) => {
		scheduled.push(task);
	});
	try {
		await Deferred.to.Promise(scope.dispose());
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(events).toStrictEqual(["first", "late-throw", "late-after"]);
		expect(scheduled).toHaveLength(1);
		expect(() => scheduled[0]?.()).toThrow(boom);
	} finally {
		vi.unstubAllGlobals();
		process.off("unhandledRejection", onUnhandled);
	}

	expect(ignored).toStrictEqual([]);
});
