import { MissingCliError, type AudioOutputBackend } from "./audio-backend.js";

export type AudioOutputState = {
	ok: boolean;
	missingCli: boolean;
	devices: string[];
	current: string | null;
};

export type AudioOutputService = {
	getState(): AudioOutputState;
	refresh(): Promise<AudioOutputState>;
	setCurrent(name: string): Promise<void>;
	onChange(listener: (state: AudioOutputState) => void): () => void;
	/**
	 * Registers one visible key as interested in external output changes.
	 * Starts the polling interval on the first visible key and stops it
	 * once every key has released its hold.
	 */
	keyVisible(): () => void;
	dispose(): void;
};

export type AudioServiceOptions = {
	pollIntervalMs?: number;
	onError?: (err: unknown) => void;
};

const INITIAL_STATE: AudioOutputState = {
	ok: false,
	missingCli: false,
	devices: [],
	current: null,
};

function sameState(a: AudioOutputState, b: AudioOutputState): boolean {
	return (
		a.ok === b.ok &&
		a.missingCli === b.missingCli &&
		a.current === b.current &&
		a.devices.length === b.devices.length &&
		a.devices.every((name, index) => name === b.devices[index])
	);
}

export function createAudioOutputService(
	backend: AudioOutputBackend,
	opts: AudioServiceOptions = {},
): AudioOutputService {
	const pollIntervalMs = opts.pollIntervalMs ?? 2_000;
	const listeners = new Set<(state: AudioOutputState) => void>();
	let state: AudioOutputState = INITIAL_STATE;
	let queue: Promise<void> = Promise.resolve();
	let refreshInFlight: Promise<AudioOutputState> | null = null;
	let visibleKeyCount = 0;
	let pollHandle: ReturnType<typeof setInterval> | null = null;
	let lastReadFailed = false;

	function notify(): void {
		for (const listener of listeners) {
			listener(state);
		}
	}

	function setState(next: AudioOutputState): void {
		if (!sameState(state, next)) {
			state = next;
			notify();
		}
	}

	async function readState(): Promise<AudioOutputState> {
		try {
			const [devices, current] = await Promise.all([backend.listOutputs(), backend.getCurrentOutput()]);
			lastReadFailed = false;
			return {
				ok: true,
				missingCli: false,
				devices,
				current,
			};
		} catch (err) {
			if (!lastReadFailed) {
				lastReadFailed = true;
				opts.onError?.(err);
			}
			return {
				ok: false,
				missingCli: err instanceof MissingCliError,
				devices: [],
				current: null,
			};
		}
	}

	function refresh(): Promise<AudioOutputState> {
		if (refreshInFlight !== null) {
			return refreshInFlight;
		}
		refreshInFlight = (async () => {
			try {
				const next = await readState();
				setState(next);
				return state;
			} finally {
				refreshInFlight = null;
			}
		})();
		return refreshInFlight;
	}

	return {
		getState: () => state,
		refresh,
		setCurrent(name: string): Promise<void> {
			const run = queue.then(async () => {
				if (state.ok && state.current === name) {
					return;
				}
				await backend.setCurrentOutput(name);
				// Force a fresh read after switching even if a poll was already running.
				if (refreshInFlight !== null) {
					await refreshInFlight;
				}
				await refresh();
			});
			queue = run.then(
				() => undefined,
				() => undefined,
			);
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
				if (visibleKeyCount === 0 && pollHandle !== null) {
					clearInterval(pollHandle);
					pollHandle = null;
				}
			};
		},
		dispose(): void {
			listeners.clear();
			if (pollHandle !== null) {
				clearInterval(pollHandle);
				pollHandle = null;
			}
		},
	};
}
