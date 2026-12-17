/**
 * Executes a function on the piped value if a predicate is met, otherwise returns the value unchanged.
 *
 * @example
 * ```ts
 * pipe(
 *   4,
 *   when(n => n % 2 === 0, n => n * 2)
 * ); // 8
 *
 * pipe(
 *   3,
 *   when(n => n % 2 === 0, n => n * 2)
 * ); // 3
 *
 * // Standalone: annotate callback parameters because there is no input type to infer from
 * const doubleIfEven = when((n: number) => n % 2 === 0, (n: number) => n * 2);
 * doubleIfEven(4); // 8
 * ```
 *
 * Steps with an upstream type supply the input type contextually: the value passed to `pipe` and
 * later steps in `flow`. A standalone `when(...)` call or the first step of `flow(...)` has no
 * input type to infer from, so annotate its callback parameters — the same contract `unless`,
 * `on`, and `converge` document.
 *
 * @see {@link unless} for executing when a predicate is not met
 */
export function when<A, B extends A, C>(
	predicate: (value: A) => value is B,
	onTrue: (value: B) => C,
): (value: A) => Exclude<A, B> | C;
export function when<A, B = A>(
	predicate: (value: A) => boolean,
	onTrue: (value: A) => B,
): <V extends A>(value: V) => V | B;
export function when<A, B = A>(predicate: (value: A) => boolean, onTrue: (value: A) => B) {
	return <V extends A>(value: V): V | B => (predicate(value) ? onTrue(value) : value);
}
