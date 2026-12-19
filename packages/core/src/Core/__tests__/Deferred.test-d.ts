import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Deferred } from "../Deferred.ts";

test("map: infers the transformed value type", () => {
	const deferred = Deferred.from.Promise(Promise.resolve(42));

	expectTypeOf(pipe(deferred, Deferred.map((n: number) => String(n)))).toEqualTypeOf<Deferred<string>>();
});

test("map: composes through pipe with a wider output", () => {
	const deferred = Deferred.from.Promise(Promise.resolve({ id: "u_1", name: "Alice" }));

	expectTypeOf(pipe(deferred, Deferred.map((user: { id: string; name: string; }) => user.id))).toEqualTypeOf<
		Deferred<string>
	>();
});

test("chain: flattens a nested Deferred", () => {
	const deferred = Deferred.from.Promise(Promise.resolve("u_1"));

	expectTypeOf(pipe(deferred, Deferred.chain((id: string) => Deferred.from.Promise(Promise.resolve(id.length)))))
		.toEqualTypeOf<Deferred<number>>();
});

test("tap: preserves the resolved value type", () => {
	const deferred = Deferred.from.Promise(Promise.resolve(10));

	expectTypeOf(pipe(deferred, Deferred.tap((n: number) => void n))).toEqualTypeOf<Deferred<number>>();
});

test("map: rejects a transform whose parameter does not match the resolved value", () => {
	const deferred = Deferred.from.Promise(Promise.resolve("text"));

	// @ts-expect-error — a Deferred<string> cannot be mapped with a number-typed transform
	expectTypeOf(pipe(deferred, Deferred.map((n: number) => n + 1))).toEqualTypeOf<Deferred<number>>();
});

test("chain: rejects a transform that returns a plain value", () => {
	const deferred = Deferred.from.Promise(Promise.resolve(1));

	// @ts-expect-error — chain requires a Deferred-returning transform, use map for plain values
	expectTypeOf(pipe(deferred, Deferred.chain((n: number) => n + 1))).toEqualTypeOf<Deferred<number>>();
});

test("all: infers a tuple from an array literal", () => {
	const primary = Deferred.from.Promise(Promise.resolve("ready"));
	const replica = Deferred.from.Promise(Promise.resolve("unavailable"));

	expectTypeOf(Deferred.all([primary, replica])).toEqualTypeOf<Deferred<[string, string]>>();
});

test("all: infers per-position types from a heterogeneous literal", () => {
	const count = Deferred.from.Promise(Promise.resolve(3));
	const name = Deferred.from.Promise(Promise.resolve("snapshot"));
	const ready = Deferred.from.Promise(Promise.resolve(true));

	expectTypeOf(Deferred.all([count, name, ready])).toEqualTypeOf<Deferred<[number, string, boolean]>>();
});

test("all: keeps an array shape for a dynamic list", () => {
	const readings: Deferred<number>[] = [Deferred.from.Promise(Promise.resolve(1))];

	expectTypeOf(Deferred.all(readings)).toEqualTypeOf<Deferred<number[]>>();
});

test("all: preserves a readonly array shape", () => {
	const readings: readonly Deferred<number>[] = [Deferred.from.Promise(Promise.resolve(1))];

	expectTypeOf(Deferred.all(readings)).toEqualTypeOf<Deferred<readonly number[]>>();
});

test("all: preserves the empty-literal result", () => {
	expectTypeOf(Deferred.all([])).toEqualTypeOf<Deferred<unknown[]>>();
});

test("race: requires a non-empty deferred list", () => {
	// @ts-expect-error — an empty race has no value to settle with
	Deferred.race([]);

	const d = Deferred.from.Promise(Promise.resolve(1));

	expectTypeOf(Deferred.race([d])).toEqualTypeOf<Deferred<number>>();
});
