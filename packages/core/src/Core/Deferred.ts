declare const _deferred: unique symbol;

/**
 * A nominally typed, one-shot async value that supports `await` but enforces infallibility.
 *
 * A `Deferred` is created through `Deferred.from.Promise` or returned by the async modules such
 * as `Task.run`, `Op.Manager.run`, `Resource.use`, and `Graph.run`. The type is nominal, so a
 * hand-built object `{ then: ... }` is not a `Deferred`.
 *
 * The single-parameter `.then()` excludes rejection handlers, so chaining and `.catch()` are
 * impossible.
 *
 * This makes `Deferred<A>` the natural return type for `Task<A>`, which is guaranteed to
 * never reject.
 *
 * @example
 * ```ts
 * const value = await Deferred.from.Promise(Promise.resolve(42));
 * // value === 42
 * ```
 */
export type Deferred<A> = { readonly [_deferred]: A; readonly then: (onfulfilled: (value: A) => unknown) => void; };

// The phantom `[_deferred]` symbol makes the type nominal: only values produced by
// `Deferred.from.Promise` satisfy it, and a plain object `{ then: ... }` does not. The
// single-parameter `.then()` excludes rejection handlers by construction.
//
// Native promise resolution unwraps a nested thenable before the consumer sees it, so the
// declared payload is the awaited value. A promise stored inside an ordinary payload — a
// `Result` field, a tuple element — is not assimilated and keeps its declared type.
const fromPromise = <A>(p: PromiseLike<A> | Deferred<A>): Deferred<Awaited<A>> =>
	({ then: ((f) => p.then(f as (value: A) => unknown)) as Deferred<Awaited<A>>["then"] }) as Deferred<Awaited<A>>;

const toPromise = <A>(d: Deferred<A>): globalThis.Promise<A> => new globalThis.Promise<A>((resolve) => d.then(resolve));

