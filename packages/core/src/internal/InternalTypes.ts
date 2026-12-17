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
 * Every tuple type is widened, including a caller-supplied readonly tuple, because the type
 * system cannot distinguish a synthesized literal tuple from a declared readonly one. A
 * non-tuple readonly array keeps its type, and object literals keep their discriminant literals.
 * Callers who need tuple immutability must pass a non-tuple readonly array or an explicit type
 * argument.
 */
export type WidenConstInput<T> = T extends readonly [infer Head, ...infer Tail]
	? [WidenConstInput<Head>, ...WidenConstInput<Tail>]
	: T extends readonly (infer _Element)[] ? T
	: T extends string | number | boolean | bigint | symbol | null | undefined ? T
	: T extends (...args: any[]) => any ? T
	: T extends Date | Map<any, any> | Set<any> | RegExp | Promise<unknown> | WeakMap<any, any> | WeakSet<any> ? T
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
 * Widens a primitive literal to its base type while keeping a branded primitive intact: a branded
 * value carries a property the base primitive does not, so it is an existing value shape rather
 * than a synthesized literal.
 */
type WidenPrimitive<T, Base> = Exclude<keyof T, keyof Base> extends never ? Base : T;

/**
 * Normalizes the properties of an object-literal handler return: nested fixed-length readonly
 * tuples become mutable tuples, nested objects are normalized recursively, and property literals
 * (including discriminants), branded primitives, functions, and built-ins are preserved.
 */
type WidenHandlerPropertyDeep<T> = T extends string | number | boolean | bigint | symbol ? T
	: T extends (...args: any[]) => any ? T
	: T extends Date | Map<any, any> | Set<any> | RegExp | Promise<unknown> | WeakMap<any, any> | WeakSet<any> ? T
	: T extends readonly (infer Element)[]
		? number extends T["length"] ? T : { -readonly [I in keyof T]: WidenHandlerElement<Element>; }
	: T extends object ? { [K in keyof T]: WidenHandlerProperty<T[K]>; }
	: T;

/**
 * A widened tuple element is kept only when it stays assignable to the original, so a literal
 * element keeps its literal — the same literal-preservation rule nested discriminants follow —
 * while an element inferred from a value widens to its base type.
 */
type WidenHandlerElement<T> = [WidenHandlerReturn<T>] extends [T] ? WidenHandlerReturn<T> : T;

/**
 * A conditional over an unresolved generic defers and is assignable to nothing, so an unguarded
 * property mapping breaks module-typed handler returns such as `RemoteData.make.success(value)`
 * (the property becomes a deferred conditional instead of the generic). The guard falls back to
 * an intersection with the original property exactly when the widened shape is not assignable to
 * it: every concrete shape widens cleanly, and only a deferred generic keeps its assignability.
 */
type WidenHandlerProperty<T> = [WidenHandlerPropertyDeep<T>] extends [T] ? WidenHandlerPropertyDeep<T>
	: WidenHandlerPropertyDeep<T> & T;

/**
 * Normalizes a handler return inferred through a `const` type parameter: a fixed-length readonly
 * tuple becomes a mutable array of normalized elements and a top-level primitive literal widens
 * to its base type, while object literals keep their property literals, including discriminants,
 * their nested arrays widen, and a branded primitive keeps its brand. A variadic readonly tuple
 * is an existing value shape, such as `NonEmptyArr`, and stays as-is.
 */
export type WidenHandlerReturn<T> = T extends string ? WidenPrimitive<T, string>
	: T extends number ? WidenPrimitive<T, number>
	: T extends boolean ? WidenPrimitive<T, boolean>
	: T extends readonly (infer Element)[] ? number extends T["length"] ? T : WidenHandlerReturn<Element>[]
	: T extends (...args: any[]) => any ? T
	: T extends Date | Map<any, any> | Set<any> | RegExp | Promise<unknown> | WeakMap<any, any> | WeakSet<any> ? T
	// Reconstructing the public surface of an existing nominal instance (a class with a private
	// field) drops its private members, so the mapped shape is no longer assignable back to `T`;
	// falling back to the original type preserves the declared instance type. The mapped type is
	// written inline in both branches so no internal alias name surfaces in hovers or diagnostics.
	: T extends object
		? ([{ [K in keyof T]: WidenHandlerProperty<T[K]>; }] extends [T] ? { [K in keyof T]: WidenHandlerProperty<T[K]>; }
			: T)
	: T;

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

// ---------------------------------------------------------------------------
// Shared type-level utilities: channel extraction, handler returns, source params
// ---------------------------------------------------------------------------

/**
 * Extracts the value payload from a container variant carrying `value` and the given `kind`.
 */
export type KindValueOf<T, Kind extends string> = T extends WithKind<Kind> & WithValue<infer V> ? V : never;

/** Extracts the error payload from a container variant carrying `error` and the given `kind`. */
export type KindErrorOf<T, Kind extends string> = T extends WithKind<Kind> & WithError<infer E> ? E : never;

/** Extracts the error payload from a variant that stores its errors in a non-empty array. */
export type KindErrorsOf<T, Kind extends string> = T extends WithKind<Kind> & WithErrors<infer E> ? E : never;

/** Extracts an arbitrary field payload from a variant with the given `kind`. */
export type KindFieldOf<T, Kind extends string, Field extends string> = T extends
	WithKind<Kind> & Record<Field, infer V> ? V : never;

/**
 * Combines the handler returns of a match cases object: each handler return is normalized via
 * `WidenHandlerReturn`, then related returns unify and unrelated returns widen to their union.
 */
export type MatchReturn<Handlers extends readonly unknown[]> = Handlers extends readonly [infer First, ...infer Rest]
	? Rest extends readonly [] ? WidenHandlerReturn<First> : WidenedReturn<WidenHandlerReturn<First>, MatchReturn<Rest>>
	: never;

/** True when `S` is the unconstrained default source type. */
export type SourceDefault<S, Source> = [Source] extends [S] ? true : false;

/** Uses the source channel when the source is known, otherwise the fallback. */
export type SourceValue<S, Source, Channel, Fallback> = SourceDefault<S, Source> extends true ? Fallback : Channel;

/** Uses the source channel when known, otherwise the fallback; never infers from the source channel. */
export type SourceParam<S, Source, Channel, Fallback> = SourceDefault<S, Source> extends true ? Fallback
	: NoInfer<Channel>;
