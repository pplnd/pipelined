// =============================================================================
// Imports
// =============================================================================
import { toOptionalTimerMs, toPositiveInteger } from "../internal/Numbers.ts";
import { scheduleTimer } from "../internal/timers.ts";
import { waitForDelay } from "../internal/waitForDelay.ts";
import { Duration } from "../Types/Duration.ts";
import type { TimeoutPolicy } from "../Types/TimeoutPolicy.ts";
import { Deferred } from "./Deferred.ts";
import { Maybe as CoreMaybe } from "./Maybe.ts";
import type { Predicate } from "./Predicate.ts";
import { Result as CoreResult } from "./Result.ts";
import { TaskMaybe } from "./TaskMaybe.ts";
import { TaskResult } from "./TaskResult.ts";
import { TaskValidation } from "./TaskValidation.ts";
import { Validation as CoreValidation } from "./Validation.ts";

// =============================================================================
// Types
// =============================================================================
/**
 * A lazy async computation that always resolves.
 *
 * Two guarantees:
 * - **Lazy** — nothing starts until you call it.
 * - **Infallible** — it never rejects. If failure is possible, encode it in the
 *   return type using `Task.Result<E, A>` instead.
 *
 * An optional `AbortSignal` can be passed at the call site. Combinators like
 * `retry`, `poll`, and `timeout` thread it automatically to every inner
 * operation. Existing tasks that ignore the signal continue to work unchanged.
 *
 * Calling a Task returns a `Deferred<A>` — a one-shot async value that supports
 * `await` but has no `.catch()`, `.finally()`, or chainable `.then()`.
 *
 * **Consuming a Task:**
 *
 * Use `await task()` to run it and get the value directly:
 * ```ts
 * const value: number = await task();
 * ```
 *
 * When you need an explicit `Promise<A>` (e.g. for a third-party API), convert
 * the `Deferred` with `Deferred.to.Promise`:
 * ```ts
 * const p: Promise<number> = Deferred.to.Promise(task());
 * ```
 *
 * @example
 * ```ts
 * const getTimestamp: Task<number> = Task.make(Date.now());
 *
 * // Nothing runs yet — getTimestamp is just a description
 * const formatted = pipe(
 *   getTimestamp,
 *   Task.map(ts => new Date(ts).toISOString())
 * );
 *
 * // Execute when ready
 * const result = await formatted();
 * ```
 */
export type Task<A> = (signal?: AbortSignal) => Deferred<A>;

export namespace Task {
	/** A task tagged with a diagnostic label by `Task.withLabel`. */
	export type LabeledTask<L extends string, A> = Task<A> & { readonly label: L; };
	/** A lazy task that may produce a value or nothing: `Task<Maybe<A>>`. */
	export type Maybe<A> = Task<CoreMaybe<A>>;
	/** A fallible lazy task: `Task<Result<E, A>>` — failures are values, never throws. */
	export type Result<E, A> = Task<CoreResult<E, A>>;
	/** A lazy task whose failures accumulate: `Task<Validation<E, A>>`. */
	export type Validation<E, A> = Task<CoreValidation<E, A>>;
}

// =============================================================================
// Public Export
// =============================================================================

// Internal helper — not exported. Runs a Task and converts the result to a Promise
// so that combinators can use Promise chaining (.then, Promise.all, Promise.race, etc.)
// internally without leaking that primitive through the public API.
const toPromise = <A>(task: Task<A>, signal?: AbortSignal): Promise<A> => Deferred.to.Promise(task(signal));
// Native promise resolution unwraps a nested thenable before the next callback sees the value, so
// the declared payload is what the consumer actually receives.
const fromPromise =
	<A>(f: (signal?: AbortSignal) => PromiseLike<A> | Deferred<A>): Task<Awaited<A>> => (signal?: AbortSignal) =>
		Deferred.from.Promise(f(signal));
