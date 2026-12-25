import type { DidReceiveSettingsEvent, KeyDownEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";
import { describe, expect, it, vi } from "vitest";
import type { AudioOutputService, AudioOutputState } from "../audio-service.js";
import { PinOutputAction, type PinSettings } from "./pin-output.js";

type FakeKey = {
	id: string;
	setTitle: ReturnType<typeof vi.fn>;
	setState: ReturnType<typeof vi.fn>;
	showAlert: ReturnType<typeof vi.fn>;
	getSettings: ReturnType<typeof vi.fn>;
};

type FakeService = AudioOutputService & { setCurrent: ReturnType<typeof vi.fn>; refresh: ReturnType<typeof vi.fn> };

function fakeKey(settings: PinSettings, id = "key-1"): FakeKey {
	return {
		id,
		setTitle: vi.fn(async () => {}),
		setState: vi.fn(async () => {}),
		showAlert: vi.fn(async () => {}),
		getSettings: vi.fn(async () => settings),
	};
}

function fakeService(initial: AudioOutputState): FakeService {
	let state = initial;
	return {
		getState: () => state,
		refresh: vi.fn(async () => state),
		setCurrent: vi.fn(async (name: string) => {
			if (!state.devices.includes(name)) {
				throw new Error(`unknown device: ${name}`);
			}
			state = { ...state, current: name };
		}),
		onChange: () => () => {},
		keyVisible: () => () => {},
		dispose: () => {},
	};
}

function willAppear(key: FakeKey): WillAppearEvent<PinSettings> {
	return { action: key } as unknown as WillAppearEvent<PinSettings>;
}

function willDisappear(key: FakeKey): WillDisappearEvent<PinSettings> {
	return { action: key } as unknown as WillDisappearEvent<PinSettings>;
}

function didReceiveSettings(key: FakeKey, settings: PinSettings): DidReceiveSettingsEvent<PinSettings> {
	return { action: key, payload: { settings } } as unknown as DidReceiveSettingsEvent<PinSettings>;
}

function keyDown(key: FakeKey, settings: PinSettings): KeyDownEvent<PinSettings> {
	return { action: key, payload: { settings } } as unknown as KeyDownEvent<PinSettings>;
}

const STATE: AudioOutputState = {
	ok: true,
	missingCli: false,
	devices: ["Shure MV7i", "MacBook Pro Speakers"],
	current: "Shure MV7i",
};

describe("PinOutputAction", () => {
	it("lights up when the pinned device is active and dims when inactive", async () => {
		const service = fakeService(STATE);
		const activeKey = fakeKey({ output: "Shure MV7i" }, "k1");
		const inactiveKey = fakeKey({ output: "MacBook Pro Speakers" }, "k2");
		const action = new PinOutputAction(service);

		await action.onWillAppear(willAppear(activeKey));
		expect(activeKey.setTitle).toHaveBeenCalledWith("Shure MV7i");
		expect(activeKey.setState).toHaveBeenCalledWith(1);

		await action.onWillAppear(willAppear(inactiveKey));
		expect(inactiveKey.setTitle).toHaveBeenCalledWith("MacBook Pro\nSpeakers");
		expect(inactiveKey.setState).toHaveBeenCalledWith(0);
	});

	it("uses custom label when configured", async () => {
		const key = fakeKey({ output: "MacBook Pro Speakers", label: "Mac Speaker" });
		const action = new PinOutputAction(fakeService(STATE));

		await action.onWillAppear(willAppear(key));
		expect(key.setTitle).toHaveBeenCalledWith("Mac Speaker");
		expect(key.setState).toHaveBeenCalledWith(0);

		await action.onDidReceiveSettings(didReceiveSettings(key, { output: "Shure MV7i", label: "Headphones" }));
		expect(key.setTitle).toHaveBeenLastCalledWith("Headphones");
		expect(key.setState).toHaveBeenLastCalledWith(1);
	});

	it("switches to the pinned device on press and lights up", async () => {
		const service = fakeService(STATE);
		const key = fakeKey({ output: "MacBook Pro Speakers" });
		const action = new PinOutputAction(service);

		await action.onKeyDown(keyDown(key, { output: "MacBook Pro Speakers" }));
		expect(service.setCurrent).toHaveBeenCalledWith("MacBook Pro Speakers");
		expect(key.setState).toHaveBeenLastCalledWith(1);
	});

	it("is a no-op when the pinned device is already active", async () => {
		const service = fakeService(STATE);
		const key = fakeKey({ output: "Shure MV7i" });
		const action = new PinOutputAction(service);

		await action.onKeyDown(keyDown(key, { output: "Shure MV7i" }));
		expect(service.setCurrent).not.toHaveBeenCalled();
	});

	it("alerts when the pinned device is missing or disconnected", async () => {
		const service = fakeService(STATE);
		const unconfigured = fakeKey({});
		const disconnected = fakeKey({ output: "PA279CRV" });
		const action = new PinOutputAction(service);

		await action.onKeyDown(keyDown(unconfigured, {}));
		expect(unconfigured.showAlert).toHaveBeenCalled();

		await action.onKeyDown(keyDown(disconnected, { output: "PA279CRV" }));
		expect(disconnected.showAlert).toHaveBeenCalled();
		expect(service.setCurrent).not.toHaveBeenCalled();
	});

	it("shows install hint when SwitchAudioSource is missing", async () => {
		const service = fakeService({ ok: false, missingCli: true, devices: [], current: null });
		const key = fakeKey({ output: "Shure MV7i" });
		const action = new PinOutputAction(service);

		await action.onWillAppear(willAppear(key));
		expect(key.setTitle).toHaveBeenCalledWith("install\nswitchaudio");
		expect(key.setState).toHaveBeenCalledWith(0);

		await action.onWillDisappear(willDisappear(key));
	});
});
