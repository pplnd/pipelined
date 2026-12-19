// =============================================================================
// Imports
// =============================================================================
import { Maybe as CoreMaybe } from "../Core/Maybe.ts";
import { Result as CoreResult } from "../Core/Result.ts";
import { type NonEmpty as InternalNonEmpty, type NonEmptyArr } from "../internal/InternalTypes";
import type { Brand } from "../Types/Brand.ts";
import { Dict } from "./Dict.ts";

// =============================================================================
// Types
// =============================================================================
// The brand payload carries the value type on a private marker so an open record's value type
// stays exact: the `Partial` index alone cannot tell `A` apart from `A | undefined`. The marker is
// required so conditional inference keeps an explicit `undefined` in `A`.
declare const nonEmptyValueBrand: unique symbol;
/**
 * A branded type representing a record with at least one key-value pair.
 */
type NonEmptyRecord<A, K extends string = string> = Brand<
	InternalNonEmpty<"Rec">,
	(string extends K ? Readonly<Partial<Record<string, A>>> : Readonly<Record<K, A>>) & {
		readonly [nonEmptyValueBrand]: A;
	}
>;
type NonEmptyBrand = Brand<InternalNonEmpty<"Rec">, object>;
// The value type comes from the brand payload rather than from reading through the open
// (`Partial`) index, which would add `undefined` even when the source type does not include it.
type NonEmptyPayload<T> = T extends NonEmptyRecord<infer A, any> ? A : never;
// A present key may hold an explicit undefined, so values and entries preserve the possibility
// whenever the record's value type allows it.
type NonEmptyValue<T> = NonEmptyPayload<T>;
type NonEmptyMapped<T, B> = T extends NonEmptyBrand ? NonEmptyRecord<B, `${RecKey<T>}`> : never;
// The payload union collects the value type of every branch, so the check requires all branches
// to fit the callback's input instead of letting one conforming branch hide the others.
type NonEmptyGuard<T, A> = unknown extends NonEmptyPayload<T> ? unknown
	: [NonEmptyPayload<T>] extends [A] ? unknown : never;
// A stored operation with no record in hand stays generic over the record; a record supplied by
// the pipeline supplies R and the value type A through the contextual overload.
type NonEmptyGenericMapOperation<A, B> = <T extends NonEmptyBrand>(
	record: T & NonEmptyGuard<T, A>,
) => NonEmptyMapped<T, B>;
type NonEmptyMapOperation<R extends NonEmptyBrand, A, B> = [R] extends [never] ? NonEmptyGenericMapOperation<A, B>
	: {
		<T extends NonEmptyBrand>(record: T & NonEmptyGuard<T, A>): NonEmptyMapped<T, B>;
		(record: R & NonEmptyGuard<R, A>): NonEmptyMapped<R, B>;
	};

// Generated dictionaries carry a present-entry marker on a private symbol so a value stored with
// `undefined` stays distinguishable from an absent key without colliding with a domain value that
// happens to have a field of the same name. The marker is optional because an ordinary record has
// no entry at the carrier key, and the symbol index admits arbitrary symbol properties so a record
// carrying unrelated symbols still satisfies the type.
declare const entryBrand: unique symbol;
type Entry<A> = { readonly [entryBrand]: A; };
type EntryOf<T> = typeof entryBrand extends keyof T ? Extract<T[typeof entryBrand], Entry<unknown>> : never;
type IsSparse<T> = T extends unknown ? [EntryOf<T>] extends [never] ? false : true : never;
type EntriesOf<T extends object, A> = T & (RecordValue<T> extends A ? unknown : never);
type MappedRecord<T, B> = T extends unknown
	? IsSparse<T> extends true ? Rec.Sparse<B, RecKey<T> & string>
	: string extends keyof T ? Rec.Sparse<B>
	: { readonly [K in keyof T as K extends string | number ? `${K}` : never]: B; }
	: never;
// The generic call supports a reusable transform. The contextual call supplies the input
// when pipe already knows it. An unconstrained object must not bypass the value check.
type Context<R extends object, A> = object extends R ? never : EntriesOf<R, A>;
type MapOperation<R extends object, A, B> = {
	<T extends object>(record: EntriesOf<T, A>): MappedRecord<T, B>;
	(record: Context<R, A>): MappedRecord<R, B>;
};
type SelectOperation<R extends object, A, Out> = {
	<T extends object>(record: EntriesOf<T, A>): Out;
	(record: Context<R, A>): Out;
};
type RecKey<T> = T extends unknown ? keyof T & (string | number) : never;
type KnownFields<T> = { [P in keyof T as {} extends Record<P, unknown> ? never : P]: T[P]; };
type StringFields<T> = { [P in keyof T as P extends string | number ? `${P}` : never]: T[P]; };
type Named<T> = StringFields<KnownFields<T>>;
type Present<T> = [EntryOf<T>] extends [never] ? T[RecKey<T>] : EntryOf<T> extends Entry<infer V> ? V : T[RecKey<T>];
type RecordValue<T> = T extends unknown ? Present<T> : never;
type Lookup<T, K extends string> = T extends unknown
	? symbol extends keyof T ? Present<T> : K extends keyof StringFields<T> ? StringFields<T>[K] : never
	: never;
// A literal key absent from a closed record is rejected at the application site; an arbitrary
// string key keeps the value union because the record cannot prove membership.
type LookupValue<T, K extends string> = string extends K ? RecordValue<T>
	: [K] extends [`${RecKey<T>}`] ? Lookup<T, K> : never;
type MissingLookupKey<T, K extends string> = {
	readonly __missingKey: { readonly key: K; readonly recordKeys: `${RecKey<T>}`; };
};
type LookupGuard<T, K extends string> = string extends K ? unknown
	: [K] extends [`${RecKey<T>}`] ? unknown : MissingLookupKey<T, K>;
