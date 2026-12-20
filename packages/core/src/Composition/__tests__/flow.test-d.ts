import { describe, expectTypeOf, it, test } from "vitest";
import { Deferred } from "../../Core/Deferred.ts";
import { flow } from "../flow.ts";
import { flowAsync } from "../flowAsync.ts";
import { unless } from "../unless.ts";
import { when } from "../when.ts";

describe("flow and flowAsync type-level tests", () => {
	it("inspects synchronous flow overloads from 1 to 10 functions", () => {
		const inc = (n: number) => n + 1;
		const toStr = (n: number) => n.toString();
		const len = (s: string) => s.length;

		expectTypeOf(flow(inc)).toEqualTypeOf<(n: number) => number>();
		expectTypeOf(flow(inc, toStr)).toEqualTypeOf<(n: number) => string>();
		expectTypeOf(flow(inc, toStr, len)).toEqualTypeOf<(n: number) => number>();
		expectTypeOf(flow(inc, toStr, len, inc)).toEqualTypeOf<(n: number) => number>();
		expectTypeOf(flow(inc, toStr, len, inc, toStr)).toEqualTypeOf<(n: number) => string>();
		expectTypeOf(flow(inc, toStr, len, inc, toStr, len)).toEqualTypeOf<(n: number) => number>();
		expectTypeOf(flow(inc, toStr, len, inc, toStr, len, inc)).toEqualTypeOf<(n: number) => number>();
		expectTypeOf(flow(inc, toStr, len, inc, toStr, len, inc, toStr)).toEqualTypeOf<(n: number) => string>();
		expectTypeOf(flow(inc, toStr, len, inc, toStr, len, inc, toStr, len)).toEqualTypeOf<(n: number) => number>();
		expectTypeOf(flow(inc, toStr, len, inc, toStr, len, inc, toStr, len, inc)).toEqualTypeOf<(n: number) => number>();

		// Multi-argument first function
		const multi = flow((a: number, b: string) => a + b.length, inc);

		expectTypeOf(multi).toEqualTypeOf<(a: number, b: string) => number>();
	});

	it("inspects asynchronous flowAsync overloads with Promise, Deferred, and sync values", () => {
		const asyncInc = (n: number) => Promise.resolve(n + 1);
		const deferredStr = (n: number) => Deferred.from.Promise(Promise.resolve(n.toString()));
		const syncLen = (s: string) => s.length;

		expectTypeOf(flowAsync(asyncInc)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<string>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr, syncLen)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr, syncLen, asyncInc)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr, syncLen, asyncInc, deferredStr)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<string>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen, asyncInc)).toEqualTypeOf<
			(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>
		>();
		expectTypeOf(flowAsync(asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen, asyncInc, deferredStr))
			.toEqualTypeOf<(a: number | PromiseLike<number> | Deferred<number>) => Promise<string>>();
		expectTypeOf(
			flowAsync(asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen),
		).toEqualTypeOf<(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>>();
		expectTypeOf(
			flowAsync(asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen, asyncInc, deferredStr, syncLen, asyncInc),
		).toEqualTypeOf<(a: number | PromiseLike<number> | Deferred<number>) => Promise<number>>();
	});

	it("rejects invalid input and mismatched function types in pipeline", () => {
		// @ts-expect-error mismatched intermediate pipeline step
		expectTypeOf(flow((n: number) => n.toString(), (n: number) => n + 1)).toBeFunction();
	});

	it("narrows when and unless through refinement predicates", () => {
		const isString = (value: string | number | boolean): value is string => typeof value === "string";

		expectTypeOf(when(isString, (value) => value.length)).toEqualTypeOf<
			(value: string | number | boolean) => number | boolean
		>();
		expectTypeOf(unless(isString, (value) => (typeof value === "number" ? value.toFixed() : "bool"))).toEqualTypeOf<
			(value: string | number | boolean) => string
		>();
	});
});

test("flow: a first-step when has no upstream type to infer callback parameters", () => {
	const annotated = flow(when((n: number) => n % 2 === 0, (n: number) => n * 2));

	expectTypeOf(annotated(4)).toEqualTypeOf<number>();
	expectTypeOf(annotated).toMatchTypeOf<(value: number) => number>();

	// @ts-expect-error — the first step of flow has no upstream type, so when's callback parameters need annotations
	flow(when((n) => n % 2 === 0, (n) => n * 2));
});