export const Deferred = {
	// --- from ---
	from: {
		/**
		 * Wraps a `Promise` or `Deferred` into a `Deferred`, structurally excluding rejection handlers,
		 * `.catch()`, `.finally()`, and chainable `.then()`.
		 *
		 * Native promise resolution unwraps a nested thenable, so `Deferred.from.Promise` reports the
		 * value the consumer actually receives: `Deferred.from.Promise(Promise.resolve(Promise.resolve(1)))`
		 * is a `Deferred<number>`.
		 *
		 * **Precondition**: `p` must never reject. If `p` rejects, the returned `Deferred` will
		 * never resolve — `await`-ing it will hang indefinitely. Use `Task.Result.tryCatch` to
		 * handle operations that may fail before converting to a `Deferred`.
		 *
		 * @example
		 * ```ts
		 * const d = Deferred.from.Promise(Promise.resolve("hello"));
		 * const value = await d; // "hello"
		 * ```
		 */
		Promise: fromPromise,
	},

	// --- to ---
	to: {
		/**
		 * Converts a `Deferred` back into a `Promise`.
		 *
		 * @example
		 * ```ts
		 * const p = Deferred.to.Promise(Deferred.from.Promise(Promise.resolve(42)));
		 * // p is Promise<42>
		 * ```
		 */
		Promise: toPromise,
	},

	/**
	 * Transforms the resolved value of a `Deferred`.
	 *
	 * `Deferred` is the type every asynchronous run settles into: `Task.run`, `Op.Manager.run`,
	 * `Resource.use`, and `Graph.run` all return one. Use `map` to reshape that settled value
	 * without converting back to a `Promise`.
	 *
	 * An async transform is assimilated by native promise resolution, so the result reports the
	 * value the consumer receives: `Deferred.map(async (n) => n + 1)` is a `Deferred<number>`.
	 *
	 * @see {@link Deferred.chain} when the transform itself returns another `Deferred`.
	 * @see {@link Deferred.tap} to observe the settled value without transforming it.
	 *
	 * @example
	 * ```ts
	 * const total = pipe(
	 *   Task.run()(loadCart()),
	 *   Deferred.map((cart) => cart.items.length),
	 * );
	 * console.log(await total); // 3
	 * ```
	 */
	// A throwing transform or side effect rejects the internal promise, which has no rejection
	// handler, so the returned `Deferred` stays pending.
	map: <A, B>(transform: (value: A) => B) => (deferred: Deferred<A>): Deferred<Awaited<B>> =>
		fromPromise(toPromise(deferred).then(transform)),

	/**
	 * Chains a `Deferred`-returning step after the current one resolves.
	 *
	 * The next step starts only after the previous value arrives, and only that value is
	 * passed forward. Use `Deferred.all` to run independent steps concurrently.
	 *
	 * @see {@link Deferred.map} when the transform returns a plain value.
	 * @see {@link Deferred.all} to combine independent `Deferred` values.
	 *
	 * @example
	 * ```ts
	 * const orders = pipe(
	 *   Task.run()(loadUser("u_1")),
	 *   Deferred.chain((user) => Task.run()(loadOrders(user.id))),
	 * );
	 * ```
	 */
	chain:
		<A, T extends Deferred<unknown>>(transform: (value: A) => T) =>
		(deferred: Deferred<A>): Deferred<
			T extends Deferred<infer Inner> ? Inner : never
		> =>
			fromPromise<T extends Deferred<infer Inner> ? Inner : never>(
				toPromise(deferred).then((value) =>
					toPromise(transform(value) as Deferred<T extends Deferred<infer Inner> ? Inner : never>)
				),
			),

	/**
	 * Runs a side effect with the resolved value and passes that value through unchanged.
	 *
	 * The callback must not throw. Use it to log, record metrics, or update a store after an
	 * operation settles without breaking the chain.
	 *
	 * @see {@link Deferred.map} to transform the value instead of observing it.
	 *
	 * @example
	 * ```ts
	 * const outcome = pipe(
	 *   Task.run()(chargeCard(payment)),
	 *   Deferred.tap((receipt) => audit.record(receipt.id)),
	 * );
	 * ```
	 */
	tap: <A>(sideEffect: (value: A) => void) => (deferred: Deferred<A>): Deferred<Awaited<A>> =>
		fromPromise(
			toPromise(deferred).then((value) => {
				sideEffect(value);
				return value;
			}),
		),

	/**
	 * Combines an array or tuple of `Deferred` values into a single `Deferred` of a tuple.
	 * An array literal infers a tuple with per-position types; a dynamic `Deferred<A>[]` infers
	 * `Deferred<A[]>`. Resolves when all input `Deferred`s resolve.
	 *
	 * @example
	 * ```ts
	 * const [a, b] = await Deferred.all([d1, d2]);
	 * ```
	 */
	all: <T extends readonly Deferred<unknown>[] | readonly []>(
		deferreds: T,
	): Deferred<T extends [] ? unknown[] : { [K in keyof T]: T[K] extends Deferred<infer A> ? Awaited<A> : never; }> =>
		fromPromise(globalThis.Promise.all(deferreds.map((d) => toPromise(d)))) as Deferred<
			T extends [] ? unknown[] : { [K in keyof T]: T[K] extends Deferred<infer A> ? Awaited<A> : never; }
		>,

	/**
	 * Races multiple `Deferred` values and resolves with the first one to settle.
	 * Requires at least one input: an empty race has no value to settle with, so narrow a
	 * dynamic list with a non-empty guard before passing it.
	 *
	 * @example
	 * ```ts
	 * const winner = await Deferred.race([d1, d2]);
	 * ```
	 */
	race: <A>(deferreds: readonly [Deferred<A>, ...Deferred<A>[]]): Deferred<Awaited<A>> =>
		fromPromise(globalThis.Promise.race(deferreds.map((d) => toPromise(d)))),
};
