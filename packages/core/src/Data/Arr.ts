// =============================================================================
// Imports
// =============================================================================
import { Equality } from "../Core/Equality.ts";
import { Maybe as CoreMaybe } from "../Core/Maybe.ts";
import { Ordering } from "../Core/Ordering.ts";
import type { Predicate } from "../Core/Predicate.ts";
import { Result as CoreResult } from "../Core/Result.ts";
import { Task as CoreTask } from "../Core/Task.ts";
import { Validation as CoreValidation } from "../Core/Validation.ts";
import { isNonEmptyArr } from "../internal/InternalTypes";
import { toBoundedCount, toPositiveInteger } from "../internal/Numbers.ts";
import type { Rec } from "./Rec.ts";
const hasEndpoints = <A>(items: readonly A[]): items is readonly [A, ...A[]] =>
	isNonEmptyArr(items) && Object.hasOwn(items, 0) && Object.hasOwn(items, items.length - 1);

// =============================================================================
// Private Helpers & Traverse/Sequence Implementations
// =============================================================================
// The callback's return type is inferred as a whole, so a callback that chooses between two
// unrelated payloads keeps both instead of binding to the first branch.
const traverseMaybe =
	<A = unknown, T extends CoreMaybe<unknown> = CoreMaybe<unknown>>(transform: (item: A) => T) =>
	(items: readonly A[]): CoreMaybe<
		readonly (T extends CoreMaybe.Some<infer Value> ? Value : never)[]
	> => {
		const n = items.length;
		const result = new Array<(T extends CoreMaybe.Some<infer Value> ? Value : never)>(n);
		for (let i = 0; i < n; i++) {
			const mapped = transform(items[i]);
			if (mapped.kind === "None") { return CoreMaybe.make.none(); }
			result[i] = (mapped as CoreMaybe.Some<(T extends CoreMaybe.Some<infer Value> ? Value : never)>).value;
		}
		return CoreMaybe.make.some(result);
	};

function sequenceMaybe<T extends CoreMaybe<unknown>>(
	items: readonly T[],
): CoreMaybe<readonly (T extends CoreMaybe.Some<infer Value> ? Value : never)[]>;
function sequenceMaybe<A>(items: readonly CoreMaybe<A>[]): CoreMaybe<readonly A[]>;
function sequenceMaybe(items: readonly CoreMaybe<unknown>[]) {
	return traverseMaybe((item: CoreMaybe<unknown>) => item)(items);
}

// The callback's return type is inferred as a whole, so a callback that chooses between two
// unrelated payloads or two unrelated errors keeps both instead of binding to the first branch.
const traverseResult =
	<A = unknown, T extends CoreResult<unknown, unknown> = CoreResult<unknown, unknown>>(transform: (item: A) => T) =>
	(items: readonly A[]): CoreResult<
		(T extends CoreResult.Err<infer Error> ? Error : never),
		readonly (T extends CoreResult.Ok<infer Value> ? Value : never)[]
	> => {
		const n = items.length;
		const result = new Array<(T extends CoreResult.Ok<infer Value> ? Value : never)>(n);
		for (let i = 0; i < n; i++) {
			const mapped = transform(items[i]);
			if (mapped.kind === "Err") {
				return mapped as CoreResult.Err<(T extends CoreResult.Err<infer Error> ? Error : never)>;
			}
			result[i] = (mapped as CoreResult.Ok<(T extends CoreResult.Ok<infer Value> ? Value : never)>).value;
		}
		return CoreResult.make.ok(result);
	};

function sequenceResult<T extends CoreResult<unknown, unknown>>(
	items: readonly T[],
): CoreResult<
	(T extends CoreResult.Err<infer Error> ? Error : never),
	readonly (T extends CoreResult.Ok<infer Value> ? Value : never)[]
>;
function sequenceResult<E, A>(items: readonly CoreResult<E, A>[]): CoreResult<E, readonly A[]>;
function sequenceResult(items: readonly CoreResult<unknown, unknown>[]) {
	return traverseResult((item: CoreResult<unknown, unknown>) => item)(items);
}

// The callback's return type is inferred as a whole, so a callback that chooses between two
// unrelated payloads or two unrelated errors keeps both instead of binding to the first branch.
const traverseValidation =
	<A = unknown, T extends CoreValidation<unknown, unknown> = CoreValidation<unknown, unknown>>(
		transform: (item: A) => T,
	) =>
	(items: readonly A[]): CoreValidation<
		(T extends CoreValidation.Failed<infer Error> ? Error : never),
		readonly (T extends CoreValidation.Passed<infer Value> ? Value : never)[]
	> => {
		const n = items.length;
		const result = new Array<(T extends CoreValidation.Passed<infer Value> ? Value : never)>(n);
		const errors: (T extends CoreValidation.Failed<infer Error> ? Error : never)[] = [];
		for (let i = 0; i < n; i++) {
			const mapped = transform(items[i]);
			if (CoreValidation.is.failed(mapped)) {
				for (let j = 0; j < mapped.errors.length; j++) {
					errors.push(mapped.errors[j] as (T extends CoreValidation.Failed<infer Error> ? Error : never));
				}
			} else if (errors.length === 0) {
				result[i] = (mapped as CoreValidation.Passed<(T extends CoreValidation.Passed<infer Value> ? Value : never)>).value;
			}
		}
		return isNonEmptyArr(errors) ? CoreValidation.make.failedAll(errors) : CoreValidation.make.passed(result);
	};

function sequenceValidation<T extends CoreValidation<unknown, unknown>>(
	items: readonly T[],
): CoreValidation<
	(T extends CoreValidation.Failed<infer Error> ? Error : never),
	readonly (T extends CoreValidation.Passed<infer Value> ? Value : never)[]
>;
function sequenceValidation<E, A>(items: readonly CoreValidation<E, A>[]): CoreValidation<E, readonly A[]>;
function sequenceValidation(items: readonly CoreValidation<unknown, unknown>[]) {
	return traverseValidation((item: CoreValidation<unknown, unknown>) => item)(items);
}

// The callback's return type is inferred as a whole, so a callback that chooses between two
// unrelated payloads keeps both instead of binding to the first branch.
const traverseTask =
	<A = unknown, T extends CoreTask<unknown> = CoreTask<unknown>>(
		transform: (item: A) => T,
		options?: { concurrency?: number; },
	) =>
	(items: readonly A[]): CoreTask<readonly (T extends CoreTask<infer Value> ? Value : never)[]> =>
	(signal) => {
		const n = items.length;
		const tasks = new Array<CoreTask<(T extends CoreTask<infer Value> ? Value : never)>>(n);
		for (let i = 0; i < n; i++) {
			tasks[i] = transform(items[i]) as CoreTask<(T extends CoreTask<infer Value> ? Value : never)>;
		}
		return CoreTask.all(tasks, options)(signal);
	};