// A pass-through combinator hands an already-settled payload forward: no callback result is
// adopted, and every Task constructor reports the awaited value, so the payload is never a
// thenable and keeps its declared type.
const fromPassThrough =
	<A>(f: (signal?: AbortSignal) => PromiseLike<A> | Deferred<A>): Task<A> => (signal?: AbortSignal) =>
		Deferred.from.Promise(f(signal)) as Deferred<A>;

const getMs = (duration: Duration): number => Duration.to.milliseconds(duration);

const makeTask = <A>(value: A): Task<Awaited<A>> => () => Deferred.from.Promise(globalThis.Promise.resolve(value));
const syncTask = <A>(fn: () => A): Task<Awaited<A>> => () => Deferred.from.Promise(globalThis.Promise.resolve(fn()));

const raceTask = (<T extends readonly [Task<unknown>, ...Task<unknown>[]]>(tasks: T): Task<unknown> => {
	const len = tasks.length;
	return fromPromise((outerSignal) => {
		const controllers = new Array<AbortController>(len);
		for (let i = 0; i < len; i++) {
			controllers[i] = new AbortController();
		}
		const onOuterAbort = () => {
			for (let i = 0; i < len; i++) {
				controllers[i].abort();
			}
		};
		if (outerSignal) {
			if (outerSignal.aborted) {
				onOuterAbort();
			} else {
				outerSignal.addEventListener("abort", onOuterAbort, { once: true });
			}
		}
		const promises = new Array<Promise<unknown>>(len);
		let decided = false;
		for (let i = 0; i < len; i++) {
			const ctrl = controllers[i];
			// oxlint-disable-next-line no-loop-func -- `decided` is the shared winner flag by design
			promises[i] = toPromise(tasks[i], ctrl.signal).then((result) => {
				// The first task to settle decides the race. A loser finishing afterwards has no
				// authority over the winner, so it must not abort a signal the winner still owns.
				if (!decided) {
					decided = true;
					outerSignal?.removeEventListener("abort", onOuterAbort);
					for (let j = 0; j < len; j++) {
						if (j !== i) {
							controllers[j].abort();
						}
					}
				}
				return result;
			});
		}
		return Promise.race(promises);
	});
}) as <T extends readonly [Task<unknown>, ...Task<unknown>[]]>(
	tasks: T,
) => Task<
	(T[number] extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never)
>;

