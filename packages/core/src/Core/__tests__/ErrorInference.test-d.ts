import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Duration } from "../../Types/Duration.ts";
import type { Aborted } from "../Aborted.ts";
import { Batcher } from "../Batcher.ts";
import { Cache } from "../Cache.ts";
import { CircuitBreaker } from "../CircuitBreaker.ts";
import type { Deferred } from "../Deferred.ts";
import { Maybe } from "../Maybe.ts";
import { Op } from "../Op.ts";
import { Pool } from "../Pool.ts";
import { RateLimiter } from "../RateLimiter.ts";
import { RemoteData } from "../RemoteData.ts";
import { Resource } from "../Resource.ts";
import { Result } from "../Result.ts";
import { Supervisor } from "../Supervisor.ts";
import { Task } from "../Task.ts";
import { Validation } from "../Validation.ts";

// An absent channel leaves a union member uninhabited, which `toEqualTypeOf` cannot compare.
// Extracting the channel keeps the assertion exact.
type ErrChannelOf<T> = T extends Task.Result<infer E, unknown> ? E : never;
type ValueChannelOf<T> = T extends Task.Result<unknown, infer A> ? A : never;
type MaybeChannelOf<T> = T extends Task.Maybe<infer A> ? A : never;
type ValidationErrOf<T> = T extends Task.Validation<infer E, unknown> ? E : never;
type DeferredPayload<T> = T extends Deferred<infer A> ? A : never;

// untyped legacy thunk: the input contract for the tryCatch any-inference regression tests
declare const untypedLegacy: () => any;

test("error constructors retain literals and allow explicitly widened values", () => {
	const error = { code: "INVALID", details: ["missing"] };
	const widenedCode = String("INVALID");
	const literal = Result.make.err({ code: "INVALID", details: ["missing"] });

	expectTypeOf(literal).toEqualTypeOf<
		Result.Err<{ readonly code: "INVALID"; readonly details: readonly ["missing"]; }>
	>();
	expectTypeOf(Result.make.err(error)).toEqualTypeOf<Result.Err<{ code: string; details: string[]; }>>();
	expectTypeOf(Result.make.err(widenedCode)).toEqualTypeOf<Result.Err<string>>();
	expectTypeOf(Result.make.err<{ code: string; }>({ code: "INVALID" })).toEqualTypeOf<Result.Err<{ code: string; }>>();
	expectTypeOf(Validation.make.failed("INVALID")).toEqualTypeOf<Validation.Failed<"INVALID">>();
	expectTypeOf(RemoteData.make.failure("INVALID")).toEqualTypeOf<RemoteData.Failure<"INVALID">>();
	expectTypeOf(Task.Result.make.err("INVALID")).toEqualTypeOf<Task.Result<"INVALID", never>>();
	expectTypeOf(Task.Validation.make.failed("INVALID")).toEqualTypeOf<Task.Validation<"INVALID", never>>();
});

test("Maybe converters preserve errors and allow wider callback return types", () => {
	const maybe = constTruthyBool() ? Maybe.make.some(Number("42")) : Maybe.make.none();

	expectTypeOf(pipe(maybe, Maybe.to.Result(() => "MISSING"))).toEqualTypeOf<Result<"MISSING", number>>();
	expectTypeOf(pipe(maybe, Maybe.to.Validation(() => "MISSING"))).toEqualTypeOf<Validation<"MISSING", number>>();
	expectTypeOf(pipe(maybe, Maybe.to.Result((): { code: string; } => ({ code: "MISSING" })))).toEqualTypeOf<
		Result<{ code: string; }, number>
	>();
	expectTypeOf(pipe(maybe, Maybe.to.Validation(() => ({ code: "MISSING" })))).toEqualTypeOf<
		Validation<{ readonly code: "MISSING"; }, number>
	>();
});