// `Record<K, unknown>` satisfies the check for a generic wrapper whose constraint already declares
// the key, where the conditional check stays deferred. Concrete records, union branches, optional
// fields, and open dictionaries match the guard directly; a typo matches neither.
type LookupRecord<T, K extends string> = T & (Record<K, unknown> | LookupGuard<T, K>);
type LookupOperation<K extends string> = string extends K ? <T extends object>(record: T) => CoreMaybe<RecordValue<T>>
	: <T extends object>(record: LookupRecord<T, K>) => CoreMaybe<LookupValue<T, K>>;

type Selection<T, K extends string> = T extends unknown
	? IsSparse<T> extends true ? Rec.Sparse<RecordValue<T>, K>
	: Simplify<
		& Pick<Named<T>, K & keyof Named<T>>
		& Partial<Pick<StringFields<T>, Exclude<K, keyof Named<T>> & keyof StringFields<T>>>
	>
	: never;
type IsUnion<T, All = T> = T extends unknown ? [All] extends [T] ? false : true : never;
type IsSingleKey<K extends string> = string extends K ? false : true extends IsUnion<K> ? false : true;
// A key named by a literal argument position is always omitted; a union argument chooses one of
// its members at runtime and a dynamic key list can name any key, so those keys stay possible
// instead of being deleted.
type DefiniteOmitted<Keys extends readonly string[]> = Keys extends
	readonly [infer Head extends string, ...infer Rest extends readonly string[]]
	? (IsSingleKey<Head> extends true ? Head | DefiniteOmitted<Rest> : DefiniteOmitted<Rest>)
	: Keys extends readonly [] ? never
	: never;
type Omitted<T, Keys extends readonly string[]> = T extends unknown
	? IsSparse<T> extends true ? Rec.Sparse<RecordValue<T>, Exclude<RecKey<T> & string, DefiniteOmitted<Keys>>>
	: Simplify<
		& {
			[
				P in keyof T as P extends string | number ? string extends Keys[number] ? never
					: {} extends Record<P, unknown> ? never
					: `${P}` extends `${Keys[number]}` ? never
					: P
					: never
			]: T[P];
		}
		& {
			[
				P in keyof T as P extends string | number
					? `${P}` extends DefiniteOmitted<Keys> ? never
					: {} extends Record<P, unknown> ? P : `${P}` extends `${Keys[number]}` ? P
					: never
					: never
			]?: T[P];
		}
	>
	: never;
type Picked<T, Keys extends readonly string[], Selected extends string = never> = Keys extends
	readonly [infer Head extends string, ...infer Rest extends string[]]
	? string extends Head ? Partial<StringFields<T>> : Head extends unknown ? Picked<T, Rest, Selected | Head> : never
	: number extends Keys["length"] ? Partial<Selection<T, Keys[number]>>
	: Selection<T, Selected>;
type Singleton<A, K extends string> = K extends unknown ? NonEmptyRecord<A, K> : never;
// A path key names a string key or a numeric property such as `2026`, whose JS property name is
// the string `"2026"`. The candidate union normalizes both while distributing over record union
// branches, so a branch that lacks the key contributes nothing.
type NumericName<K extends string> = K extends `${infer N extends number}` ? `${N}` extends K ? N : K : K;
type FieldAt<T, Key extends string> = string extends Key ? (T extends object ? RecordValue<T> : never)
	: T extends object ? T[(Key | NumericName<Key>) & keyof T]
	: never;
// The changed path is rebuilt from the callback's return type; every other field keeps its type.
// A parent that does not exist in the input is created, so its subtree starts from an empty record.
type Updated<T, Path extends readonly string[], Out> = [T] extends [never]
	? Path extends readonly [infer Head extends string, ...infer Rest extends readonly string[]]
		? { [K in Head]: Rest extends readonly [] ? Out : Updated<{}, Rest, Out>; }
	: Out
	: T extends object
		? Path extends readonly [infer Head extends string, ...infer Rest extends readonly string[]]
			? Simplify<
				& Omit<StringFields<T>, Head>
				& { [K in Head]: Rest extends readonly [] ? Out : Updated<FieldAt<T, Head>, Rest, Out>; }
			>
		: Out
	: Path extends readonly [infer Head extends string, ...infer Rest extends readonly string[]]
		? { [K in Head]: Rest extends readonly [] ? Out : Updated<{}, Rest, Out>; }
	: Out;
type PathValue<T, Path extends readonly string[]> = Path extends
	readonly [infer Head extends string, ...infer Rest extends string[]] ? PathValue<FieldAt<T, Head>, Rest>
	: Path extends readonly [] ? T
	: unknown;
// The leaf type a record can deliver to the callback: a union branch that lacks the key (or holds
// only undefined for it) creates the path instead of delivering a value, so it contributes nothing.
type GuardLeaf<T, Path extends readonly string[]> = T extends unknown
	? [NonNullable<PathValue<T, Path>>] extends [never] ? never : PathValue<T, Path>
	: never;
// A leaf that can hold a value the callback's annotation does not admit is rejected with a marker
// naming the record's leaf type and the callback's type, instead of collapsing to `never`.
type UpdateGuard<T, Path extends readonly string[], Leaf> = [Leaf] extends [never] ? unknown
	: [GuardLeaf<T, Path>] extends [Leaf] ? unknown
	: { readonly __updateInLeafMismatch: { readonly recordLeaf: GuardLeaf<T, Path>; readonly callbackLeaf: Leaf; }; };
type UpdateContext<R extends object, Path extends readonly [string, ...string[]], Leaf> =
	& R
	& UpdateGuard<R, Path, Leaf>;