function sequenceTask<T extends CoreTask<unknown>>(
	items: readonly T[],
	options?: { concurrency?: number; },
): CoreTask<readonly (T extends CoreTask<infer Value> ? Value : never)[]>;
function sequenceTask<A>(items: readonly CoreTask<A>[], options?: { concurrency?: number; }): CoreTask<readonly A[]>;
function sequenceTask(items: readonly CoreTask<unknown>[], options?: { concurrency?: number; }) {
	return traverseTask((item: CoreTask<unknown>) => item, options)(items);
}

/**
 * Functional array utilities that compose well with pipe.
 * All functions are data-last and curried where applicable.
 * Safe access functions return Maybe instead of throwing or returning undefined.
 *
 * @example
 * ```ts
 * pipe(
 *   [1, 2, 3, 4, 5],
 *   Arr.filter(n => n > 2),
 *   Arr.map(n => n * 10),
 *   Arr.head
 * ); // Some(30)
 * ```
 */
// --- Arr Module ---

/**
 * A type alias representing an array that is guaranteed to contain at least one element.
 * Defined as a structural read-only tuple: `readonly [A, ...A[]]`.
 *
 * @example
 * ```ts
 * const list: Arr.NonEmpty<number> = [1, 2, 3];
 * ```
 */

// --- Safe access ---

/**
 * Returns the first element of an array, or None if that slot is missing.
 *
 * @see {@link last} for accessing the final element.
 * @see {@link tail} for all elements except the first.
 *
 * @example
 * ```ts
 * Arr.head([1, 2, 3]); // Some(1)
 * Arr.head([]); // None
 * ```
 */
const head = <A>(items: readonly A[]): CoreMaybe<A> =>
	Object.hasOwn(items, 0) ? CoreMaybe.make.some(items[0]) : CoreMaybe.make.none();

/**
 * Returns the last element of an array, or None if that slot is missing.
 *
 * @see {@link head} for accessing the first element.
 * @see {@link init} for all elements except the last.
 *
 * @example
 * ```ts
 * Arr.last([1, 2, 3]); // Some(3)
 * Arr.last([]); // None
 * ```
 */
const last = <A>(items: readonly A[]): CoreMaybe<A> =>
	items.length > 0 && Object.hasOwn(items, items.length - 1)
		? CoreMaybe.make.some(items[items.length - 1])
		: CoreMaybe.make.none();

/**
 * Returns all elements except the first, or None if the array is empty.
 *
 * @see {@link head} for accessing the first element.
 *
 * @example
 * ```ts
 * Arr.tail([1, 2, 3]); // Some([2, 3])
 * Arr.tail([]); // None
 * ```
 */
const tail = <A>(items: readonly A[]): CoreMaybe<readonly A[]> =>
	items.length > 0 ? CoreMaybe.make.some(items.slice(1)) : CoreMaybe.make.none();

/**
 * Returns all elements except the last, or None if the array is empty.
 *
 * @see {@link last} for accessing the final element.
 *
 * @example
 * ```ts
 * Arr.init([1, 2, 3]); // Some([1, 2])
 * Arr.init([]); // None
 * ```
 */
const init = <A>(items: readonly A[]): CoreMaybe<readonly A[]> =>
	items.length > 0 ? CoreMaybe.make.some(items.slice(0, -1)) : CoreMaybe.make.none();

// --- Search ---

/**
 * Returns the first element matching the predicate, or None. Holes are skipped; an explicitly stored
 * `undefined` is checked.
 *
 * @see {@link Arr | Arr.findLast} for finding the last matching element.
 * @see {@link findIndex} for obtaining the index of the first matching element.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.findFirst(n => n > 2)); // Some(3)
 * ```
 */
function findFirst<A, B extends A>(predicate: (item: A) => item is B): (items: readonly A[]) => CoreMaybe<B>;
function findFirst<A>(predicate: Predicate<A>): (items: readonly A[]) => CoreMaybe<A>;
function findFirst<A>(predicate: Predicate<A>): (items: readonly A[]) => CoreMaybe<A> {
	return (items: readonly A[]): CoreMaybe<A> => {
		for (let i = 0; i < items.length; i++) {
			if (Object.hasOwn(items, i) && predicate(items[i])) { return CoreMaybe.make.some(items[i]); }
		}
		return CoreMaybe.make.none();
	};
}

/**
 * Returns the last element matching the predicate, or None. Holes are skipped; an explicitly stored
 * `undefined` is checked.
 *
 * @see {@link Arr | Arr.findFirst} for finding the first matching element.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.findLast(n => n > 2)); // Some(4)
 * ```
 */
function findLast<A, B extends A>(predicate: (item: A) => item is B): (items: readonly A[]) => CoreMaybe<B>;
function findLast<A>(predicate: Predicate<A>): (items: readonly A[]) => CoreMaybe<A>;
function findLast<A>(predicate: Predicate<A>): (items: readonly A[]) => CoreMaybe<A> {
	return (items: readonly A[]): CoreMaybe<A> => {
		for (let i = items.length - 1; i >= 0; i--) {
			if (Object.hasOwn(items, i) && predicate(items[i])) { return CoreMaybe.make.some(items[i]); }
		}
		return CoreMaybe.make.none();
	};
}

/**
 * Returns the index of the first element matching the predicate, or None. Holes are skipped; an
 * explicitly stored `undefined` is checked.
 *
 * @see {@link Arr | Arr.findFirst} for finding the matching element value.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.findIndex(n => n > 2)); // Some(2)
 * ```
 */
const findIndex = <A>(predicate: Predicate<A>) => (items: readonly A[]): CoreMaybe<number> => {
	for (let i = 0; i < items.length; i++) {
		if (Object.hasOwn(items, i) && predicate(items[i])) { return CoreMaybe.make.some(i); }
	}
	return CoreMaybe.make.none();
};

// --- Transform ---

/**
 * Transforms each element of an array.
 *
 * @see {@link flatMap} for mapping and flattening arrays.
 * @see {@link mapWithIndex} for mapping with element indices.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.map(n => n * 2)); // [2, 4, 6]
 * ```
 */
const map = <A, B>(transform: (item: A) => B) => (items: readonly A[]): readonly B[] => {
	const n = items.length;
	const result = new Array<B>(n);
	for (let i = 0; i < n; i++) { result[i] = transform(items[i]); }
	return result;
};