test("Result boundaries preserve errors and predicate refinements", () => {
	const isString = (value: unknown): value is string => typeof value === "string";
	const maybe = constTruthyBool() ? Maybe.make.some(Number("42")) : Maybe.make.none();

	expectTypeOf(Result.from.nullable(() => "MISSING")(null)).toEqualTypeOf<Result<"MISSING", never>>();
	expectTypeOf(Result.from.Maybe(() => "MISSING")(maybe)).toEqualTypeOf<Result<"MISSING", number>>();
	expectTypeOf(Result.from.Predicate(isString, () => "INVALID")(Number("42"))).toEqualTypeOf<
		Result<"INVALID", string>
	>();
	expectTypeOf(Result.from.Predicate((n: number) => n > 0, () => "INVALID")(42)).toEqualTypeOf<
		Result<"INVALID", number>
	>();
	expectTypeOf(Result.tryCatch(() => Number("42"), { onError: () => ({ code: "BAD" }) })).toEqualTypeOf<
		Result<{ readonly code: "BAD"; }, number>
	>();

	const input = constTruthyBool() ? Result.make.ok(Number("42")) : Result.make.err("ORIGINAL");

	expectTypeOf(pipe(input, Result.ensure((n) => n > 0, () => "INVALID"))).toEqualTypeOf<
		Result<"ORIGINAL" | "INVALID", number>
	>();

	const uncertain = constTruthyBool() ? Result.make.ok<unknown>("value") : Result.make.err("ORIGINAL");

	expectTypeOf(pipe(uncertain, Result.ensure(isString, () => "INVALID"))).toEqualTypeOf<
		Result<"ORIGINAL" | "INVALID", string>
	>();
});

test("Validation boundaries retain errors and predicate refinements", () => {
	const isString = (value: unknown): value is string => typeof value === "string";
	const maybe = constTruthyBool() ? Maybe.make.some(Number("42")) : Maybe.make.none();

	expectTypeOf(Validation.from.nullable(() => "MISSING")(null)).toEqualTypeOf<Validation<"MISSING", never>>();
	expectTypeOf(Validation.from.Maybe(() => "MISSING")(maybe)).toEqualTypeOf<Validation<"MISSING", number>>();
	expectTypeOf(Validation.from.Predicate(isString, () => "INVALID")(42)).toEqualTypeOf<Validation<"INVALID", string>>();
	expectTypeOf(Validation.from.Predicate((n: number) => n > 0, () => "INVALID")(42)).toEqualTypeOf<
		Validation<"INVALID", number>
	>();
	expectTypeOf(Validation.tryCatch(() => Number("42"), { onError: () => ({ code: "BAD" }) })).toEqualTypeOf<
		Validation<{ readonly code: "BAD"; }, number>
	>();
});

test("RemoteData preserves errors through conversion and both filter overloads", () => {
	const isString = (value: unknown): value is string => typeof value === "string";
	const maybe = constTruthyBool() ? Maybe.make.some(Number("42")) : Maybe.make.none();

	expectTypeOf(RemoteData.from.Maybe(() => "MISSING")(maybe)).toEqualTypeOf<RemoteData<"MISSING", number>>();

	const input = constTruthyBool() ? RemoteData.make.success<unknown>("value") : RemoteData.make.failure("OFFLINE");

	expectTypeOf(pipe(input, RemoteData.filter(isString, () => "INVALID"))).toEqualTypeOf<
		RemoteData<"OFFLINE" | "INVALID", string>
	>();
	expectTypeOf(pipe(input, RemoteData.filter((value) => Boolean(value), () => "EMPTY"))).toEqualTypeOf<
		RemoteData<"OFFLINE" | "EMPTY", unknown>
	>();
});

