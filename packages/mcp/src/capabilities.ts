import type { PackageName } from "./snapshot.ts";

interface Capability {
	readonly package: PackageName;
	readonly symbols: readonly string[];
	readonly guide: string;
	readonly advice: string;
}

export const capabilities = {
	"typed-errors": {
		package: "@pplnd/core",
		symbols: ["Result", "Result.tryCatch", "Result.chain"],
		guide: "guides/result",
		advice: "Use Result for a synchronous operation with a failure the caller can handle.",
	},
	"optional-values": {
		package: "@pplnd/core",
		symbols: ["Maybe", "Maybe.from.nullable", "Maybe.getOrElse"],
		guide: "guides/maybe",
		advice: "Use Maybe when absence is an expected outcome.",
	},
	"validation-errors": {
		package: "@pplnd/core",
		symbols: ["Validation", "Validation.struct"],
		guide: "guides/validation",
		advice: "Use Validation to collect independent field errors in one pass.",
	},
	"typed-async": {
		package: "@pplnd/core",
		symbols: ["Task.Result", "Task.Result.tryCatch"],
		guide: "guides/task",
		advice:
			"Use Task.Result for lazy asynchronous work that can fail. Pass its signal to work that supports cancellation.",
	},
	"cancel-stale-requests": {
		package: "@pplnd/core",
		symbols: ["Op", "Op.interpret", "Task.Result.tryCatch"],
		guide: "guides/op",
		advice: "Use Op with the restartable strategy to replace active work. Forward the signal to the request.",
	},
	debounce: {
		package: "@pplnd/core",
		symbols: ["Op", "Op.interpret", "Duration.milliseconds"],
		guide: "guides/op",
		advice: "Use Op with the debounced strategy to wait for a quiet interval before starting a waiting call.",
	},
	"state-transitions": {
		package: "@pplnd/core",
		symbols: ["Machine", "Machine.interpret"],
		guide: "guides/machine",
		advice:
			"Use Machine.interpret when entering or leaving a state owns work. Initial entry runs immediately. Report async completion through the entry-provided send so a stale completion cannot update a newer state.",
	},
	"dependency-graph": {
		package: "@pplnd/core",
		symbols: ["Graph", "Graph.run"],
		guide: "recipes/dependency-graph",
		advice: "Define shared work as one prerequisite node. Its output is reused by dependent branches once per graph run.",
	},
	"resource-lifecycle": {
		package: "@pplnd/core",
		symbols: ["Resource", "Resource.use"],
		guide: "guides/resource",
		advice: "Use Resource.use to acquire a lease, run fallible work, and release the lease.",
	},
	"request-coalescing": {
		package: "@pplnd/core",
		symbols: ["Batcher", "Batcher.make"],
		guide: "guides/batcher",
		advice: "Use Batcher to collect keyed loads into a batch the underlying API can handle together.",
	},
	"cached-lookups": {
		package: "@pplnd/core",
		symbols: ["Cache", "Cache.make"],
		guide: "guides/cache",
		advice: "Use Cache to share in-flight loads and retain results for the configured lifetime.",
	},
	"nested-updates": {
		package: "@pplnd/core",
		symbols: ["Lens"],
		guide: "guides/lens",
		advice: "Use Lens to read or update a nested field that is always present.",
	},
	"nested-optional-updates": {
		package: "@pplnd/core",
		symbols: ["Optional"],
		guide: "guides/optional",
		advice: "Use Optional to focus on a nested field that may be absent.",
	},
	"typed-events": {
		package: "@pplnd/core",
		symbols: ["EventBus", "EventBus.emit"],
		guide: "guides/event-bus",
		advice: "Use EventBus when several consumers need the same message. emit delivers synchronously and returns void.",
	},
	"forward-selected-events": {
		package: "@pplnd/core",
		symbols: ["EventBus.forward"],
		guide: "guides/event-bus",
		advice:
			"Bridge domain buses with forward({ from, to, only }). Keep the returned stop function with the owner of the connection.",
	},
	"pure-transitions": {
		package: "@pplnd/core",
		symbols: ["Machine.transition", "Machine.to.reducer"],
		guide: "guides/machine",
		advice:
			"Compute the next state with transition or adapt the machine to a reducer. These operations skip entry and exit effects.",
	},
	"react-op-state": {
		package: "@pplnd/react",
		symbols: ["useOp"],
		guide: "guides/use-op",
		advice: "Use useOp to subscribe to an Op manager owned by the application.",
	},
	"react-actor-state": {
		package: "@pplnd/react",
		symbols: ["useActor"],
		guide: "guides/use-actor",
		advice: "Use useActor to select state from an existing Machine actor.",
	},
	"quota-per-attempt": {
		package: "@pplnd/core",
		symbols: ["RateLimiter.make", "Task.Result.retry"],
		guide: "guides/rate-limiter",
		advice:
			"If each outbound attempt consumes quota, acquire a permit inside the retried task. Each retry then takes a fresh permit.",
	},
	"external-json": {
		package: "@pplnd/core",
		symbols: ["Json.parse", "Refinement"],
		guide: "guides/json",
		advice:
			"Parse external JSON as unknown, then check the expected shape with a refinement. A type argument alone trusts the payload.",
	},
	"starts-per-window": {
		package: "@pplnd/core",
		symbols: ["RateLimiter.make"],
		guide: "guides/rate-limiter",
		advice: "Use RateLimiter to cap starts within a time window. Choose whether callers wait or receive a refusal.",
	},
	"concurrent-jobs": {
		package: "@pplnd/core",
		symbols: ["Op.interpret"],
		guide: "guides/op",
		advice:
			"Set the concurrent Op strategy to bound active calls. Choose whether overflow queues or drops incoming calls.",
	},
	"exclusive-leases": {
		package: "@pplnd/core",
		symbols: ["Pool.make"],
		guide: "guides/pool",
		advice: "Bound the number of reusable connections with a pool. Release each lease when its caller finishes.",
	},
	"retry-request": {
		package: "@pplnd/core",
		symbols: ["Task.Result.retry"],
		guide: "guides/policies",
		advice: "Apply a bounded retry policy to one request and select the errors that justify another attempt.",
	},
	"restart-worker": {
		package: "@pplnd/core",
		symbols: ["Supervisor.make"],
		guide: "guides/supervisor",
		advice: "Give the process ownership of a worker and configure which failures restart it.",
	},
	"pause-failing-dependency": {
		package: "@pplnd/core",
		symbols: ["CircuitBreaker.make"],
		guide: "guides/circuit-breaker",
		advice: "Share a breaker across callers so qualifying failures suspend new calls until a recovery probe is due.",
	},
	"compensate-steps": {
		package: "@pplnd/core",
		symbols: ["Transaction.run"],
		guide: "guides/transaction",
		advice: "Declare an undo for each reversible step. A later failure compensates completed steps in reverse order.",
	},
	"value-with-warning": {
		package: "@pplnd/core",
		symbols: ["These.make.both"],
		guide: "guides/these",
		advice: "Use Both when a caller must receive a usable reading together with a warning.",
	},
	"ordered-history": {
		package: "@pplnd/core",
		symbols: ["Logged.chain"],
		guide: "guides/logged",
		advice: "Carry ordered entries alongside the value when each processing step contributes to its history.",
	},
	"require-first-item": {
		package: "@pplnd/core",
		symbols: ["Arr.is.nonEmpty", "Arr.NonEmpty.head"],
		guide: "guides/nonempty",
		advice:
			"Check for an empty array at the boundary, then pass the non-empty array downstream. Its tail can still be empty.",
	},
	"component-resource": {
		package: "@pplnd/react",
		symbols: ["useResource"],
		guide: "guides/use-resource",
		advice: "Acquire a resource in a component-owned scope when unmounting must release a handle.",
	},
	"component-load": {
		package: "@pplnd/react",
		symbols: ["useLoad"],
		guide: "guides/use-load",
		advice:
			"Use useLoad for a mount- or input-driven load. The hook owns cancellation when the input changes or the component unmounts.",
	},
	"mounted-polling": {
		package: "@pplnd/react",
		symbols: ["useOpPoll"],
		guide: "guides/use-op-poll",
		advice: "Poll an existing manager while a view is mounted and stop its schedule on unmount.",
	},
	"await-running-work": {
		package: "@pplnd/core",
		symbols: ["Deferred", "Deferred.from.Promise"],
		guide: "guides/deferred",
		advice:
			"Use Deferred for a producer that is already running and guaranteed not to reject. Pass a function to Task.Result.tryCatch when the work should start later or can fail.",
	},
	"distinguish-cancellation": {
		package: "@pplnd/core",
		symbols: ["Aborted", "Aborted.is"],
		guide: "guides/aborted",
		advice:
			"Check Aborted.is before reading an error. The cancellation reason is unknown, so do not treat it as an application failure.",
	},
	"fixed-environment": {
		package: "@pplnd/core",
		symbols: ["Reader"],
		guide: "guides/reader",
		advice: "Use Reader when every step needs the same configuration and nothing updates it.",
	},
	"threaded-state": {
		package: "@pplnd/core",
		symbols: ["State", "State.run", "State.execute"],
		guide: "guides/state",
		advice: "Use State when each step must pass an updated value to the next one.",
	},
	"paired-outputs": {
		package: "@pplnd/core",
		symbols: ["Pair", "Pair.make"],
		guide: "guides/pair",
		advice:
			"Use Pair when the caller needs two related results returned together. Use State instead when a computation updates that state along the way.",
	},
	"boolean-check": {
		package: "@pplnd/core",
		symbols: ["Predicate", "Predicate.all"],
		guide: "guides/predicate",
		advice: "Use Predicate for a reusable yes-or-no test that does not change the value's type.",
	},
	"narrowed-type": {
		package: "@pplnd/core",
		symbols: ["Refinement", "Refinement.compose"],
		guide: "guides/refinement",
		advice: "Use Refinement when a passing check should also narrow the TypeScript type.",
	},
	"distinct-identity": {
		package: "@pplnd/core",
		symbols: ["Brand", "Brand.wrap"],
		guide: "guides/brand",
		advice:
			"Use Brand to keep two same-shaped values apart, such as a customer id and an invoice id. Validate the format before applying the brand.",
	},
	"ordered-list": {
		package: "@pplnd/core",
		symbols: ["Arr"],
		guide: "guides/arr",
		advice: "Use Arr when order and duplicates both carry meaning.",
	},
	"string-keyed-record": {
		package: "@pplnd/core",
		symbols: ["Rec"],
		guide: "guides/rec",
		advice: "Use Rec when keys are strings known ahead of time and the shape should stay visible to the type checker.",
	},
	"arbitrary-key-map": {
		package: "@pplnd/core",
		symbols: ["Dict"],
		guide: "guides/dict",
		advice: "Use Dict when keys are values the program computes at runtime and callers need lookup by key.",
	},
	"membership-set": {
		package: "@pplnd/core",
		symbols: ["Uniq"],
		guide: "guides/uniq",
		advice: "Use Uniq when callers ask whether a value is present and duplicates carry no meaning.",
	},
	"collect-all-errors": {
		package: "@pplnd/core",
		symbols: ["Arr.traverse.Validation", "Validation"],
		guide: "guides/validation",
		advice:
			"Collect every failure when independent items are checked in one pass. Use the Result traversal when the first failure should stop the work.",
	},
	"reused-equality": {
		package: "@pplnd/core",
		symbols: ["Equality.by", "Equality.struct"],
		guide: "guides/equality",
		advice: "Use Equality when sameness is decided by selected fields and the same rule is reused across collections.",
	},
	"reused-ordering": {
		package: "@pplnd/core",
		symbols: ["Ordering.by", "Ordering.thenBy"],
		guide: "guides/ordering",
		advice: "Use Ordering when sorting needs named tiebreakers that several callers share.",
	},
	"merge-rule": {
		package: "@pplnd/core",
		symbols: ["Combinable.combineAll"],
		guide: "guides/combinable",
		advice:
			"Use Combinable when a collection collapses into one value. Its empty value decides the result for an empty input.",
	},
	"boolean-config": {
		package: "@pplnd/core",
		symbols: ["Bool", "Bool.from.string"],
		guide: "guides/bool",
		advice:
			"Use Bool.from.string for configuration flags. It returns None for text it does not recognize instead of guessing.",
	},
	"text-config": {
		package: "@pplnd/core",
		symbols: ["Str", "Str.is.blank"],
		guide: "guides/str",
		advice: "Use Str.trim before comparing configuration text, and Str.is.blank to treat whitespace as absent.",
	},
	"numeric-config": {
		package: "@pplnd/core",
		symbols: ["Num", "Num.from.string"],
		guide: "guides/num",
		advice: "Use Num.from.string when the whole text must be numeric; it returns None for blank or non-finite input.",
	},
	"exact-integer-config": {
		package: "@pplnd/core",
		symbols: ["BigNum", "BigNum.from.string"],
		guide: "guides/bignum",
		advice: "Use BigNum.from.string when an integer must stay exact beyond the safe-number range.",
	},
	"time-quantity-config": {
		package: "@pplnd/core",
		symbols: ["Duration", "Duration.milliseconds", "Duration.to.seconds"],
		guide: "guides/duration",
		advice: "Use Duration for time quantities so unit boundaries stay explicit and conversions are named.",
	},
	"request-progress": {
		package: "@pplnd/core",
		symbols: ["RemoteData", "RemoteData.make"],
		guide: "guides/remote-data",
		advice: "Use RemoteData when a view must distinguish not started, loading, failed, and loaded.",
	},
	"owned-actor-state": {
		package: "@pplnd/react",
		symbols: ["useMachine"],
		guide: "guides/use-machine",
		advice: "Use useMachine when the component should own one actor for its mount lifetime and release it on unmount.",
	},
	"component-event-subscription": {
		package: "@pplnd/react",
		symbols: ["useEventBus"],
		guide: "guides/use-event-bus",
		advice: "Use useEventBus to receive live bus events for one key while the component is mounted.",
	},
} satisfies Record<string, Capability>;