/**
 * Transforms each element using both its value and its zero-based index.
 *
 * @see {@link map} for mapping without indices.
 *
 * @example
 * ```ts
 * pipe(
 *   ["a", "b", "c"],
 *   Arr.mapWithIndex((i, s) => ({ position: i + 1, value: s }))
 * ); // [{ position: 1, value: "a" }, { position: 2, value: "b" }, { position: 3, value: "c" }]
 * ```
 */
const mapWithIndex = <A, B>(transform: (index: number, item: A) => B) => (items: readonly A[]): readonly B[] => {
	const n = items.length;
	const result = new Array<B>(n);
	for (let i = 0; i < n; i++) { result[i] = transform(i, items[i]); }
	return result;
};

/**
 * Filters elements that satisfy the predicate.
 *
 * @see {@link filterMap} for filtering and mapping simultaneously.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.filter(n => n % 2 === 0)); // [2, 4]
 * ```
 */
function filter<A, B extends A>(predicate: (item: A) => item is B): (items: readonly A[]) => readonly B[];
function filter<A>(predicate: Predicate<A>): (items: readonly A[]) => readonly A[];
function filter<A>(predicate: Predicate<A>): (items: readonly A[]) => readonly A[] {
	return (items: readonly A[]): readonly A[] => {
		const n = items.length;
		const result = new Array<A>(n);
		let count = 0;
		for (let i = 0; i < n; i++) {
			const item = items[i];
			if (predicate(item)) { result[count++] = item; }
		}
		result.length = count;
		return result;
	};
}

/**
 * Maps each element to a Maybe and collects only the Some values.
 * Combines map and filter in a single pass.
 *
 * @see {@link Arr | Arr.filter} for filtering with a boolean predicate.
 *
 * @example
 * ```ts
 * const parseNum = (s: string): Maybe<number> => {
 *   const n = Number(s);
 *   return isNaN(n) ? Maybe.make.none() : Maybe.make.some(n);
 * };
 *
 * pipe(["1", "abc", "3"], Arr.filterMap(parseNum)); // [1, 3]
 * ```
 */
const filterMap = <A, B>(transform: (item: A) => CoreMaybe<B>) => (items: readonly A[]): readonly B[] => {
	const n = items.length;
	const result = new Array<B>(n);
	let count = 0;
	for (let i = 0; i < n; i++) {
		const mapped = transform(items[i]);
		if (mapped.kind === "Some") { result[count++] = mapped.value; }
	}
	result.length = count;
	return result;
};

/**
 * Splits an array into two groups based on a predicate.
 * First group contains elements that satisfy the predicate,
 * second group contains the rest.
 *
 * @see {@link partitionMap} for partitioning with a Result function.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.partition(n => n % 2 === 0)); // [[2, 4], [1, 3]]
 * ```
 */
function partition<A, B extends A>(
	predicate: (item: A) => item is B,
): (items: readonly A[]) => readonly [readonly B[], readonly Exclude<A, B>[]];
function partition<A>(predicate: Predicate<A>): (items: readonly A[]) => readonly [readonly A[], readonly A[]];
function partition<A>(predicate: Predicate<A>): (items: readonly A[]) => readonly [readonly A[], readonly A[]] {
	return (items: readonly A[]): readonly [readonly A[], readonly A[]] => {
		const n = items.length;
		const pass = new Array<A>(n);
		const fail = new Array<A>(n);
		let passCount = 0;
		let failCount = 0;
		for (let i = 0; i < n; i++) {
			const item = items[i];
			if (predicate(item)) {
				pass[passCount++] = item;
			} else {
				fail[failCount++] = item;
			}
		}
		pass.length = passCount;
		fail.length = failCount;
		return [pass, fail];
	};
}

/**
 * Narrows a list of Maybe values down to a list of their underlying values,
 * discarding all None instances.
 *
 * @see {@link separate} for dividing Results into error and success arrays.
 *
 * @example
 * ```ts
 * Arr.compact([Maybe.make.some(1), Maybe.make.none(), Maybe.make.some(3)]); // [1, 3]
 * ```
 */
const compact = <A = never>(items: readonly CoreMaybe<A>[]): readonly A[] => {
	const n = items.length;
	const result = new Array<A>(n);
	let count = 0;
	for (let i = 0; i < n; i++) {
		const item = items[i];
		if (item.kind === "Some") { result[count++] = item.value; }
	}
	result.length = count;
	return result;
};

/**
 * Separates an array of Result values into two separate lists of errors and successes.
 * Returns a tuple containing `[errors, successes]`.
 *
 * @see {@link compact} for extracting Some values from Maybe instances.
 *
 * @example
 * ```ts
 * Arr.separate([Result.make.ok(1), Result.make.err("bad"), Result.make.ok(3)]); // [["bad"], [1, 3]]
 * ```
 */
const separate = <E = never, A = never>(items: readonly CoreResult<E, A>[]): readonly [readonly E[], readonly A[]] => {
	const n = items.length;
	const errors = new Array<E>(n);
	const successes = new Array<A>(n);
	let errorCount = 0;
	let successCount = 0;
	for (let i = 0; i < n; i++) {
		const item = items[i];
		if (item.kind === "Ok") {
			successes[successCount++] = item.value;
		} else {
			errors[errorCount++] = item.error;
		}
	}
	errors.length = errorCount;
	successes.length = successCount;
	return [errors, successes];
};

/**
 * Maps each element to a Result, and separates the results into a tuple of failures and successes.
 *
 * @see {@link Arr | Arr.partition} for partitioning with a boolean predicate.
 * @see {@link partitionMaybe} for partitioning with a Maybe function.
 *
 * @example
 * ```ts
 * pipe(
 *   [1, 2, 3, 4],
 *   Arr.partitionMap(n => n % 2 === 0 ? Result.make.ok(n) : Result.make.err(`odd: ${n}`))
 * ); // [["odd: 1", "odd: 3"], [2, 4]]
 * ```
 */
const partitionMap =
	<A = never, E = never, B = never>(transform: (item: A) => CoreResult<E, B>) =>
	(items: readonly A[]): readonly [readonly E[], readonly B[]] => {
		const n = items.length;
		const errors = new Array<E>(n);
		const successes = new Array<B>(n);
		let errorCount = 0;
		let successCount = 0;
		for (let i = 0; i < n; i++) {
			const mapped = transform(items[i]);
			if (mapped.kind === "Ok") {
				successes[successCount++] = mapped.value;
			} else {
				errors[errorCount++] = mapped.error;
			}
		}
		errors.length = errorCount;
		successes.length = successCount;
		return [errors, successes];
	};

