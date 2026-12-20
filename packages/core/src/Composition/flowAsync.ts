import type { Deferred } from "../Core/Deferred.ts";

/**
 * Composes asynchronous or synchronous functions from left to right, returning a reusable async function.
 * The first function is unary and may receive a value, a promise, or a `Deferred`. Multi-argument entry points require a wrapper.
 *
 * @example
 * ```ts
 * const processId = flowAsync(
 *   (id: number) => Promise.resolve(`user-${id}`),
 *   name => name.toUpperCase()
 * );
 * await processId(42); // "USER-42"
 * ```
 *
 * @see {@link pipeAsync} for immediate async value pipeline execution
 * @see {@link flow} for synchronous function composition
 */
export function flowAsync<A, B>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<B>;
export function flowAsync<A, B, C>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<C>;
export function flowAsync<A, B, C, D>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<D>;
export function flowAsync<A, B, C, D, E>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<E>;
export function flowAsync<A, B, C, D, E, F>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<F>;
export function flowAsync<A, B, C, D, E, F, G>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<G>;
export function flowAsync<A, B, C, D, E, F, G, H>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<H>;
export function flowAsync<A, B, C, D, E, F, G, H, I>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
	hi: (h: H) => I | PromiseLike<I> | Deferred<I>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<I>;
export function flowAsync<A, B, C, D, E, F, G, H, I, J>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
	hi: (h: H) => I | PromiseLike<I> | Deferred<I>,
	ij: (i: I) => J | PromiseLike<J> | Deferred<J>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<J>;
export function flowAsync<A, B, C, D, E, F, G, H, I, J, K>(
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
	hi: (h: H) => I | PromiseLike<I> | Deferred<I>,
	ij: (i: I) => J | PromiseLike<J> | Deferred<J>,
	jk: (j: J) => K | PromiseLike<K> | Deferred<K>,
): (a: A | PromiseLike<A> | Deferred<A>) => Promise<K>;
export function flowAsync(
	...fns: ReadonlyArray<(x: unknown) => unknown | PromiseLike<unknown> | Deferred<unknown>>
): (a: unknown) => Promise<unknown> {
	return async (a: unknown) => {
		let result = await a;
		for (const fn of fns) {
			result = await fn(result);
		}
		return result;
	};
}