// A record is admissible when its leaf at the path fits the transform's input. The shape half
// checks that through assignability for a generic record constrained by the path, and the context
// half checks it for a record supplied by the pipeline, so a stored operation stays assignable to
// a pipeline step while a generic wrapper keeps the input record's own fields on the result.
type ShapeLeaf<Leaf> = [unknown] extends [Leaf] ? unknown : [Leaf] extends [never] ? unknown : Leaf;
type UpdateShape<T, Path extends readonly string[], Leaf> = Path extends
	readonly [infer Head extends string, ...infer Rest extends string[]]
	? {} extends Pick<T, Head & keyof T>
		? { [K in Head & keyof T]?: Rest extends readonly [] ? ShapeLeaf<Leaf> : UpdateShape<FieldAt<T, Head>, Rest, Leaf>; }
	: { [K in Head & keyof T]: Rest extends readonly [] ? ShapeLeaf<Leaf> : UpdateShape<FieldAt<T, Head>, Rest, Leaf>; }
	: unknown;
type UpdateOperation<R extends object, Path extends readonly [string, ...string[]], Leaf, Out> = <T extends object>(
	record: T & (UpdateShape<T, Path, Leaf> | UpdateContext<R, Path, Leaf>) & UpdateGuard<T, Path, Leaf>,
) => Updated<T, Path, Out>;
type MaybeValue<T> = T extends CoreMaybe.Some<infer A> ? A : never;
type ResultValue<T> = T extends CoreResult.Ok<infer A> ? A : never;
type ResultError<T> = T extends CoreResult.Err<infer E> ? E : never;
type MaybeFieldsOf<T> = T extends unknown ? NonNullable<T[RecKey<T>]> : never;
type Simplify<T> = { [K in keyof T]: T[K]; };
type SequenceResultOutput<T> = T extends unknown
	? Simplify<
		& {
			readonly [
				K in RecKey<T> as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K
			]: ResultValue<T[K]>;
		}
		& {
			readonly [
				K in RecKey<T> as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K : never
			]?: ResultValue<NonNullable<T[K]>>;
		}
	>
	: never;
type SequenceResultError<T> = T extends unknown ? ResultError<NonNullable<T[RecKey<T>]>> : never;
type SequenceMaybeOutput<T> = T extends unknown
	? Simplify<
		& {
			readonly [
				K in RecKey<T> as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K
			]: MaybeValue<T[K]>;
		}
		& {
			readonly [
				K in RecKey<T> as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K : never
			]?: MaybeValue<NonNullable<T[K]>>;
		}
	>
	: never;

// =============================================================================
// Private Helpers & Traverse/Sequence Implementations
// =============================================================================
const _isNonEmpty = <T extends object>(record: T): record is T & NonEmptyRecord<RecordValue<T>, `${RecKey<T>}`> =>
	Object.keys(record).length > 0;

const _setKey = <A>(record: Record<string, A>, key: string, value: A): void => {
	if (key === "__proto__") {
		Object.defineProperty(record, key, { value, writable: true, enumerable: true, configurable: true });
	} else {
		record[key] = value;
	}
};

function traverseMaybe<R extends object, B, A = object extends R ? unknown : RecordValue<R>>(
	transform: (value: A) => CoreMaybe<B>,
): {
	<T extends object>(record: EntriesOf<T, A>): CoreMaybe<MappedRecord<T, B>>;
	(record: Context<R, A>): CoreMaybe<MappedRecord<R, B>>;
};
function traverseMaybe<A, B>(transform: (value: A) => CoreMaybe<B>) {
	return (record: object) => {
		const recordKeys = Object.keys(record);
		if (recordKeys.length === 0) {
			return { kind: "Some" as const, value: {} };
		}
		const result: Record<string, B> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const key = recordKeys[i];
			const maybeVal = transform((record as Readonly<Record<string, A>>)[key]);
			if (maybeVal.kind === "None") {
				return maybeVal;
			}
			_setKey(result, key, maybeVal.value);
		}
		return { kind: "Some" as const, value: result };
	};
}

/**
 * Sequences a record of Maybes into a single Maybe of a record.
 *
 * Combines own enumerable string and numeric keys in key order and stops at the first `None`.
 * Symbol keys are ignored. A field whose value is `undefined` is skipped and typed optional in
 * the output record.
 *
 * @see {@link Rec.sequence.Result} to sequence Results instead.
 *
 * @example
 * ```ts
 * Rec.sequence.Maybe({ a: Maybe.make.some(1), b: Maybe.make.none() }); // None
 * ```
 */
const sequenceMaybe = <T extends object = {}>(
	record: T & { readonly [K in RecKey<T>]?: CoreMaybe<unknown> | undefined; },
): CoreMaybe<SequenceMaybeOutput<T>> => {
	const result: Record<string, unknown> = {};
	const recordKeys = Object.keys(record);
	for (let i = 0; i < recordKeys.length; i++) {
		const key = recordKeys[i];
		const maybeVal = (record as Readonly<Record<string, CoreMaybe<unknown> | undefined>>)[key];
		if (maybeVal === undefined) {
			continue;
		}
		if (maybeVal.kind === "None") {
			return maybeVal as CoreMaybe<SequenceMaybeOutput<T>>;
		}
		_setKey(result, key, maybeVal.value);
	}
	return { kind: "Some", value: result } as CoreMaybe<SequenceMaybeOutput<T>>;
};

function traverseResult<R extends object, E = never, B = never, A = object extends R ? unknown : RecordValue<R>>(
	transform: (value: A) => CoreResult<E, B>,
): {
	<T extends object>(record: EntriesOf<T, A>): CoreResult<E, MappedRecord<T, B>>;
	(record: Context<R, A>): CoreResult<E, MappedRecord<R, B>>;
};
function traverseResult<E, A, B>(transform: (value: A) => CoreResult<E, B>) {
	return (record: object) => {
		const recordKeys = Object.keys(record);
		const result: Record<string, B> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const key = recordKeys[i];
			const res = transform((record as Readonly<Record<string, A>>)[key]);
			if (res.kind === "Err") {
				return res;
			}
			_setKey(result, key, res.value);
		}
		return { kind: "Ok" as const, value: result };
	};
}