/**
 * Groups elements by the key `keyBy` produces for each item. Returns a `Rec.Sparse` record whose
 * present keys map to non-empty groups. Every present group is typed as non-empty.
 *
 * @see {@link indexBy} for indexing elements into a Map.
 *
 * @example
 * ```ts
 * pipe(
 *   ["apple", "avocado", "banana"],
 *   Arr.groupBy(s => s[0])
 * ); // { a: ["apple", "avocado"], b: ["banana"] }
 * ```
 */
const groupBy = <A>(keyBy: (item: A) => string) => (items: readonly A[]): Rec.Sparse<readonly [A, ...A[]]> => {
	const result: Record<string, A[]> = {};
	const n = items.length;
	for (let i = 0; i < n; i++) {
		const item = items[i];
		const key = keyBy(item);
		const group = result[key];
		if (Array.isArray(group)) {
			group.push(item);
		} else if (key === "__proto__") {
			Object.defineProperty(result, key, { value: [item], writable: true, enumerable: true, configurable: true });
		} else {
			result[key] = [item];
		}
	}
	return result as unknown as Rec.Sparse<readonly [A, ...A[]]>;
};

/**
 * Removes duplicate elements using SameValueZero equality, the rule `Set` applies:
 * `NaN` equals `NaN` and `0` equals `-0`.
 *
 * @see {@link uniqBy} for deduplicating by a key projection.
 * @see {@link uniqWith} for deduplicating with custom equality.
 *
 * @example
 * ```ts
 * Arr.uniq([1, 2, 2, 3, 1]); // [1, 2, 3]
 * ```
 */
const uniq = <A>(items: readonly A[]): readonly A[] => (items.length <= 1 ? items : [...new Set(items)]);

/**
 * Removes duplicate elements by comparing the result of a key function.
 *
 * @see {@link uniq} for SameValueZero deduplication.
 * @see {@link uniqWith} for deduplicating with custom equality.
 *
 * @example
 * ```ts
 * pipe(
 *   [{id: 1, name: "a"}, {id: 1, name: "b"}, {id: 2, name: "c"}],
 *   Arr.uniqBy(x => x.id)
 * ); // [{id: 1, name: "a"}, {id: 2, name: "c"}]
 * ```
 */
const uniqBy = <A, B>(keyBy: (item: A) => B) => (items: readonly A[]): readonly A[] => {
	const seen = new Set<B>();
	const result: A[] = [];
	for (const item of items) {
		const key = keyBy(item);
		if (!seen.has(key)) {
			seen.add(key);
			result.push(item);
		}
	}
	return result;
};

/**
 * Removes duplicate elements using a custom equality check.
 * Preserves the order of first occurrences. Complements `uniq` (SameValueZero, Set semantics)
 * and `uniqBy` (key extraction).
 *
 * @see {@link uniq} for SameValueZero deduplication.
 * @see {@link uniqBy} for key-based deduplication.
 *
 * @example
 * ```ts
 * type Point = { x: number; y: number };
 * const eqPoint: Equality<Point> = (a, b) => a.x === b.x && a.y === b.y;
 *
 * pipe(
 *   [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 1 }],
 *   Arr.uniqWith(eqPoint),
 * ); // [{ x: 1, y: 1 }, { x: 2, y: 2 }]
 * ```
 */
const uniqWith = <A>(areEqual: Equality<A>) => (items: readonly A[]): readonly A[] => {
	const result: A[] = [];
	for (const item of items) {
		if (!result.some((existing) => areEqual(existing, item))) {
			result.push(item);
		}
	}
	return result;
};

/**
 * Sorts an array using a comparison function. Returns a new array.
 * Accepts a comparator or an `Ordering<A>`, such as `Ordering.number`.
 *
 * @example
 * ```ts
 * pipe([3, 1, 2], Arr.sortBy((a, b) => a - b)); // [1, 2, 3]
 * ```
 */
const sortBy = <A>(compare: Ordering<A>) => (items: readonly A[]): readonly A[] => {
	if (typeof items.toSorted === "function") { return items.toSorted(compare); }
	return [...items].sort(compare);
};

// --- Combine ---

/**
 * Pairs up elements from two arrays. Stops at the shorter array.
 *
 * @see {@link zipWith} for pairing elements with a custom combining function.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.zip(["a", "b"])); // [[1, "a"], [2, "b"]]
 * ```
 */
const zip = <B>(other: readonly B[]) => <A>(items: readonly A[]): readonly (readonly [A, B])[] => {
	const len = Math.min(items.length, other.length);
	const result = new Array<[A, B]>(len);
	for (let i = 0; i < len; i++) {
		result[i] = [items[i], other[i]];
	}
	return result;
};

/**
 * Combines elements from two arrays using a function. Stops at the shorter array.
 *
 * The combine callback's parameter types must be explicit: TypeScript cannot infer both
 * element types across the two curried data arguments.
 *
 * @see {@link zip} for pairing elements into 2-tuples.
 *
 * @example
 * ```ts
 * pipe([1, 2], Arr.zipWith((a: number, b: string) => `${a}${b}`)(["a", "b"])); // ["1a", "2b"]
 * ```
 */
const zipWith =
	<A, B, C>(combine: (first: A, second: B) => C) => (other: readonly B[]) => (items: readonly A[]): readonly C[] => {
		const len = Math.min(items.length, other.length);
		const result = new Array<C>(len);
		for (let i = 0; i < len; i++) {
			result[i] = combine(items[i], other[i]);
		}
		return result;
	};

/**
 * Inserts a separator between every element.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.intersperse(0)); // [1, 0, 2, 0, 3]
 * ```
 */
const intersperse = <const A>(separator: A) => <B>(items: readonly B[]): readonly (A | B)[] => {
	const n = items.length;
	if (n <= 1) { return items as readonly (A | B)[]; }
	const [first] = items;
	const result = new Array<A | B>(2 * n - 1);
	result[0] = first;
	for (let i = 1; i < n; i++) {
		result[2 * i - 1] = separator;
		result[2 * i] = items[i];
	}
	return result;
};

/**
 * Concatenates a standard array with another array.
 *
 * @example
 * ```ts
 * pipe([1, 2], Arr.concat([3, 4])); // [1, 2, 3, 4]
 * ```
 */
const concat = <const A>(other: readonly A[]) => <B>(items: readonly B[]): readonly (A | B)[] => [...items, ...other];

