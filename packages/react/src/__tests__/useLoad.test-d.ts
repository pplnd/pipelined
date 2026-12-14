import { RemoteData, Task } from "@pplnd/core";
import { expectTypeOf, test } from "vitest";
import { useLoad } from "../useLoad.ts";

declare const load: Task.Result<string, number>;
declare const options: useLoad.Options;
declare const result: useLoad.Result<string, number>;

test("useLoad: infers the error and value channels from the task", () => {
	expectTypeOf(useLoad(load)).toEqualTypeOf<useLoad.Result<string, number>>();
	expectTypeOf(useLoad(load, options)).toEqualTypeOf<useLoad.Result<string, number>>();
});

test("useLoad: the result exposes the RemoteData union and a reload callback", () => {
	expectTypeOf(result.state).toEqualTypeOf<RemoteData<string, number>>();
	expectTypeOf(result.reload).toEqualTypeOf<() => void>();
});

test("useLoad: deps accept any readonly array", () => {
	expectTypeOf(useLoad(load, { deps: ["user_1"] })).toEqualTypeOf<useLoad.Result<string, number>>();
	expectTypeOf(useLoad(load, { deps: [1, "user_1", true] })).toEqualTypeOf<useLoad.Result<string, number>>();
});

test("useLoad: rejects a non-task load and unknown options keys", () => {
	expectTypeOf(useLoad(load, options)).toEqualTypeOf<useLoad.Result<string, number>>();

	// @ts-expect-error a plain promise is not a re-runnable Task.Result
	useLoad(Promise.resolve(42));
	// @ts-expect-error unknown option keys are rejected
	useLoad(load, { staleTime: 1000 });
	// @ts-expect-error keepPrevious is a boolean flag, not a string
	useLoad(load, { keepPrevious: "yes" });
});