/**
 * Sequences a record of Results into a single Result of a record.
 *
 * Combines own enumerable string and numeric keys in key order and stops at the first `Err`.
 * Symbol keys are ignored. A field whose value is `undefined` is skipped and typed optional in
 * the output record.
 *
 * @see {@link Rec.sequence.Maybe} to sequence Maybes instead.
 *
 * @example
 * ```ts
 * Rec.sequence.Result({ a: Result.make.ok(1), b: Result.make.err("bad") }); // Err("bad")
 * ```
 */
const sequenceResult = <T extends object = {}>(
	record: T & { readonly [K in RecKey<T>]?: CoreResult<unknown, unknown> | undefined; },
): CoreResult<SequenceResultError<T>, SequenceResultOutput<T>> => {
	type SequenceResult = CoreResult<SequenceResultError<T>, SequenceResultOutput<T>>;
	const result: Record<string, unknown> = {};
	const recordKeys = Object.keys(record);
	for (let i = 0; i < recordKeys.length; i++) {
		const key = recordKeys[i];
		const res = (record as Readonly<Record<string, CoreResult<unknown, unknown> | undefined>>)[key];
		if (res === undefined) {
			continue;
		}
		if (res.kind === "Err") {
			return res as unknown as SequenceResult;
		}
		_setKey(result, key, res.value);
	}
	return { kind: "Ok", value: result } as unknown as SequenceResult;
};

/**
 * Functional record/object utilities that compose well with pipe.
 * All functions are data-last and curried where applicable.
 *
 * @example
 * ```ts
 * pipe(
 *   { a: 1, b: 2, c: 3 },
 *   Rec.filter(n => n > 1),
 *   Rec.map(n => n * 10)
 * ); // { b: 20, c: 30 }
 * ```
 */
// --- Rec Module ---
/**
 * A branded type representing a record with at least one key-value pair.
 */

const RecIs = {
	/**
	 * Returns true if the record has no keys.
	 *
	 * @see {@link nonEmpty} for checking if a record has keys.
	 *
	 * @example
	 * ```ts
	 * Rec.is.empty({});       // true
	 * Rec.is.empty({ a: 1 }); // false
	 * ```
	 */
	empty: <T extends object>(record: T): boolean => Object.keys(record).length === 0,

	/**
	 * Type guard to check if a record is non-empty.
	 *
	 * @see {@link empty} for checking if a record has no keys.
	 *
	 * @example
	 * ```ts
	 * Rec.is.nonEmpty({ a: 1 }); // true
	 * Rec.is.nonEmpty({});       // false
	 * ```
	 */
	nonEmpty: _isNonEmpty,
};

function mapValues<A, B>(transform: (value: A) => B) {
	return (record: object) => {
		const recordKeys = Object.keys(record);
		const result: Record<string, B> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const key = recordKeys[i];
			_setKey(result, key, transform((record as Readonly<Record<string, A>>)[key]));
		}
		return result;
	};
}

/**
 * Transforms each value in a record. Declared keys stay on the result; an open dictionary returns
 * a `Rec.Sparse` record.
 *
 * @see {@link mapWithKey} for transforming values with key access.
 * @see {@link mapKeys} for transforming keys while preserving values.
 * @see {@link mapEntries} for transforming keys and values simultaneously.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.map(n => n * 2)); // { a: 2, b: 4 }
 * ```
 */
function map<R extends object, B, A = object extends R ? unknown : RecordValue<R>>(
	transform: (value: A) => B,
): MapOperation<R, A, B>;
function map<A, B>(transform: (value: A) => B) {
	return mapValues(transform);
}

/**
 * Maps each value in a record with a function returning a `Maybe`, keeping only `Some` values.
 * Returns a `Rec.Sparse` record because a key can be dropped.
 *
 * @see {@link filter} for filtering with a boolean predicate.
 *
 * @example
 * ```ts
 * pipe(
 *   { a: 1, b: 2, c: 3 },
 *   Rec.filterMap((n) => (n % 2 === 0 ? Maybe.make.some(n * 10) : Maybe.make.none()))
 * ); // { b: 20 }
 * ```
 */
const filterMap =
	<R extends object, B, A = object extends R ? unknown : RecordValue<R>>(
		transform: (value: A) => CoreMaybe<B>,
	): SelectOperation<R, A, Rec.Sparse<B>> =>
	<T extends object>(record: T): Rec.Sparse<B> => {
		const recordKeys = Object.keys(record);
		const result: Record<string, B> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const maybeVal = transform((record as Readonly<Record<string, A>>)[recordKeys[i]]);
			if (maybeVal.kind === "Some") {
				_setKey(result, recordKeys[i], maybeVal.value);
			}
		}
		return result as Rec.Sparse<B>;
	};

function mapKeyValues<A, B>(transform: (key: string, value: A) => B) {
	return (record: object) => {
		const recordKeys = Object.keys(record);
		const result: Record<string, B> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const key = recordKeys[i];
			_setKey(result, key, transform(key, (record as Readonly<Record<string, A>>)[key]));
		}
		return result;
	};
}

/**
 * Transforms each value in a record, also receiving the key. Declared keys stay on the result; an
 * open dictionary returns a `Rec.Sparse` record.
 *
 * @see {@link map} for transforming values without key access.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.mapWithKey((k, v) => `${k}:${v}`));
 * // { a: "a:1", b: "b:2" }
 * ```
 */
function mapWithKey<R extends object, B, A = object extends R ? unknown : RecordValue<R>>(
	transform: (key: string, value: A) => B,
): MapOperation<R, A, B>;
function mapWithKey<A, B>(transform: (key: string, value: A) => B) {
	return mapKeyValues(transform);
}

/**
 * Filters values in a record by a predicate. Returns a `Rec.Sparse` record because a key can be
 * dropped.
 *
 * @see {@link filterWithKey} for filtering values with key access.
 * @see {@link filterMap} for filtering and mapping in a single pass.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2, c: 3 }, Rec.filter(n => n > 1)); // { b: 2, c: 3 }
 * ```
 */
