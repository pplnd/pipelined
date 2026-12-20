import type { Deferred } from "../Core/Deferred.ts";

/**
 * Pipes a value through a sequence of operations, supporting asynchronous transitions at any step.
 * Awaits promises at each step before passing the resolved value to the next function. Like
 * `pipe`, at most 10 functions.
 *
 * @example
 * ```ts
 * await pipeAsync(
 *   42,
 *   n => Promise.resolve(`user-${n}`),
 *   name => name.toUpperCase()
 * ); // "USER-42"
 * ```
 *
 * @see {@link flowAsync} for creating reusable async pipelines
 * @see {@link pipe} for synchronous pipelines
 */
export function pipeAsync<A>(a: A | PromiseLike<A> | Deferred<A>): Promise<A>;
export function pipeAsync<A, B>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
): Promise<B>;
export function pipeAsync<A, B, C>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
): Promise<C>;
export function pipeAsync<A, B, C, D>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
): Promise<D>;
export function pipeAsync<A, B, C, D, E>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
): Promise<E>;
export function pipeAsync<A, B, C, D, E, F>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
): Promise<F>;
export function pipeAsync<A, B, C, D, E, F, G>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
): Promise<G>;
export function pipeAsync<A, B, C, D, E, F, G, H>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
): Promise<H>;
export function pipeAsync<A, B, C, D, E, F, G, H, I>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
	hi: (h: H) => I | PromiseLike<I> | Deferred<I>,
): Promise<I>;
export function pipeAsync<A, B, C, D, E, F, G, H, I, J>(
	a: A | PromiseLike<A> | Deferred<A>,
	ab: (a: A) => B | PromiseLike<B> | Deferred<B>,
	bc: (b: B) => C | PromiseLike<C> | Deferred<C>,
	cd: (c: C) => D | PromiseLike<D> | Deferred<D>,
	de: (d: D) => E | PromiseLike<E> | Deferred<E>,
	ef: (e: E) => F | PromiseLike<F> | Deferred<F>,
	fg: (f: F) => G | PromiseLike<G> | Deferred<G>,
	gh: (g: G) => H | PromiseLike<H> | Deferred<H>,
	hi: (h: H) => I | PromiseLike<I> | Deferred<I>,
	ij: (i: I) => J | PromiseLike<J> | Deferred<J>,
): Promise<J>;
export function pipeAsync<A, B, C, D, E, F, G, H, I, J, K>(
	a: A | PromiseLike<A> | Deferred<A>,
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
): Promise<K>;
export async function pipeAsync(
	a: unknown,
	...fns: ReadonlyArray<(x: unknown) => unknown | PromiseLike<unknown> | Deferred<unknown>>
): Promise<unknown> {
	let result = await a;
	for (const fn of fns) {
		result = await fn(result);
	}
	return result;
}
