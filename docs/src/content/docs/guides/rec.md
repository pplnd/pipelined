---
title: Rec — Record Utilities
description: Merge, map, and look up string-keyed plain objects without mutating the input.
---

A product ships with default interface labels, and each locale overrides a handful of them. The
renderer reads one label per key, and a key that exists in neither place reaches the screen as the
text `undefined`. The defaults must also stay unchanged, because the next locale merges against the
same set.

## Core Behavior

`Rec` operates on plain string-keyed objects. No operation modifies the input object.

- `lookup` returns `Some` for an own key, including one whose value is `undefined`; an inherited key
  returns `None`.
- `merge` is shallow and gives the supplied object precedence; `mergeWith` combines colliding values
  with a callback.
- `traverse` and `sequence` combine `Maybe` or `Result` values across own enumerable string and
  numeric keys and stop at the first `None` or `Err`; symbol keys are omitted.
- `map`, `filter`, and `size` read `Object.keys`, so only own enumerable string keys are included.

Reach for `Rec` when keys are strings and the value is a plain object. [`Dict`](/guides/dict/) keeps
keys that are not strings, or that must be compared by identity. The
[choosing guide](/basics/choosing/) compares the collections.

## Example: Locale Labels

An application keeps default labels and lets each locale override a few of them. Rendering needs one
label per key, with a visible placeholder when neither the locale file nor the defaults define it.

`merge` gives the override object precedence; `lookup` then reports whether a key survived.

### Resolving Labels

```ts
import { Maybe, Rec, pipe } from "@pplnd/core";

const defaults = {
  save: "Save",
  cancel: "Cancel",
  delete: "Delete",
};

const overrides = {
  save: "Enregistrer",
  delete: "Supprimer",
};

const labels = pipe(defaults, Rec.merge(overrides));

const labelFor = (key: string): string =>
  pipe(labels, Rec.lookup(key), Maybe.getOrElse(() => `[${key}]`));

labelFor("save"); // "Enregistrer"
labelFor("cancel"); // "Cancel"
labelFor("missing"); // "[missing]"
Rec.size(labels); // 3
```

`merge` copies both objects into a new one; the defaults and the overrides remain intact. `lookup`
reads `cancel` from the defaults and finds no entry for `missing`, which is why the fallback runs.

### Handoff: Labels Keyed by a Locale Object

A renderer that serves several locales caches the merged labels per locale. When the cache key is a
parsed locale descriptor rather than its tag, two descriptors with the same fields are still
different keys.

```ts
import { Dict, pipe } from "@pplnd/core";

type Locale = { language: string; region: string };

const canadianFrench: Locale = { language: "fr", region: "CA" };
const catalogs = Dict.singleton(canadianFrench, labels);

pipe(catalogs, Dict.lookup(canadianFrench)); // Some(labels)
pipe(catalogs, Dict.lookup({ language: "fr", region: "CA" })); // None
```

[`Dict`](/guides/dict/) stores arbitrary keys and compares them by identity, which is what a cache
keyed by a parsed descriptor needs.

## Core Operations

### Creating and Reading

| Signature                                              | What it does                                                                                                | Result                                                   |
| :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| `Rec.lookup(key)`                                      | Reads an own key; a literal key the record lacks is a compile error, a dynamic key returns the value union. | `Maybe`; `Some(undefined)` for a present undefined value |
| `Rec.keys` / `Rec.values` / `Rec.entries` / `Rec.size` | Reads own enumerable string keys, values, or the key count.                                                 | Arrays or a count                                        |
| `Rec.is.empty` / `Rec.is.nonEmpty`                     | Tests for own enumerable keys.                                                                              | Boolean; `is.nonEmpty` narrows                           |
| `Rec.from.entries(pairs)`                              | Builds an object from key-value pairs.                                                                      | `Rec.Sparse<A>`                                          |
| `Rec.to.Dict(record)`                                  | Converts to a `ReadonlyMap`.                                                                                | `ReadonlyMap`                                            |
| `Rec.NonEmpty.from.record(record)`                     | Checks for at least one key.                                                                                | `Maybe<Rec.NonEmpty<...>>`                               |

### Transforming

| Signature                                                                                                     | What it does                                               | Result                                  |
| :------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------- | :-------------------------------------- |
| `Rec.map(transform)` / `Rec.mapWithKey(transform)`                                                            | Transforms values; the keyed form receives `(key, value)`. | A new object                            |
| `Rec.filter(predicate)` / `Rec.filterWithKey(predicate)` / `Rec.filterMap(transform)` / `Rec.compact(record)` | Selects values or unwraps `Some`.                          | `Rec.Sparse`                            |
| `Rec.mapKeys(transform)` / `Rec.mapEntries(transform)`                                                        | Transforms keys / entries.                                 | `Rec.Sparse`; later collisions win      |
| `Rec.pick(...keys)` / `Rec.omit(...keys)`                                                                     | Retains or removes keys.                                   | A new object                            |
| `Rec.updateIn(path, transform)`                                                                               | Replaces a value at a nested path.                         | A new object with copies along the path |

### Combining and Running

| Signature                              | What it does                                                                             | Result                                                |
| :------------------------------------- | :--------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| `Rec.merge(other)`                     | Shallow merge; `other` wins collisions.                                                  | A new object                                          |
| `Rec.mergeWith(combine)`               | Merges with a collision callback; every value must be assignable to the callback's type. | Curried or uncurried; guaranteed fields stay required |
| `Rec.groupBy(keyBy)`                   | Groups array items under string keys.                                                    | `Rec.Sparse<readonly A[]>`                            |
| `Rec.traverse.Maybe/Result(transform)` | Maps each value into a container.                                                        | Stops at the first `None` or `Err`                    |
| `Rec.sequence.Maybe/Result(record)`    | Combines already-created containers.                                                     | The container around an object                        |

