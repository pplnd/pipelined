import { expect, test } from "vitest";
import { constant, identity, once, tuple, untuple } from "../fn.ts";

// --- identity ---

test("identity: returns number unchanged", () => {
	expect(identity(42)).toBe(42);
});

test("identity: returns string unchanged", () => {
	expect(identity("hello")).toBe("hello");
});

test("identity: returns boolean unchanged", () => {
	expect(identity(true)).toBe(true);
	expect(identity(false)).toBe(false);
});

test("identity: returns null unchanged", () => {
	expect(identity(null)).toBeNull();
});

test("identity: returns undefined unchanged", () => {
	expect(identity(undefined)).toBeUndefined();
});

test("identity: returns object by same reference", () => {
	const obj = { name: "Alice" };

	expect(identity(obj)).toBe(obj);
});

test("identity: returns array by same reference", () => {
	const arr = [1, 2, 3];

	expect(identity(arr)).toBe(arr);
});

// --- constant ---

test("constant: always returns the same value", () => {
	const always42 = constant(42);

	expect(always42()).toBe(42);
	expect(always42()).toBe(42);
});

test("constant: always returns the same string", () => {
	const alwaysHello = constant("hello");

	expect(alwaysHello()).toBe("hello");
});

test("constant: returns same object reference", () => {
	const obj = { name: "Alice" };
	const alwaysObj = constant(obj);

	expect(alwaysObj()).toBe(obj);
});

test("constant: fills arrays when used with map", () => {
	const result = [1, 2, 3].map(constant("x"));

	expect(result).toStrictEqual(["x", "x", "x"]);
});

// --- once ---

test("once: executes function on first call", () => {
	let count = 0;
	const init = once(() => {
		count++;
		return "initialized";
	});

	expect(init()).toBe("initialized");
	expect(count).toBe(1);
});

test("once: returns cached result on subsequent calls", () => {
	let count = 0;
	const init = once(() => {
		count++;
		return "initialized";
	});

	init();
	init();
	init();

	expect(count).toBe(1);
});

test("once: returns same value on every call", () => {
	const init = once(() => Math.random());

	const first = init();
	const second = init();
	const third = init();

	expect(first).toBe(second);
	expect(second).toBe(third);
});

test("once: preserves side-effect result reference across calls", () => {
	const effects: string[] = [];
	const setup = once(() => {
		effects.push("setup");
		return { ready: true };
	});

	const r1 = setup();
	const r2 = setup();

	expect(effects).toStrictEqual(["setup"]);
	expect(r1).toBe(r2); // same reference
	expect(r1).toStrictEqual({ ready: true });
});

test("once: caches falsy results correctly", () => {
	let callCount = 0;

	const returnZero = once(() => {
		callCount++;
		return 0;
	});

	expect(returnZero()).toBe(0);
	expect(returnZero()).toBe(0);
	expect(callCount).toBe(1);

	let callCount2 = 0;
	const returnFalse = once(() => {
		callCount2++;
		return false;
	});

	expect(returnFalse()).toBe(false);
	expect(returnFalse()).toBe(false);
	expect(callCount2).toBe(1);

	let callCount3 = 0;
	const returnNull = once(() => {
		callCount3++;
		return null;
	});

	expect(returnNull()).toBeNull();
	expect(returnNull()).toBeNull();
	expect(callCount3).toBe(1);
});

test("once: caches a thrown error and does not execute the callback again", () => {
	let calls = 0;
	const error = new Error("boom");
	const init = once(() => {
		calls++;
		throw error;
	});

	expect(() => init()).toThrow(error);
	expect(() => init()).toThrow(error);
	expect(calls).toBe(1);
});

test("once: a synchronous reentrant call throws instead of re-running the callback", () => {
	let calls = 0;
	const init: () => number = once(() => {
		calls++;
		return init();
	});

	expect(() => init()).toThrow(/reentrant/iu);
	expect(calls).toBe(1);
	// The reentrancy error propagates out of the callback and is cached like any other failure.
	expect(() => init()).toThrow(/reentrant/iu);
	expect(calls).toBe(1);
});

test("once: a reentrant call throws even when the callback catches it", () => {
	let calls = 0;
	let caught: unknown;
	const init: () => string = once(() => {
		calls++;
		try {
			init();
		} catch (error) {
			caught = error;
		}
		return "outer";
	});

	expect(init()).toBe("outer");
	expect(calls).toBe(1);
	expect(String(caught)).toMatch(/reentrant/iu);
});

test("once: an async callback reentering after returning its promise shares the cached promise", async () => {
	let calls = 0;
	let reentered: Promise<number> | undefined;
	const init: () => Promise<number> = once(async () => {
		calls++;
		await Promise.resolve();
		reentered = init();
		return 7;
	});

	const first = init();
	const second = init();

	expect(second).toBe(first);
	await expect(first).resolves.toBe(7);
	expect(reentered).toBe(first);
	expect(calls).toBe(1);
});

// --- tuple & untuple ---

test("tuple: converts multi-argument function into tuple function", () => {
	const add = (a: number, b: number) => a + b;
	const addTuple = tuple(add);

	expect(addTuple([2, 3])).toBe(5);
});

test("untuple: converts tuple function into multi-argument function", () => {
	const addTuple = ([a, b]: readonly [number, number]) => a + b;
	const add = untuple(addTuple);

	expect(add(2, 3)).toBe(5);
});