const filter =
	<R extends object, A = object extends R ? unknown : RecordValue<R>>(
		predicate: (value: A) => boolean,
	): SelectOperation<R, A, Rec.Sparse<A>> =>
	<T extends object>(record: T): Rec.Sparse<A> => {
		const recordKeys = Object.keys(record);
		const result: Record<string, A> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const key = recordKeys[i];
			const value = (record as Readonly<Record<string, A>>)[key];
			if (predicate(value)) {
				_setKey(result, key, value);
			}
		}
		return result as Rec.Sparse<A>;
	};

/**
 * Filters values in a record by a predicate that also receives the key. Returns a `Rec.Sparse`
 * record because a key can be dropped.
 *
 * @see {@link filter} for filtering values without key access.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2, c: 3 }, Rec.filterWithKey((k, v) => k !== "a" && v > 0));
 * // { b: 2, c: 3 }
 * ```
 */
const filterWithKey =
	<R extends object, A = object extends R ? unknown : RecordValue<R>>(
		predicate: (key: string, value: A) => boolean,
	): SelectOperation<R, A, Rec.Sparse<A>> =>
	<T extends object>(record: T): Rec.Sparse<A> => {
		const recordKeys = Object.keys(record);
		const result: Record<string, A> = {};
		for (let i = 0; i < recordKeys.length; i++) {
			const k = recordKeys[i];
			const v = (record as Readonly<Record<string, A>>)[k];
			if (predicate(k, v)) {
				_setKey(result, k, v);
			}
		}
		return result as Rec.Sparse<A>;
	};

/**
 * Looks up an own key, returning `Maybe`. A missing or inherited key returns `None`; an own key
 * stored with `undefined` returns `Some(undefined)`. A literal key that a closed record does not
 * declare is a compile error at the call site; a dynamic `string` key keeps the record's value
 * union because membership cannot be proven from the type.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.lookup("a")); // Some(1)
 * const open: Readonly<Record<string, number>> = { a: 1, b: 2 };
 * pipe(open, Rec.lookup("c")); // None
 * ```
 */
const lookup = <K extends string>(key: K): LookupOperation<K> =>
	((record: object): CoreMaybe<unknown> =>
		Object.hasOwn(record, key)
			? CoreMaybe.make.some((record as Record<string, unknown>)[key])
			: CoreMaybe.make.none()) as LookupOperation<K>;

/**
 * Returns enumerable string keys, including numeric keys converted to strings.
 *
 * @see {@link values} for extracting record values.
 * @see {@link entries} for extracting key-value pairs.
 *
 * @example
 * ```ts
 * Rec.keys({ a: 1, b: 2 }); // ["a", "b"]
 * ```
 */
const keys = <T extends object>(record: T): readonly (`${RecKey<T>}`)[] => Object.keys(record) as (`${RecKey<T>}`)[];

/**
 * Returns all values of a record.
 *
 * @see {@link keys} for extracting record keys.
 * @see {@link entries} for extracting key-value pairs.
 *
 * @example
 * ```ts
 * Rec.values({ a: 1, b: 2 }); // [1, 2]
 * ```
 */
const values = <T extends object>(record: T): readonly RecordValue<T>[] => Object.values(record) as RecordValue<T>[];

/**
 * Returns all key-value pairs of a record.
 *
 * @see {@link keys} for extracting record keys.
 * @see {@link values} for extracting record values.
 *
 * @example
 * ```ts
 * Rec.entries({ a: 1, b: 2 }); // [["a", 1], ["b", 2]]
 * ```
 */
const entries = <T extends object>(record: T): readonly (readonly [`${RecKey<T>}`, RecordValue<T>])[] =>
	Object.entries(record) as unknown as (readonly [`${RecKey<T>}`, RecordValue<T>])[];

// --- from ---
const RecFrom = {
	/**
	 * Creates a `Rec.Sparse` record from key-value pairs.
	 *
	 * @example
	 * ```ts
	 * Rec.from.entries([["a", 1], ["b", 2]]); // { a: 1, b: 2 }
	 * ```
	 */
	entries: <A>(pairs: readonly (readonly [string, A])[]): Rec.Sparse<A> => Object.fromEntries(pairs) as Rec.Sparse<A>,
};

/**
 * Groups elements of an array into a `Rec.Sparse` record keyed by the result of `keyBy`. Each key
 * maps to the array of elements that produced it, in insertion order; only produced keys are present.
 *
 * Unlike `Dict.groupBy`, keys are always strings. Use `Dict.groupBy` when you need non-string
 * keys or want to avoid the plain-object prototype chain.
 *
 * @example
 * ```ts
 * pipe(
 *   ["apple", "avocado", "banana", "blueberry"],
 *   Rec.groupBy(s => s[0]),
 * ); // { a: ["apple", "avocado"], b: ["banana", "blueberry"] }
 * ```
 */
const groupBy = <A>(keyBy: (item: A) => string) => (items: readonly A[]): Rec.Sparse<readonly A[]> => {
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
	return result as Rec.Sparse<A[]>;
};

/**
 * Picks requested own keys. A key from a string or numeric index signature stays optional unless
 * explicitly declared.
 *
 * @see {@link omit} for removing specific keys from a record.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2, c: 3 }, Rec.pick("a", "c")); // { a: 1, c: 3 }
 * ```
 */
const pick =
	<const Keys extends readonly string[]>(...pickedKeys: Keys) => <A extends object>(record: A): Picked<A, Keys> => {
		const result = {} as Picked<A, Keys>;
		for (let i = 0; i < pickedKeys.length; i++) {
			const key = pickedKeys[i];
			if (Object.hasOwn(record, key)) {
				_setKey(result as Record<string, unknown>, key, (record as Record<string, unknown>)[key]);
			}
		}
		return result;
	};