### Working with Non-Empty Records

| Signature                                                            | What it does                        | Result          |
| :------------------------------------------------------------------- | :---------------------------------- | :-------------- |
| `Rec.NonEmpty.singleton(key, value)`                                 | Creates a one-key object.           | `Rec.NonEmpty`  |
| `Rec.NonEmpty.keys` / `values` / `entries`                           | Reads contents as non-empty arrays. | `Arr.NonEmpty`  |
| `Rec.NonEmpty.map(transform)` / `Rec.NonEmpty.mapWithKey(transform)` | Transforms values.                  | `Rec.NonEmpty`  |
| `Rec.NonEmpty.reduce(reducer)`                                       | Folds from the first value.         | The final value |

## Failure Behavior and Edge Cases

Numeric keys appear as strings in `keys` and `entries`. For a union of record shapes, `lookup` can
read a field present on just one branch and returns `None` when it is absent.

`Rec.Sparse<A>` is a native record with dynamic keys. Grouping, filtering, compacting, remapping
keys, building from entries, traversing an open record, and merging dynamic records can leave keys
absent. A direct read has type `A | undefined`; `Rec.lookup` returns `None` for an absent key and
`Some(undefined)` when the key is present with that value. A symbol read is `unknown` — never a
guaranteed entry — and a record carrying a symbol property of any value type is a valid
`Rec.Sparse`. `Rec.map` and `Rec.filter` visit only present entries. On a record with declared keys,
`Rec.map`, `Rec.mapWithKey`, and `Rec.traverse` keep those keys on success. Spreading a `Rec.Sparse`
into a new object with additional fields erases the present-entry tracking, so read such a spread
through `Rec.lookup` against an explicit record type when an `undefined` value must be
distinguished.

`omit("42")` removes the numeric field `42` and skips symbols. `pick` keeps only requested own
fields. A declared required field stays required, while a key from an open string or numeric
dictionary stays optional. A dynamic key list may select just a subset, so those keys stay optional
on the result instead of being removed, and `omit` with a key chosen at runtime from a union of
names keeps that field optional because another call may retain it. A `pick` with a union of literal
names produces a union of single-key shapes: `Rec.pick(choice)` with `choice: "email" | "name"` is
typed `{ email: string } | { name: string }`, so a caller narrows before reading one field.
Likewise, `NonEmpty.singleton` writes one key, and `mapEntries` can leave possible output keys
absent. `NonEmpty.map` and `mapWithKey` keep a literal key required on the result, and a choice of
keys keeps each possible shape. `NonEmpty.keys`, `values`, and `entries` report the key names and
payload values even when the key type is a choice of literals, and keep an explicitly stored
`undefined` in the payload type.

`lookup` checks own properties, so an inherited property is absent. A present key whose value is
`undefined` is `Some(undefined)`, which differs from a missing key. A literal key the record type
does not declare is rejected at compile time, so a typo cannot silently return `None`; a
`string`-typed dynamic key keeps the value union.

```ts
import { Rec } from "@pplnd/core";

type Reading = { readonly present: undefined; readonly note?: string };
const reading: Reading = { present: undefined };

Rec.lookup("present")(reading); // Some(undefined)
Rec.lookup("note")(reading); // None — declared, absent at runtime
```

`merge` is a shallow spread. A nested object is shared with the source, and `mergeWith` receives
only the two colliding values. `mergeWith(combine)` requires every value to be assignable to the
callback's parameter type `A` (`combine: (first: A, second: A) => A`). A union-typed combine such as
`(a: number | string, b: number | string) => a` accepts records with mixed values and widens their
fields to that union, while a single-type combine rejects records holding values outside `A`. A
dynamic overlay keeps a base field required and widens its value when an override is possible, while
`mergeWith` keeps guaranteed fields required. `mapKeys` and `mapEntries` keep the later entry when
two keys collide, in enumeration order.

`map`, `filter`, `keys`, `size`, `sequence`, and `compact` use `Object.keys` and `Object.values`, so
non-enumerable, inherited, and symbol-keyed fields are ignored. An object whose only fields are
symbol keys is empty for these operations, and `Rec.is.nonEmpty` returns false.

`updateIn` copies each object along the path and copies an array with `slice`. The callback receives
`None` when a parent or the leaf is missing and `Some(value)` for an existing leaf, even when its
value is `undefined`. Annotate the callback parameter whenever it reads the payload —
`(count: Maybe<number>) => ...` — because the record arrives after the operation is built, so an
unannotated parameter is `Maybe<never>`; an optional leaf includes `undefined` because a present
`undefined` arrives as `Some(undefined)`, so an annotation that omits `undefined` is rejected. The
result keeps every unaffected field, and the changed path is typed from the callback's return value.

```ts
import { Maybe, Rec } from "@pplnd/core";

const addVisit = Rec.updateIn(["stats", "visits"], (count: Maybe<number>) =>
  Maybe.getOrElse(() => 0)(count) + 1
);
addVisit({}); // { stats: { visits: 1 } }
```

`traverse.Maybe` returns `Some({})` for an empty object, and `traverse.Result` returns `Ok({})`;
there is no missing value to stop on. `sequence` combines values that were already created; a field
whose value is `undefined` is skipped and typed optional in the output record. For a keyed
collection that must keep at least one entry, [Non-Empty Collections](/guides/nonempty/) covers the
guards that `Rec` provides.
