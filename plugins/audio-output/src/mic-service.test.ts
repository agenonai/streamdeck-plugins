import { afterEach, describe, expect, it, vi } from "vitest";
import type { MicDevice } from "./mic-backend.js";
import { createMicService, deriveMicStatus } from "./mic-service.js";

function device(uid: string, overrides: Partial<MicDevice> = {}): MicDevice {
	return { uid, name: uid, isDefault: false, canMute: true, muted: false, ...overrides };
}

function fakeBackend(initial: MicDevice[]) {
	let devices = initial;
	const set = (muted: boolean) => async () => {
		devices = devices.map((d) => (d.canMute ? { ...d, muted } : d));
		return devices;
	};
	return {
		status: vi.fn(async () => devices),
		mute: vi.fn(set(true)),
		unmute: vi.fn(set(false)),
	};
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

describe("deriveMicStatus", () => {
	const muted = device("a", { muted: true });
	const unmutableDefault = device("d", { isDefault: true, canMute: false });

	it.each([
		["all mutable muted, mutable default", [device("d", { isDefault: true, muted: true }), muted], "muted"],
		["all mutable muted, no default", [muted], "muted"],
		["any mutable unmuted", [muted, device("b")], "live"],
		["unmutable default, another unmuted", [unmutableDefault, device("b")], "live"],
		["unmutable default, others muted", [unmutableDefault, muted], "unprotected"],
		["nothing mutable", [unmutableDefault], "unprotected"],
		["no devices", [], "unprotected"],
	])("%s", (_label, devices, expected) => {
		expect(deriveMicStatus(devices)).toBe(expected);
	});
});

describe("createMicService", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("reports error and logs once per failure streak", async () => {
		const backend = fakeBackend([]);
		backend.status.mockRejectedValue(new Error("boom"));
		const onError = vi.fn();
		const service = createMicService(backend, { onError });

		await expect(service.refresh()).resolves.toMatchObject({ status: "error" });
		await service.refresh();
		expect(onError).toHaveBeenCalledTimes(1);
		await expect(service.toggle()).resolves.toBe(false);
		expect(backend.mute).not.toHaveBeenCalled();
		expect(backend.unmute).not.toHaveBeenCalled();
	});

	it("toggles between live and muted", async () => {
		const backend = fakeBackend([device("a", { isDefault: true }), device("b")]);
		const service = createMicService(backend);
		const listener = vi.fn();
		service.onChange(listener);

		await expect(service.toggle()).resolves.toBe(true);
		expect(service.getState().status).toBe("muted");
		await expect(service.toggle()).resolves.toBe(true);
		expect(service.getState().status).toBe("live");
		expect(listener).toHaveBeenCalledTimes(3);
	});

	it("fails a mute that leaves the user audible, then unmutes on the next press", async () => {
		const backend = fakeBackend([device("d", { isDefault: true, canMute: false }), device("b")]);
		const service = createMicService(backend);

		await expect(service.toggle()).resolves.toBe(false);
		expect(service.getState().status).toBe("unprotected");
		await expect(service.toggle()).resolves.toBe(true);
		expect(backend.unmute).toHaveBeenCalledTimes(1);
		expect(service.getState().status).toBe("live");
	});

	it("does nothing when no device can be muted", async () => {
		const backend = fakeBackend([device("d", { isDefault: true, canMute: false })]);
		const service = createMicService(backend);

		await expect(service.toggle()).resolves.toBe(false);
		expect(backend.mute).not.toHaveBeenCalled();
		expect(backend.unmute).not.toHaveBeenCalled();
	});

	it("re-reads after a failed set", async () => {
		const backend = fakeBackend([device("a")]);
		backend.mute.mockRejectedValue(new Error("set failed"));
		const onError = vi.fn();
		const service = createMicService(backend, { onError });

		await expect(service.toggle()).resolves.toBe(false);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(backend.status).toHaveBeenCalledTimes(2);
		expect(service.getState().status).toBe("live");
	});

	it("ignores a read started before or during a set", async () => {
		const backend = fakeBackend([device("a")]);
		const service = createMicService(backend);
		await service.refresh();

		const stale = deferred<MicDevice[]>();
		const gate = deferred<MicDevice[]>();
		backend.mute.mockImplementation(() => gate.promise);
		const toggled = service.toggle();
		await vi.waitFor(() => expect(backend.mute).toHaveBeenCalled());

		backend.status.mockImplementationOnce(() => stale.promise);
		const poll = service.refresh();
		gate.resolve([device("a", { muted: true })]);
		await toggled;
		stale.resolve([device("a")]);
		await poll;

		expect(service.getState().status).toBe("muted");
	});

	it("serializes overlapping toggles", async () => {
		const backend = fakeBackend([device("a")]);
		const service = createMicService(backend);

		await Promise.all([service.toggle(), service.toggle()]);
		expect(backend.mute).toHaveBeenCalledTimes(1);
		expect(backend.unmute).toHaveBeenCalledTimes(1);
		expect(service.getState().status).toBe("live");
	});

	it("polls every second only while a key is visible", async () => {
		vi.useFakeTimers();
		const backend = fakeBackend([device("a")]);
		const service = createMicService(backend);

		const release = service.keyVisible();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(backend.status).toHaveBeenCalledTimes(3);

		release();
		release();
		await vi.advanceTimersByTimeAsync(3_000);
		expect(backend.status).toHaveBeenCalledTimes(3);
		expect(vi.getTimerCount()).toBe(0);
		service.dispose();
	});
});
