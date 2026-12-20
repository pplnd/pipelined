// Fixture for docs/src/content/docs/guides/use-op.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { Duration, Op, RetryPolicy, Task } from "@pplnd/core";
import { useOp } from "@pplnd/react";
import { useEffect } from "react";

type Draft = { readonly id: string; readonly body: string; };
declare const persist: (draft: Draft) => Task.Result<string, void>;

// --- block: autosaving a draft ---
// Component.state.ts — strategy configured outside React
const saveOp = Op.make((draft: Draft) => persist(draft));
export const saveManager = Op.interpret(saveOp, {
	strategy: "debounced",
	duration: Duration.milliseconds(400),
	retry: RetryPolicy.constant({ attempts: 3, delay: Duration.seconds(2) }),
});

// Autosaver.view.tsx — React renders the resulting state union
export function Autosaver({ draft }: { draft: Draft; }) {
	const { state, run } = useOp(saveManager);

	useEffect(() => {
		void run(draft);
	}, [run, draft]);

	return Op.is.pending(state)
		? "Saving…"
		: Op.is.retrying(state)
		? `Retrying (${state.attempt})…`
		: Op.is.idle(state)
		? "All changes saved"
		: Op.Outcome.is.ok(state)
		? "Saved"
		: Op.Outcome.is.err(state)
		? `Save failed: ${state.error}`
		: "Interrupted";
}
