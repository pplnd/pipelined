// =============================================================================
// Imports
// =============================================================================
import { Maybe } from "../Core/Maybe.ts";
import { toBoundedCount, toFiniteCount } from "../internal/Numbers.ts";
import type { Brand } from "../Types/Brand.ts";

// =============================================================================
// Types
// =============================================================================
const toMaybeArray = <A>(values: readonly (A | undefined)[], offset = 0): readonly Maybe<A>[] => {
	const fromNullable = Maybe.from.nullable;
	const count = values.length - offset;
	const result = new Array<Maybe<A>>(count);
	for (let i = 0; i < count; i++) { result[i] = fromNullable(values[offset + i]); }
	return result;
};

function split(separator: string): (text: string) => readonly string[];
function split(separator: RegExp): (text: string) => readonly Maybe<string>[];
function split(separator: string | RegExp): (text: string) => readonly string[] | readonly Maybe<string>[];
function split(separator: string | RegExp): (text: string) => readonly string[] | readonly Maybe<string>[] {
	return (text: string) => typeof separator === "string" ? text.split(separator) : toMaybeArray(text.split(separator));
}

const namedGroups = <A>(groups?: Record<string, A>): ReadonlyMap<string, Maybe<A>> => {
	const result = new Map<string, Maybe<A>>();
	for (const [key, value] of Object.entries(groups ?? {})) { result.set(key, Maybe.from.nullable(value)); }
	return result;
};

// =============================================================================
// Private Helpers & NonEmpty Constructors
// =============================================================================
const isAscii = (text: string): boolean => {
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) > 127) {
			return false;
		}
	}
	return true;
};

/** Backs a UTF-16 cut point out of the middle of a surrogate pair. */
const safeCut = (text: string, cut: number): number => {
	if (cut <= 0 || cut >= text.length) { return Math.max(0, Math.min(cut, text.length)); }
	const previous = text.charCodeAt(cut - 1);
	const next = text.charCodeAt(cut);
	return previous >= 0xD800 && previous <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF ? cut - 1 : cut;
};

let cachedSegmenter: Intl.Segmenter | undefined;