/**
 * Omits matching string and numeric keys. Only enumerable string properties are copied. A key from
 * an index signature stays optional because the key is not guaranteed to be present. A key chosen
 * at runtime from a union of names, or a dynamic key list, stays optional on the result rather than
 * being removed, because another call may keep it.
 *
 * @see {@link pick} for retaining only specific keys from a record.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2, c: 3 }, Rec.omit("b")); // { a: 1, c: 3 }
 * ```
 */
const omit =
	<const Keys extends readonly string[]>(...omittedKeys: Keys) => <A extends object>(record: A): Omitted<A, Keys> => {
		const omitSet = new Set<string>(omittedKeys);
		const result = {} as Record<string, unknown>;
		const recKeys = Object.keys(record);
		for (let i = 0; i < recKeys.length; i++) {
			const key = recKeys[i];
			if (!omitSet.has(key)) {
				_setKey(result, key, (record as Record<string, unknown>)[key]);
			}
		}
		return result as Omitted<A, Keys>;
	};

/**
 * Merges two records. Values from the second record take precedence. A dynamic overlay keeps base
 * fields required and widens their value type where an override is possible.
 *
 * @see {@link mergeWith} for merging records with custom collision resolution.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.merge({ b: 3, c: 4 })); // { a: 1, b: 3, c: 4 }
 * ```
 */
const merge = <const O extends object>(other: O) => <M extends object>(record: M): Merged<M, O> =>
	({ ...record, ...other }) as Merged<M, O>;

// A possible override can change the value of an existing field, but cannot remove it.
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K; }[keyof T];
type MergeFields<M, O> =
	& {
		readonly [K in RequiredKeys<Named<M>> | RequiredKeys<Named<O>>]: K extends RequiredKeys<Named<O>> ? Named<O>[K]
			: Lookup<M, K> | Lookup<O, K>;
	}
	& {
		readonly [K in Exclude<keyof Named<M> | keyof Named<O>, RequiredKeys<Named<M>> | RequiredKeys<Named<O>>> & string]?:
			| Lookup<M, K>
			| Lookup<O, K>;
	};
type Merged<M, O> = M extends unknown
	? O extends unknown
		? string extends keyof M | keyof O
			? Readonly<Partial<Record<string, RecordValue<M> | RecordValue<O>>>> & MergeFields<M, O>
		: Simplify<MergeFields<M, O>>
	: never
	: never;

type MergedValues<M, O, A> = string extends keyof M | keyof O
	? Rec.Sparse<A> & Readonly<Record<RequiredKeys<Named<M>> | RequiredKeys<Named<O>>, A>>
	: MappedRecord<Merged<M, O>, A>;
const _mergeWithRecords = <A>(
	combine: (first: A, second: A) => A,
	first: Readonly<Record<string, A>>,
	second: Readonly<Record<string, A>>,
): Rec.Sparse<A> => {
	const result: Record<string, A> = { ...first };
	const secondKeys = Object.keys(second);
	for (let i = 0; i < secondKeys.length; i++) {
		const key = secondKeys[i];
		const value = second[key];
		if (Object.hasOwn(result, key)) {
			_setKey(result, key, combine(result[key], value));
		} else {
			_setKey(result, key, value);
		}
	}
	return result as Rec.Sparse<A>;
};

/**
 * Merges two records using a custom combination function on key collisions.
 * Supports both uncurried `Rec.mergeWith(combine)(first, second)` and curried `pipe(first, Rec.mergeWith(combine)(second))`.
 * Fields guaranteed by either input stay required; an open dictionary yields a `Rec.Sparse` record.
 *
 * The combine callback's parameter types must be explicit: TypeScript cannot infer them across
 * the two curried record arguments.
 *
 * @see {@link merge} for shallow merging with right-precedence.
 *
 * @example
 * ```ts
 * const combineStats = Rec.mergeWith((a: number, b: number) => a + b);
 * combineStats({ a: 1, b: 2 }, { b: 3, c: 4 }); // { a: 1, b: 5, c: 4 }
 * pipe({ a: 1, b: 2 }, combineStats({ b: 3, c: 4 })); // { a: 1, b: 5, c: 4 }
 * ```
 */
function mergeWith<A>(
	combine: (first: A, second: A) => A,
): {
	<O extends object>(second: EntriesOf<O, A>): <M extends object>(first: EntriesOf<M, A>) => MergedValues<M, O, A>;
	<M extends object, O extends object>(first: EntriesOf<M, A>, second: EntriesOf<O, A>): MergedValues<M, O, A>;
};
function mergeWith<A>(
	combine: (first: A, second: A) => A,
): (arg1: Readonly<Record<string, A>>, arg2?: Readonly<Record<string, A>>) => any {
	return (arg1: Readonly<Record<string, A>>, arg2?: Readonly<Record<string, A>>): any => {
		if (arg2 !== undefined) {
			return _mergeWithRecords(combine, arg1, arg2);
		}
		return (first: Readonly<Record<string, A>>): Rec.Sparse<A> => _mergeWithRecords(combine, first, arg1);
	};
}

/**
 * Returns the number of keys in a record.
 *
 * @example
 * ```ts
 * Rec.size({ a: 1, b: 2 }); // 2
 * ```
 */
const size = <T extends object>(record: T): number => Object.keys(record).length;

/**
 * Transforms each key while preserving values, returning a `Rec.Sparse` record.
 * If two keys map to the same new key, the last one wins.
 *
 * @see {@link map} for transforming values.
 * @see {@link mapEntries} for transforming keys and values simultaneously.
 *
 * @example
 * ```ts
 * pipe({ firstName: "Alice", lastName: "Smith" }, Rec.mapKeys(k => k.toUpperCase()));
 * // { FIRSTNAME: "Alice", LASTNAME: "Smith" }
 * ```
 */