/**
 * Splits an array into chunks of the given size.
 * Returns an empty array when `size` is not a positive integer.
 *
 * @see {@link chunkBy} for grouping consecutive elements sharing a key.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4, 5], Arr.chunksOf(2)); // [[1, 2], [3, 4], [5]]
 * ```
 */
const chunksOf = (size: number) => <A>(items: readonly A[]): readonly (readonly A[])[] => {
	const chunkSize = toPositiveInteger(size);
	if (chunkSize === undefined) { return []; }
	const result: A[][] = [];
	for (let i = 0; i < items.length; i += chunkSize) {
		result.push(items.slice(i, i + chunkSize));
	}
	return result;
};

/**
 * Flattens a nested array by one level.
 *
 * @see {@link flatMap} for mapping elements to arrays before flattening.
 *
 * @example
 * ```ts
 * Arr.flatten([[1, 2], [3], [4, 5]]); // [1, 2, 3, 4, 5]
 * ```
 */
const flatten = <A>(items: readonly (readonly A[])[]): readonly A[] => {
	let totalLen = 0;
	const outerLen = items.length;
	for (let i = 0; i < outerLen; i++) {
		totalLen += items[i].length;
	}
	const result = new Array<A>(totalLen);
	let idx = 0;
	for (let i = 0; i < outerLen; i++) {
		const chunk = items[i];
		const innerLen = chunk.length;
		for (let j = 0; j < innerLen; j++) {
			result[idx++] = chunk[j];
		}
	}
	return result;
};

/**
 * Maps each element to an array and flattens the result.
 *
 * @see {@link map} for mapping without flattening.
 * @see {@link flatten} for flattening without mapping.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.flatMap(n => [n, n * 10])); // [1, 10, 2, 20, 3, 30]
 * ```
 */
const flatMap = <A, B>(transform: (item: A) => readonly B[]) => (items: readonly A[]): readonly B[] => {
	const n = items.length;
	const result: B[] = [];
	for (let i = 0; i < n; i++) {
		const chunk = transform(items[i]);
		const m = chunk.length;
		for (let j = 0; j < m; j++) { result.push(chunk[j]); }
	}
	return result;
};

/**
 * Reduces an array from the left.
 *
 * @see {@link scan} for preserving intermediate accumulation states.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.reduce(0, (acc, n) => acc + n)); // 6
 * ```
 */
const reduce = <A, B>(initial: B, reducer: (accumulator: B, item: A) => B) => (items: readonly A[]): B => {
	let accumulator = initial;
	const n = items.length;
	for (let i = 0; i < n; i++) {
		accumulator = reducer(accumulator, items[i]);
	}
	return accumulator;
};

/**
 * Prepends a value to the beginning of an array, returning a non-empty array.
 *
 * @see {@link append} for adding an element to the end.
 *
 * @example
 * ```ts
 * pipe([1, 2], Arr.prepend(0)); // [0, 1, 2]
 * ```
 */
const prepend = <const A>(item: A) => <B>(items: readonly B[]): readonly [A | B, ...(A | B)[]] =>
	[item, ...items] as unknown as readonly [A | B, ...(A | B)[]];

/**
 * Appends a value to the end of an array, returning a non-empty array.
 *
 * @see {@link prepend} for adding an element to the beginning.
 *
 * @example
 * ```ts
 * pipe([1, 2], Arr.append(3)); // [1, 2, 3]
 * ```
 */
const append = <const A>(item: A) => <B>(items: readonly B[]): readonly [A | B, ...(A | B)[]] =>
	[...items, item] as unknown as readonly [A | B, ...(A | B)[]];

/**
 * Returns the length of an array.
 *
 * @example
 * ```ts
 * Arr.size([1, 2, 3]); // 3
 * ```
 */
const size = <A>(items: readonly A[]): number => items.length;

/**
 * Returns true if any element satisfies the predicate.
 *
 * @see {@link every} for checking whether all elements satisfy a predicate.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.some(n => n > 2)); // true
 * ```
 */
const some = <A>(predicate: Predicate<A>) => (items: readonly A[]): boolean => {
	const n = items.length;
	for (let i = 0; i < n; i++) { if (predicate(items[i])) { return true; } }
	return false;
};

/**
 * Returns true if all elements satisfy the predicate.
 *
 * @see {@link some} for checking whether any element satisfies a predicate.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.every(n => n > 0)); // true
 * ```
 */
const every = <A>(predicate: Predicate<A>) => (items: readonly A[]): boolean => {
	const n = items.length;
	for (let i = 0; i < n; i++) { if (!predicate(items[i])) { return false; } }
	return true;
};

/**
 * Reverses an array. Returns a new array.
 *
 * @example
 * ```ts
 * Arr.reverse([1, 2, 3]); // [3, 2, 1]
 * ```
 */
const reverse = <A>(items: readonly A[]): readonly A[] => items.slice().reverse();

/**
 * Returns a new array with `item` inserted before the element at `index`.
 * Negative indices are clamped to 0; indices beyond the array length append to the end.
 *
 * @see {@link removeAt} for removing an element at an index.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.insertAt(1, 99)); // [1, 99, 2, 3]
 * pipe([1, 2, 3], Arr.insertAt(0, 99)); // [99, 1, 2, 3]
 * pipe([1, 2, 3], Arr.insertAt(3, 99)); // [1, 2, 3, 99]
 * ```
 */
const insertAt = <const A>(index: number, item: A) => <B>(items: readonly B[]): readonly (A | B)[] => {
	if (!Number.isInteger(index)) { return items as readonly (A | B)[]; }
	const i = Math.max(0, Math.min(index, items.length));
	const arr = items as (A | B)[];
	if (typeof arr.toSpliced === "function") { return arr.toSpliced(i, 0, item); }
	const result = [...items] as (A | B)[];
	result.splice(i, 0, item);
	return result;
};

/**
 * Returns a new array with the element at `index` removed.
 * Returns the original array unchanged if `index` is out of bounds.
 *
 * @see {@link insertAt} for inserting an element at an index.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.removeAt(1)); // [1, 3]
 * pipe([1, 2, 3], Arr.removeAt(0)); // [2, 3]
 * pipe([1, 2, 3], Arr.removeAt(5)); // [1, 2, 3]
 * ```
 */
const removeAt = (index: number) => <A>(items: readonly A[]): readonly A[] => {
	if (!Number.isInteger(index) || index < 0 || index >= items.length) { return items; }
	const arr = items as A[];
	if (typeof arr.toSpliced === "function") { return arr.toSpliced(index, 1); }
	const result = [...items];
	result.splice(index, 1);
	return result;
};

