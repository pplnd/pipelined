import type { NonEmptyArr, WithError, WithErrors, WithKind, WithValue } from "#internal";
import { describe, expectTypeOf, it } from "vitest";

describe("internal barrel type-level tests", () => {
	it("re-exports the shared variant helpers through #internal", () => {
		type Foo = WithKind<"Foo"> & WithValue<number>;
		const foo: Foo = { kind: "Foo", value: 1 };
		const failure: WithError<string> = { error: "failed" };
		const invalid: WithErrors<string> = { errors: ["missing", "duplicate"] };

		expectTypeOf(foo.kind).toEqualTypeOf<"Foo">();
		expectTypeOf(foo.value).toEqualTypeOf<number>();
		expectTypeOf(failure.error).toEqualTypeOf<string>();
		expectTypeOf(invalid.errors).toEqualTypeOf<NonEmptyArr<string>>();
	});
});