const mapKeys = (transform: (key: string) => string) => <T extends object>(record: T): Rec.Sparse<RecordValue<T>> => {
	type A = RecordValue<T>;
	const recKeys = Object.keys(record);
	if (recKeys.length === 0) {
		return record as Rec.Sparse<A>;
	}
	const result: Record<string, A> = {};
	for (let i = 0; i < recKeys.length; i++) {
		const k = recKeys[i];
		_setKey(result, transform(k), (record as Readonly<Record<string, A>>)[k]);
	}
	return result as Rec.Sparse<A>;
};

/**
 * Removes all `None` values from a `Record<string, Maybe<A>>`, returning a native `Rec.Sparse<A>`.
 * Useful when building records from fallible lookups. Own enumerable string and numeric keys are
 * processed; symbol keys are ignored, and a field whose value is `undefined` is skipped.
 *
 * @example
 * ```ts
 * Rec.compact({ a: Maybe.make.some(1), b: Maybe.make.none(), c: Maybe.make.some(3) });
 * // { a: 1, c: 3 }
 * ```
 */
const compact = <T extends object = {}>(
	record: T & { readonly [K in RecKey<T>]?: CoreMaybe<unknown> | undefined; },
): Rec.Sparse<MaybeValue<MaybeFieldsOf<T>>> => {
	const recKeys = Object.keys(record);
	if (recKeys.length === 0) {
		return {} as Rec.Sparse<MaybeValue<MaybeFieldsOf<T>>>;
	}
	const result: Record<string, unknown> = {};
	for (let i = 0; i < recKeys.length; i++) {
		const k = recKeys[i];
		const v = (record as Record<string, CoreMaybe<unknown> | undefined>)[k];
		if (v !== undefined && v.kind === "Some") {
			_setKey(result, k, v.value);
		}
	}
	return result as Rec.Sparse<MaybeValue<MaybeFieldsOf<T>>>;
};

/**
 * Transforms key and value pairs simultaneously, returning a `Rec.Sparse` record.
 *
 * @see {@link map} for transforming values.
 * @see {@link mapKeys} for transforming keys.
 *
 * @example
 * ```ts
 * pipe(
 *   { a: 1, b: 2 },
 *   Rec.mapEntries((k, v) => [k.toUpperCase(), v * 10])
 * ); // { A: 10, B: 20 }
 * ```
 */
const mapEntries =
	<R extends object, K2 extends string, B, A = object extends R ? unknown : RecordValue<R>>(
		transform: (key: string, value: A) => readonly [K2, B],
	): SelectOperation<R, A, Rec.Sparse<B, K2>> =>
	<T extends object>(record: T): Rec.Sparse<B, K2> => {
		const recKeys = Object.keys(record);
		if (recKeys.length === 0) {
			return {} as Rec.Sparse<B, K2>;
		}
		const result = {} as Record<K2, B>;
		for (let i = 0; i < recKeys.length; i++) {
			const k = recKeys[i];
			const [newKey, newVal] = transform(k, (record as Readonly<Record<string, A>>)[k]);
			_setKey(result, newKey, newVal);
		}
		return result as Rec.Sparse<B, K2>;
	};

/**
 * Immutably updates a nested value. The callback receives None for a missing path and Some for an
 * own leaf, even if its value is undefined. Missing intermediate objects are created. The result
 * keeps every unaffected field and types the changed path from the callback's return value.
 * Annotate the callback parameter whenever it reads the payload — `(age: Maybe<number>) => ...` —
 * because the record arrives after the operation is built, so an unannotated parameter is
 * `Maybe<never>`; a reusable operation (`const trim = Rec.updateIn(["contact", "name"], ...)`)
 * behaves the same way and works both called directly and passed to `pipe`. A callback that
 * ignores its argument (`() => "anon"`) infers the leaf type from the record itself. An optional
 * leaf includes undefined because a present `undefined` value arrives as `Some(undefined)`.
 *
 * @example
 * ```ts
 * pipe(
 *   { user: { profile: { age: 30 } } },
 *   Rec.updateIn(["user", "profile", "age"], (age: Maybe<number>) => Maybe.getOrElse(() => 0)(age) + 1)
 * ); // { user: { profile: { age: 31 } } }
 * ```
 */
const updateIn = <
	const Path extends readonly [string, ...string[]],
	Out,
	R extends object = never,
	Leaf = PathValue<R, Path>,
>(path: Path, transform: (value: CoreMaybe<Leaf>) => Out): UpdateOperation<R, Path, Leaf, Out> => {
	const updateNode = (obj: unknown, pathKeys: readonly string[]): unknown => {
		const [head, ...tail] = pathKeys;
		const current = (obj && typeof obj === "object" ? obj : {}) as Record<string, unknown>;
		const result = (Array.isArray(current) ? current.slice() : { ...current }) as Record<string, unknown>;
		const present = Object.hasOwn(current, head);
		if (tail.length === 0) {
			_setKey(result, head, transform(present ? CoreMaybe.make.some(current[head] as Leaf) : CoreMaybe.make.none()));
			return result;
		}
		_setKey(result, head, updateNode(present ? current[head] : undefined, tail));
		return result;
	};
	return ((record: object) => updateNode(record, path)) as unknown as UpdateOperation<R, Path, Leaf, Out>;
};

const RecTo = {
	/**
	 * Converts a record to a ReadonlyMap.
	 *
	 * @example
	 * ```ts
	 * Rec.to.Dict({ a: 1, b: 2 }); // ReadonlyMap { "a" => 1, "b" => 2 }
	 * ```
	 */
	Dict: <T extends object>(record: T): ReadonlyMap<`${RecKey<T>}`, RecordValue<T>> => Dict.from.entries(entries(record)),
};