/**
 * Takes the first n elements from an array.
 *
 * @see {@link drop} for discarding the first n elements.
 * @see {@link takeWhile} for taking elements based on a predicate.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.take(2)); // [1, 2]
 * ```
 */
const take = (count: number) => <A>(items: readonly A[]): readonly A[] =>
	items.slice(0, toBoundedCount(count, items.length));

/**
 * Drops the first n elements from an array.
 *
 * @see {@link take} for keeping the first n elements.
 * @see {@link dropWhile} for discarding elements based on a predicate.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.drop(2)); // [3, 4]
 * ```
 */
const drop = (count: number) => <A>(items: readonly A[]): readonly A[] =>
	items.slice(toBoundedCount(count, items.length));

/**
 * Takes elements from the start while the predicate holds.
 *
 * @see {@link dropWhile} for discarding elements while a predicate holds.
 * @see {@link take} for taking a fixed count of elements.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 1], Arr.takeWhile(n => n < 3)); // [1, 2]
 * ```
 */
const takeWhile = <A>(predicate: Predicate<A>) => (items: readonly A[]): readonly A[] => {
	let i = 0;
	while (i < items.length && predicate(items[i])) { i++; }
	return items.slice(0, i);
};

/**
 * Drops elements from the start while the predicate holds.
 *
 * @see {@link takeWhile} for keeping elements while a predicate holds.
 * @see {@link drop} for discarding a fixed count of elements.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 1], Arr.dropWhile(n => n < 3)); // [3, 1]
 * ```
 */
const dropWhile = <A>(predicate: Predicate<A>) => (items: readonly A[]): readonly A[] => {
	let i = 0;
	while (i < items.length && predicate(items[i])) { i++; }
	return items.slice(i);
};

/**
 * Like `reduce`, but returns every intermediate accumulator as an array.
 * The initial value is not included — the output has the same length as the input.
 *
 * @see {@link reduce} for computing only the final accumulator value.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3], Arr.scan(0, (acc, n) => acc + n)); // [1, 3, 6]
 * ```
 */
const scan = <A, B>(initial: B, reducer: (accumulator: B, item: A) => B) => (items: readonly A[]): readonly B[] => {
	const n = items.length;
	const result = new Array<B>(n);
	let acc = initial;
	for (let i = 0; i < n; i++) {
		acc = reducer(acc, items[i]);
		result[i] = acc;
	}
	return result;
};

/**
 * Splits an array at an index into a `[before, after]` tuple.
 * Negative and `NaN` indices clamp to 0; indices beyond the array length clamp to the end.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.splitAt(2)); // [[1, 2], [3, 4]]
 * pipe([1, 2, 3], Arr.splitAt(0));    // [[], [1, 2, 3]]
 * pipe([1, 2, 3], Arr.splitAt(10));   // [[1, 2, 3], []]
 * ```
 */
const splitAt = (index: number) => <A>(items: readonly A[]): readonly [readonly A[], readonly A[]] => {
	const i = toBoundedCount(index, items.length);
	return [items.slice(0, i), items.slice(i)];
};

/**
 * Partitions an array by applying a function returning `Maybe<B>`.
 * Elements returning `None` are gathered into `failures` (original `A` values);
 * elements returning `Some(b)` are gathered into `successes` (`B` values).
 *
 * @see {@link partitionMap} for partitioning with a Result mapper.
 * @see {@link Arr | Arr.partition} for partitioning with a boolean predicate.
 *
 * @example
 * ```ts
 * const parseNumber = (s: string) => isNaN(Number(s)) ? Maybe.make.none() : Maybe.make.some(Number(s));
 * pipe(["1", "abc", "3"], Arr.partitionMaybe(parseNumber)); // [["abc"], [1, 3]]
 * ```
 */
const partitionMaybe =
	<A, B>(transform: (item: A) => CoreMaybe<B>) =>
	(items: readonly A[]): readonly [failures: readonly A[], successes: readonly B[]] => {
		const n = items.length;
		const failures = new Array<A>(n);
		const successes = new Array<B>(n);
		let failureCount = 0;
		let successCount = 0;
		for (let i = 0; i < n; i++) {
			const item = items[i];
			const res = transform(item);
			if (res.kind === "Some") {
				successes[successCount++] = res.value;
			} else {
				failures[failureCount++] = item;
			}
		}
		failures.length = failureCount;
		successes.length = successCount;
		return [failures, successes];
	};

/**
 * Safely looks up an element by index. Supports negative indices counting back from the end.
 * Returns `None` for a hole or an out-of-bounds index.
 *
 * @example
 * ```ts
 * pipe([10, 20, 30], Arr.at(1));  // Some(20)
 * pipe([10, 20, 30], Arr.at(-1)); // Some(30)
 * pipe([10, 20, 30], Arr.at(5));  // None
 * ```
 */
const at = (index: number) => <A>(items: readonly A[]): CoreMaybe<A> => {
	if (!Number.isInteger(index)) {
		return CoreMaybe.make.none();
	}
	const targetIndex = index < 0 ? items.length + index : index;
	if (targetIndex < 0 || targetIndex >= items.length || !Object.hasOwn(items, targetIndex)) {
		return CoreMaybe.make.none();
	}
	return CoreMaybe.make.some(items[targetIndex]);
};

/**
 * Finds the first element in an array for which `transform` returns `Some(b)`.
 *
 * @see {@link Arr | Arr.findFirst} for finding elements with a boolean predicate.
 *
 * @example
 * ```ts
 * pipe(
 *   ["1", "a", "2"],
 *   Arr.findMap((s) => isNaN(Number(s)) ? Maybe.make.none() : Maybe.make.some(Number(s)))
 * ); // Some(1)
 * ```
 */
const findMap = <A, B>(transform: (item: A) => CoreMaybe<B>) => (items: readonly A[]): CoreMaybe<B> => {
	for (let i = 0; i < items.length; i++) {
		const res = transform(items[i]);
		if (res.kind === "Some") {
			return res;
		}
	}
	return CoreMaybe.make.none();
};

/**
 * Indexes elements of an array into a `ReadonlyMap<K, A>` using the key `keyBy` produces for
 * each item.
 *
 * @see {@link groupBy} for grouping multiple items per key into arrays.
 *
 * @example
 * ```ts
 * pipe(
 *   [{ id: 1, name: "Alice" }, { id: 2, name: "Bob" }],
 *   Arr.indexBy((u) => u.id)
 * ); // ReadonlyMap { 1 => { id: 1, name: "Alice" }, 2 => { id: 2, name: "Bob" } }
 * ```
 */
