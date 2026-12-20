// =============================================================================
// Imports
// =============================================================================
import { Maybe as CoreMaybe } from "../Core/Maybe.ts";
import { Result as CoreResult } from "../Core/Result.ts";
import type { Brand } from "../Types/Brand.ts";
import { Dict } from "./Dict.ts";

// =============================================================================
// Types
// =============================================================================
// The brand payload carries the value type on a private marker so an open record's value type
// stays exact: the `Partial` index alone cannot tell `A` apart from `A | undefined`. The marker is
// required so conditional inference keeps an explicit `undefined` in `A`.
declare const nonEmptyValueBrand: unique symbol;
// Generated dictionaries carry a present-entry marker on a private symbol so a value stored with
// `undefined` stays distinguishable from an absent key without colliding with a domain value that
// happens to have a field of the same name. The marker is optional because an ordinary record has
// no entry at the carrier key, and the symbol index admits arbitrary symbol properties so a record
// carrying unrelated symbols still satisfies the type.
declare const entryBrand: unique symbol;
// A literal key absent from a closed record is rejected at the application site; an arbitrary
// string key keeps the value union because the record cannot prove membership.
type MissingLookupKey<T, K extends string> = {
	readonly __missingKey: {
		readonly key: K;
		readonly recordKeys: `${(T extends unknown ? keyof T & (string | number) : never)}`;
	};
};
type DefiniteOmitted<Keys extends readonly string[]> = Keys extends
	readonly [infer Head extends string, ...infer Rest extends readonly string[]]
	? (string extends Head ? false
		: [Head] extends
			[(Head extends unknown ? (x: Head) => void : never) extends (x: infer Intersection) => void ? Intersection : never]
			? true
		: false) extends true ? Head | DefiniteOmitted<Rest> : DefiniteOmitted<Rest>
	: Keys extends readonly [] ? never
	: never;