const getSegmenter = (): Intl.Segmenter => {
	if (typeof Intl?.Segmenter !== "function") {
		throw new TypeError("Str.graphemeSize requires Intl.Segmenter to be supported in the runtime environment.");
	}
	return (cachedSegmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" }));
};

const StrNonEmptyConst = {
	// --- from ---
	from: {
		/**
		 * Returns Some containing a non-empty string if the string is not empty, None otherwise.
		 *
		 * @example
		 * ```ts
		 * Str.NonEmpty.from.string("hello"); // Some("hello")
		 * Str.NonEmpty.from.string("");      // None
		 * ```
		 */
		string: (
			text: string,
		): Maybe<
			Brand<"NonEmptyStr", string>
		> => (text.length > 0 ? Maybe.make.some(text as Brand<"NonEmptyStr", string>) : Maybe.make.none()),
	},
};

const isEmpty = (text: string): boolean => text.length === 0;
const isNonEmpty = (text: string): text is Brand<"NonEmptyStr", string> => text.length > 0;
const isBlank = (text: string): boolean => text.trim().length === 0;

// =============================================================================
// Public Export
// =============================================================================
/** Clones a pattern without the global flag so `replace` substitutes only the first match. */
const toFirstMatchRegex = (pattern: string | RegExp): string | RegExp =>
	typeof pattern === "string" ? pattern : new RegExp(pattern.source, pattern.flags.replace(/g/gu, ""));

/** Normalizes a pattern for `replaceAll`: non-global regular expressions become global. */
const toGlobalRegex = (pattern: string | RegExp): string | RegExp =>
	typeof pattern === "string"
		? pattern
		: pattern.global
		? new RegExp(pattern.source, pattern.flags)
		: new RegExp(pattern.source, `${pattern.flags}g`);

/** The longest string the engine can allocate; padding targets beyond it leave the text unchanged. */
const maxStringLength = (): number => 2 ** 29 - 24;

export const Str = {
	/**
	 * Predicates and type guards for strings.
	 */
	is: {
		/**
		 * Returns `true` when the string is empty.
		 *
		 * @see {@link Str | Str.is.nonEmpty} for checking if a string contains at least one character.
		 *
		 * @example
		 * ```ts
		 * pipe("", Str.is.empty);   // true
		 * pipe("hi", Str.is.empty); // false
		 * ```
		 */
		empty: isEmpty,

		/**
		 * Type guard to check if a string is non-empty.
		 *
		 * @see {@link Str | Str.is.empty} for checking if a string has zero length.
		 *
		 * @example
		 * ```ts
		 * pipe("hi", Str.is.nonEmpty); // true
		 * pipe("", Str.is.nonEmpty);   // false
		 * ```
		 */
		nonEmpty: isNonEmpty,

		/**
		 * Returns `true` when the string is empty or contains only whitespace.
		 *
		 * @see {@link Str | Str.is.empty} for checking zero length without trimming whitespace.
		 *
		 * @example
		 * ```ts
		 * pipe("   ", Str.is.blank); // true
		 * pipe("hi", Str.is.blank);  // false
		 * ```
		 */
		blank: isBlank,
	},

	/**
	 * Splits a string by a separator. String separators yield strings. Regex separators wrap every
	 * part and capture in `Maybe`, with `None` for an unmatched capture.
	 *
	 * @example
	 * ```ts
	 * pipe("a,b,c", Str.split(",")); // ["a", "b", "c"]
	 * ```
	 */
	split,

	/**
	 * Removes leading and trailing whitespace from a string.
	 *
	 * @example
	 * ```ts
	 * pipe("  hello  ", Str.trim); // "hello"
	 * ```
	 */
	trim: (text: string): string => text.trim(),

	/**
	 * Returns `true` when the string contains the given substring.
	 *
	 * @example
	 * ```ts
	 * pipe("hello world", Str.includes("world")); // true
	 * pipe("hello world", Str.includes("xyz"));   // false
	 * ```
	 */
	includes: (substring: string) => (text: string): boolean => text.includes(substring),

	/**
	 * Replaces the first occurrence of a pattern in a string. Data-last: use in `pipe`.
	 *
	 * @see {@link replaceAll} for substituting every occurrence instead of only the first.
	 *
	 * @example
	 * ```ts
	 * pipe("v1.2.3", Str.replace("v", "version ")); // "version 1.2.3"
	 * pipe("Hello World", Str.replace(/world/i, "Earth")); // "Hello Earth"
	 * ```
	 *
	 * A regular expression pattern is never mutated: its `lastIndex` is preserved, and frozen
	 * expressions are supported.
	 */
	replace: (pattern: string | RegExp, replacement: string) => (text: string): string =>
		text.replace(toFirstMatchRegex(pattern), replacement),

	/**
	 * Replaces all occurrences of a pattern in a string. Data-last: use in `pipe`.
	 *
	 * @see {@link replace} for substituting only the first occurrence.
	 *
	 * @example
	 * ```ts
	 * pipe("2024-01-04", Str.replaceAll("-", ".")); // "2024.01.04"
	 * pipe("aAbBaA", Str.replaceAll(/a/gi, "x")); // "xxbBxx"
	 * ```
	 *
	 * A non-global regular expression is treated as global instead of throwing.
	 */
	replaceAll: (pattern: string | RegExp, replacement: string) => (text: string): string =>
		text.replaceAll(toGlobalRegex(pattern), replacement),

	/**
	 * Returns `true` when the string starts with the given prefix.
	 *
	 * @see {@link endsWith} for checking suffix matches.
	 *
	 * @example
	 * ```ts
	 * pipe("hello world", Str.startsWith("hello")); // true
	 * pipe("hello world", Str.startsWith("world")); // false
	 * ```
	 */
	startsWith: (prefix: string) => (text: string): boolean => text.startsWith(prefix),

	/**
	 * Returns `true` when the string ends with the given suffix.
	 *
	 * @see {@link startsWith} for checking prefix matches.
	 *
	 * @example
	 * ```ts
	 * pipe("hello world", Str.endsWith("world")); // true
	 * pipe("hello world", Str.endsWith("hello")); // false
	 * ```
	 */
	endsWith: (suffix: string) => (text: string): boolean => text.endsWith(suffix),

	/**
	 * Converts a string to uppercase.
	 *
	 * @see {@link toLowerCase} for lowercasing characters.
	 *
	 * @example
	 * ```ts
	 * pipe("hello", Str.toUpperCase); // "HELLO"
	 * ```
	 */
	toUpperCase: (text: string): string => text.toUpperCase(),

	/**
	 * Converts a string to lowercase.
	 *
	 * @see {@link toUpperCase} for uppercasing characters.
	 *
	 * @example
	 * ```ts
	 * pipe("HELLO", Str.toLowerCase); // "hello"
	 * ```
	 */
	toLowerCase: (text: string): string => text.toLowerCase(),

	/**
	 * Converts the first character of a string to uppercase.
	 *
	 * @see {@link uncapitalize} for converting the first character to lowercase.
	 *
	 * @example
	 * ```ts
	 * pipe("hello", Str.capitalize); // "Hello"
	 * ```
	 */
	capitalize: (text: string): string => text.length === 0 ? "" : text.replace(/^./su, (char) => char.toUpperCase()),

	/**
	 * Splits a string into lines, normalising `\r\n` and `\r` line endings.
	 *
	 * @example
	 * ```ts
	 * Str.lines("one\ntwo\nthree"); // ["one", "two", "three"]
	 * Str.lines("a\r\nb");         // ["a", "b"]
	 * ```
	 */
	lines: (text: string): readonly string[] => text.split(/\r?\n|\r/u),

	/**
	 * Splits a string into words on any whitespace boundary, filtering out empty strings.
	 *
	 * @example
	 * ```ts
	 * Str.words("  hello   world  "); // ["hello", "world"]
	 * ```
	 */
	words: (text: string): readonly string[] => text.match(/\S+/gu) ?? [],

	/**
	 * Returns the UTF-16 code-unit length of the string.
	 *
	 * @see {@link graphemeSize} for counting user-perceived characters/emojis.
	 *
	 * @example
	 * ```ts
	 * pipe("hello", Str.size); // 5
	 * pipe("", Str.size);      // 0
	 * ```
	 */
	size: (text: string): number => text.length,

	/**
	 * Returns the number of user-perceived characters (grapheme clusters) in the string,
	 * correctly counting emojis and complex Unicode sequences.
	 *
	 * @see {@link size} for fast UTF-16 code-unit length.
	 *
	 * @example
	 * ```ts
	 * pipe("👨‍👩‍👧‍👦", Str.graphemeSize); // 1
	 * pipe("👨‍👩‍👧‍👦", Str.size);         // 11
	 * ```
	 */
	graphemeSize: (text: string): number => {
		if (text.length === 0) {
			return 0;
		}
		if (isAscii(text)) {
			// CRLF is a single grapheme cluster even though it is two code units.
			let crlf = 0;
			for (let i = 0; i < text.length - 1; i++) {
				if (text.charCodeAt(i) === 13 && text.charCodeAt(i + 1) === 10) {
					crlf++;
				}
			}
			return text.length - crlf;
		}
		const segmenter = getSegmenter();
		let count = 0;
		for (const _ of segmenter.segment(text)) {
			count++;
		}
		return count;
	},

	/**
	 * Extracts a substring between two indices. Data-last: use in `pipe`.
	 *
	 * @example
	 * ```ts
	 * pipe("hello", Str.slice(1, 3)); // "el"
	 * pipe("hello", Str.slice(2));    // "llo"
	 * ```
	 */
	slice: (start: number, end?: number) => (text: string): string => text.slice(start, end),

	/**
	 * Pads the start of a string to a specified length. Data-last: use in `pipe`.
	 * Fractional targets are floored; negative, `NaN`, infinite, and beyond-maximum-length targets
	 * leave the text unchanged.
	 *
	 * @see {@link padEnd} for padding the right side of a string.
	 *
	 * @example
	 * ```ts
	 * pipe("5", Str.padStart(3, "0")); // "005"
	 * pipe("hi", Str.padStart(5));     // "   hi"
	 * ```
	 */
	padStart: (maxLength: number, fillString?: string) => (text: string): string => {
		const target = toFiniteCount(maxLength, text.length);
		return target > maxStringLength() ? text : text.padStart(target, fillString);
	},

	/**
	 * Pads the end of a string to a specified length. Data-last: use in `pipe`.
	 * Fractional targets are floored; negative, `NaN`, infinite, and beyond-maximum-length targets
	 * leave the text unchanged.
	 *
	 * @see {@link padStart} for padding the left side of a string.
	 *
	 * @example
	 * ```ts
	 * pipe("hi", Str.padEnd(5, "."));  // "hi..."
	 * pipe("hi", Str.padEnd(5));       // "hi   "
	 * ```
	 */
	padEnd: (maxLength: number, fillString?: string) => (text: string): string => {
		const target = toFiniteCount(maxLength, text.length);
		return target > maxStringLength() ? text : text.padEnd(target, fillString);
	},

	/**
	 * Returns full matches and Maybe-wrapped captures. Global patterns collect full matches only.
	 * Clones stateful `/g` and `/y` patterns so the caller's `lastIndex` is never mutated.
	 * `indices.full` is the full-match range, `indices.captures` is parallel to `captures`, and
	 * `indices.groups` holds named-group ranges; for a global pattern `captures` is empty and
	 * `indices` is `None`.
	 *
	 * @see {@link test} for boolean validation without extracting capture groups.
	 *
	 * @example
	 * ```ts
	 * pipe("hello 42", Str.match(/\d+/)); // Some with matches ["42"]
	 * pipe("hello", Str.match(/\d+/));    // None
	 * ```
	 */
	match: (pattern: RegExp) => (text: string): Maybe<Str.Match> => {
		const matcher = pattern.global || pattern.sticky ? new RegExp(pattern.source, pattern.flags) : pattern;
		const result = text.match(matcher);
		if (result === null) { return Maybe.make.none(); }
		const { indices } = result;
		return Maybe.make.some({
			matches: pattern.global ? [result[0], ...result.slice(1)] : [result[0]],
			captures: pattern.global ? [] : toMaybeArray(result, 1),
			groups: namedGroups(result.groups),
			index: Maybe.from.nullable(result.index),
			input: text,
			indices: indices
				? Maybe.make.some({
					full: Maybe.from.nullable(indices[0]),
					captures: toMaybeArray(indices, 1),
					groups: namedGroups(indices.groups),
				})
				: Maybe.make.none(),
		});
	},

	/**
	 * Tests whether a string matches a regular expression.
	 * Clones stateful `/g` and `/y` patterns so the caller's `lastIndex` is never mutated.
	 *
	 * @see {@link match} for extracting capture groups into a Maybe.
	 *
	 * @example
	 * ```ts
	 * pipe("user@example.com", Str.test(/^[^@]+@[^@]+$/)); // true
	 * pipe("invalid-email", Str.test(/^[^@]+@[^@]+$/));    // false
	 * ```
	 */
	test: (pattern: RegExp) => (text: string): boolean => {
		const matcher = pattern.global || pattern.sticky ? new RegExp(pattern.source, pattern.flags) : pattern;
		return matcher.test(text);
	},

	/**
	 * Converts the first character of a string to lower case.
	 *
	 * @see {@link capitalize} for converting the first character to uppercase.
	 *
	 * @example
	 * ```ts
	 * pipe("Hello", Str.uncapitalize); // "hello"
	 * pipe("", Str.uncapitalize);      // ""
	 * ```
	 */
	uncapitalize: (text: string): string => text.length === 0 ? "" : text.replace(/^./su, (char) => char.toLowerCase()),

	/**
	 * Truncates a string to a maximum length, appending an optional suffix (default `"..."`).
	 * Data-last curried signature.
	 *
	 * @example
	 * ```ts
	 * pipe("Hello, world!", Str.truncate({ length: 8 })); // "Hello..."
	 * pipe("Hello", Str.truncate({ length: 10 }));        // "Hello"
	 * pipe("Hello, world!", Str.truncate({ length: 8, suffix: "…" })); // "Hello, …"
	 * ```
	 */
	truncate: (options: { length: number; suffix?: string; }) => (text: string): string => {
		const { length, suffix = "..." } = options;
		const targetLength = toBoundedCount(length, text.length);
		if (text.length <= targetLength) {
			return text;
		}
		if (targetLength <= suffix.length) {
			return suffix.slice(0, safeCut(suffix, targetLength));
		}
		return text.slice(0, safeCut(text, targetLength - suffix.length)) + suffix;
	},

	/**
	 * Utilities for working with guaranteed non-empty strings (`NonEmpty`).
	 */
	NonEmpty: StrNonEmptyConst,
};

export namespace Str {
	/**
	 * Full matches, optional captures and their source locations. Global patterns collect full
	 * matches only. `indices.full` is the full-match range, `indices.captures` is parallel to
	 * `captures`, and `indices.groups` holds named-group ranges; for a global pattern `captures`
	 * is empty and `indices` is `None`.
	 */
	export type Match = {
		readonly matches: readonly [string, ...string[]];
		readonly captures: readonly Maybe<string>[];
		readonly groups: ReadonlyMap<string, Maybe<string>>;
		readonly index: Maybe<number>;
		readonly input: string;
		readonly indices: Maybe<{
			/** Source range of the full match. */
			readonly full: Maybe<readonly [number, number]>;
			/** Source ranges of the capture groups, parallel to `captures` (`captures[i]` is at `indices.captures[i]`). */
			readonly captures: readonly Maybe<readonly [number, number]>[];
			/** Source ranges of the named capture groups. */
			readonly groups: ReadonlyMap<string, Maybe<readonly [number, number]>>;
		}>;
	};

	/**
	 * A branded type representing a string with at least one character.
	 */
	export type NonEmpty = Brand<"NonEmptyStr", string>;
}
