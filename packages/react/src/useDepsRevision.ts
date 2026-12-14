import { useState } from "react";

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
 *
 * The comparison happens during render through React's "adjusting state when a prop changes"
 * pattern: the revision is already incremented in the committed render, so a change that lands
 * in the same update as another restart input (an interval or a reload) produces one effect
 * invocation instead of a follow-up one.
 */
export const useDepsRevision = (deps: readonly unknown[]): number => {
	const [state, setState] = useState(() => ({ deps, revision: 0 }));
	if (!sameElements(state.deps, deps)) {
		setState({ deps, revision: state.revision + 1 });
	}
	return state.revision;
};