const indexBy = <A, K>(keyBy: (item: A) => K) => (items: readonly A[]): ReadonlyMap<K, A> => {
	const resultMap = new globalThis.Map<K, A>();
	for (let i = 0; i < items.length; i++) {
		resultMap.set(keyBy(items[i]), items[i]);
	}
	return resultMap;
};

/**
 * Counts occurrences of each element in an array, returning a `ReadonlyMap<A, number>`.
 *
 * @example
 * ```ts
 * Arr.frequencies(["a", "b", "a", "c", "b", "a"]);
 * // ReadonlyMap { "a" => 3, "b" => 2, "c" => 1 }
 * ```
 */
const frequencies = <A>(items: readonly A[]): ReadonlyMap<A, number> => {
	const resultMap = new globalThis.Map<A, number>();
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		resultMap.set(item, (resultMap.get(item) ?? 0) + 1);
	}
	return resultMap;
};

/**
 * Groups consecutive elements that share the same key `keyBy` produces.
 *
 * @see {@link chunksOf} for fixed-size chunking.
 *
 * @example
 * ```ts
 * pipe(
 *   [1, 1, 2, 3, 3, 1],
 *   Arr.chunkBy((n) => n)
 * ); // [[1, 1], [2], [3, 3], [1]]
 * ```
 */
const chunkBy = <A, K>(keyBy: (item: A) => K) => (items: readonly A[]): readonly (readonly A[])[] => {
	if (items.length === 0) {
		return [];
	}
	const result: A[][] = [];
	let currentChunk: A[] = [items[0]];
	let currentKey = keyBy(items[0]);

	for (let i = 1; i < items.length; i++) {
		const item = items[i];
		const key = keyBy(item);
		if (Object.is(key, currentKey)) {
			currentChunk.push(item);
		} else {
			result.push(currentChunk);
			currentChunk = [item];
			currentKey = key;
		}
	}
	result.push(currentChunk);
	return result;
};

/**
 * Removes consecutive duplicate elements.
 * An optional `Equality<A>` can be provided (defaults to `Object.is`).
 *
 * @see {@link uniq} for deduplicating across the entire array.
 *
 * @example
 * ```ts
 * Arr.dedupeAdjacent()([1, 1, 2, 2, 1, 3]); // [1, 2, 1, 3]
 * ```
 */
function dedupeAdjacent(): <A>(items: readonly A[]) => readonly A[];
function dedupeAdjacent<A>(areEqual: Equality<A>): (items: readonly A[]) => readonly A[];
function dedupeAdjacent(areEqual: Equality<unknown> = (first, second) => Object.is(first, second)) {
	return <A>(items: readonly A[]): readonly A[] => {
		if (items.length === 0) {
			return [];
		}
		const result: A[] = [items[0]];
		for (let i = 1; i < items.length; i++) {
			if (!areEqual(items[i], result[result.length - 1])) {
				result.push(items[i]);
			}
		}
		return result;
	};
}

/**
 * Produces a sliding window of `size` elements over an array, advancing by `step` (default `1`).
 * Returns an empty array if `size` or `step` is not a positive integer, or if `size > items.length`.
 *
 * @example
 * ```ts
 * pipe([1, 2, 3, 4], Arr.windowed(2)); // [[1, 2], [2, 3], [3, 4]]
 * pipe([1, 2, 3, 4], Arr.windowed(2, { step: 2 })); // [[1, 2], [3, 4]]
 * ```
 */
const windowed =
	(windowSize: number, options?: { step?: number; }) => <A>(items: readonly A[]): readonly (readonly A[])[] => {
		const normalizedSize = toPositiveInteger(windowSize);
		const normalizedStep = options?.step === undefined ? 1 : toPositiveInteger(options.step);
		if (normalizedSize === undefined || normalizedStep === undefined || items.length < normalizedSize) {
			return [];
		}
		const count = Math.floor((items.length - normalizedSize) / normalizedStep) + 1;
		const result = new Array<readonly A[]>(count);
		for (let i = 0, write = 0; i <= items.length - normalizedSize; i += normalizedStep) {
			result[write++] = items.slice(i, i + normalizedSize);
		}
		return result;
	};

/**
 * Generates an array from an initial seed state until `step` returns `None`.
 *
 * @example
 * ```ts
 * Arr.unfold(1, (n) => n > 3 ? Maybe.make.none() : Maybe.make.some([n, n + 1]));
 * // [1, 2, 3]
 * ```
 */
const unfold = <A, S>(initial: S, step: (state: S) => CoreMaybe<readonly [A, S]>): readonly A[] => {
	const result: A[] = [];
	let currentState = initial;
	while (true) {
		const next = step(currentState);
		if (next.kind === "None") {
			break;
		}
		const [item, nextState] = next.value;
		result.push(item);
		currentState = nextState;
	}
	return result;
};
const ArrIs = {
	/**
	 * Returns `true` when the array's `length` is zero.
	 *
	 * This is a length check, not the negation of `nonEmpty`: a sparse array whose first or
	 * last slot is a hole has a positive length and fails `nonEmpty` too, so both guards
	 * can return `false`.
	 *
	 * @see {@link Arr | Arr.is.nonEmpty} for checking whether the endpoint slots exist.
	 *
	 * @example
	 * ```ts
	 * pipe([], Arr.is.empty);     // true
	 * pipe([1, 2], Arr.is.empty); // false
	 * ```
	 */
	empty: <A>(items: readonly A[]): boolean => items.length === 0,

	/**
	 * Returns `true` when the array has an own element at its first and last slot.
	 *
	 * A sparse array with a missing first or last slot returns `false` even when its `length`
	 * is positive; since `empty` checks only `length`, both guards return `false` for such an
	 * array.
	 *
	 * @see {@link Arr | Arr.is.empty} for checking the length.
	 *
	 * @example
	 * ```ts
	 * pipe([1, 2], Arr.is.nonEmpty); // true
	 * pipe([], Arr.is.nonEmpty);     // false
	 * ```
	 */
	nonEmpty: <A>(items: readonly A[]): items is readonly [A, ...A[]] => hasEndpoints(items),
};

