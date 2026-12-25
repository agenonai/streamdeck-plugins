import { afterEach, describe, expect, it, vi } from "vitest";
import { MissingCliError, type AudioOutputBackend } from "./audio-backend.js";
import { createAudioOutputService } from "./audio-service.js";

function fakeBackend(devices: string[], initialCurrent: string | null): AudioOutputBackend & {
	setCurrentOutput: ReturnType<typeof vi.fn>;
	listOutputs: ReturnType<typeof vi.fn>;
	getCurrentOutput: ReturnType<typeof vi.fn>;
	setExternal: (nextDevices: string[], nextCurrent: string | null) => void;
} {
	let currentDevices = devices;
	let current = initialCurrent;
	return {
		listOutputs: vi.fn(async () => currentDevices),
		getCurrentOutput: vi.fn(async () => current),
		setCurrentOutput: vi.fn(async (name: string) => {
			if (!currentDevices.includes(name)) {
				throw new Error(`device not found: ${name}`);
			}
			current = name;
		}),
		setExternal(nextDevices: string[], nextCurrent: string | null) {
			currentDevices = nextDevices;
			current = nextCurrent;
		},
	};
}

describe("createAudioOutputService", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("refreshes devices and notifies listeners only when state changes", async () => {
		const backend = fakeBackend(["Shure MV7i", "MacBook Pro Speakers"], "Shure MV7i");
		const service = createAudioOutputService(backend);
		const listener = vi.fn();
		service.onChange(listener);

		const state = await service.refresh();
		expect(state).toEqual({
			ok: true,
			missingCli: false,
			devices: ["Shure MV7i", "MacBook Pro Speakers"],
			current: "Shure MV7i",
		});
		expect(listener).toHaveBeenCalledTimes(1);

		await service.refresh();
		expect(listener).toHaveBeenCalledTimes(1);

		backend.setExternal(["Shure MV7i", "MacBook Pro Speakers"], "MacBook Pro Speakers");
		await service.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
		service.dispose();
	});

	it("skips backend write when target is already active", async () => {
		const backend = fakeBackend(["Shure MV7i", "MacBook Pro Speakers"], "Shure MV7i");
		const service = createAudioOutputService(backend);
		await service.refresh();

		await service.setCurrent("Shure MV7i");
		expect(backend.setCurrentOutput).not.toHaveBeenCalled();

		await service.setCurrent("MacBook Pro Speakers");
		expect(backend.setCurrentOutput).toHaveBeenCalledWith("MacBook Pro Speakers");
		expect(service.getState().current).toBe("MacBook Pro Speakers");
		service.dispose();
	});

	it("serializes overlapping setCurrent calls in order", async () => {
		const order: string[] = [];
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		const backend = fakeBackend(["A", "B", "C"], "A");
		backend.setCurrentOutput.mockImplementation(async (name: string) => {
			order.push(`start:${name}`);
			if (name === "B") {
				await firstGate;
			}
			backend.setExternal(["A", "B", "C"], name);
			order.push(`end:${name}`);
		});

		const service = createAudioOutputService(backend);
		await service.refresh();

		const p1 = service.setCurrent("B");
		const p2 = service.setCurrent("C");
		await Promise.resolve();
		releaseFirst();
		await Promise.all([p1, p2]);

		expect(order).toEqual(["start:B", "end:B", "start:C", "end:C"]);
		expect(service.getState().current).toBe("C");
		service.dispose();
	});

	it("reports missingCli when SwitchAudioSource cannot be executed", async () => {
		const backend = fakeBackend([], null);
		backend.listOutputs.mockRejectedValue(new MissingCliError("/opt/homebrew/bin/SwitchAudioSource"));
		const onError = vi.fn();
		const service = createAudioOutputService(backend, { onError });

		const state = await service.refresh();
		expect(state).toEqual({ ok: false, missingCli: true, devices: [], current: null });
		expect(onError).toHaveBeenCalledTimes(1);

		await service.refresh();
		expect(onError).toHaveBeenCalledTimes(1);
		service.dispose();
	});

	it("polls only while at least one key is visible", async () => {
		vi.useFakeTimers();
		const backend = fakeBackend(["Shure MV7i", "MacBook Pro Speakers"], "Shure MV7i");
		const service = createAudioOutputService(backend, { pollIntervalMs: 1_000 });

		const releaseOne = service.keyVisible();
		const releaseTwo = service.keyVisible();
		await vi.advanceTimersByTimeAsync(1_000);
		const callsAfterOneTick = backend.listOutputs.mock.calls.length;
		expect(callsAfterOneTick).toBeGreaterThanOrEqual(2);

		releaseOne();
		await vi.advanceTimersByTimeAsync(1_000);
		expect(backend.listOutputs.mock.calls.length).toBeGreaterThan(callsAfterOneTick);

		const callsBeforeStop = backend.listOutputs.mock.calls.length;
		releaseTwo();
		releaseTwo();
		await vi.advanceTimersByTimeAsync(3_000);
		expect(backend.listOutputs.mock.calls.length).toBe(callsBeforeStop);
		service.dispose();
	});
});
