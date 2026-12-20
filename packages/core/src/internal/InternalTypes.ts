export const isNonEmptyArr = <A>(list: readonly A[]): list is readonly [A, ...A[]] => list.length > 0;

// Combines two handler return types: related returns unify to the wider one, unrelated returns
// widen to their union.
export type WidenedReturn<First, Second> = [First] extends [Second] ? Second
	: [Second] extends [First] ? First : First | Second;

// Widens a primitive literal to its base type while keeping a branded primitive intact: a branded
// value carries a property the base primitive does not, so it is an existing value shape rather
// than a synthesized literal.
type WidenPrimitive<T, Base> = Exclude<keyof T, keyof Base> extends never ? Base : T;

// Normalizes the properties of an object-literal handler return: nested fixed-length readonly
// tuples become mutable tuples, nested objects are normalized recursively, and property literals
// (including discriminants), branded primitives, functions, and built-ins are preserved.
type WidenHandlerPropertyDeep<T> = T extends string | number | boolean | bigint | symbol ? T
	: T extends (...args: any[]) => any ? T
	: T extends Date | Map<any, any> | Set<any> | RegExp | Promise<unknown> | WeakMap<any, any> | WeakSet<any> ? T
	: T extends readonly (infer Element)[]
		? number extends T["length"] ? T : { -readonly [I in keyof T]: WidenHandlerElement<Element>; }
	: T extends object ? { [K in keyof T]: WidenHandlerProperty<T[K]>; }
	: T;

// A widened tuple element is kept only when it stays assignable to the original, so a literal
// element keeps its literal — the same literal-preservation rule nested discriminants follow —
// while an element inferred from a value widens to its base type.
type WidenHandlerElement<T> = [WidenHandlerReturn<T>] extends [T] ? WidenHandlerReturn<T> : T;

// A conditional over an unresolved generic defers and is assignable to nothing, so an unguarded
// property mapping breaks module-typed handler returns such as `RemoteData.make.success(value)`
// (the property becomes a deferred conditional instead of the generic). The guard falls back to
// an intersection with the original property exactly when the widened shape is not assignable to
// it: every concrete shape widens cleanly, and only a deferred generic keeps its assignability.
type WidenHandlerProperty<T> = [WidenHandlerPropertyDeep<T>] extends [T] ? WidenHandlerPropertyDeep<T>
	: WidenHandlerPropertyDeep<T> & T;

// Normalizes a handler return inferred through a `const` type parameter: a fixed-length readonly
// tuple becomes a mutable array of normalized elements and a top-level primitive literal widens
// to its base type, while object literals keep their property literals, including discriminants,
// their nested arrays widen, and a branded primitive keeps its brand. A variadic readonly tuple
// is an existing value shape and stays as-is.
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

// Combines the handler returns of a match cases object: each handler return is normalized via
// `WidenHandlerReturn`, then related returns unify and unrelated returns widen to their union.
export type MatchReturn<Handlers extends readonly unknown[]> = Handlers extends readonly [infer First, ...infer Rest]
	? Rest extends readonly [] ? WidenHandlerReturn<First> : WidenedReturn<WidenHandlerReturn<First>, MatchReturn<Rest>>
	: never;
