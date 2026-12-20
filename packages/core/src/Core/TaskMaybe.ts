import type { MatchReturn } from "../internal/InternalTypes";
import { Deferred } from "./Deferred.ts";
import { type Maybe, Maybe as CoreMaybe } from "./Maybe.ts";
import { type Result, Result as CoreResult } from "./Result.ts";
import { Task } from "./Task.ts";

const makeSome = <A>(value: A): Task.Maybe<A> => Task.make(CoreMaybe.make.some(value));
const makeNone = <A = never>(): Task.Maybe<A> => Task.make(CoreMaybe.make.none());

const mapTaskMaybe =
	<A, B, S extends Task.Maybe<unknown> = Task.Maybe<unknown>>(
		transform: (
			value:
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never),
		) => B,
	) =>
	(
		task:
			& S
			& Task.Maybe<
				NoInfer<
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer SomePayload>
							? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
							: never)
						: never)
				>
			>,
	): Task.Maybe<B> =>
		Task.map(
			CoreMaybe.map<
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never),
				B
			>(transform),
		)(
			task as unknown as Task.Maybe<
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never)
			>,
		);

const chainTaskMaybe =
	<A, T extends Task.Maybe<unknown>>(transform: (value: A) => T) =>
	(
		task: Task.Maybe<A>,
	): Task.Maybe<
		(T extends infer InferredItem
			? (InferredItem extends Task<infer SomePayload>
				? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
				: never)
			: never)
	> =>
		Task.chain((
			maybe: Maybe<A>,
		) => (CoreMaybe.is.some(maybe)
			? transform(maybe.value) as Task.Maybe<
				(T extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never)
			>
			: Task.make(CoreMaybe.make.none()) as Task.Maybe<
				(T extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never)
			>)
		)(task);

const matchTaskMaybeCases =
	<A, const B>(cases: { none: () => B; some: (value: A) => B; }) =>
	(task: Task.Maybe<A>): Task<Awaited<MatchReturn<[B]>>> => Task.map(CoreMaybe.match<A, B>(cases))(task);

// Handlers that cannot share one return type — an async branch beside a sync one, or a choice
// between a Some-only and a None-only task — infer each handler on its own and widen to the union
// of their resolved returns. The payload comes from the whole input task, so the handler sees
// every branch. The input type leads the parameter list, so an explicit `<A, B>` call fails this
// overload's constraint and resolves on the shared-return overload below.
function matchTaskMaybe<S extends Task.Maybe<unknown>, const B1, const B2>(
	cases: {
		none: () => B1;
		some: (
			value: S extends infer InferredItem
				? (InferredItem extends Task<infer SomePayload>
					? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
					: never)
				: never,
		) => B2;
	},
): (task: S) => Task<Awaited<MatchReturn<[B1, B2]>>>;
// Standalone mappers carry their channel types on annotated handler parameters, so infer each
// channel and each return from the cases object instead of trying to reverse-infer the source.
function matchTaskMaybe<A, const B1, const B2>(
	cases: { none: () => B1; some: (value: A) => B2; },
): (task: Task.Maybe<A>) => Task<Awaited<MatchReturn<[B1, B2]>>>;
function matchTaskMaybe<A, const B>(
	cases: { none: () => B; some: (value: A) => B; },
): (task: Task.Maybe<A>) => Task<Awaited<MatchReturn<[B]>>>;
function matchTaskMaybe(cases: any): any {
	return matchTaskMaybeCases(cases);
}

function matchValueTaskMaybe<S extends Task.Maybe<unknown>, const B1, const B2>(
	task: S,
	cases: {
		none: () => B1;
		some: (
			value: S extends infer InferredItem
				? (InferredItem extends Task<infer SomePayload>
					? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
					: never)
				: never,
		) => B2;
	},
): Task<Awaited<MatchReturn<[B1, B2]>>>;
function matchValueTaskMaybe(task: Task.Maybe<any>, cases: any): any {
	return matchTaskMaybeCases(cases)(task);
}