test("Task error boundaries preserve literals through public specializations", () => {
	const maybe = constTruthyBool() ? Maybe.make.some(Number("42")) : Maybe.make.none();

	expectTypeOf(Task.Result.from.nullable(() => "MISSING")(Number("42"))).toEqualTypeOf<Task.Result<"MISSING", number>>();
	expectTypeOf(Task.Result.from.Maybe(() => "MISSING")(maybe)).toEqualTypeOf<Task.Result<"MISSING", number>>();
	expectTypeOf(Task.Result.tryCatch(() => Promise.resolve(42), { onError: () => ({ code: "BAD" }) })).toEqualTypeOf<
		Task.Result<{ readonly code: "BAD"; }, number>
	>();

	const input = constTruthyBool() ? Task.Result.make.ok(Number("42")) : Task.Result.make.err("OFFLINE");

	expectTypeOf(pipe(input, Task.Result.ensure((n: number) => n > 0, () => "INVALID"))).toEqualTypeOf<
		Task.Result<"OFFLINE" | "INVALID", number>
	>();

	const isString = (value: unknown): value is string => typeof value === "string";
	const uncertain = constTruthyBool() ? Task.Result.make.ok<unknown>("value") : Task.Result.make.err("OFFLINE");

	expectTypeOf(pipe(uncertain, Task.Result.ensure(isString, () => "INVALID"))).toEqualTypeOf<
		Task.Result<"OFFLINE" | "INVALID", string>
	>();
	expectTypeOf(Task.Validation.from.nullable(() => "MISSING")(null)).toEqualTypeOf<Task.Validation<"MISSING", never>>();
	expectTypeOf(Task.Validation.from.Maybe(() => "MISSING")(maybe)).toEqualTypeOf<Task.Validation<"MISSING", number>>();
	expectTypeOf(Task.Validation.tryCatch(() => Promise.resolve(42), { onError: () => ({ code: "BAD" }) })).toEqualTypeOf<
		Task.Validation<{ readonly code: "BAD"; }, number>
	>();
});

test("tryCatch: an any-returning thunk keeps the success channel as any, not unknown", () => {
	expectTypeOf(Task.Result.tryCatch(untypedLegacy, { onError: () => ({ code: "BAD" }) })).toEqualTypeOf<
		Task.Result<{ readonly code: "BAD"; }, any>
	>();
	expectTypeOf(Task.Validation.tryCatch(untypedLegacy, { onError: () => ({ code: "BAD" }) })).toEqualTypeOf<
		Task.Validation<{ readonly code: "BAD"; }, any>
	>();
});

test("constructors keep an absent channel as never and preserve literal errors", () => {
	// Value constructors widen — an arbitrary payload is not an exhaustive union.
	expectTypeOf(Task.Result.make.ok(1)).toEqualTypeOf<Task.Result<never, number>>();
	expectTypeOf(Task.Maybe.make.some(1)).toEqualTypeOf<Task.Maybe<number>>();
	expectTypeOf(Task.Validation.make.passed(1)).toEqualTypeOf<Task.Validation<never, number>>();
	expectTypeOf(Result.make.ok(1)).toEqualTypeOf<Result.Ok<number>>();
	expectTypeOf(Maybe.make.some(1)).toEqualTypeOf<Maybe.Some<number>>();
	expectTypeOf(Validation.make.passed(1)).toEqualTypeOf<Validation.Passed<number>>();
	expectTypeOf(RemoteData.make.success(1)).toEqualTypeOf<RemoteData.Success<number>>();

	// Error constructors preserve literals — an error union drives exhaustive recovery.
	expectTypeOf(Task.Result.make.err("E")).toEqualTypeOf<Task.Result<"E", never>>();
	expectTypeOf(Task.Validation.make.failed("E")).toEqualTypeOf<Task.Validation<"E", never>>();
	expectTypeOf(Result.make.err("E")).toEqualTypeOf<Result.Err<"E">>();

	// An absent branch contributes no possible values.
	expectTypeOf(Task.Maybe.make.none()).toEqualTypeOf<Task.Maybe<never>>();
});

