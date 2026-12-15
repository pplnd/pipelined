import { Deferred, RemoteData, Resource, Result, Task } from "@pplnd/core";
import { act, render, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { expect, test } from "vitest";
import { useResource } from "../useResource.ts";

type LockError = string;

function deferredResource(released: string[]) {
	const settles: Array<(result: Result<LockError, string>) => void> = [];
	const resource: Resource<LockError, string> = Resource.make(
		() =>
			Deferred.from.Promise(new Promise<Result<LockError, string>>((resolve) => {
				settles.push(resolve);
			})),
		(value) => {
			released.push(value);
			return Task.make(undefined);
		},
	);
	// Acquire tasks start on a microtask inside the scope's FIFO queue, so settling drains
	// until the requested invocation's resolver exists instead of racing a fixed hop count.
	const settle = async (index: number, value: string) => {
		while (settles.length <= index) {
			await Promise.resolve();
		}
		settles[index]?.(Result.make.ok(value));
	};
	return { resource, settle, settleCount: settles.length };
}

function failResource(released: string[], error: LockError) {
	const resource: Resource<LockError, string> = Resource.make(
		() => Deferred.from.Promise(Promise.resolve(Result.make.err(error))),
		(value) => {
			released.push(value);
			return Task.make(undefined);
		},
	);
	return { resource };
}

function valueOf(state: RemoteData<LockError, string>): string | null {
	return RemoteData.matchValue(state, {
		notAsked: () => null,
		loading: () => null,
		failure: () => null,
		success: (value) => value,
	});
}

test("useResource: starts Loading on mount and settles Success with the acquired value", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const { result } = renderHook(() => useResource(resource));

	expect(result.current.state.kind).toBe("Loading");

	await act(async () => {
		await settle(0, "lock-1");
		await Promise.resolve();
	});

	expect(result.current.state.kind).toBe("Success");
	expect(valueOf(result.current.state)).toBe("lock-1");
	expect(released).toStrictEqual([]);
});

test("useResource: settles Failure with the acquisition error and releases nothing", async () => {
	const released: string[] = [];
	const { resource } = failResource(released, "lock taken");
	const { result } = renderHook(() => useResource(resource));
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	expect(result.current.state.kind).toBe("Failure");
	expect(
		RemoteData.matchValue(result.current.state, {
			notAsked: () => null,
			loading: () => null,
			success: () => null,
			failure: (error) => error,
		}),
	).toBe("lock taken");
	expect(released).toStrictEqual([]);
});

test("useResource: unmount mid-acquisition releases the asset as soon as it settles", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const { result, unmount } = renderHook(() => useResource(resource));
	unmount();

	await act(async () => {
		await settle(0, "late-lock");
		await Promise.resolve();
	});

	expect(released).toStrictEqual(["late-lock"]);
	expect(result.current.state.kind).toBe("Loading");
});

test("useResource: releases on unmount after a successful acquisition", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const { result, unmount } = renderHook(() => useResource(resource));
	await act(async () => {
		await settle(0, "lock-1");
		await Promise.resolve();
	});

	expect(valueOf(result.current.state)).toBe("lock-1");

	unmount();
	// Disposal waits for the acquisition already admitted to the scope before releasing.
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	expect(released).toStrictEqual(["lock-1"]);
});

test("useResource: never re-acquires on re-render", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	const { result, rerender } = renderHook(() => useResource(resource));
	await act(async () => {
		await settle(0, "lock-1");
		await Promise.resolve();
	});
	rerender();

	expect(valueOf(result.current.state)).toBe("lock-1");
});

test("useResource: StrictMode discards the aborted first mount and holds one asset", async () => {
	const released: string[] = [];
	const { resource, settle } = deferredResource(released);
	let observed: string = "";
	function LockProbe() {
		const { state } = useResource(resource);
		observed = `${state.kind}:${valueOf(state) ?? ""}`;
		return null;
	}
	const { unmount } = render(
		<StrictMode>
			<LockProbe />
		</StrictMode>,
	);

	// Two mounts, two acquisitions; the first scope is already disposed.
	await act(async () => {
		await settle(0, "discarded");
		await Promise.resolve();
	});

	expect(released).toStrictEqual(["discarded"]);
	expect(observed).toBe("Loading:");

	await act(async () => {
		await settle(1, "held");
		await Promise.resolve();
	});

	expect(observed).toBe("Success:held");
	expect(released).toStrictEqual(["discarded"]);

	unmount();
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	expect(released).toStrictEqual(["discarded", "held"]);
});

test("useResource: StrictMode waits for the discarded release before acquiring again", async () => {
	const settles: Array<(result: Result<LockError, string>) => void> = [];
	const releaseGates: Array<() => void> = [];
	let acquisitions = 0;
	let live = 0;
	let peak = 0;
	const released: string[] = [];
	const resource: Resource<LockError, string> = Resource.make(
		() =>
			Deferred.from.Promise(new Promise<Result<LockError, string>>((resolve) => {
				acquisitions++;
				settles.push(resolve);
			})),
		(value) => () =>
			Deferred.from.Promise(new Promise<void>((resolve) => {
				releaseGates.push(() => {
					live--;
					released.push(value);
					resolve();
				});
			})),
	);
	function Probe() {
		const { state } = useResource(resource);
		return <span>{state.kind}</span>;
	}
	const { unmount } = render(
		<StrictMode>
			<Probe />
		</StrictMode>,
	);
	await act(async () => {
		await Promise.resolve();
	});

	expect(acquisitions).toBe(1);

	live++;
	peak = Math.max(peak, live);
	settles[0]?.(Result.make.ok("first"));
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	// The first mount's release has not finished, so the remount's acquisition must wait.
	expect(released).toStrictEqual([]);
	expect(acquisitions).toBe(1);

	releaseGates[0]?.();
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	expect(acquisitions).toBe(2);
	expect(released).toStrictEqual(["first"]);

	live++;
	peak = Math.max(peak, live);
	settles[1]?.(Result.make.ok("second"));
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	expect(peak).toBe(1);

	unmount();
	// Disposal serializes behind the admitted acquisition, so the second release gate only
	// appears once that chain has settled and the drain reaches it.
	await act(async () => {
		for (let i = 0; i < 8 && releaseGates.length < 2; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
	});

	releaseGates[1]?.();
	await act(async () => {
		for (let i = 0; i < 8 && released.length < 2; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
	});

	expect(released).toStrictEqual(["first", "second"]);
});

test("useResource: unmount while a replayed mount waits for the prior release starts no new acquisition", async () => {
	const settles: Array<(result: Result<LockError, string>) => void> = [];
	const releaseGates: Array<() => void> = [];
	let acquisitions = 0;
	const released: string[] = [];
	const resource: Resource<LockError, string> = Resource.make(
		() =>
			Deferred.from.Promise(new Promise<Result<LockError, string>>((resolve) => {
				acquisitions++;
				settles.push(resolve);
			})),
		(value) => () =>
			Deferred.from.Promise(new Promise<void>((resolve) => {
				releaseGates.push(() => {
					released.push(value);
					resolve();
				});
			})),
	);
	function Probe() {
		const { state } = useResource(resource);
		return <span>{state.kind}</span>;
	}
	const first = render(
		<StrictMode>
			<Probe />
		</StrictMode>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	settles[0]?.(Result.make.ok("first"));
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	// StrictMode remounted, and that replay is now waiting on the first mount's release.
	expect(acquisitions).toBe(1);

	first.unmount();

	releaseGates[0]?.();
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});

	expect(acquisitions).toBe(1);
	expect(released).toStrictEqual(["first"]);
});
