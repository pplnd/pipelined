import { scheduleTimer } from "./timers.ts";

export const waitForDelay = (duration: number, signal?: AbortSignal): Promise<void> =>
	new Promise((resolve) => {
		if (signal?.aborted) {
			resolve();
			return;
		}
		let cancel = undefined as (() => void) | undefined;
		const onAbort = (): void => {
			cancel?.();
			signal?.removeEventListener("abort", onAbort);
			resolve();
		};
		const onTimer = (): void => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		};
		cancel = scheduleTimer(duration, onTimer);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