export type Requirement = keyof typeof capabilities;

const workflowChoices: readonly { requirements: readonly Requirement[]; question: string; }[] = [
	{
		requirements: ["typed-events", "forward-selected-events"],
		question: "Do local listeners need this message, or should a selected subset cross into another domain bus?",
	},
	{
		requirements: ["dependency-graph", "cached-lookups"],
		question:
			"Should branches share a prerequisite within this run, or should later requests reuse the value under a freshness policy?",
	},
	{
		requirements: ["state-transitions", "pure-transitions"],
		question: "Should entering and leaving a state start and stop work, or should dispatch only compute the next state?",
	},
	{
		requirements: ["cancel-stale-requests", "debounce"],
		question: "Should new input stop the active request immediately, or should it run while the quiet interval elapses?",
	},
	{
		requirements: ["starts-per-window", "concurrent-jobs", "exclusive-leases"],
		question: "Does the limit count starts per time window, jobs running at once, or reusable items checked out?",
	},
	{
		requirements: ["retry-request", "restart-worker", "pause-failing-dependency"],
		question: "Does recovery belong to one request, a process-owned worker, or all callers of a failing dependency?",
	},
	{
		requirements: ["dependency-graph", "compensate-steps"],
		question: "Which completed steps need undoing if a later step fails?",
	},
	{
		requirements: ["component-load", "component-resource"],
		question: "Does unmount need to release an acquired handle?",
	},
	{
		requirements: ["mounted-polling", "restart-worker"],
		question: "Should the schedule stop when the view unmounts or live for the process lifetime?",
	},
	{
		requirements: ["value-with-warning", "ordered-history"],
		question: "Does the caller need a warning alongside a value, or the ordered history of processing steps?",
	},
	{
		requirements: ["await-running-work", "typed-async"],
		question: "Has the work already started, or should the caller decide when it begins?",
	},
	{
		requirements: ["fixed-environment", "threaded-state", "paired-outputs"],
		question:
			"Does the shared context stay fixed, change between steps, or just need to be returned alongside the result?",
	},
	{
		requirements: ["boolean-check", "narrowed-type", "distinct-identity"],
		question: "Should the check answer yes or no, narrow the type, or keep two same-shaped values apart?",
	},
	{
		requirements: ["ordered-list", "string-keyed-record", "arbitrary-key-map", "membership-set"],
		question:
			"Do order and duplicates matter, are keys plain strings known ahead of time, and do callers need membership tests?",
	},
	{
		requirements: ["typed-errors", "validation-errors", "collect-all-errors"],
		question: "Should processing stop at the first failure or report every failure?",
	},
	{
		requirements: ["reused-equality", "reused-ordering", "merge-rule"],
		question: "Should this shared rule decide sameness, order, or how a collection collapses into one value?",
	},
	{
		requirements: ["boolean-config", "text-config", "numeric-config", "exact-integer-config", "time-quantity-config"],
		question:
			"Is the setting a flag or text, a number that may need exactness beyond the safe range, or a time quantity?",
	},
	{
		requirements: ["react-actor-state", "owned-actor-state", "component-event-subscription"],
		question: "Who owns the actor's lifetime: the component, the application, or neither when events arrive on a bus?",
	},
];