const RecNonEmpty = {
	/**
	 * Creates a NonEmptyRecord containing a single key-value entry.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.singleton("key", 42); // { key: 42 }
	 * ```
	 */
	singleton: <K extends string, A>(key: K, value: A): Singleton<A, K> => ({ [key]: value }) as Singleton<A, K>,

	from: {
		/**
		 * Refines a standard record to a NonEmptyRecord, returning `Some` if it has keys, `None` otherwise.
		 *
		 * @example
		 * ```ts
		 * Rec.NonEmpty.from.record({ a: 1 }); // Some({ a: 1 })
		 * Rec.NonEmpty.from.record({});       // None
		 * ```
		 */
		record: <T extends object>(record: T): CoreMaybe<NonEmptyRecord<RecordValue<T>, `${RecKey<T>}`>> =>
			_isNonEmpty(record) ? CoreMaybe.make.some(record) : CoreMaybe.make.none(),
	},

	/**
	 * Returns all keys of a non-empty record as a NonEmptyArr.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.keys(Rec.NonEmpty.singleton("a", 1)); // ["a"]
	 * ```
	 */
	keys: <T extends Brand<InternalNonEmpty<"Rec">, object>>(record: T): NonEmptyArr<`${RecKey<T>}`> =>
		keys(record) as NonEmptyArr<`${RecKey<T>}`>,

	/**
	 * Returns all values of a non-empty record as a NonEmptyArr.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.values(Rec.NonEmpty.singleton("a", 1)); // [1]
	 * ```
	 */
	values: <T extends Brand<InternalNonEmpty<"Rec">, object>>(record: T): NonEmptyArr<NonEmptyValue<T>> =>
		values(record) as NonEmptyArr<NonEmptyValue<T>>,

	/**
	 * Returns all entries of a non-empty record as a NonEmptyArr.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.entries(Rec.NonEmpty.singleton("a", 1)); // [["a", 1]]
	 * ```
	 */
	entries: <T extends Brand<InternalNonEmpty<"Rec">, object>>(
		record: T,
	): NonEmptyArr<readonly [`${RecKey<T>}`, NonEmptyValue<T>]> =>
		entries(record) as unknown as NonEmptyArr<readonly [`${RecKey<T>}`, NonEmptyValue<T>]>,

	/**
	 * Reduces the values of a non-empty record using the first value as the initial accumulator.
	 *
	 * @example
	 * ```ts
	 * const totals = Rec.NonEmpty.from.record({ a: 1, b: 2 });
	 * if (Maybe.is.some(totals)) pipe(totals.value, Rec.NonEmpty.reduce((x: number, y: number) => x + y)); // 3
	 * ```
	 */
	reduce: <A>(reducer: (accumulator: A, value: A) => A) => <K extends string>(record: NonEmptyRecord<A, K>): A => {
		const vals = Object.values(record) as readonly A[];
		let [acc] = vals;
		for (let i = 1; i < vals.length; i++) {
			acc = reducer(acc, vals[i]);
		}
		return acc;
	},

	/**
	 * Transforms each value of a non-empty record, preserving non-emptiness. A literal key stays
	 * required on the result, and a choice of keys keeps each possible shape. A reusable operation
	 * works both called directly and passed to `pipe`, and a callback that ignores its argument
	 * infers the record's value type from the record.
	 *
	 * @example
	 * ```ts
	 * pipe(Rec.NonEmpty.singleton("a", 1), Rec.NonEmpty.map(n => n * 2)); // { a: 2 }
	 * ```
	 */
	map: <B, R extends NonEmptyBrand = never, A = [R] extends [never] ? unknown : NonEmptyPayload<R>>(
		transform: (value: A) => B,
	): NonEmptyMapOperation<R, A, B> =>
		((record: object) => mapValues(transform)(record)) as unknown as NonEmptyMapOperation<R, A, B>,

	/**
	 * Transforms each value of a non-empty record with key access, preserving non-emptiness. A
	 * literal key stays required on the result, and a choice of keys keeps each possible shape. A
	 * reusable operation works both called directly and passed to `pipe`.
	 *
	 * @example
	 * ```ts
	 * pipe(Rec.NonEmpty.singleton("a", 1), Rec.NonEmpty.mapWithKey((k, v) => `${k}:${v}`));
	 * // { a: "a:1" }
	 * ```
	 */
	mapWithKey: <B, R extends NonEmptyBrand = never, A = [R] extends [never] ? unknown : NonEmptyPayload<R>>(
		transform: (key: string, value: A) => B,
	): NonEmptyMapOperation<R, A, B> =>
		((record: object) => mapKeyValues(transform)(record)) as unknown as NonEmptyMapOperation<R, A, B>,
};

// =============================================================================
// Public Export
// =============================================================================
export const Rec = {
	is: RecIs,
	from: RecFrom,
	to: RecTo,
	map,
	filterMap,
	mapWithKey,
	filter,
	filterWithKey,
	lookup,
	keys,
	values,
	entries,
	groupBy,
	pick,
	omit,
	merge,
	mergeWith,
	size,
	mapKeys,
	compact,
	mapEntries,
	updateIn,
	/**
	 * Maps record values to an effectful container and aggregates the results into a record.
	 */
	traverse: { Maybe: traverseMaybe, Result: traverseResult },
	/**
	 * Sequences a record of effectful containers into a container of record.
	 */
	sequence: { Maybe: sequenceMaybe, Result: sequenceResult },
	/**
	 * Utilities for working with guaranteed non-empty records (`NonEmptyRecord`).
	 */
	NonEmpty: RecNonEmpty,
};

export namespace Rec {
	/**
	 * A native record with dynamic keys. Only entries that exist have a value of type A: a direct
	 * read yields `A | undefined`, and `Rec.lookup` separates an absent key from a present `undefined`.
	 * The present-entry marker lives on a private symbol, so a domain value with a field named
	 * `present` is not mistaken for a marker, and an arbitrary symbol property is admitted as
	 * `unknown` because it may carry any value.
	 */
	export type Sparse<A, K extends string = string> = Readonly<Partial<Record<K, A>>> & {
		readonly [entryBrand]?: Entry<A>;
		readonly [key: symbol]: unknown;
	};
	/** A non-empty record: at least one key is present. */
	export type NonEmpty<A, K extends string = string> = NonEmptyRecord<A, K>;
}
