/**
 * Returns the value unchanged. The identity function.
 *
 * @example
 * ```ts
 * identity(42); // 42
 * pipe(Maybe.make.some(5), Maybe.match({ some: identity, none: () => 0 })); // 5
 * ```
 */
export const identity = <A>(a: A): A => a;

/**
 * Creates a function that always returns the given value, ignoring its argument.
 *
 * @example
 * ```ts
 * const always42 = constant(42);
 * always42(); // 42
 * [1, 2, 3].map(constant("x")); // ["x", "x", "x"]
 * ```
 */
export const constant = <A>(a: A) => (): A => a;

/**
 * Creates a function that executes at most once.
 * The first call caches either its result or the error it throws: later calls return the cached
 * result, or rethrow the same error without calling the callback again.
 * A synchronous reentrant call — the callback invoking this wrapper before it returns — throws an
 * `Error` instead of running the callback again.
 *
 * @example
 * ```ts
 * let count = 0;
 * const initOnce = once(() => { count++; return "initialized"; });
 *
 * initOnce(); // "initialized", count === 1
 * initOnce(); // "initialized", count === 1 (not called again)
 * ```
 */
export const once = <A>(f: () => A): () => A => {
	let state:
		| { readonly kind: "pending"; }
		| { readonly kind: "running"; }
		| { readonly kind: "ok"; readonly value: A; }
		| { readonly kind: "error"; readonly error: unknown; } = { kind: "pending" };
	return () => {
		if (state.kind === "ok") {
			return state.value;
		}
		if (state.kind === "error") {
			throw state.error;
		}
		if (state.kind === "running") {
			throw new Error(
				"once: reentrant call while the wrapped function is still running — await the first call instead of calling the wrapper again",
			);
		}
		state = { kind: "running" };
		try {
			const value = f();
			state = { kind: "ok", value };
			return value;
		} catch (error) {
			state = { kind: "error", error };
			throw error;
		}
	};
};

/**
 * Converts a function taking multiple arguments into a function taking a single tuple argument.
 *
 * @example
 * ```ts
 * const add = (a: number, b: number) => a + b;
 * const addTuple = tuple(add);
 * addTuple([2, 3]); // 5
 * ```
 */
export const tuple = <Args extends readonly unknown[], R>(f: (...args: Args) => R) => (args: readonly [...Args]): R =>
	f(...(args as unknown as Args));

/**
 * Converts a function taking a single tuple argument into a function taking multiple arguments.
 *
 * @example
 * ```ts
 * const addTuple = ([a, b]: readonly [number, number]) => a + b;
 * const add = untuple(addTuple);
 * add(2, 3); // 5
 * ```
 */
export const untuple = <Args extends readonly unknown[], R>(f: (args: Args) => R) => (...args: Args): R => f(args);