test("lifts and run boundaries keep an absent channel as never", () => {
	const liftedOk = Task.Result.from.Result(Result.make.ok(1));
	const liftedErr = Task.Result.from.Result(Result.make.err("E"));
	const fromTask = Task.Result.from.Task(Task.make(1));
	const maybeNone = Task.Maybe.from.Maybe(Maybe.make.none());
	const maybeTask = Task.Maybe.from.Task(Task.make(1));
	const validationPassed = Task.Validation.from.Validation(Validation.make.passed(1));

	expectTypeOf<ErrChannelOf<typeof liftedOk>>().toBeNever();
	expectTypeOf<ValueChannelOf<typeof liftedOk>>().toEqualTypeOf<number>();
	expectTypeOf<ErrChannelOf<typeof liftedErr>>().toEqualTypeOf<"E">();
	expectTypeOf<ValueChannelOf<typeof liftedErr>>().toBeNever();
	expectTypeOf<ErrChannelOf<typeof fromTask>>().toBeNever();
	expectTypeOf<MaybeChannelOf<typeof maybeNone>>().toBeNever();
	expectTypeOf<MaybeChannelOf<typeof maybeTask>>().toEqualTypeOf<number>();
	expectTypeOf<ValidationErrOf<typeof validationPassed>>().toBeNever();

	const ranOk = Task.Result.run()(Task.make(Result.make.ok(1)));
	const ranNone = Task.Maybe.run()(Task.make(Maybe.make.none()));
	const ranPassed = Task.Validation.run()(Task.make(Validation.make.passed(1)));

	expectTypeOf<ErrChannelOf<DeferredPayload<typeof ranOk>>>().toBeNever();
	expectTypeOf<MaybeChannelOf<DeferredPayload<typeof ranNone>>>().toBeNever();
	expectTypeOf<ValidationErrOf<DeferredPayload<typeof ranPassed>>>().toBeNever();
});

test("a genuinely unknown error channel stays unknown", () => {
	const unknownResult: Result<unknown, number> = constTruthyBool()
		? Result.make.ok<number>(1)
		: Result.make.err<unknown>("E");

	expectTypeOf(Task.Result.from.Result(unknownResult)).toEqualTypeOf<Task.Result<unknown, number>>();
});

test("adapters do not erase a modeled error through unknown", () => {
	const infallible = () => Task.make(Result.make.ok(1));
	const limiter = RateLimiter.make({ limit: 1, window: Duration.minutes(1) });
	const breaker = CircuitBreaker.make({ failureThreshold: 1, resetTimeout: Duration.minutes(1) });
	const cache = Cache.make({ load: () => Task.make(Result.make.ok(1))(), ttl: Duration.minutes(1) });
	const batcher = Batcher.make(() => Task.make(Result.make.ok(new Map<string, number>())));
	const pool = Pool.make({ acquire: Task.make(Result.make.ok(1)), destroy: () => Task.make(undefined), maxSize: 1 });
	const supervisor = Supervisor.make(Task.make(Result.make.ok(undefined)), {
		restart: { attempts: 1, getDelay: () => Duration.milliseconds(0) },
	});

	expectTypeOf(Op.make(infallible)).toEqualTypeOf<Op<[], never, number>>();
	expectTypeOf(Resource.make(Task.make(Result.make.ok(1)), () => Task.make(undefined))).toEqualTypeOf<
		Resource<never, number>
	>();
	expectTypeOf(limiter.run(Task.make(Result.make.ok(1)))).toEqualTypeOf<
		Deferred<Result<RateLimiter.LimitError, number>>
	>();
	expectTypeOf(breaker.run(Task.make(Result.make.ok(1)))).toEqualTypeOf<
		Deferred<Result<CircuitBreaker.OpenError<unknown> | Aborted, number>>
	>();
	expectTypeOf(cache.load("k")).toEqualTypeOf<Deferred<Result<never, number>>>();
	expectTypeOf(batcher.load("k")).toEqualTypeOf<Deferred<Batcher.Outcome<never, number, string>>>();
	expectTypeOf(pool.acquire()).toEqualTypeOf<
		Deferred<Result<Pool.Timeout | Pool.Closed | Aborted, Pool.Lease<number>>>
	>();
	expectTypeOf(supervisor).toEqualTypeOf<Supervisor<never>>();
});

test("curried combinators keep both channels through a pipeline", () => {
	expectTypeOf(pipe(Task.Result.make.ok(1), Task.Result.map((n) => n + 1))).toEqualTypeOf<Task.Result<never, number>>();
	expectTypeOf(pipe(Task.Result.make.ok(1), Task.Result.map((n) => n + 1), Task.Result.mapError(() => "E" as const)))
		.toEqualTypeOf<Task.Result<"E", number>>();
	expectTypeOf(pipe(Task.Maybe.make.some(1), Task.Maybe.map((n) => n + 1))).toEqualTypeOf<Task.Maybe<number>>();
	expectTypeOf(pipe(Task.Validation.make.passed(1), Task.Validation.map((n) => n + 1))).toEqualTypeOf<
		Task.Validation<never, number>
	>();
});
