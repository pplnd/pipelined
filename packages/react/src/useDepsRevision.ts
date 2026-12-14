import { useEffect, useRef, useState } from "react";

const sameElements = (left: readonly unknown[], right: readonly unknown[]): boolean => {
	if (left.length !== right.length) {
		return false;
	}
	for (let i = 0; i < left.length; i++) {
		if (!Object.is(left[i], right[i])) {
			return false;
		}
	}
	return true;
};

/**
 * Returns a revision number that increments whenever the watched dependency values change,
 * including a change in array length. Hooks use it as a fixed-shape effect dependency so an
 * optional `deps` list appearing, disappearing, or changing arity still re-runs the effect
 * instead of tripping React's changed-size warning.
 */
export const useDepsRevision = (deps: readonly unknown[]): number => {
	const [revision, setRevision] = useState(0);
	const previousRef = useRef<readonly unknown[] | null>(null);
	useEffect(() => {
		const previous = previousRef.current;
		previousRef.current = deps;
		if (previous !== null && !sameElements(previous, deps)) {
			setRevision((value) => value + 1);
		}
	});
	return revision;
};