export function recommend(requirements: readonly Requirement[], packageName: PackageName) {
	const decisions: string[] = [];
	const grouped = new Set(requirements);
	const asyncWork = grouped.has("typed-async") || grouped.has("cancel-stale-requests") || grouped.has("debounce");
	const conditionalRequirements = new Set<Requirement>();
	for (const choice of workflowChoices) {
		const selected = choice.requirements.filter((requirement) => grouped.has(requirement));
		if (
			selected.length < 2 || !selected.some((requirement) => capabilities[requirement].package === packageName)
		) { continue; }
		decisions.push(choice.question);
		for (const requirement of selected) { conditionalRequirements.add(requirement); }
	}
	const eventDrivenMachine = grouped.has("typed-events") && grouped.has("state-transitions");
	if (eventDrivenMachine && packageName === "@pplnd/core") {
		decisions.push("Who decides whether this event is valid in the current state?");
	}
	const recommendations = [...grouped].flatMap((requirement) => {
		const entry = requirement === "typed-errors" && asyncWork ? capabilities["typed-async"] : capabilities[requirement];
		if (entry.package !== packageName) {
			return [];
		}
		const conditional = conditionalRequirements.has(requirement);
		if (requirement === "typed-events" && eventDrivenMachine) {
			return [{
				requirement,
				...entry,
				conditional,
				guide: "recipes/events-and-state",
				symbols: ["EventBus.emit", "Machine.interpret"],
				advice:
					"Deliver the event through the bus and let the actor’s current state decide the transition. An event without a handler leaves that state unchanged.",
			}];
		}
		return [{ requirement, ...entry, conditional }];
	});
	const otherPackages = [...grouped].flatMap((requirement) => {
		const entry = capabilities[requirement];
		return entry.package === packageName ? [] : [{ requirement, package: entry.package }];
	});
	return { recommendations, decisions, otherPackages };
}
