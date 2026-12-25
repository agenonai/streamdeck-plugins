import type { MicBackend, MicDevice } from "./mic-backend.js";

/** "unprotected" means the user can still be heard although nothing else is left to mute. */
export type MicStatus = "live" | "muted" | "unprotected" | "error";

export type MicState = {
	status: MicStatus;
	devices: MicDevice[];
};

export type MicService = {
	getState(): MicState;
	refresh(): Promise<MicState>;
	/** Resolves false when the request could not be fully honored, so the caller can alert. */
	toggle(): Promise<boolean>;
	onChange(listener: (state: MicState) => void): () => void;
	/** Polls for external changes while at least one key holds a registration. */
	keyVisible(): () => void;
	dispose(): void;
};

export type MicServiceOptions = {
	pollIntervalMs?: number;
	onError?: (err: unknown) => void;
};

const ERROR_STATE: MicState = { status: "error", devices: [] };

export function deriveMicStatus(devices: readonly MicDevice[]): Exclude<MicStatus, "error"> {
	const mutable = devices.filter((device) => device.canMute);
	if (mutable.length === 0) {
		return "unprotected";
	}
	if (mutable.some((device) => !device.muted)) {
		return "live";
	}
	return devices.some((device) => device.isDefault && !device.canMute) ? "unprotected" : "muted";
}

function toState(devices: MicDevice[]): MicState {
	return { status: deriveMicStatus(devices), devices };
}

function sameState(a: MicState, b: MicState): boolean {
	return a.status === b.status && JSON.stringify(a.devices) === JSON.stringify(b.devices);
}

export function createMicService(backend: MicBackend, opts: MicServiceOptions = {}): MicService {
	const pollIntervalMs = opts.pollIntervalMs ?? 1_000;
	const listeners = new Set<(state: MicState) => void>();
	let state: MicState = ERROR_STATE;
	let queue: Promise<unknown> = Promise.resolve();
	let refreshInFlight: Promise<MicState> | null = null;
	// Bumped around every write so reads started earlier are discarded.
	let generation = 0;
	let visibleKeyCount = 0;
	let pollHandle: ReturnType<typeof setInterval> | null = null;
	let lastReadFailed = false;

	function setState(next: MicState): void {
		if (!sameState(state, next)) {
			state = next;
			for (const listener of listeners) {
				listener(state);
			}
		}
	}

	function invalidateReads(): void {
		generation += 1;
		refreshInFlight = null;
	}

	async function readState(): Promise<MicState> {
		try {
			const devices = await backend.status();
			lastReadFailed = false;
			return toState(devices);
		} catch (err) {
			if (!lastReadFailed) {
				lastReadFailed = true;
				opts.onError?.(err);
			}
			return ERROR_STATE;
		}
	}

	function refresh(): Promise<MicState> {
		if (refreshInFlight !== null) {
			return refreshInFlight;
		}
		const startedAt = generation;
		const run: Promise<MicState> = readState().then((next) => {
			if (startedAt === generation) {
				refreshInFlight = null;
				setState(next);
			}
			return state;
		});
		refreshInFlight = run;
		return run;
	}

	async function performToggle(): Promise<boolean> {
		invalidateReads();
		const before = await refresh();
		if (before.status === "error" || !before.devices.some((device) => device.canMute)) {
			return false;
		}
		const muting = before.status === "live";
		invalidateReads();
		try {
			const devices = await (muting ? backend.mute() : backend.unmute());
			invalidateReads();
			setState(toState(devices));
			return state.status === (muting ? "muted" : "live");
		} catch (err) {
			opts.onError?.(err);
			// Some devices may have changed before the failure.
			invalidateReads();
			await refresh();
			return false;
		}
	}

	function stopPolling(): void {
		if (pollHandle !== null) {
			clearInterval(pollHandle);
			pollHandle = null;
		}
	}

	return {
		getState: () => state,
		refresh,
		toggle(): Promise<boolean> {
			const run = queue.then(performToggle);
			queue = run.catch(() => undefined);
			return run;
		},
		onChange(listener): () => void {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		keyVisible(): () => void {
			visibleKeyCount += 1;
			void refresh();
			if (visibleKeyCount === 1) {
				pollHandle = setInterval(() => {
					void refresh();
				}, pollIntervalMs);
			}
			let released = false;
			return () => {
				if (released) {
					return;
				}
				released = true;
				visibleKeyCount -= 1;
				if (visibleKeyCount === 0) {
					stopPolling();
				}
			};
		},
		dispose(): void {
			listeners.clear();
			stopPolling();
		},
	};
}