type Picked<T, Keys extends readonly string[], Selected extends string = never> = Keys extends
	readonly [infer Head extends string, ...infer Rest extends string[]]
	? string extends Head ? Partial<{ [SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF]; }>
	: Head extends unknown ? Picked<T, Rest, Selected | Head>
	: never
	: number extends Keys["length"]
		? Partial<
			(T extends unknown
				? (T extends unknown
					? [
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? false : true
					: never) extends true
					? Rec.Sparse<
						(T extends unknown
							? ([
								([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
									? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
									: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
										? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
									: never),
							] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
								: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
									? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
									: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
										? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
									: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
								: T[(T extends unknown ? keyof T & (string | number) : never)])
							: never),
						Keys[number]
					>
				: (
					& Pick<
						{
							[
								NF in keyof { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; } as NF extends
									string | number ? `${NF}` : never
							]: { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; }[NF];
						},
						& Keys[number]
						& keyof {
							[
								NF in keyof { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; } as NF extends
									string | number ? `${NF}` : never
							]: { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; }[NF];
						}
					>
					& Partial<
						Pick<
							{ [SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF]; },
							& Exclude<
								Keys[number],
								keyof {
									[
										NF in keyof { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; }[NF];
								}
							>
							& keyof {
								[SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF];
							}
						>
					>
				) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
				: never
				: never)
		>
	: (T extends unknown
		? (T extends unknown
			? [
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? false : true
			: never) extends true
			? Rec.Sparse<
				(T extends unknown
					? ([
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
						: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: T[(T extends unknown ? keyof T & (string | number) : never)])
					: never),
				Selected
			>
		: (
			& Pick<
				{
					[
						NF in keyof { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; } as NF extends
							string | number ? `${NF}` : never
					]: { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; }[NF];
				},
				& Selected
				& keyof {
					[
						NF in keyof { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; } as NF extends
							string | number ? `${NF}` : never
					]: { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; }[NF];
				}
			>
			& Partial<
				Pick<
					{ [SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF]; },
					& Exclude<
						Selected,
						keyof {
							[
								NF in keyof { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; } as NF extends
									string | number ? `${NF}` : never
							]: { [KN in keyof T as {} extends Record<KN, unknown> ? never : KN]: T[KN]; }[NF];
						}
					>
					& keyof {
						[SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF];
					}
				>
			>
		) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
		: never
		: never);
type Updated<T, Path extends readonly string[], Out> = [T] extends [never]
	? Path extends readonly [infer Head extends string, ...infer Rest extends readonly string[]]
		? { [UK in Head]: Rest extends readonly [] ? Out : Updated<{}, Rest, Out>; }
	: Out
	: T extends object
		? Path extends readonly [infer Head extends string, ...infer Rest extends readonly string[]]
			? (
				& Omit<{ [SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF]; }, Head>
				& {
					[UK in Head]: Rest extends readonly [] ? Out
						: Updated<
							(string extends Head
								? (T extends object
									? (T extends unknown
										? ([
											([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
											: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: T[(T extends unknown ? keyof T & (string | number) : never)])
										: never)
									: never)
								: T extends object ? T[
										(
											| Head
											| (Head extends `${infer N extends number}` ? `${N}` extends Head ? N : Head : Head)
										) & keyof T
									]
								: never),
							Rest,
							Out
						>;
				}
			) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; } : never
		: Out
	: Path extends readonly [infer Head extends string, ...infer Rest extends readonly string[]]
		? { [UK in Head]: Rest extends readonly [] ? Out : Updated<{}, Rest, Out>; }
	: Out;
type PathValue<T, Path extends readonly string[]> = Path extends
	readonly [infer Head extends string, ...infer Rest extends string[]]
	? PathValue<
		(string extends Head
			? (T extends object
				? (T extends unknown
					? ([
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
						: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: T[(T extends unknown ? keyof T & (string | number) : never)])
					: never)
				: never)
			: T extends object ? T[
					(
						| Head
						| (Head extends `${infer N extends number}` ? `${N}` extends Head ? N : Head : Head)
					) & keyof T
				]
			: never),
		Rest
	>
	: Path extends readonly [] ? T
	: unknown;
// A leaf that can hold a value the callback's annotation does not admit is rejected with a marker
// naming the record's leaf type and the callback's type, instead of collapsing to `never`.
type UpdateShape<T, Path extends readonly string[], Leaf> = Path extends
	readonly [infer Head extends string, ...infer Rest extends string[]]
	? {} extends Pick<T, Head & keyof T>
		? {
			[US in Head & keyof T]?: Rest extends readonly []
				? ([unknown] extends [Leaf] ? unknown : [Leaf] extends [never] ? unknown : Leaf)
				: UpdateShape<
					(string extends Head
						? (T extends object
							? (T extends unknown
								? ([
									([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
										? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
										: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
											? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
										: never),
								] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
									: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
										? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
										: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
											? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
										: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
									: T[(T extends unknown ? keyof T & (string | number) : never)])
								: never)
							: never)
						: T extends object ? T[
								(
									| Head
									| (Head extends `${infer N extends number}` ? `${N}` extends Head ? N : Head : Head)
								) & keyof T
							]
						: never),
					Rest,
					Leaf
				>;
		}
	: {
		[US in Head & keyof T]: Rest extends readonly []
			? ([unknown] extends [Leaf] ? unknown : [Leaf] extends [never] ? unknown : Leaf)
			: UpdateShape<
				(string extends Head
					? (T extends object
						? (T extends unknown
							? ([
								([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
									? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
									: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
										? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
									: never),
							] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
								: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
									? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
									: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
										? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
									: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
								: T[(T extends unknown ? keyof T & (string | number) : never)])
							: never)
						: never)
					: T extends object ? T[
							(
								| Head
								| (Head extends `${infer N extends number}` ? `${N}` extends Head ? N : Head : Head)
							) & keyof T
						]
					: never),
				Rest,
				Leaf
			>;
	}
	: unknown;

// =============================================================================
// Private Helpers & Traverse/Sequence Implementations
// =============================================================================
const _isNonEmpty = <T extends object>(
	record: T,
): record is
	& T
	& Brand<
		"NonEmptyRec",
		(string extends (`${(T extends unknown ? keyof T & (string | number) : never)}`)
			? Readonly<
				Partial<
					Record<
						string,
						(T extends unknown
							? ([
								([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
									? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
									: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
										? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
									: never),
							] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
								: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
									? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
									: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
										? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
									: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
								: T[
									(T extends unknown ? keyof T & (string | number) : never)
								])
							: never)
					>
				>
			>
			: Readonly<
				Record<
					(`${(T extends unknown ? keyof T & (string | number) : never)}`),
					(T extends unknown
						? ([
							([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? T[
								(T extends unknown ? keyof T & (string | number) : never)
							]
							: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: T[(T extends unknown ? keyof T & (string | number) : never)])
						: never)
				>
			>) & {
			readonly [nonEmptyValueBrand]: T extends unknown
				? ([
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
					: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: T[(T extends unknown ? keyof T & (string | number) : never)])
				: never;
		}
	> => Object.keys(record).length > 0;

const _setKey = <A>(record: Record<string, A>, key: string, value: A): void => {
	if (key === "__proto__") {
		Object.defineProperty(record, key, { value, writable: true, enumerable: true, configurable: true });
	} else {
		record[key] = value;
	}
};

function traverseMaybe<
	R extends object,
	B,
	A = object extends R ? unknown
		: (R extends unknown
			? ([
				([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
				: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: R[(R extends unknown ? keyof R & (string | number) : never)])
			: never),
>(
	transform: (value: A) => CoreMaybe<B>,
): {
	<T extends object>(
		record:
			& T
			& ((T extends unknown
				? ([
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? T[
						(T extends unknown ? keyof T & (string | number) : never)
					]
					: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: T[
						(T extends unknown ? keyof T & (string | number) : never)
					])
				: never) extends A ? unknown : never),
	): CoreMaybe<
		(T extends unknown
			? (T extends unknown
				? [
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? false : true
				: never) extends true ? Rec.Sparse<B, (T extends unknown ? keyof T & (string | number) : never) & string>
			: string extends keyof T ? Rec.Sparse<B>
			: { readonly [MappedKey in keyof T as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
			: never)
	>;
	(
		record: object extends R ? never
			: (
				& R
				& ((R extends unknown
					? ([
						([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? R[
							(R extends unknown ? keyof R & (string | number) : never)
						]
						: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: R[(R extends unknown ? keyof R & (string | number) : never)])
					: never) extends A ? unknown : never)
			),
	): CoreMaybe<
		(R extends unknown
			? (R extends unknown
				? [
					([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? false : true
				: never) extends true ? Rec.Sparse<B, (R extends unknown ? keyof R & (string | number) : never) & string>
			: string extends keyof R ? Rec.Sparse<B>
			: { readonly [MappedKey in keyof R as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
			: never)
	>;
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
 * @see {@link Rec | Rec.sequence.Result} to sequence Results instead.
 *
 * @example
 * ```ts
 * Rec.sequence.Maybe({ a: Maybe.make.some(1), b: Maybe.make.none() }); // None
 * ```
 */
const sequenceMaybe = <T extends object = {}>(
	record:
		& T
		& { readonly [K in (T extends unknown ? keyof T & (string | number) : never)]?: CoreMaybe<unknown> | undefined; },
): CoreMaybe<
	(T extends unknown ? (
			& {
				readonly [
					SR in (T extends unknown ? keyof T & (string | number) : never) as {} extends Record<SR, unknown> ? never
						: undefined extends T[SR] ? never
						: SR
				]:
					(T[SR] extends infer MaybeValueBranch
						? (MaybeValueBranch extends CoreMaybe.Some<infer MaybePayload> ? MaybePayload : never)
						: never);
			}
			& {
				readonly [
					SR in (T extends unknown ? keyof T & (string | number) : never) as {} extends Record<SR, unknown> ? SR
						: undefined extends T[SR] ? SR
						: never
				]?:
					(NonNullable<T[SR]> extends infer MaybeValueBranch
						? (MaybeValueBranch extends CoreMaybe.Some<infer MaybePayload> ? MaybePayload : never) : never);
			}
		) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
		: never
		: never)
> => {
	type SequenceMaybe = ReturnType<typeof sequenceMaybe<T>>;
	const result: Record<string, unknown> = {};
	const recordKeys = Object.keys(record);
	for (let i = 0; i < recordKeys.length; i++) {
		const key = recordKeys[i];
		const maybeVal = (record as Readonly<Record<string, CoreMaybe<unknown> | undefined>>)[key];
		if (maybeVal === undefined) {
			continue;
		}
		if (maybeVal.kind === "None") {
			return maybeVal as SequenceMaybe;
		}
		_setKey(result, key, maybeVal.value);
	}
	return { kind: "Some", value: result } as SequenceMaybe;
};

function traverseResult<
	R extends object,
	E = never,
	B = never,
	A = object extends R ? unknown
		: (R extends unknown
			? ([
				([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
				: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: R[(R extends unknown ? keyof R & (string | number) : never)])
			: never),
>(
	transform: (value: A) => CoreResult<E, B>,
): {
	<T extends object>(
		record:
			& T
			& ((T extends unknown
				? ([
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? T[
						(T extends unknown ? keyof T & (string | number) : never)
					]
					: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: T[
						(T extends unknown ? keyof T & (string | number) : never)
					])
				: never) extends A ? unknown : never),
	): CoreResult<
		E,
		(T extends unknown
			? (T extends unknown
				? [
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? false : true
				: never) extends true ? Rec.Sparse<B, (T extends unknown ? keyof T & (string | number) : never) & string>
			: string extends keyof T ? Rec.Sparse<B>
			: { readonly [MappedKey in keyof T as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
			: never)
	>;
	(
		record: object extends R ? never
			: (
				& R
				& ((R extends unknown
					? ([
						([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? R[
							(R extends unknown ? keyof R & (string | number) : never)
						]
						: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: R[(R extends unknown ? keyof R & (string | number) : never)])
					: never) extends A ? unknown : never)
			),
	): CoreResult<
		E,
		(R extends unknown
			? (R extends unknown
				? [
					([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? false : true
				: never) extends true ? Rec.Sparse<B, (R extends unknown ? keyof R & (string | number) : never) & string>
			: string extends keyof R ? Rec.Sparse<B>
			: { readonly [MappedKey in keyof R as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
			: never)
	>;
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
 * @see {@link Rec | Rec.sequence.Maybe} to sequence Maybes instead.
 *
 * @example
 * ```ts
 * Rec.sequence.Result({ a: Result.make.ok(1), b: Result.make.err("bad") }); // Err("bad")
 * ```
 */
const sequenceResult = <T extends object = {}>(
	record:
		& T
		& {
			readonly [K in (T extends unknown ? keyof T & (string | number) : never)]?: CoreResult<unknown, unknown> | undefined;
		},
): CoreResult<
	(T extends unknown ? (NonNullable<
			T[(T extends unknown ? keyof T & (string | number) : never)]
		> extends infer ResultErrorBranch
			? (ResultErrorBranch extends CoreResult.Err<infer ResultErrorPayload> ? ResultErrorPayload : never)
			: never)
		: never),
	(T extends unknown ? (
			& {
				readonly [
					SR in (T extends unknown ? keyof T & (string | number) : never) as {} extends Record<SR, unknown> ? never
						: undefined extends T[SR] ? never
						: SR
				]:
					(T[SR] extends infer ResultValueBranch
						? (ResultValueBranch extends CoreResult.Ok<infer ResultValuePayload> ? ResultValuePayload : never)
						: never);
			}
			& {
				readonly [
					SR in (T extends unknown ? keyof T & (string | number) : never) as {} extends Record<SR, unknown> ? SR
						: undefined extends T[SR] ? SR
						: never
				]?:
					(NonNullable<T[SR]> extends infer ResultValueBranch
						? (ResultValueBranch extends CoreResult.Ok<infer ResultValuePayload> ? ResultValuePayload : never)
						: never);
			}
		) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; } : never
		: never)
> => {
	type SequenceResult = ReturnType<typeof sequenceResult<T>>;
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
	 * @see {@link Rec | Rec.is.nonEmpty} for checking if a record has keys.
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
	 * @see {@link Rec | Rec.is.empty} for checking if a record has no keys.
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
 * @see {@link Rec | Rec.mapWithKey} for transforming values with key access.
 * @see {@link mapKeys} for transforming keys while preserving values.
 * @see {@link mapEntries} for transforming keys and values simultaneously.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.map(n => n * 2)); // { a: 2, b: 4 }
 * ```
 */
function map<
	R extends object,
	B,
	A = object extends R ? unknown
		: (R extends unknown
			? ([
				([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
				: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: R[(R extends unknown ? keyof R & (string | number) : never)])
			: never),
>(
	transform: (value: A) => B,
): {
	<T extends object>(
		record:
			& T
			& ((T extends unknown
				? ([
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? T[
						(T extends unknown ? keyof T & (string | number) : never)
					]
					: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: T[
						(T extends unknown ? keyof T & (string | number) : never)
					])
				: never) extends A ? unknown : never),
	): T extends unknown
		? (T extends unknown
			? [
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? false : true
			: never) extends true ? Rec.Sparse<B, (T extends unknown ? keyof T & (string | number) : never) & string>
		: string extends keyof T ? Rec.Sparse<B>
		: { readonly [MappedKey in keyof T as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
		: never;
	(
		record: object extends R ? never
			: (
				& R
				& ((R extends unknown
					? ([
						([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? R[
							(R extends unknown ? keyof R & (string | number) : never)
						]
						: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: R[(R extends unknown ? keyof R & (string | number) : never)])
					: never) extends A ? unknown : never)
			),
	): R extends unknown
		? (R extends unknown
			? [
				([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? false : true
			: never) extends true ? Rec.Sparse<B, (R extends unknown ? keyof R & (string | number) : never) & string>
		: string extends keyof R ? Rec.Sparse<B>
		: { readonly [MappedKey in keyof R as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
		: never;
};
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
	<
		R extends object,
		B,
		A = object extends R ? unknown
			: (R extends unknown
				? ([
					([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
					: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: R[(R extends unknown ? keyof R & (string | number) : never)])
				: never),
	>(
		transform: (value: A) => CoreMaybe<B>,
	): {
		<T extends object>(
			record:
				& T
				& ((T extends unknown
					? ([
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? T[
							(T extends unknown ? keyof T & (string | number) : never)
						]
						: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: T[
							(T extends unknown ? keyof T & (string | number) : never)
						])
					: never) extends A ? unknown : never),
		): Rec.Sparse<B>;
		(
			record: object extends R ? never
				: (
					& R
					& ((R extends unknown
						? ([
							([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? R[
								(R extends unknown ? keyof R & (string | number) : never)
							]
							: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: R[(R extends unknown ? keyof R & (string | number) : never)])
						: never) extends A ? unknown : never)
				),
		): Rec.Sparse<B>;
	} =>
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
 * @see {@link Rec | Rec.map} for transforming values without key access.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.mapWithKey((k, v) => `${k}:${v}`));
 * // { a: "a:1", b: "b:2" }
 * ```
 */
function mapWithKey<
	R extends object,
	B,
	A = object extends R ? unknown
		: (R extends unknown
			? ([
				([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
				: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: R[(R extends unknown ? keyof R & (string | number) : never)])
			: never),
>(
	transform: (key: string, value: A) => B,
): {
	<T extends object>(
		record:
			& T
			& ((T extends unknown
				? ([
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? T[
						(T extends unknown ? keyof T & (string | number) : never)
					]
					: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: T[
						(T extends unknown ? keyof T & (string | number) : never)
					])
				: never) extends A ? unknown : never),
	): T extends unknown
		? (T extends unknown
			? [
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? false : true
			: never) extends true ? Rec.Sparse<B, (T extends unknown ? keyof T & (string | number) : never) & string>
		: string extends keyof T ? Rec.Sparse<B>
		: { readonly [MappedKey in keyof T as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
		: never;
	(
		record: object extends R ? never
			: (
				& R
				& ((R extends unknown
					? ([
						([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? R[
							(R extends unknown ? keyof R & (string | number) : never)
						]
						: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: R[(R extends unknown ? keyof R & (string | number) : never)])
					: never) extends A ? unknown : never)
			),
	): R extends unknown
		? (R extends unknown
			? [
				([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? false : true
			: never) extends true ? Rec.Sparse<B, (R extends unknown ? keyof R & (string | number) : never) & string>
		: string extends keyof R ? Rec.Sparse<B>
		: { readonly [MappedKey in keyof R as MappedKey extends string | number ? `${MappedKey}` : never]: B; }
		: never;
};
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
	<
		R extends object,
		A = object extends R ? unknown
			: (R extends unknown
				? ([
					([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
					: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: R[(R extends unknown ? keyof R & (string | number) : never)])
				: never),
	>(
		predicate: (value: A) => boolean,
	): {
		<T extends object>(
			record:
				& T
				& ((T extends unknown
					? ([
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? T[
							(T extends unknown ? keyof T & (string | number) : never)
						]
						: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: T[
							(T extends unknown ? keyof T & (string | number) : never)
						])
					: never) extends A ? unknown : never),
		): Rec.Sparse<A>;
		(
			record: object extends R ? never
				: (
					& R
					& ((R extends unknown
						? ([
							([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? R[
								(R extends unknown ? keyof R & (string | number) : never)
							]
							: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: R[(R extends unknown ? keyof R & (string | number) : never)])
						: never) extends A ? unknown : never)
				),
		): Rec.Sparse<A>;
	} =>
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
	<
		R extends object,
		A = object extends R ? unknown
			: (R extends unknown
				? ([
					([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
					: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: R[(R extends unknown ? keyof R & (string | number) : never)])
				: never),
	>(
		predicate: (key: string, value: A) => boolean,
	): {
		<T extends object>(
			record:
				& T
				& ((T extends unknown
					? ([
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? T[
							(T extends unknown ? keyof T & (string | number) : never)
						]
						: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: T[
							(T extends unknown ? keyof T & (string | number) : never)
						])
					: never) extends A ? unknown : never),
		): Rec.Sparse<A>;
		(
			record: object extends R ? never
				: (
					& R
					& ((R extends unknown
						? ([
							([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? R[
								(R extends unknown ? keyof R & (string | number) : never)
							]
							: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: R[(R extends unknown ? keyof R & (string | number) : never)])
						: never) extends A ? unknown : never)
				),
		): Rec.Sparse<A>;
	} =>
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
const lookup = <K extends string>(
	key: K,
): string extends K
	? <T extends object>(
		record: T,
	) => CoreMaybe<
		(T extends unknown
			? ([
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
				: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: T[(T extends unknown ? keyof T & (string | number) : never)])
			: never)
	>
	: <T extends object>(
		record:
			& T
			& (
				| Record<K, unknown>
				| (string extends K ? unknown
					: [K] extends [`${(T extends unknown ? keyof T & (string | number) : never)}`] ? unknown : MissingLookupKey<T, K>)
			),
	) => CoreMaybe<
		(string extends K
			? (T extends unknown
				? ([
					([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
					: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: T[(T extends unknown ? keyof T & (string | number) : never)])
				: never)
			: [K] extends [`${(T extends unknown ? keyof T & (string | number) : never)}`]
				? (T extends unknown
					? symbol extends keyof T
						? ([
							([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
							: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: T[(T extends unknown ? keyof T & (string | number) : never)])
					: K extends keyof { [SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF]; }
						? { [SF in keyof T as SF extends string | number ? `${SF}` : never]: T[SF]; }[K]
					: never
					: never)
			: never)
	> =>
{
	type LookupResult = ReturnType<typeof lookup<K>>;
	return ((record: object): CoreMaybe<unknown> =>
		Object.hasOwn(record, key)
			? CoreMaybe.make.some((record as Record<string, unknown>)[key])
			: CoreMaybe.make.none()) as LookupResult;
};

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
const keys = <T extends object>(record: T): readonly `${(T extends unknown ? keyof T & (string | number) : never)}`[] =>
	Object.keys(record) as `${(T extends unknown ? keyof T & (string | number) : never)}`[];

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
const values = <T extends object>(
	record: T,
): readonly (T extends unknown
	? ([
		([T] extends [{ readonly [entryBrand]: infer EntryValue; }] ? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
			: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
				? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
			: never),
	] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
		: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
			? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
			: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
				? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
			: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
		: T[(T extends unknown ? keyof T & (string | number) : never)])
	: never)[] =>
	Object.values(
		record,
	) as (T extends unknown
		? ([
			([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
				? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
				: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
					? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
				: never),
		] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
			: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
				? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
				: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
					? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
				: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
			: T[(T extends unknown ? keyof T & (string | number) : never)])
		: never)[];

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
const entries = <T extends object>(
	record: T,
): readonly (readonly [
	`${(T extends unknown ? keyof T & (string | number) : never)}`,
	(T extends unknown
		? ([
			([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
				? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
				: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
					? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
				: never),
		] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
			: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
				? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
				: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
					? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
				: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
			: T[(T extends unknown ? keyof T & (string | number) : never)])
		: never),
])[] =>
	Object.entries(
		record,
	) as unknown as (readonly [
		`${(T extends unknown ? keyof T & (string | number) : never)}`,
		(T extends unknown
			? ([
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
				: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: T[(T extends unknown ? keyof T & (string | number) : never)])
			: never),
	])[];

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
const omit = <const Keys extends readonly string[]>(...omittedKeys: Keys) => {
	function omitRecord<A extends object>(
		record: A,
	): A extends unknown
		? (A extends unknown
			? [
				([A] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [A] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? false : true
			: never) extends true
			? Rec.Sparse<
				(A extends unknown
					? ([
						([A] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [A] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? A[(A extends unknown ? keyof A & (string | number) : never)]
						: ([A] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [A] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: A[(A extends unknown ? keyof A & (string | number) : never)])
					: never),
				Exclude<(A extends unknown ? keyof A & (string | number) : never) & string, DefiniteOmitted<Keys>>
			>
		: (
			& {
				[
					OP in keyof A as OP extends string | number
						? string extends Keys[number] ? never
						: {} extends Record<OP, unknown> ? never : `${OP}` extends `${Keys[number]}` ? never
						: OP
						: never
				]: A[OP];
			}
			& {
				[
					OP in keyof A as OP extends string | number
						? `${OP}` extends DefiniteOmitted<Keys> ? never
						: {} extends Record<OP, unknown> ? OP : `${OP}` extends `${Keys[number]}` ? OP
						: never
						: never
				]?: A[OP];
			}
		) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
		: never
		: never
	{
		type OmitResult = ReturnType<typeof omitRecord<A>>;
		const omitSet = new Set<string>(omittedKeys);
		const result = {} as Record<string, unknown>;
		const recKeys = Object.keys(record);
		for (let i = 0; i < recKeys.length; i++) {
			const key = recKeys[i];
			if (!omitSet.has(key)) {
				_setKey(result, key, (record as Record<string, unknown>)[key]);
			}
		}
		return result as OmitResult;
	}
	return omitRecord;
};

/**
 * Merges two records. Values from the second record take precedence. A dynamic overlay keeps base
 * fields required and widens their value type where an override is possible.
 *
 * @see {@link Rec | Rec.mergeWith} for merging records with custom collision resolution.
 *
 * @example
 * ```ts
 * pipe({ a: 1, b: 2 }, Rec.merge({ b: 3, c: 4 })); // { a: 1, b: 3, c: 4 }
 * ```
 */
const merge = <const O extends object>(other: O) => {
	function mergeRecords<M extends object>(
		record: M,
	): M extends unknown
		? (O extends unknown
			? (string extends keyof M | keyof O
				?
					& Readonly<
						Partial<
							Record<
								string,
								| (M extends unknown
									? ([
										([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never),
									] extends [never] ? M[
											(M extends unknown ? keyof M & (string | number) : never)
										]
										: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
										: M[(M extends unknown ? keyof M & (string | number) : never)])
									: never)
								| (O extends unknown
									? ([
										([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never),
									] extends [never] ? O[
											(O extends unknown ? keyof O & (string | number) : never)
										]
										: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
										: O[
											(O extends unknown ? keyof O & (string | number) : never)
										])
									: never)
							>
						>
					>
					& (
						& {
							readonly [
								K1 in
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
									]
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]
							]: K1 extends {
								[
									RQ in keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}
								]-?: {} extends Pick<
									{
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									},
									RQ
								> ? never
									: RQ;
							}[
								keyof {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
								}
							] ? {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: {
										[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
									}[NF];
								}[K1]
								:
									| (M extends unknown
										? symbol extends keyof M
											? ([
												([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
												: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: M[(M extends unknown ? keyof M & (string | number) : never)])
										: K1 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
											? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K1]
										: never
										: never)
									| (O extends unknown
										? symbol extends keyof O
											? ([
												([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
												: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: O[(O extends unknown ? keyof O & (string | number) : never)])
										: K1 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
											? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K1]
										: never
										: never);
						}
						& {
							readonly [
								K2 in
									& Exclude<
										| keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
										| keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: {
												[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
											}[NF];
										},
										| {
											[
												RQ in keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]
										| {
											[
												RQ in keyof {
													[
														NF in keyof {
															[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
														} as NF extends string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]
									>
									& string
							]?:
								| (M extends unknown
									? symbol extends keyof M
										? ([
											([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
											: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: M[(M extends unknown ? keyof M & (string | number) : never)])
									: K2 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
										? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K2]
									: never
									: never)
								| (O extends unknown
									? symbol extends keyof O
										? ([
											([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
											: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: O[(O extends unknown ? keyof O & (string | number) : never)])
									: K2 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
										? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K2]
									: never
									: never);
						}
					)
				: (
					& {
						readonly [
							K1 in
								| {
									[
										RQ in keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
									]-?: {} extends Pick<
										{
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										},
										RQ
									> ? never
										: RQ;
								}[
									keyof {
										[
											NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
									}
								]
								| {
									[
										RQ in keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]-?: {} extends Pick<
										{
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										},
										RQ
									> ? never
										: RQ;
								}[
									keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}
								]
						]: K1 extends {
							[
								RQ in keyof {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
								}
							]-?: {} extends Pick<
								{
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
								},
								RQ
							> ? never
								: RQ;
						}[
							keyof {
								[
									NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
							}
						] ? {
								[
									NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: {
									[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
								}[NF];
							}[K1]
							:
								| (M extends unknown
									? symbol extends keyof M
										? ([
											([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
											: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: M[(M extends unknown ? keyof M & (string | number) : never)])
									: K1 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
										? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K1]
									: never
									: never)
								| (O extends unknown
									? symbol extends keyof O
										? ([
											([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
											: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: O[(O extends unknown ? keyof O & (string | number) : never)])
									: K1 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
										? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K1]
									: never
									: never);
					}
					& {
						readonly [
							K2 in
								& Exclude<
									| keyof {
										[
											NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
									}
									| keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: {
											[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
										}[NF];
									},
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
									]
									| {
										[
											RQ in keyof {
												[
													NF in keyof {
														[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
													} as NF extends string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]
								>
								& string
						]?:
							| (M extends unknown
								? symbol extends keyof M
									? ([
										([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never),
									] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
										: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
										: M[(M extends unknown ? keyof M & (string | number) : never)])
								: K2 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
									? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K2]
								: never
								: never)
							| (O extends unknown
								? symbol extends keyof O
									? ([
										([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never),
									] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
										: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
										: O[(O extends unknown ? keyof O & (string | number) : never)])
								: K2 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
									? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K2]
								: never
								: never);
					}
				) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
				: never)
			: never)
		: never
	{
		type MergeResult = ReturnType<typeof mergeRecords<M>>;
		return ({ ...record, ...other }) as MergeResult;
	}
	return mergeRecords;
};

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
	<O extends object>(
		second:
			& O
			& ((O extends unknown
				? ([
					([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? O[
						(O extends unknown ? keyof O & (string | number) : never)
					]
					: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: O[
						(O extends unknown ? keyof O & (string | number) : never)
					])
				: never) extends A ? unknown : never),
	): <M extends object>(
		first:
			& M
			& ((M extends unknown
				? ([
					([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? M[
						(M extends unknown ? keyof M & (string | number) : never)
					]
					: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: M[
						(M extends unknown ? keyof M & (string | number) : never)
					])
				: never) extends A ? unknown : never),
	) => string extends keyof M | keyof O
		?
			& Rec.Sparse<A>
			& Readonly<
				Record<
					| {
						[
							RQ in keyof {
								[
									NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
							}
						]-?: {} extends Pick<
							{
								[
									NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
							},
							RQ
						> ? never
							: RQ;
					}[
						keyof {
							[
								NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
									string | number ? `${NF}` : never
							]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
						}
					]
					| {
						[
							RQ in keyof {
								[
									NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
							}
						]-?: {} extends Pick<
							{
								[
									NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: {
									[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
								}[NF];
							},
							RQ
						> ? never
							: RQ;
					}[
						keyof {
							[
								NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
									string | number ? `${NF}` : never
							]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
						}
					],
					A
				>
			>
		: ((M extends unknown
			? (O extends unknown
				? (string extends keyof M | keyof O
					?
						& Readonly<
							Partial<
								Record<
									string,
									| (M extends unknown
										? ([
											([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? M[
												(M extends unknown ? keyof M & (string | number) : never)
											]
											: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: M[(M extends unknown ? keyof M & (string | number) : never)])
										: never)
									| (O extends unknown
										? ([
											([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
											: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: O[(O extends unknown ? keyof O & (string | number) : never)])
										: never)
								>
							>
						>
						& (
							& {
								readonly [
									K1 in
										| {
											[
												RQ in keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]
										| {
											[
												RQ in keyof {
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]
								]: K1 extends {
									[
										RQ in keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]-?: {} extends Pick<
										{
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										},
										RQ
									> ? never
										: RQ;
								}[
									keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}
								] ? {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: {
											[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
										}[NF];
									}[K1]
									:
										| (M extends unknown
											? symbol extends keyof M
												? ([
													([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never),
												] extends [never] ? M[
														(M extends unknown ? keyof M & (string | number) : never)
													]
													: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
													: M[(M extends unknown ? keyof M & (string | number) : never)])
											: K1 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
												? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K1]
											: never
											: never)
										| (O extends unknown
											? symbol extends keyof O
												? ([
													([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never),
												] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
													: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
													: O[(O extends unknown ? keyof O & (string | number) : never)])
											: K1 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
												? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K1]
											: never
											: never);
							}
							& {
								readonly [
									K2 in
										& Exclude<
											| keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
											| keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: {
													[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
												}[NF];
											},
											| {
												[
													RQ in keyof {
														[
															NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
																string | number ? `${NF}` : never
														]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
													}
												]-?: {} extends Pick<
													{
														[
															NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
																string | number ? `${NF}` : never
														]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
													},
													RQ
												> ? never
													: RQ;
											}[
												keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]
											| {
												[
													RQ in keyof {
														[
															NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
																string | number ? `${NF}` : never
														]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
													}
												]-?: {} extends Pick<
													{
														[
															NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
																string | number ? `${NF}` : never
														]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
													},
													RQ
												> ? never
													: RQ;
											}[
												keyof {
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]
										>
										& string
								]?:
									| (M extends unknown
										? symbol extends keyof M
											? ([
												([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
												: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: M[(M extends unknown ? keyof M & (string | number) : never)])
										: K2 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
											? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K2]
										: never
										: never)
									| (O extends unknown
										? symbol extends keyof O
											? ([
												([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
												: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: O[(O extends unknown ? keyof O & (string | number) : never)])
										: K2 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
											? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K2]
										: never
										: never);
							}
						)
					: (
						& {
							readonly [
								K1 in
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
									]
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]
							]: K1 extends {
								[
									RQ in keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}
								]-?: {} extends Pick<
									{
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									},
									RQ
								> ? never
									: RQ;
							}[
								keyof {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
								}
							] ? {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
								}[K1]
								:
									| (M extends unknown
										? symbol extends keyof M
											? ([
												([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? M[
													(M extends unknown ? keyof M & (string | number) : never)
												]
												: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: M[(M extends unknown ? keyof M & (string | number) : never)])
										: K1 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
											? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K1]
										: never
										: never)
									| (O extends unknown
										? symbol extends keyof O
											? ([
												([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
												: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: O[(O extends unknown ? keyof O & (string | number) : never)])
										: K1 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
											? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K1]
										: never
										: never);
						}
						& {
							readonly [
								K2 in
									& Exclude<
										| keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
										| keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: {
												[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
											}[NF];
										},
										| {
											[
												RQ in keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]
										| {
											[
												RQ in keyof {
													[
														NF in keyof {
															[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
														} as NF extends string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]
									>
									& string
							]?:
								| (M extends unknown
									? symbol extends keyof M
										? ([
											([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
											: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: M[(M extends unknown ? keyof M & (string | number) : never)])
									: K2 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
										? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K2]
									: never
									: never)
								| (O extends unknown
									? symbol extends keyof O
										? ([
											([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
											: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: O[(O extends unknown ? keyof O & (string | number) : never)])
									: K2 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
										? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K2]
									: never
									: never);
						}
					) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
					: never)
				: never)
			: never) extends infer MappedRecordBranch
			? (MappedRecordBranch extends unknown
				? (MappedRecordBranch extends unknown
					? [
						([MappedRecordBranch] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [MappedRecordBranch] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? false : true
					: never) extends true
					? Rec.Sparse<
						A,
						(MappedRecordBranch extends unknown ? keyof MappedRecordBranch & (string | number) : never) & string
					>
				: string extends keyof MappedRecordBranch ? Rec.Sparse<A>
				: {
					readonly [MappedKey in keyof MappedRecordBranch as MappedKey extends string | number ? `${MappedKey}` : never]: A;
				}
				: never)
			: never);
	<M extends object, O extends object>(
		first:
			& M
			& ((M extends unknown
				? ([
					([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? M[
						(M extends unknown ? keyof M & (string | number) : never)
					]
					: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: M[(M extends unknown ? keyof M & (string | number) : never)])
				: never) extends A ? unknown : never),
		second:
			& O
			& ((O extends unknown
				? ([
					([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
					: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: O[(O extends unknown ? keyof O & (string | number) : never)])
				: never) extends A ? unknown : never),
	): string extends keyof M | keyof O
		?
			& Rec.Sparse<A>
			& Readonly<
				Record<
					| {
						[
							RQ in keyof {
								[
									NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
							}
						]-?: {} extends Pick<
							{
								[
									NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
							},
							RQ
						> ? never
							: RQ;
					}[
						keyof {
							[
								NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
									string | number ? `${NF}` : never
							]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
						}
					]
					| {
						[
							RQ in keyof {
								[
									NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
							}
						]-?: {} extends Pick<
							{
								[
									NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
										string | number ? `${NF}` : never
								]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
							},
							RQ
						> ? never
							: RQ;
					}[
						keyof {
							[
								NF in keyof {
									[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
								} as NF extends string | number ? `${NF}` : never
							]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
						}
					],
					A
				>
			>
		: ((M extends unknown
			? (O extends unknown
				? (string extends keyof M | keyof O
					?
						& Readonly<
							Partial<
								Record<
									string,
									| (M extends unknown
										? ([
											([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
											: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: M[
												(M extends unknown ? keyof M & (string | number) : never)
											])
										: never)
									| (O extends unknown
										? ([
											([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? O[
												(O extends unknown ? keyof O & (string | number) : never)
											]
											: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: O[(O extends unknown ? keyof O & (string | number) : never)])
										: never)
								>
							>
						>
						& (
							& {
								readonly [
									K1 in
										| {
											[
												RQ in keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]
										| {
											[
												RQ in keyof {
													[
														NF in keyof {
															[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
														} as NF extends string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: {
													[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
												}[NF];
											}
										]
								]: K1 extends {
									[
										RQ in keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]-?: {} extends Pick<
										{
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										},
										RQ
									> ? never
										: RQ;
								}[
									keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}
								] ? {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}[K1]
									:
										| (M extends unknown
											? symbol extends keyof M
												? ([
													([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never),
												] extends [never] ? M[
														(M extends unknown ? keyof M & (string | number) : never)
													]
													: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
													: M[(M extends unknown ? keyof M & (string | number) : never)])
											: K1 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
												? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K1]
											: never
											: never)
										| (O extends unknown
											? symbol extends keyof O
												? ([
													([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never),
												] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
													: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
														? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
														: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
															? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
														: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
													: O[(O extends unknown ? keyof O & (string | number) : never)])
											: K1 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
												? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K1]
											: never
											: never);
							}
							& {
								readonly [
									K2 in
										& Exclude<
											| keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
											| keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											},
											| {
												[
													RQ in keyof {
														[
															NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
																string | number ? `${NF}`
																: never
														]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
													}
												]-?: {} extends Pick<
													{
														[
															NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
																string | number ? `${NF}` : never
														]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
													},
													RQ
												> ? never
													: RQ;
											}[
												keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]
											| {
												[
													RQ in keyof {
														[
															NF in keyof {
																[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
															} as NF extends string | number ? `${NF}` : never
														]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
													}
												]-?: {} extends Pick<
													{
														[
															NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
																string | number ? `${NF}` : never
														]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
													},
													RQ
												> ? never
													: RQ;
											}[
												keyof {
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]
										>
										& string
								]?:
									| (M extends unknown
										? symbol extends keyof M
											? ([
												([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
												: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: M[(M extends unknown ? keyof M & (string | number) : never)])
										: K2 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
											? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K2]
										: never
										: never)
									| (O extends unknown
										? symbol extends keyof O
											? ([
												([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
												: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: O[(O extends unknown ? keyof O & (string | number) : never)])
										: K2 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
											? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K2]
										: never
										: never);
							}
						)
					: (
						& {
							readonly [
								K1 in
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
									]
									| {
										[
											RQ in keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]-?: {} extends Pick<
											{
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											},
											RQ
										> ? never
											: RQ;
									}[
										keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
										}
									]
							]: K1 extends {
								[
									RQ in keyof {
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									}
								]-?: {} extends Pick<
									{
										[
											NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
												string | number ? `${NF}` : never
										]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
									},
									RQ
								> ? never
									: RQ;
							}[
								keyof {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
								}
							] ? {
									[
										NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
											string | number ? `${NF}` : never
									]: {
										[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
									}[NF];
								}[K1]
								:
									| (M extends unknown
										? symbol extends keyof M
											? ([
												([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
												: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: M[(M extends unknown ? keyof M & (string | number) : never)])
										: K1 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
											? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K1]
										: never
										: never)
									| (O extends unknown
										? symbol extends keyof O
											? ([
												([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never),
											] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
												: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
													? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
													: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
														? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
													: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
												: O[(O extends unknown ? keyof O & (string | number) : never)])
										: K1 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
											? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K1]
										: never
										: never);
						}
						& {
							readonly [
								K2 in
									& Exclude<
										| keyof {
											[
												NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
										}
										| keyof {
											[
												NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
													string | number ? `${NF}` : never
											]: {
												[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
											}[NF];
										},
										| {
											[
												RQ in keyof {
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof M as {} extends Record<KN, unknown> ? never : KN]: M[KN]; }[NF];
											}
										]
										| {
											[
												RQ in keyof {
													[
														NF in keyof {
															[KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN];
														} as NF extends string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												}
											]-?: {} extends Pick<
												{
													[
														NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
															string | number ? `${NF}` : never
													]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
												},
												RQ
											> ? never
												: RQ;
										}[
											keyof {
												[
													NF in keyof { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; } as NF extends
														string | number ? `${NF}` : never
												]: { [KN in keyof O as {} extends Record<KN, unknown> ? never : KN]: O[KN]; }[NF];
											}
										]
									>
									& string
							]?:
								| (M extends unknown
									? symbol extends keyof M
										? ([
											([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? M[(M extends unknown ? keyof M & (string | number) : never)]
											: ([M] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [M] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: M[(M extends unknown ? keyof M & (string | number) : never)])
									: K2 extends keyof { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }
										? { [SF in keyof M as SF extends string | number ? `${SF}` : never]: M[SF]; }[K2]
									: never
									: never)
								| (O extends unknown
									? symbol extends keyof O
										? ([
											([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never),
										] extends [never] ? O[(O extends unknown ? keyof O & (string | number) : never)]
											: ([O] extends [{ readonly [entryBrand]: infer EntryValue; }]
												? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
												: [O] extends [{ readonly [entryBrand]?: infer EntryValue; }]
													? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
												: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
											: O[(O extends unknown ? keyof O & (string | number) : never)])
									: K2 extends keyof { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }
										? { [SF in keyof O as SF extends string | number ? `${SF}` : never]: O[SF]; }[K2]
									: never
									: never);
						}
					) extends infer SimplifySource ? { [SM in keyof SimplifySource]: SimplifySource[SM]; }
					: never)
				: never)
			: never) extends infer MappedRecordBranch
			? (MappedRecordBranch extends unknown
				? (MappedRecordBranch extends unknown
					? [
						([MappedRecordBranch] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [MappedRecordBranch] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? false : true
					: never) extends true
					? Rec.Sparse<
						A,
						(MappedRecordBranch extends unknown ? keyof MappedRecordBranch & (string | number) : never) & string
					>
				: string extends keyof MappedRecordBranch ? Rec.Sparse<A>
				: {
					readonly [MappedKey in keyof MappedRecordBranch as MappedKey extends string | number ? `${MappedKey}` : never]: A;
				}
				: never)
			: never);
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
 * @see {@link Rec | Rec.map} for transforming values.
 * @see {@link mapEntries} for transforming keys and values simultaneously.
 *
 * @example
 * ```ts
 * pipe({ firstName: "Alice", lastName: "Smith" }, Rec.mapKeys(k => k.toUpperCase()));
 * // { FIRSTNAME: "Alice", LASTNAME: "Smith" }
 * ```
 */
const mapKeys =
	(transform: (key: string) => string) =>
	<T extends object>(
		record: T,
	): Rec.Sparse<
		(T extends unknown
			? ([
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
				: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: T[(T extends unknown ? keyof T & (string | number) : never)])
			: never)
	> => {
		type A = T extends unknown
			? ([
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
				: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: T[(T extends unknown ? keyof T & (string | number) : never)])
			: never;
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
	record:
		& T
		& { readonly [K in (T extends unknown ? keyof T & (string | number) : never)]?: CoreMaybe<unknown> | undefined; },
): Rec.Sparse<
	((T extends unknown ? NonNullable<T[(T extends unknown ? keyof T & (string | number) : never)]> : never) extends
		infer MaybeValueBranch ? (MaybeValueBranch extends CoreMaybe.Some<infer MaybePayload> ? MaybePayload : never) : never)
> => {
	const recKeys = Object.keys(record);
	if (recKeys.length === 0) {
		return {} as Rec.Sparse<
			((T extends unknown ? NonNullable<T[(T extends unknown ? keyof T & (string | number) : never)]> : never) extends
				infer MaybeValueBranch ? (MaybeValueBranch extends CoreMaybe.Some<infer MaybePayload> ? MaybePayload : never)
				: never)
		>;
	}
	const result: Record<string, unknown> = {};
	for (let i = 0; i < recKeys.length; i++) {
		const k = recKeys[i];
		const v = (record as Record<string, CoreMaybe<unknown> | undefined>)[k];
		if (v !== undefined && v.kind === "Some") {
			_setKey(result, k, v.value);
		}
	}
	return result as Rec.Sparse<
		((T extends unknown ? NonNullable<T[(T extends unknown ? keyof T & (string | number) : never)]> : never) extends
			infer MaybeValueBranch ? (MaybeValueBranch extends CoreMaybe.Some<infer MaybePayload> ? MaybePayload : never)
			: never)
	>;
};

/**
 * Transforms key and value pairs simultaneously, returning a `Rec.Sparse` record.
 *
 * @see {@link Rec | Rec.map} for transforming values.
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
	<
		R extends object,
		K2 extends string,
		B,
		A = object extends R ? unknown
			: (R extends unknown
				? ([
					([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never),
				] extends [never] ? R[(R extends unknown ? keyof R & (string | number) : never)]
					: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
						? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
						: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
							? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
						: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
					: R[(R extends unknown ? keyof R & (string | number) : never)])
				: never),
	>(
		transform: (key: string, value: A) => readonly [K2, B],
	): {
		<T extends object>(
			record:
				& T
				& ((T extends unknown
					? ([
						([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never),
					] extends [never] ? T[
							(T extends unknown ? keyof T & (string | number) : never)
						]
						: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
							? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
							: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
								? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
							: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
						: T[
							(T extends unknown ? keyof T & (string | number) : never)
						])
					: never) extends A ? unknown : never),
		): Rec.Sparse<B, K2>;
		(
			record: object extends R ? never
				: (
					& R
					& ((R extends unknown
						? ([
							([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? R[
								(R extends unknown ? keyof R & (string | number) : never)
							]
							: ([R] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [R] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: R[(R extends unknown ? keyof R & (string | number) : never)])
						: never) extends A ? unknown : never)
				),
		): Rec.Sparse<B, K2>;
	} =>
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
>(
	path: Path,
	transform: (value: CoreMaybe<Leaf>) => Out,
): <T extends object>(
	record:
		& T
		& (
			| UpdateShape<T, Path, Leaf>
			| (
				& R
				& ([Leaf] extends [never] ? unknown
					: [
						(R extends unknown ? [NonNullable<PathValue<R, Path>>] extends [never] ? never : PathValue<R, Path> : never),
					] extends [Leaf] ? unknown
					: {
						readonly __updateInLeafMismatch: {
							readonly recordLeaf: R extends unknown
								? [NonNullable<PathValue<R, Path>>] extends [never] ? never : PathValue<R, Path>
								: never;
							readonly callbackLeaf: Leaf;
						};
					})
			)
		)
		& ([Leaf] extends [never] ? unknown
			: [
				(T extends unknown ? [NonNullable<PathValue<T, Path>>] extends [never] ? never : PathValue<T, Path> : never),
			] extends [Leaf] ? unknown
			: {
				readonly __updateInLeafMismatch: {
					readonly recordLeaf: T extends unknown ? [NonNullable<PathValue<T, Path>>] extends [never] ? never
						: PathValue<T, Path>
						: never;
					readonly callbackLeaf: Leaf;
				};
			}),
) => Updated<T, Path, Out> => {
	type UpdateInResult = ReturnType<typeof updateIn<Path, Out, R, Leaf>>;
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
	return ((record: object) => updateNode(record, path)) as unknown as UpdateInResult;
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
	Dict: <T extends object>(
		record: T,
	): ReadonlyMap<
		`${(T extends unknown ? keyof T & (string | number) : never)}`,
		(T extends unknown
			? ([
				([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never),
			] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
				: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
					? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
					: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
						? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
					: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
				: T[(T extends unknown ? keyof T & (string | number) : never)])
			: never)
	> => Dict.from.entries(entries(record)),
};

const RecNonEmpty = {
	/**
	 * Creates a one-key record containing a single key-value entry.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.singleton("key", 42); // { key: 42 }
	 * ```
	 */
	singleton: <K extends string, A>(
		key: K,
		value: A,
	): K extends unknown
		? Brand<
			"NonEmptyRec",
			(string extends (K) ? Readonly<Partial<Record<string, (A)>>> : Readonly<Record<(K), (A)>>) & {
				readonly [nonEmptyValueBrand]: A;
			}
		>
		: never =>
		({ [key]: value }) as (K extends unknown
			? Brand<
				"NonEmptyRec",
				(string extends (K) ? Readonly<Partial<Record<string, (A)>>> : Readonly<Record<(K), (A)>>) & {
					readonly [nonEmptyValueBrand]: A;
				}
			>
			: never),

	from: {
		/**
		 * Refines a standard record to one with at least one key, returning `Some` if it has keys, `None`
		 * otherwise.
		 *
		 * @example
		 * ```ts
		 * Rec.NonEmpty.from.record({ a: 1 }); // Some({ a: 1 })
		 * Rec.NonEmpty.from.record({});       // None
		 * ```
		 */
		record: <T extends object>(
			record: T,
		): CoreMaybe<
			Brand<
				"NonEmptyRec",
				(string extends (`${(T extends unknown ? keyof T & (string | number) : never)}`)
					? Readonly<
						Partial<
							Record<
								string,
								(T extends unknown
									? ([
										([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never),
									] extends [never] ? T[
											(T extends unknown ? keyof T & (string | number) : never)
										]
										: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
											? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
											: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
												? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
											: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
										: T[
											(T extends unknown ? keyof T & (string | number) : never)
										])
									: never)
							>
						>
					>
					: Readonly<
						Record<
							(`${(T extends unknown ? keyof T & (string | number) : never)}`),
							(T extends unknown
								? ([
									([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
										? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
										: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
											? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
										: never),
								] extends [never] ? T[
										(T extends unknown ? keyof T & (string | number) : never)
									]
									: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
										? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
										: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
											? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
										: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
									: T[(T extends unknown ? keyof T & (string | number) : never)])
								: never)
						>
					>) & {
					readonly [nonEmptyValueBrand]: T extends unknown
						? ([
							([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never),
						] extends [never] ? T[(T extends unknown ? keyof T & (string | number) : never)]
							: ([T] extends [{ readonly [entryBrand]: infer EntryValue; }]
								? Extract<EntryValue, { readonly [entryBrand]: unknown; }>
								: [T] extends [{ readonly [entryBrand]?: infer EntryValue; }]
									? Extract<NonNullable<EntryValue>, { readonly [entryBrand]: unknown; }>
								: never) extends { readonly [entryBrand]: infer PresentValue; } ? PresentValue
							: T[(T extends unknown ? keyof T & (string | number) : never)])
						: never;
				}
			>
		> => _isNonEmpty(record) ? CoreMaybe.make.some(record) : CoreMaybe.make.none(),
	},

	/**
	 * Returns all keys of a non-empty record as a non-empty array.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.keys(Rec.NonEmpty.singleton("a", 1)); // ["a"]
	 * ```
	 */
	keys: <T extends Brand<"NonEmptyRec", object>>(
		record: T,
	): readonly [
		(`${(T extends unknown ? keyof T & (string | number) : never)}`),
		...(`${(T extends unknown ? keyof T & (string | number) : never)}`)[],
	] =>
		keys(record) as readonly [
			(`${(T extends unknown ? keyof T & (string | number) : never)}`),
			...(`${(T extends unknown ? keyof T & (string | number) : never)}`)[],
		],

	/**
	 * Returns all values of a non-empty record as a non-empty array.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.values(Rec.NonEmpty.singleton("a", 1)); // [1]
	 * ```
	 */
	values: <T extends Brand<"NonEmptyRec", object>>(
		record: T,
	): readonly [
		(T extends
			Brand<
				"NonEmptyRec",
				Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
					readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
				}
			> ? NonEmptyPayloadValue
			: never),
		...(T extends
			Brand<
				"NonEmptyRec",
				Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
					readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
				}
			> ? NonEmptyPayloadValue
			: never)[],
	] =>
		values(record) as readonly [
			(T extends
				Brand<
					"NonEmptyRec",
					Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
						readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
					}
				> ? NonEmptyPayloadValue
				: never),
			...(T extends
				Brand<
					"NonEmptyRec",
					Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
						readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
					}
				> ? NonEmptyPayloadValue
				: never)[],
		],

	/**
	 * Returns all entries of a non-empty record as a non-empty array.
	 *
	 * @example
	 * ```ts
	 * Rec.NonEmpty.entries(Rec.NonEmpty.singleton("a", 1)); // [["a", 1]]
	 * ```
	 */
	entries: <T extends Brand<"NonEmptyRec", object>>(
		record: T,
	): readonly [
		(readonly [
			`${(T extends unknown ? keyof T & (string | number) : never)}`,
			(T extends
				Brand<
					"NonEmptyRec",
					Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
						readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
					}
				> ? NonEmptyPayloadValue
				: never),
		]),
		...(readonly [
			`${(T extends unknown ? keyof T & (string | number) : never)}`,
			(T extends
				Brand<
					"NonEmptyRec",
					Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
						readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
					}
				> ? NonEmptyPayloadValue
				: never),
		])[],
	] =>
		entries(record) as unknown as readonly [
			(readonly [
				`${(T extends unknown ? keyof T & (string | number) : never)}`,
				(T extends
					Brand<
						"NonEmptyRec",
						Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
							readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
						}
					> ? NonEmptyPayloadValue
					: never),
			]),
			...(readonly [
				`${(T extends unknown ? keyof T & (string | number) : never)}`,
				(T extends
					Brand<
						"NonEmptyRec",
						Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
							readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
						}
					> ? NonEmptyPayloadValue
					: never),
			])[],
		],

	/**
	 * Reduces the values of a non-empty record using the first value as the initial accumulator.
	 *
	 * @example
	 * ```ts
	 * const totals = Rec.NonEmpty.from.record({ a: 1, b: 2 });
	 * if (Maybe.is.some(totals)) pipe(totals.value, Rec.NonEmpty.reduce((x: number, y: number) => x + y)); // 3
	 * ```
	 */
	reduce:
		<A>(reducer: (accumulator: A, value: A) => A) =>
		<K extends string>(
			record: Brand<
				"NonEmptyRec",
				(string extends (K) ? Readonly<Partial<Record<string, (A)>>> : Readonly<Record<(K), (A)>>) & {
					readonly [nonEmptyValueBrand]: A;
				}
			>,
		): A => {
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
	map: <
		B,
		R extends Brand<"NonEmptyRec", object> = never,
		A = [R] extends [never] ? unknown
			: (R extends
				Brand<
					"NonEmptyRec",
					Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
						readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
					}
				> ? NonEmptyPayloadValue
				: never),
	>(
		transform: (value: A) => B,
	): [R] extends [never]
		? (<T extends Brand<"NonEmptyRec", object>>(
			record:
				& T
				& (unknown extends
					(T extends
						Brand<
							"NonEmptyRec",
							Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
								readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
							}
						> ? NonEmptyPayloadValue
						: never) ? unknown
					: [
						(T extends
							Brand<
								"NonEmptyRec",
								Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
									readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
								}
							> ? NonEmptyPayloadValue
							: never),
					] extends [A] ? unknown
					: never),
		) => T extends Brand<"NonEmptyRec", object>
			? Brand<
				"NonEmptyRec",
				(string extends (`${(T extends unknown ? keyof T & (string | number) : never)}`)
					? Readonly<Partial<Record<string, (B)>>>
					: Readonly<Record<(`${(T extends unknown ? keyof T & (string | number) : never)}`), (B)>>) & {
					readonly [nonEmptyValueBrand]: B;
				}
			>
			: never)
		: {
			<T extends Brand<"NonEmptyRec", object>>(
				record:
					& T
					& (unknown extends
						(T extends
							Brand<
								"NonEmptyRec",
								Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
									readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
								}
							> ? NonEmptyPayloadValue
							: never) ? unknown
						: [
							(T extends
								Brand<
									"NonEmptyRec",
									Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
										readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
									}
								> ? NonEmptyPayloadValue
								: never),
						] extends [A] ? unknown
						: never),
			): T extends Brand<"NonEmptyRec", object>
				? Brand<
					"NonEmptyRec",
					(string extends (`${(T extends unknown ? keyof T & (string | number) : never)}`)
						? Readonly<Partial<Record<string, (B)>>>
						: Readonly<Record<(`${(T extends unknown ? keyof T & (string | number) : never)}`), (B)>>) & {
						readonly [nonEmptyValueBrand]: B;
					}
				>
				: never;
			(
				record:
					& R
					& (unknown extends
						(R extends
							Brand<
								"NonEmptyRec",
								Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
									readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
								}
							> ? NonEmptyPayloadValue
							: never) ? unknown
						: [
							(R extends
								Brand<
									"NonEmptyRec",
									Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
										readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
									}
								> ? NonEmptyPayloadValue
								: never),
						] extends [A] ? unknown
						: never),
			): R extends Brand<"NonEmptyRec", object>
				? Brand<
					"NonEmptyRec",
					(string extends (`${(R extends unknown ? keyof R & (string | number) : never)}`)
						? Readonly<Partial<Record<string, (B)>>>
						: Readonly<Record<(`${(R extends unknown ? keyof R & (string | number) : never)}`), (B)>>) & {
						readonly [nonEmptyValueBrand]: B;
					}
				>
				: never;
		} => ((record: object) => mapValues(transform)(record)) as unknown as ReturnType<typeof RecNonEmpty.map<B, R, A>>,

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
	mapWithKey: <
		B,
		R extends Brand<"NonEmptyRec", object> = never,
		A = [R] extends [never] ? unknown
			: (R extends
				Brand<
					"NonEmptyRec",
					Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
						readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
					}
				> ? NonEmptyPayloadValue
				: never),
	>(
		transform: (key: string, value: A) => B,
	): [R] extends [never]
		? (<T extends Brand<"NonEmptyRec", object>>(
			record:
				& T
				& (unknown extends
					(T extends
						Brand<
							"NonEmptyRec",
							Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
								readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
							}
						> ? NonEmptyPayloadValue
						: never) ? unknown
					: [
						(T extends
							Brand<
								"NonEmptyRec",
								Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
									readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
								}
							> ? NonEmptyPayloadValue
							: never),
					] extends [A] ? unknown
					: never),
		) => T extends Brand<"NonEmptyRec", object>
			? Brand<
				"NonEmptyRec",
				(string extends (`${(T extends unknown ? keyof T & (string | number) : never)}`)
					? Readonly<Partial<Record<string, (B)>>>
					: Readonly<Record<(`${(T extends unknown ? keyof T & (string | number) : never)}`), (B)>>) & {
					readonly [nonEmptyValueBrand]: B;
				}
			>
			: never)
		: {
			<T extends Brand<"NonEmptyRec", object>>(
				record:
					& T
					& (unknown extends
						(T extends
							Brand<
								"NonEmptyRec",
								Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
									readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
								}
							> ? NonEmptyPayloadValue
							: never) ? unknown
						: [
							(T extends
								Brand<
									"NonEmptyRec",
									Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
										readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
									}
								> ? NonEmptyPayloadValue
								: never),
						] extends [A] ? unknown
						: never),
			): T extends Brand<"NonEmptyRec", object>
				? Brand<
					"NonEmptyRec",
					(string extends (`${(T extends unknown ? keyof T & (string | number) : never)}`)
						? Readonly<Partial<Record<string, (B)>>>
						: Readonly<Record<(`${(T extends unknown ? keyof T & (string | number) : never)}`), (B)>>) & {
						readonly [nonEmptyValueBrand]: B;
					}
				>
				: never;
			(
				record:
					& R
					& (unknown extends
						(R extends
							Brand<
								"NonEmptyRec",
								Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
									readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
								}
							> ? NonEmptyPayloadValue
							: never) ? unknown
						: [
							(R extends
								Brand<
									"NonEmptyRec",
									Readonly<Partial<Record<string, infer NonEmptyPayloadValue>>> & {
										readonly [nonEmptyValueBrand]: infer NonEmptyPayloadValue;
									}
								> ? NonEmptyPayloadValue
								: never),
						] extends [A] ? unknown
						: never),
			): R extends Brand<"NonEmptyRec", object>
				? Brand<
					"NonEmptyRec",
					(string extends (`${(R extends unknown ? keyof R & (string | number) : never)}`)
						? Readonly<Partial<Record<string, (B)>>>
						: Readonly<Record<(`${(R extends unknown ? keyof R & (string | number) : never)}`), (B)>>) & {
						readonly [nonEmptyValueBrand]: B;
					}
				>
				: never;
		} =>
		((record: object) => mapKeyValues(transform)(record)) as unknown as ReturnType<
			typeof RecNonEmpty.mapWithKey<B, R, A>
		>,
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
	 * Utilities for working with guaranteed non-empty records.
	 */
	NonEmpty: RecNonEmpty,
};

export namespace Rec {
	/**
	 * A native record with dynamic keys. Only entries that exist have a value of type A: a direct
	 * read yields `A | undefined`, and `Rec.lookup` returns `None` for an absent key and
	 * `Some(undefined)` for a present key whose value is `undefined`. An arbitrary symbol property
	 * is admitted as `unknown` because it may carry any value.
	 */
	export type Sparse<A, K extends string = string> = Readonly<Partial<Record<K, A>>> & {
		readonly [entryBrand]?: { readonly [entryBrand]: A; };
		readonly [key: symbol]: unknown;
	};
	/** A non-empty record: at least one key is present. */
	export type NonEmpty<A, K extends string = string> = Brand<
		"NonEmptyRec",
		(string extends (K) ? Readonly<Partial<Record<string, (A)>>> : Readonly<Record<(K), (A)>>) & {
			readonly [nonEmptyValueBrand]: A;
		}
	>;
}