export const TaskMaybe = {
	/**
	 * Wraps a value in a Some inside a Task.
	 *
	 * @example
	 * ```ts
	 * const task = Task.Maybe.make.some(42);
	 * const res = await task(); // Some(42)
	 * ```
	 */
	make: {
		/**
		 * Creates a Task.Maybe that resolves to Some(value).
		 *
		 * @example
		 * ```ts
		 * const task = Task.Maybe.make.some(42);
		 * const res = await task(); // Some(42)
		 * ```
		 */
		some: makeSome,

		/**
		 * Creates a Task.Maybe that resolves to None.
		 *
		 * @example
		 * ```ts
		 * const task = Task.Maybe.make.none();
		 * const res = await task(); // None
		 * ```
		 */
		none: makeNone,
	},

	// --- from ---
	from: {
		/**
		 * Lifts a Maybe into a Task.Maybe.
		 *
		 * @example
		 * ```ts
		 * Task.Maybe.from.Maybe(Maybe.make.some(42));
		 * ```
		 */
		Maybe: <A = never>(maybe: Maybe<A>): Task.Maybe<A> => Task.make(maybe),

		/**
		 * Creates a Task.Maybe from a nullable value.
		 * Returns Some if the value is not null or undefined, None otherwise.
		 *
		 * @example
		 * ```ts
		 * Task.Maybe.from.nullable(42);   // resolves to Some(42)
		 * Task.Maybe.from.nullable(null); // resolves to None
		 * ```
		 */
		nullable: <A>(value: A | null | undefined): Task.Maybe<NonNullable<A>> => Task.make(CoreMaybe.from.nullable(value)),

		/**
		 * Creates a Task.Maybe from a Result.
		 * Ok becomes Some, Error becomes None (the error value is discarded).
		 *
		 * @example
		 * ```ts
		 * Task.Maybe.from.Result(Result.make.ok(42)); // resolves to Some(42)
		 * Task.Maybe.from.Result(Result.make.err("e")); // resolves to None
		 * ```
		 */
		Result: <E = never, A = never>(result: Result<E, A>): Task.Maybe<A> => Task.make(CoreResult.to.Maybe(result)),

		/**
		 * Lifts a Task into a Task.Maybe by wrapping its result in Some.
		 *
		 * @example
		 * ```ts
		 * Task.Maybe.from.Task(Task.make(42)); // resolves to Some(42)
		 * ```
		 */
		Task: <A>(task: Task<A>): Task.Maybe<A> => Task.map(CoreMaybe.make.some)(task),
	},

	/**
	 * Creates a Task.Maybe from a function returning a value or a Promise.
	 * Returns Some if it resolves, None if the factory throws or the promise rejects.
	 * The factory optionally receives an `AbortSignal` forwarded from the call site.
	 *
	 * The factory's result is assimilated by native promise resolution, so an async factory reports
	 * the value the consumer receives.
	 *
	 * @example
	 * ```ts
	 * const fetchUser = Task.Maybe.tryCatch((signal) =>
	 *   fetch("/user/1", { signal }).then(r => r.json())
	 * );
	 * ```
	 */
	tryCatch: <A>(fn: (signal?: AbortSignal) => A | PromiseLike<A> | Deferred<A>): Task.Maybe<Awaited<A>> => (signal) =>
		Deferred.from.Promise(
			Promise.resolve().then(() => fn(signal)) // Native promise resolution unwraps the factory's thenable before the value lands
				// inside `Some`.
				.then((value) => CoreMaybe.make.some(value as Awaited<A>)).catch(() => CoreMaybe.make.none()),
		),

	/**
	 * Transforms the value inside a Task.Maybe.
	 *
	 * @see {@link Task | Task.Maybe.chain} to sequence operations that themselves return a Task.Maybe.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Maybe.make.some(5),
	 *   Task.Maybe.map(n => n * 2),
	 * ); // Task.Maybe resolving to Some(10)
	 * ```
	 */
	map: mapTaskMaybe,

	/**
	 * Chains Task.Maybe computations. If the first resolves to Some, passes the
	 * value to transform. If the first resolves to None, propagates None.
	 *
	 * @see {@link Task | Task.Maybe.map} to transform the inner value without returning a new Task.Maybe.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   findUser("123"),
	 *   Task.Maybe.chain(user => findOrg(user.orgId))
	 * )();
	 * ```
	 */
	chain: chainTaskMaybe,

	/**
	 * Applies a function wrapped in a Task.Maybe to a value wrapped in a Task.Maybe.
	 * Both Tasks run in parallel.
	 *
	 * @example
	 * ```ts
	 * const add = (a: number) => (b: number) => a + b;
	 * pipe(
	 *   Task.Maybe.make.some(add),
	 *   Task.Maybe.apply(Task.Maybe.make.some(5)),
	 *   Task.Maybe.apply(Task.Maybe.make.some(3)),
	 * ); // Task.Maybe resolving to Some(8)
	 * ```
	 */
	apply:
		<A = never>(taskMaybeValue: Task.Maybe<A>) =>
		<B>(taskMaybeFunction: Task.Maybe<(value: A) => B>): Task.Maybe<B> =>
		(signal) =>
			Deferred.from.Promise(
				Promise.all([Deferred.to.Promise(taskMaybeFunction(signal)), Deferred.to.Promise(taskMaybeValue(signal))]).then((
					[of_, oa],
				) => CoreMaybe.apply(oa)(of_)),
			),

	/**
	 * Pattern matches on a Task.Maybe, returning a Task of the result.
	 * Promise-returning handlers yield their resolved values.
	 *
	 * The curried form infers payload types inside `pipe`; a standalone curried mapper requires
	 * annotated handler parameters. Handlers that return unrelated types widen to the union of
	 * their returns, so a sync branch beside an async one needs no annotation.
	 *
	 * @see {@link Task | Task.Maybe.matchValue} to dispatch on a Task directly and return the union of
	 * handler returns.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   findUser("123"),
	 *   Task.Maybe.match({
	 *     some: user => `Hello, ${user.name}`,
	 *     none: () => "User not found"
	 *   })
	 * )();
	 * ```
	 */
	match: matchTaskMaybe,

	/**
	 * Dispatches on a Task.Maybe value directly, returning a Task of the union of handler returns.
	 * Promise-returning handlers yield their resolved values.
	 *
	 * Dispatches on the value itself, which suits direct elimination outside pipelines
	 * (render bodies, one-off branches); use {@link Task | Task.Maybe.match} inside `pipe`. The returned
	 * value stays lazy.
	 *
	 * @example
	 * ```ts
	 * const label = Task.Maybe.matchValue(findUser("123"), {
	 *   some: user => user.name,
	 *   none: () => "Anonymous",
	 * }); // Task resolving to string
	 * ```
	 */
	matchValue: matchValueTaskMaybe,

	/**
	 * Returns the value or a default if the Task.Maybe resolves to None.
	 * The default can be a different type, widening the result to `Task<Awaited<A | B>>`.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Maybe.make.none(),
	 *   Task.Maybe.getOrElse(() => 0),
	 * ); // Task resolving to 0
	 * ```
	 */
	getOrElse:
		<B>(fallback: () => B) =>
		<S extends Task.Maybe<unknown> = Task.Maybe<unknown>>(
			task: S,
		): Task<
			Awaited<
				(S extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never) | B
			>
		> =>
		(signal) =>
			Deferred.from.Promise(
				Deferred.to.Promise(
					(task as unknown as Task.Maybe<
						(S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never)
					>)(signal),
				).then(CoreMaybe.getOrElse<B>(fallback)),
			),

	/**
	 * Executes a side effect on the value without changing the Task.Maybe.
	 * Useful for logging or debugging.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Maybe.make.some(42),
	 *   Task.Maybe.tap(n => console.log("Value:", n)),
	 * );
	 * ```
	 */
	tap:
		<A, S extends Task.Maybe<unknown> = Task.Maybe<unknown>>(
			sideEffect: (
				value:
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer SomePayload>
							? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
							: never)
						: never),
			) => void,
		) =>
		<A2 extends A = A>(
			task:
				& S
				& Task.Maybe<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: NoInfer<
							& A
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never)
						>)
				>,
		): Task.Maybe<
			(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never))
		> =>
			Task.map(
				CoreMaybe.tap<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never))
				>(
					sideEffect as (
						value: ([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never),
					) => void,
				),
			)(
				task as unknown as Task.Maybe<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never))
				>,
			),

	/**
	 * Filters the value inside a Task.Maybe. Returns None if the predicate fails.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Maybe.make.some(42),
	 *   Task.Maybe.filter(n => n > 50),
	 * ); // Task.Maybe resolving to None
	 * ```
	 */
	filter:
		(<A, S extends Task.Maybe<unknown> = Task.Maybe<unknown>>(
			predicate: (
				value:
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer SomePayload>
							? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
							: never)
						: never),
			) => boolean,
		) =>
		<A2 extends A = A>(
			task:
				& S
				& Task.Maybe<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: NoInfer<
							& A
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never)
						>)
				>,
		): Task.Maybe<
			(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer SomePayload>
						? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
						: never)
					: never))
		> =>
			Task.map(
				CoreMaybe.filter<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never))
				>(
					predicate as (
						value: ([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never),
					) => boolean,
				),
			)(
				task as unknown as Task.Maybe<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never))
				>,
			)) as unknown as {
				<
					A,
					S extends Task.Maybe<unknown> = Task.Maybe<unknown>,
					B extends
						& A
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never) =
							& A
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never),
				>(
					refinement: (
						value:
							& A
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never),
					) => value is B,
				): <A2 extends A = A>(
					task:
						& S
						& Task.Maybe<
							(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
								: NoInfer<
									& A
									& (S extends infer InferredItem
										? (InferredItem extends Task<infer SomePayload>
											? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue
												: never)
											: never)
										: never)
								>)
						>,
				) => Task.Maybe<B>;
				<A, S extends Task.Maybe<unknown> = Task.Maybe<unknown>>(
					predicate: (
						value:
							& A
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never),
					) => boolean,
				): <A2 extends A = A>(
					task:
						& S
						& Task.Maybe<
							(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
								: NoInfer<
									& A
									& (S extends infer InferredItem
										? (InferredItem extends Task<infer SomePayload>
											? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
											: never)
										: never)
								>)
						>,
				) => Task.Maybe<
					(([Task.Maybe<unknown>] extends [S] ? true : false) extends true ? A2
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer SomePayload>
								? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
								: never)
							: never))
				>;
			},

	/**
	 * Executes a `Task.Maybe` with an optional signal, returning `Deferred<Maybe<A>>`.
	 * Use as a terminal step in a `pipe` chain.
	 *
	 * @example
	 * ```ts
	 * const result = await pipe(
	 *   Task.Maybe.make.some(42),
	 *   Task.Maybe.run(),
	 * );
	 * ```
	 */
	run: (signal?: AbortSignal) => <A = never>(task: Task.Maybe<A>): Deferred<Maybe<A>> => task(signal),

	// --- to ---
	to: {
		/**
		 * Converts a Task.Maybe to a Task.Result, using onNone to produce the error value.
		 *
		 * @example
		 * ```ts
		 * pipe(
		 *   findUser("123"),
		 *   Task.Maybe.to.Result(() => "User not found")
		 * );
		 * ```
		 */
		Result: <const E>(onNone: () => E) => <A = never>(task: Task.Maybe<A>): Task.Result<E, A> =>
			Task.map(CoreMaybe.to.Result(onNone))(task),
	},

	/**
	 * Lifts a Task.Maybe value into an accumulator object.
	 *
	 * One call writes exactly one key, so a name chosen at runtime yields a union of the possible
	 * shapes instead of promising every alternative field at once.
	 *
	 * @example
	 * ```ts
	 * pipe(Task.Maybe.make.some(42), Task.Maybe.assignTo("value")); // Task.Maybe({ value: 42 })
	 * ```
	 */
	assignTo:
		<K extends string>(key: K) =>
		<A>(task: Task.Maybe<A>): Task.Maybe<
			(K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>)
				: never)
		> =>
			mapTaskMaybe<
				A,
				(K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>) : never)
			>((
				value,
			) => ({
				[key]: value,
			} as (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>) : never)))(task),

	/**
	 * Evaluates a new Task.Maybe using the current accumulator and attaches the output to a new key.
	 * The key must not already exist on the accumulator — use `map` to update an existing field.
	 * The accumulator is expected to be a plain object (own enumerable properties).
	 *
	 * The key is checked at compile time against the accumulator as a whole: a key chosen at
	 * runtime, a widened `string`, or the string form of a numeric field is rejected when it can
	 * match an existing field, rather than silently dropping a branch.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Maybe.make.some({ a: 1 }),
	 *   Task.Maybe.assign("b", ({ a }) => Task.Maybe.make.some(a + 1))
	 * ); // Task.Maybe({ a: 1, b: 2 })
	 * ```
	 */
	assign:
		<K extends string, A extends object, B>(
			key: K & ([K & `${(A extends unknown ? keyof A : never) & (string | number)}`] extends [never] ? unknown : never),
			transform: (value: A) => Task.Maybe<B>,
		) =>
		(task: Task.Maybe<A>): Task.Maybe<
			& A
			& (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>)
				: never)
		> =>
			chainTaskMaybe<
				A,
				Task.Maybe<A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)>
			>((acc) =>
				mapTaskMaybe<
					B,
					A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
				>((val) => {
					const accumulator = { ...(acc as unknown as Record<string, unknown>), [key]: val } as
						& A
						& (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never);
					return accumulator;
				})(transform(acc))
			)(task) as Task.Maybe<
				A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
			>,

	/**
	 * Recovers from a None state by providing a fallback Task.Maybe.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Maybe.make.none(),
	 *   Task.Maybe.recover(() => Task.Maybe.make.some(42))
	 * ); // Task.Maybe(42)
	 * ```
	 */
	recover: <B = never>(fallback: () => Task.Maybe<B>) => <A = never>(task: Task.Maybe<A>): Task.Maybe<A | B> =>
		Task.chain<Maybe<A>, Task.Maybe<A | B>>((maybe) => (CoreMaybe.is.none(maybe) ? fallback() : Task.make(maybe)))(task),

	/**
	 * Combines a record of Task.Maybes into a single Task.Maybe of a record. Own string and symbol keys are processed in key order; inherited fields are not supported.
	 * Evaluates fields in parallel on a signal linked to the caller's, forwarding it down to each field task.
	 * Settles with the first None in completion order and aborts the remaining fields; an already-aborted caller signal settles `None` before any field task starts, and a caller abort settles `None`. A field whose value is `undefined` is skipped and typed optional in the output record.
	 * An input typed with an index signature — `Record<string, Task.Maybe<...>>` — types every output
	 * field optional, because the dictionary does not promise which keys are present.
	 *
	 * @example
	 * ```ts
	 * Task.Maybe.struct({
	 *   name: Task.Maybe.make.some("Alice"),
	 *   age: Task.Maybe.make.some(30)
	 * }); // Task.Maybe({ name: "Alice", age: 30 })
	 * ```
	 */
	struct: <T extends object = {}>(
		fields: T & { readonly [K in (T extends unknown ? keyof T : never)]?: Task.Maybe<unknown> | undefined; },
	): Task.Maybe<
		(T extends unknown ? {
				[
					StructKey in keyof (
						& {
							[K in keyof T as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K]:
								(T[K] extends infer InferredItem
									? (InferredItem extends Task<infer SomePayload>
										? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
										: never)
									: never);
						}
						& {
							[K in keyof T as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K : never]?:
								(NonNullable<T[K]> extends infer InferredItem
									? (InferredItem extends Task<infer SomePayload>
										? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
										: never)
									: never);
						}
					)
				]: (
					& {
						[
							K in keyof T as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K
						]:
							(T[K] extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never);
					}
					& {
						[
							K in keyof T as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K : never
						]?:
							(NonNullable<T[K]> extends infer InferredItem
								? (InferredItem extends Task<infer SomePayload>
									? (SomePayload extends { readonly kind: "Some"; } & { readonly value: infer SomeValue; } ? SomeValue : never)
									: never)
								: never);
					}
				)[StructKey];
			}
			: never)
	> => {
		type StructReturn = ReturnType<typeof TaskMaybe.struct<T>>;
		type Out = StructReturn extends Task<infer Resolved>
			? Resolved extends infer U
				? U extends { readonly kind: "Some"; readonly value: infer ValuePayload; } ? ValuePayload : never
			: never
			: never;
		return (callerSignal) =>
			Deferred.from.Promise(new Promise<Maybe<Out>>((resolve) => {
				type R = Out;

				if (callerSignal?.aborted) {
					resolve(CoreMaybe.make.none());
					return;
				}

				const keys = Reflect.ownKeys(fields).filter((key) => (fields as Record<PropertyKey, unknown>)[key] !== undefined);
				const len = keys.length;
				if (len === 0) {
					resolve(CoreMaybe.make.some({} as R));
					return;
				}

				const internalController = new AbortController();
				const activeSignal = internalController.signal;

				let isSettled = false;

				// oxlint-disable-next-line prefer-const
				let onCallerAbort: () => void;

				const settle = (result: Maybe<R>): void => {
					isSettled = true;
					if (callerSignal) {
						callerSignal.removeEventListener("abort", onCallerAbort);
					}
					if (CoreMaybe.is.none(result)) {
						internalController.abort();
					}
					resolve(result);
				};

				onCallerAbort = () => {
					settle(CoreMaybe.make.none());
				};

				if (callerSignal) {
					callerSignal.addEventListener("abort", onCallerAbort, { once: true });
				}

				const values = new Array<unknown>(len);
				let completedCount = 0;

				const onFieldSettled = (index: number) => (fieldResult: Maybe<unknown>): void => {
					if (isSettled) {
						return;
					}
					if (CoreMaybe.is.none(fieldResult)) {
						settle(CoreMaybe.make.none());
						return;
					}
					values[index] = fieldResult.value;
					completedCount++;
					if (completedCount === len) {
						const record = {} as R;
						for (let j = 0; j < len; j++) {
							record[keys[j] as keyof R] = values[j] as R[keyof R];
						}
						settle(CoreMaybe.make.some(record));
					}
				};

				for (let i = 0; i < len; i++) {
					const key = keys[i];
					const fieldTask = fields[key as keyof T] as Task.Maybe<unknown>;
					void Deferred.to.Promise(fieldTask(activeSignal)).then(onFieldSettled(i));
				}
			}));
	},
};