const ArrNonEmpty = {
	/**
	 * Creates a non-empty array containing a single element.
	 *
	 * @example
	 * ```ts
	 * Arr.NonEmpty.singleton(42); // [42]
	 * ```
	 */
	singleton: <A>(item: A): readonly [A, ...A[]] => [item],

	from: {
		/**
		 * Refines a standard array to a non-empty array, returning `Some` when both endpoints exist, `None` otherwise.
		 *
		 * @example
		 * ```ts
		 * Arr.NonEmpty.from.array([1, 2]); // Some([1, 2])
		 * Arr.NonEmpty.from.array([]);     // None
		 * ```
		 */
		array: <A>(items: readonly A[]): CoreMaybe<readonly [A, ...A[]]> =>
			hasEndpoints(items) ? CoreMaybe.make.some(items) : CoreMaybe.make.none(),
	},

	/**
	 * Returns the first element of a non-empty array without wrapping in `Maybe`.
	 *
	 * @see {@link Arr | Arr.NonEmpty.last} for accessing the last element.
	 *
	 * @example
	 * ```ts
	 * Arr.NonEmpty.head([1, 2, 3]); // 1
	 * ```
	 */
	head: <A>(items: readonly [A, ...A[]]): A => items[0],

	/**
	 * Returns the last element of a non-empty array without wrapping in `Maybe`.
	 *
	 * @see {@link Arr | Arr.NonEmpty.head} for accessing the first element.
	 *
	 * @example
	 * ```ts
	 * Arr.NonEmpty.last([1, 2, 3]); // 3
	 * ```
	 */
	last: <A>(items: readonly [A, ...A[]]): A => items[items.length - 1],

	/**
	 * Returns all elements except the first.
	 *
	 * @example
	 * ```ts
	 * Arr.NonEmpty.tail([1, 2, 3]); // [2, 3]
	 * Arr.NonEmpty.tail([1]);       // []
	 * ```
	 */
	tail: <A>(items: readonly [A, ...A[]]): readonly A[] => items.slice(1),

	/**
	 * Reduces a non-empty array using its first element as the initial accumulator.
	 *
	 * @example
	 * ```ts
	 * pipe([1, 2, 3] as Arr.NonEmpty<number>, Arr.NonEmpty.reduce((a, b) => a + b)); // 6
	 * ```
	 */
	reduce: <A>(reducer: (accumulator: A, item: A) => A) => (items: readonly [A, ...A[]]): A => {
		let [accumulator] = items;
		for (let i = 1; i < items.length; i++) {
			accumulator = reducer(accumulator, items[i]);
		}
		return accumulator;
	},

	/**
	 * Transforms each element of a non-empty array, preserving non-emptiness.
	 *
	 * @example
	 * ```ts
	 * pipe([1, 2, 3] as Arr.NonEmpty<number>, Arr.NonEmpty.map(n => n * 2)); // [2, 4, 6]
	 * ```
	 */
	map: <A, B>(transform: (item: A) => B) => (items: readonly [A, ...A[]]): readonly [B, ...B[]] =>
		map(transform)(items) as unknown as readonly [B, ...B[]],

	/**
	 * Transforms each element with its index, preserving non-emptiness.
	 *
	 * @example
	 * ```ts
	 * pipe(["a", "b"] as Arr.NonEmpty<string>, Arr.NonEmpty.mapWithIndex((i, s) => `${i}:${s}`));
	 * // ["0:a", "1:b"]
	 * ```
	 */
	mapWithIndex:
		<A, B>(transform: (index: number, item: A) => B) => (items: readonly [A, ...A[]]): readonly [B, ...B[]] =>
			mapWithIndex(transform)(items) as unknown as readonly [B, ...B[]],

	/**
	 * Inserts a separator between every element, preserving non-emptiness.
	 *
	 * @example
	 * ```ts
	 * pipe([1, 2, 3] as Arr.NonEmpty<number>, Arr.NonEmpty.intersperse(0)); // [1, 0, 2, 0, 3]
	 * ```
	 */
	intersperse: <const A>(separator: A) => <B>(items: readonly [B, ...B[]]): readonly [A | B, ...(A | B)[]] =>
		intersperse(separator)(items) as unknown as readonly [A | B, ...(A | B)[]],

	/**
	 * Concatenates a non-empty array with another array, preserving non-emptiness.
	 *
	 * @example
	 * ```ts
	 * pipe([1, 2] as Arr.NonEmpty<number>, Arr.NonEmpty.concat([3, 4])); // [1, 2, 3, 4]
	 * ```
	 */
	concat: <const A>(other: readonly A[]) => <B>(items: readonly [B, ...B[]]): readonly [A | B, ...(A | B)[]] =>
		concat(other)(items) as unknown as readonly [A | B, ...(A | B)[]],

	/**
	 * Reverses a non-empty array, preserving non-emptiness.
	 *
	 * @example
	 * ```ts
	 * pipe([1, 2, 3] as Arr.NonEmpty<number>, Arr.NonEmpty.reverse); // [3, 2, 1]
	 * ```
	 */
	reverse: <A>(items: readonly [A, ...A[]]): readonly [A, ...A[]] => reverse(items) as unknown as readonly [A, ...A[]],
};

// =============================================================================
// Public Export
// =============================================================================
export const Arr = {
	head,
	last,
	tail,
	init,
	findFirst,
	findLast,
	findIndex,
	map,
	mapWithIndex,
	filter,
	filterMap,
	partition,
	compact,
	separate,
	partitionMap,
	groupBy,
	uniq,
	uniqBy,
	uniqWith,
	sortBy,
	zip,
	zipWith,
	intersperse,
	concat,
	chunksOf,
	flatten,
	flatMap,
	reduce,
	prepend,
	append,
	size,
	some,
	every,
	reverse,
	insertAt,
	removeAt,
	take,
	drop,
	takeWhile,
	dropWhile,
	scan,
	splitAt,
	partitionMaybe,
	at,
	findMap,
	indexBy,
	frequencies,
	chunkBy,
	dedupeAdjacent,
	windowed,
	unfold,
	is: ArrIs,
	/**
	 * Maps elements to an effectful container and aggregates the results. A callback that chooses
	 * between two unrelated payloads or errors keeps every branch.
	 *
	 * @see {@link sequence} for combining containers that already exist.
	 */
	traverse: { Maybe: traverseMaybe, Result: traverseResult, Task: traverseTask, Validation: traverseValidation },
	/**
	 * Sequences an array of effectful containers into a container of an array. Explicit payload type
	 * arguments remain accepted for empty inputs.
	 *
	 * @see {@link traverse} for mapping elements into containers before combining them.
	 */
	sequence: { Maybe: sequenceMaybe, Result: sequenceResult, Task: sequenceTask, Validation: sequenceValidation },
	/**
	 * Utilities for working with guaranteed non-empty arrays.
	 */
	NonEmpty: ArrNonEmpty,
};

export namespace Arr {
	/** A non-empty array: the head element plus the rest. */
	export type NonEmpty<A> = readonly [A, ...A[]];
}