export const Task = {
	/**
	 * Creates a Task that immediately resolves to the given value.
	 *
	 * @example
	 * ```ts
	 * const task = Task.make(42);
	 * const value = await task(); // 42
	 * ```
	 */
	make: makeTask,

	// --- from ---
	from: {
		/**
		 * Creates a Task from a lazy synchronous thunk.
		 * Unlike `Task.make(f())`, `from.sync` does not evaluate `f` until the Task is called.
		 *
		 * @example
		 * ```ts
		 * const t = Task.from.sync(() => Date.now()); // Date.now() not called yet
		 * const ts = await t(); // called here, every time
		 * ```
		 */
		sync: syncTask,
	},

	/**
	 * Wraps a thunk returning a value or a Promise that may throw or reject,
	 * trapping errors with a fallback function and returning a guaranteed `Task<Awaited<A | B>>`.
	 *
	 * Both the thunk and fallback results are assimilated by native promise resolution, so an async thunk
	 * or fallback reports the value the consumer receives.
	 *
	 * @example
	 * ```ts
	 * const loadConfig = Task.tryCatch(
	 *   () => configStore.get("default"),
	 *   { onError: () => DEFAULT_CONFIG }
	 * );
	 * ```
	 */
	tryCatch: <A, B = A>(
		fn: (signal?: AbortSignal) => A | PromiseLike<A> | Deferred<A>,
		options: { onError: (error: unknown) => B; },
	): Task<Awaited<A | B>> =>
		fromPromise((signal) =>
			// Native promise resolution unwraps the thunk's thenable before the fallback runs.
			globalThis.Promise.resolve().then(() => fn(signal) as Awaited<A>).catch((err) => options.onError(err))
		),

	/**
	 * Transforms the value inside a Task.
	 *
	 * An async transform is assimilated by native promise resolution, so the result reports the
	 * value the consumer receives: `Task.map(async (n) => n + 1)` is a `Task<number>`.
	 *
	 * @see {@link Task.chain} to sequence operations that return a Task.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.make(5),
	 *   Task.map(n => n * 2)
	 * )(); // Deferred<10>
	 * ```
	 */
	map:
		<A, B, S extends Task<unknown> = Task<unknown>>(
			transform: (
				value:
					& A
					& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never),
			) => B,
		) =>
		(
			task:
				& S
				& Task<
					NoInfer<
						A & (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never)
					>
				>,
		): Task<Awaited<B>> =>
			fromPromise((signal) =>
				toPromise(
					task as Task<
						& A
						& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never)
							: never)
					>,
					signal,
				).then(transform)
			),

	/**
	 * Chains Task computations. Passes the resolved value of the first Task to transform.
	 *
	 * @see {@link Task.map} to transform the resolved value without creating a new Task.
	 *
	 * @example
	 * ```ts
	 * const readUserId: Task<string> = Task.make(session.userId);
	 * const loadPrefs = (id: string): Task<Preferences> =>
	 *   Task.make(prefsCache.get(id));
	 *
	 * pipe(
	 *   readUserId,
	 *   Task.chain(loadPrefs)
	 * )(); // Deferred<Preferences>
	 * ```
	 */
	chain:
		<A, T extends Task<unknown>, S extends Task<unknown> = Task<unknown>>(
			transform: (
				value:
					& A
					& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never),
			) => T,
		) =>
		(
			task:
				& S
				& Task<
					NoInfer<
						A & (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never)
					>
				>,
		): Task<
			(T extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload
					: never)
				: never)
		> =>
			fromPromise<
				(T extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never)
			>((signal) =>
				toPromise(
					task as Task<
						& A
						& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never)
							: never)
					>,
					signal,
				).then((a) =>
					toPromise(
						transform(a) as Task<
							(T extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never)
								: never)
						>,
						signal,
					)
				)
			),

	/**
	 * Applies a function wrapped in a Task to a value wrapped in a Task.
	 * Both Tasks run in parallel.
	 *
	 * @see {@link Task.all} to run multiple independent Tasks in parallel.
	 *
	 * @example
	 * ```ts
	 * const add = (a: number) => (b: number) => a + b;
	 * pipe(
	 *   Task.make(add),
	 *   Task.apply(Task.make(5)),
	 *   Task.apply(Task.make(3))
	 * )(); // Deferred<8>
	 * ```
	 */
	apply: <A>(taskValue: Task<A>) => <B>(taskFunction: Task<(value: A) => B>): Task<Awaited<B>> =>
		fromPromise((signal) =>
			Promise.all([toPromise(taskFunction, signal), toPromise(taskValue, signal)]).then(([f, a]) => f(a))
		),

	/**
	 * Executes a side effect on the value without changing the Task.
	 * Useful for logging or debugging.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   loadConfig,
	 *   Task.tap(cfg => console.log("Config:", cfg)),
	 *   Task.map(buildReport)
	 * );
	 * ```
	 */
	tap:
		<A, S extends Task<unknown> = Task<unknown>>(
			sideEffect: (
				value:
					& A
					& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never),
			) => void,
		) =>
		(
			task:
				& S
				& Task<
					NoInfer<
						A & (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never)
					>
				>,
		): Task<
			& A
			& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never)
				: never)
		> =>
			fromPassThrough((signal) =>
				toPromise(
					task as Task<
						& A
						& (S extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never)
							: never)
					>,
					signal,
				).then((a) => {
					sideEffect(a);
					return a;
				})
			),

	/**
	 * Runs multiple Tasks in parallel and collects their results.
	 * An optional `concurrency` option limits the number of tasks executing at any given time;
	 * a provided nonpositive or non-integer value clamps to 1, and omitting the option runs all
	 * tasks unbounded.
	 * An optional `signal` passed at the call site is forwarded to every task, including queued tasks.
	 *
	 * @example
	 * ```ts
	 * Task.all([loadConfig, detectLocale, loadTheme])();
	 * // Deferred<[Config, string, Theme]>
	 *
	 * Task.all([loadConfig, detectLocale, loadTheme], { concurrency: 2 })();
	 * ```
	 */
	all: <T extends readonly Task<unknown>[]>(
		tasks: readonly [...T],
		options?: { concurrency?: number; },
	): Task<
		{
			[K in keyof T]:
				(T[K] extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never);
		}
	> =>
		fromPromise((signal) => {
			type Results = {
				[K in keyof T]:
					(T[K] extends infer InferredItem ? (InferredItem extends Task<infer TaskPayload> ? TaskPayload : never) : never);
			};
			const concurrency = options?.concurrency;
			const maxConcurrency = concurrency === undefined
				? undefined
				: Number.isInteger(concurrency) && concurrency > 0
				? concurrency
				: 1;
			const len = tasks.length;
			if (maxConcurrency === undefined || len <= maxConcurrency) {
				const promises = new Array<Promise<unknown>>(len);
				for (let i = 0; i < len; i++) {
					promises[i] = toPromise(tasks[i], signal);
				}
				return Promise.all(promises) as Promise<Results>;
			}

			const results = new Array(len);
			let nextIndex = 0;

			const worker = async () => {
				while (nextIndex < len) {
					const currentIndex = nextIndex++;
					results[currentIndex] = await toPromise(tasks[currentIndex], signal);
				}
			};

			const workerCount = Math.min(maxConcurrency!, len);
			const workers = new Array<Promise<void>>(workerCount);
			for (let i = 0; i < workerCount; i++) {
				workers[i] = worker();
			}

			return Promise.all(workers).then(() => results as unknown as Results);
		}),

	/**
	 * Delays the execution of a Task by the specified duration.
	 * Useful for debouncing or rate limiting.
	 *
	 * Aborting the caller's signal skips the remaining wait and starts the task immediately.
	 * The task receives the aborted signal, so signal-aware work settles at once; the caller
	 * still receives the task's value, because `Task` is infallible and has no channel to
	 * report cancellation.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.make(42),
	 *   Task.delay(Duration.seconds(1))
	 * )(); // Resolves after 1 second
	 * ```
	 */
	delay: (duration: Duration) => <A>(task: Task<A>): Task<A> =>
		fromPassThrough((signal) =>
			new Promise<A>((res) => {
				if (signal?.aborted) {
					res(toPromise(task, signal));
					return;
				}
				let cancel = undefined as (() => void) | undefined;
				const onAbort = () => {
					cancel?.();
					res(toPromise(task, signal));
				};
				cancel = scheduleTimer(getMs(duration), () => {
					signal?.removeEventListener("abort", onAbort);
					res(toPromise(task, signal));
				});
				signal?.addEventListener("abort", onAbort, { once: true });
			})
		),

	/**
	 * Runs a Task a fixed number of times sequentially, collecting all results into an array.
	 * An optional `every` duration can be inserted between runs.
	 *
	 * @see {@link Task.poll} to repeatedly run a Task until a predicate is satisfied.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   pollSensor,
	 *   Task.repeat({ times: 5, every: Duration.seconds(1) })
	 * )(); // Task<Reading[]> — 5 readings, one per second
	 * ```
	 */
	repeat: (options: { times: number; every?: Duration; }) => <A>(task: Task<A>): Task<readonly A[]> =>
		fromPassThrough((signal) => {
			const { every: everyDuration } = options;
			const times = Number.isFinite(options.times) ? Math.floor(options.times) : 0;
			if (times <= 0) { return Promise.resolve([]); }
			const results: A[] = [];
			const wait = (): Promise<void> => waitForDelay(everyDuration ? getMs(everyDuration) : 0, signal);
			const run = (left: number): Promise<A[]> => {
				if (signal?.aborted) {
					return Promise.resolve(results);
				}
				return toPromise(task, signal).then((a) => {
					results.push(a);
					if (left <= 1 || signal?.aborted) { return results; }
					return wait().then(() => run(left - 1));
				});
			};
			return run(times);
		}),

	/**
	 * Polls a Task repeatedly until the result satisfies a predicate, returning that result.
	 *
	 * @see {@link Predicate} to build reusable predicates from combinators.
	 * An optional `every` duration can be inserted between polling runs.
	 * An optional `attempts` cap of N calls stops the loop after N calls — the last value is
	 * returned regardless of whether the predicate was satisfied. `attempts` is a positive integer.
	 *
	 * @see {@link Task.repeat} to run a Task a fixed number of times.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   checkStatus,
	 *   Task.poll({ until: (s) => s === "ready", every: Duration.milliseconds(500) })
	 * )(); // polls every 500ms until status is "ready"
	 * ```
	 */
	poll: <A>(options: { until: Predicate<A>; every?: Duration; attempts?: number; }) => (task: Task<A>): Task<A> =>
		fromPassThrough((signal) => {
			const { until: predicate, every: everyDuration } = options;
			const attempts = options.attempts === undefined ? undefined : (toPositiveInteger(options.attempts) ?? 1);
			const wait = (): Promise<void> => waitForDelay(everyDuration ? getMs(everyDuration) : 0, signal);
			const run = (attempt: number): Promise<A> =>
				toPromise(task, signal).then((a) => {
					if (predicate(a)) { return a; }
					if (attempts !== undefined && attempt >= attempts) { return a; }
					if (signal?.aborted) { return a; }
					return wait().then(() => signal?.aborted ? a : run(attempt + 1));
				});
			return run(1);
		}),

	/**
	 * Resolves with the value of the first Task to complete. All Tasks start
	 * immediately. When one resolves, the other tasks are cancelled (aborted)
	 * downstream.
	 *
	 * Requires at least one task: an empty race has no value to settle with. Narrow a dynamic
	 * list with a non-empty guard before passing it.
	 *
	 * @example
	 * ```ts
	 * const fast = Task.make("fast");
	 * const slow = Task.delay(Duration.milliseconds(200))(Task.make("slow"));
	 *
	 * await Task.race([fast, slow])(); // "fast"
	 * ```
	 */
	race: raceTask,

	/**
	 * Converts a `Task<A>` into a `Task<Result<E, A>>`, resolving to `Err` if the
	 * Task does not complete within the given duration. The inner Task receives an
	 * `AbortSignal` that fires when the deadline passes, so asynchronous operations
	 * that accept a signal are cancelled rather than left dangling.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   heavyComputation,
	 *   Task.timeout(TimeoutPolicy.after({ duration: Duration.seconds(5), onTimeout: () => "timed out" })),
	 *   Task.Result.chain(processResult)
	 * );
	 * ```
	 */
	timeout: <const E>(policy: TimeoutPolicy<E>) => <A>(task: Task<A>): Task<CoreResult<E, A>> =>
		fromPassThrough((outerSignal) => {
			const { duration, onTimeout } = policy;
			const timeoutMs = toOptionalTimerMs(getMs(duration));
			const controller = new AbortController();
			let cancelTimer: (() => void) | undefined;

			const onOuterAbort = () => {
				controller.abort();
			};

			const cleanUp = () => {
				cancelTimer?.();
				cancelTimer = undefined;
				outerSignal?.removeEventListener("abort", onOuterAbort);
			};

			if (outerSignal) {
				if (outerSignal.aborted) {
					controller.abort();
				} else {
					outerSignal.addEventListener("abort", onOuterAbort, { once: true });
				}
			}

			const taskPromise = toPromise(task, controller.signal).then((a): CoreResult<E, A> => {
				cleanUp();
				return CoreResult.make.ok(a);
			});
			const deadlinePromise = timeoutMs === undefined ? undefined : new Promise<CoreResult<E, A>>((res) => {
				cancelTimer = scheduleTimer(timeoutMs, () => {
					cleanUp();
					res(CoreResult.make.err(onTimeout()));
					controller.abort();
				});
			});
			return deadlinePromise === undefined ? taskPromise : Promise.race([taskPromise, deadlinePromise]);
		}),

	/**
	 * Creates a Task paired with an `abort` handle. Calling `abort()` cancels the
	 * current in-flight call immediately. Unlike a one-shot abort, calling `task()`
	 * again after `abort()` starts a fresh call with a new signal.
	 *
	 * Each invocation of `task()` automatically cancels the previous in-flight call,
	 * making it safe to call repeatedly (e.g. on user input) without leaking promises.
	 *
	 * If an outer signal is also present (passed at the call site), aborting it
	 * propagates into the internal controller.
	 *
	 * @example
	 * ```ts
	 * const { task: poll, abort } = Task.abortable(
	 *   (signal) => waitForEvent(bus, "ready", { signal }),
	 * );
	 *
	 * onUnmount(abort);
	 * await poll();
	 * ```
	 */
	abortable: <A>(
		factory: (signal: AbortSignal) => PromiseLike<A> | Deferred<A>,
	): { task: Task<Awaited<A>>; abort: () => void; } => {
		let currentController: AbortController | null = null;
		let clearOuterListener: (() => void) | null = null;
		let callEpoch = 0;

		const abort = () => currentController?.abort();

		const task: Task<Awaited<A>> = (outerSignal?: AbortSignal) => {
			const epoch = ++callEpoch;

			// Cancel any previous in-flight call before starting a new one. Clear the fields first so
			// a synchronous re-entrant call owns them and the outer frame cannot overwrite that state.
			const previousClear = clearOuterListener;
			const previousController = currentController;
			clearOuterListener = null;
			currentController = null;
			previousClear?.();
			previousController?.abort();

			const controller = new AbortController();
			const isCurrent = epoch === callEpoch;

			if (isCurrent) {
				currentController = controller;

				if (outerSignal) {
					if (outerSignal.aborted) {
						controller.abort(outerSignal.reason);
					} else {
						const onOuterAbort = () => controller.abort(outerSignal.reason);
						outerSignal.addEventListener("abort", onOuterAbort, { once: true });
						clearOuterListener = () => outerSignal.removeEventListener("abort", onOuterAbort);
					}
				}
			} else {
				// A re-entrant call superseded this invocation while the previous controller was
				// aborting. Run the factory with an already-aborted signal and leave the newer
				// controller installed.
				controller.abort();
			}

			const cleanup = () => {
				if (isCurrent && currentController === controller) {
					clearOuterListener?.();
					clearOuterListener = null;
					currentController = null;
				}
			};
			return Deferred.from.Promise(Promise.resolve(factory(controller.signal)).finally(cleanup));
		};

		return { task, abort };
	},

	/**
	 * Executes a task with an optional signal. Use as a terminal step in a `pipe` chain.
	 *
	 * @example
	 * ```ts
	 * const name = await pipe(
	 *     loadConfig,
	 *     Task.map(config => config.name),
	 *     Task.run(),
	 * );
	 * ```
	 */
	run: (signal?: AbortSignal) => <A>(task: Task<A>): Deferred<A> => task(signal),

	/**
	 * Converts a Task value into an object containing a single property.
	 * Initiates the pipeline accumulator record.
	 *
	 * One call writes exactly one key. A key chosen at runtime — `flag ? "sku" : "code"` — therefore
	 * yields a union of the two possible shapes instead of promising both fields.
	 *
	 * @example
	 * ```ts
	 * pipe(Task.make(42), Task.assignTo("value")); // Task({ value: 42 })
	 * ```
	 */
	assignTo:
		<K extends string>(key: K) =>
		<A>(task: Task<A>): Task<
			(K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>)
				: never)
		> =>
			fromPassThrough((signal) =>
				toPromise(task, signal).then((a) =>
					({ [key]: a }) as (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>)
						: never)
				)
			),

	/**
	 * Evaluates a new Task using the current accumulator and attaches the output to a new key.
	 * The key must not already exist on the accumulator — use `map` to update an existing field.
	 * The accumulator is expected to be a plain object (own enumerable properties).
	 *
	 * The key is checked at compile time against the accumulator as a whole: a key chosen at
	 * runtime, a widened `string`, or the string form of a numeric field is rejected when it can
	 * match an existing field, rather than silently dropping a branch.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.make({ a: 1 }),
	 *   Task.assign("b", ({ a }) => Task.make(a + 1))
	 * ); // Task({ a: 1, b: 2 })
	 * ```
	 */
	assign:
		<K extends string, A extends object, B>(
			key: K & ([K & `${(A extends unknown ? keyof A : never) & (string | number)}`] extends [never] ? unknown : never),
			transform: (value: A) => Task<B>,
		) =>
		(task: Task<A>): Task<
			& A
			& (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>)
				: never)
		> =>
			fromPassThrough((
				signal,
			):
				| PromiseLike<
					A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
				>
				| Deferred<
					A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
				> =>
				toPromise(task, signal).then((a) =>
					toPromise(transform(a), signal).then((b) => {
						const accumulator = { ...(a as unknown as Record<string, unknown>), [key]: b } as
							& A
							& (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never);
						return accumulator;
					})
				)
			),

	/**
	 * Creates a memoized version of a Task. The task runs at most once, and the shared result is
	 * reused by every later call. Because the run is shared, it is not tied to any caller's signal:
	 * cancellation of a memoized task is a no-op.
	 *
	 * @example
	 * ```ts
	 * const loadToken = Task.memoize(loadAuthToken);
	 * const token1 = await loadToken(); // loads token
	 * const token2 = await loadToken(); // returns cached token immediately
	 * ```
	 */
	memoize: <A>(task: Task<A>): Task<A> => {
		let cached: Deferred<A> | null = null;
		return () => {
			if (cached === null) {
				cached = task(undefined);
			}
			return cached;
		};
	},

	/**
	 * Monitors progress of a Task by calling `onProgress(0)` before execution and `onProgress(1)` upon completion.
	 *
	 * @example
	 * ```ts
	 * const taskWithProgress = pipe(
	 *   readTask,
	 *   Task.withProgress((ratio) => console.log(`Progress: ${ratio * 100}%`))
	 * );
	 * ```
	 */
	withProgress: (onProgress: (ratio: number) => void) => <A>(task: Task<A>): Task<A> => (signal?: AbortSignal) => {
		onProgress(0);
		const d = task(signal);
		return Deferred.from.Promise(
			Deferred.to.Promise(d).then((res) => {
				onProgress(1);
				return res;
			}),
		);
	},

	/**
	 * Attaches a read-only `.label` property to a Task, preserving the literal string generic type for IDE tooltips.
	 *
	 * @example
	 * ```ts
	 * const labeledTask = pipe(readTask, Task.withLabel("readUser"));
	 * console.log(labeledTask.label); // "readUser"
	 * ```
	 */
	withLabel: <L extends string>(label: L) => <A>(task: Task<A>): Task.LabeledTask<L, A> => {
		const fn = ((signal?: AbortSignal) => task(signal)) as Task.LabeledTask<L, A>;
		Object.defineProperty(fn, "label", { value: label, writable: false, enumerable: true, configurable: true });
		return fn;
	},

	Maybe: TaskMaybe,
	Result: TaskResult,
	Validation: TaskValidation,
};
