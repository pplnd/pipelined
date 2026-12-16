import type { Deferred } from "../Core/Deferred";
import type { Task } from "../Core/Task.ts";
import type { Duration } from "../Types/Duration.ts";

/**
 * Represents a promise-like object or a deferred value that can be resolved with `.then()`.
 */
export type Thenable<A> = PromiseLike<A> | Deferred<A>;

/**
 * Represents a value that can be either a synchronous value or a Thenable.
 */
export type Awaitable<A> = A | Thenable<A>;

/** Resolved payload shared by the task collection helpers. */
export type TaskValue<T> = T extends Task<infer A> ? A : never;

export type NonEmptyArr<A> = readonly [A, ...A[]];

export const isNonEmptyArr = <A>(list: readonly A[]): list is NonEmptyArr<A> => list.length > 0;

/**
 * Returns the keys present on any branch of a union.
 *
 * `keyof (A | B)` only yields the keys shared by every branch, so append-only guards built on it
 * can silently accept a key that already exists on one branch.
 */
export type KeysOfUnion<T> = T extends unknown ? keyof T : never;

/**
 * Re-widens the readonly tuple shape that `const` inference synthesizes from an inline array
 * literal, so a caller can still pass a mutable list to a consumer that requires one.
 *
 * A caller-supplied readonly array keeps its type: only the synthesized tuple is widened, so a
 * genuinely readonly value still cannot reach a consumer that mutates it. Object literals keep
 * their discriminant literals.
 */
export type WidenConstInput<T> = T extends readonly [infer Head, ...infer Tail]
	? [WidenConstInput<Head>, ...WidenConstInput<Tail>]
	: T extends readonly (infer _Element)[] ? T
	: T extends object ? { readonly [K in keyof T]: WidenConstInput<T[K]>; }
	: T;

/**
 * The accumulator field produced by one `assignTo` call.
 *
 * One assignment writes exactly one key, so a union of names yields the union of the possible
 * shapes instead of promising every alternative field at once. An index-wide key name yields an
 * optional field because the key may not be present.
 */
export type AssignedField<K extends string, A> = K extends unknown
	? {} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>
	: never;

/** Reject a key if any possible string or stringified numeric name is already present. */
export type FreshKey<K extends string, T> =
	& K
	& ([K & `${KeysOfUnion<T> & (string | number)}`] extends [never] ? unknown : never);

/** Keep declared fields intact, but an index signature cannot guarantee membership. */
export type OptionalIndexes<T> = T extends unknown
	?
		& { [K in keyof T as {} extends Record<K, unknown> ? never : K]: T[K]; }
		& { [K in keyof T as {} extends Record<K, unknown> ? K : never]?: T[K]; }
	: never;

/**
 * Combines two handler return types: related returns unify to the wider one, unrelated returns
 * widen to their union.
 */
export type WidenedReturn<First, Second> = [First] extends [Second] ? Second
	: [Second] extends [First] ? First : First | Second;

/**
 * Extracts the union of handler return types from a match cases object.
 *
 * Shared-`B` match signatures reconcile related handler returns into one type; the mapped-union
 * fallback overloads use this extractor to widen unrelated handler returns to their union.
 */
export type MatchHandlerReturn<Cases> = Cases[keyof Cases] extends (...args: any[]) => infer R ? R : never;

export type WithKind<K extends string> = { readonly kind: K; };

export type WithValue<T> = { readonly value: T; };

export type WithError<T> = { readonly error: T; };

export type WithErrors<T> = { readonly errors: NonEmptyArr<T>; };

export type WithFirst<T> = { readonly first: T; };

export type WithSecond<T> = { readonly second: T; };

export type WithLog<T> = { readonly log: ReadonlyArray<T>; };

export type WithId = { readonly id?: string; };

// ---------------------------------------------------------------------------
// Op option fragments shared across strategies
// ---------------------------------------------------------------------------

// Throttled / debounced options

export type WithDuration = { readonly duration: Duration; };

// Queue options

export type WithConcurrency = { readonly concurrency?: number; };

// Exclusive options

export type WithCooldown = { readonly cooldown?: Duration; };

// Restartable options

export type WithMinInterval = { readonly minInterval?: Duration; };

export type NonEmpty<T extends string> = `NonEmpty${T}`;
