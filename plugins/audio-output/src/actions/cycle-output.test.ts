import type {
	DialDownEvent,
	DialRotateEvent,
	DidReceiveSettingsEvent,
	KeyDownEvent,
	TouchTapEvent,
	WillAppearEvent,
	WillDisappearEvent,
} from "@elgato/streamdeck";
import { describe, expect, it, vi } from "vitest";
import type { AudioOutputService, AudioOutputState } from "../audio-service.js";
import { CycleOutputAction, type CycleSettings } from "./cycle-output.js";

type FakeKey = {
	id: string;
	isDial: () => false;
	setTitle: ReturnType<typeof vi.fn>;
	showAlert: ReturnType<typeof vi.fn>;
	getSettings: ReturnType<typeof vi.fn>;
};

type FakeDial = {
	id: string;
	isDial: () => true;
	setFeedback: ReturnType<typeof vi.fn>;
	showAlert: ReturnType<typeof vi.fn>;
	getSettings: ReturnType<typeof vi.fn>;
};

type FakeService = AudioOutputService & { setCurrent: ReturnType<typeof vi.fn>; refresh: ReturnType<typeof vi.fn> };

function fakeKey(settings: CycleSettings, id = "key-1"): FakeKey {
	return {
		id,
		isDial: () => false,
		setTitle: vi.fn(async () => {}),
		showAlert: vi.fn(async () => {}),
		getSettings: vi.fn(async () => settings),
	};
}

function fakeDial(settings: CycleSettings, id = "dial-1"): FakeDial {
	return {
		id,
		isDial: () => true,
		setFeedback: vi.fn(async () => {}),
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

function fakeVisibilityCounter(): { keyVisible: () => () => void; count: () => number } {
	let count = 0;
	return {
		keyVisible: () => {
			count += 1;
			let released = false;
			return () => {
				if (released) {
					return;
				}
				released = true;
				count -= 1;
			};
		},
		count: () => count,
	};
}

function willAppear(target: FakeKey | FakeDial): WillAppearEvent<CycleSettings> {
	return { action: target } as unknown as WillAppearEvent<CycleSettings>;
}

function willDisappear(target: FakeKey | FakeDial): WillDisappearEvent<CycleSettings> {
	return { action: target } as unknown as WillDisappearEvent<CycleSettings>;
}

function didReceiveSettings(target: FakeKey | FakeDial, settings: CycleSettings): DidReceiveSettingsEvent<CycleSettings> {
	return { action: target, payload: { settings } } as unknown as DidReceiveSettingsEvent<CycleSettings>;
}

function keyDown(key: FakeKey, settings: CycleSettings): KeyDownEvent<CycleSettings> {
	return { action: key, payload: { settings } } as unknown as KeyDownEvent<CycleSettings>;
}

function dialRotate(dial: FakeDial, settings: CycleSettings, ticks: number): DialRotateEvent<CycleSettings> {
	return { action: dial, payload: { settings, ticks } } as unknown as DialRotateEvent<CycleSettings>;
}

function dialDown(dial: FakeDial, settings: CycleSettings): DialDownEvent<CycleSettings> {
	return { action: dial, payload: { settings } } as unknown as DialDownEvent<CycleSettings>;
}

function touchTap(dial: FakeDial, settings: CycleSettings): TouchTapEvent<CycleSettings> {
	return { action: dial, payload: { settings } } as unknown as TouchTapEvent<CycleSettings>;
}

const STATE: AudioOutputState = {
	ok: true,
	missingCli: false,
	devices: ["Shure MV7i", "MacBook Pro Speakers", "PA279CRV"],
	current: "Shure MV7i",
};

describe("CycleOutputAction", () => {
	it("titles the key with the active output on appear", async () => {
		const key = fakeKey({ outputs: ["Shure MV7i", "MacBook Pro Speakers"] });
		const action = new CycleOutputAction(fakeService(STATE));
		await action.onWillAppear(willAppear(key));
		expect(key.setTitle).toHaveBeenCalledWith("Shure MV7i");
	});

	it("updates touch strip feedback for dial on appear", async () => {
		const dial = fakeDial({ outputs: ["Shure MV7i", "MacBook Pro Speakers"] });
		const action = new CycleOutputAction(fakeService(STATE));
		await action.onWillAppear(willAppear(dial));
		expect(dial.setFeedback).toHaveBeenCalledWith({
			title: "Audio Output",
			value: "Shure MV7i",
		});
	});

	it("shows prompt when no outputs are checked", async () => {
		const key = fakeKey({ outputs: [] });
		const action = new CycleOutputAction(fakeService(STATE));
		await action.onWillAppear(willAppear(key));
		expect(key.setTitle).toHaveBeenCalledWith("pick\noutputs");
	});

	it("repaints immediately when settings change in the Property Inspector", async () => {
		const key = fakeKey({ outputs: [] });
		const dial = fakeDial({ outputs: [] });
		const action = new CycleOutputAction(fakeService(STATE));
		await action.onDidReceiveSettings(didReceiveSettings(key, { outputs: ["Shure MV7i", "MacBook Pro Speakers"] }));
		expect(key.setTitle).toHaveBeenCalledWith("Shure MV7i");

		await action.onDidReceiveSettings(didReceiveSettings(dial, { outputs: ["Shure MV7i", "MacBook Pro Speakers"] }));
		expect(dial.setFeedback).toHaveBeenCalledWith({ title: "Audio Output", value: "Shure MV7i" });
	});

	it("switches to the next connected output and repaints on press", async () => {
		const service = fakeService(STATE);
		const key = fakeKey({ outputs: ["Shure MV7i", "MacBook Pro Speakers"] });
		const action = new CycleOutputAction(service);

		await action.onKeyDown(keyDown(key, { outputs: ["Shure MV7i", "MacBook Pro Speakers"] }));
		expect(service.setCurrent).toHaveBeenCalledWith("MacBook Pro Speakers");
		expect(key.setTitle).toHaveBeenLastCalledWith("MacBook Pro\nSpeakers");
	});

	it("cycles forward and backward on dial rotation and ignores zero ticks", async () => {
		const service = fakeService(STATE);
		const outputs = ["Shure MV7i", "MacBook Pro Speakers", "PA279CRV"];
		const dial = fakeDial({ outputs });
		const action = new CycleOutputAction(service);

		await action.onDialRotate(dialRotate(dial, { outputs }, 0));
		expect(service.setCurrent).not.toHaveBeenCalled();

		await action.onDialRotate(dialRotate(dial, { outputs }, 1));
		expect(service.setCurrent).toHaveBeenLastCalledWith("MacBook Pro Speakers");
		expect(dial.setFeedback).toHaveBeenLastCalledWith({
			title: "Audio Output",
			value: "MacBook Pro Speakers",
		});

		await action.onDialRotate(dialRotate(dial, { outputs }, -1));
		expect(service.setCurrent).toHaveBeenLastCalledWith("Shure MV7i");
		expect(dial.setFeedback).toHaveBeenLastCalledWith({
			title: "Audio Output",
			value: "Shure MV7i",
		});
	});

	it("cycles on dial press and touchscreen tap", async () => {
		const service = fakeService(STATE);
		const outputs = ["Shure MV7i", "MacBook Pro Speakers"];
		const dial = fakeDial({ outputs });
		const action = new CycleOutputAction(service);

		await action.onDialDown(dialDown(dial, { outputs }));
		expect(service.setCurrent).toHaveBeenLastCalledWith("MacBook Pro Speakers");

		await action.onTouchTap(touchTap(dial, { outputs }));
		expect(service.setCurrent).toHaveBeenLastCalledWith("Shure MV7i");
	});

	it("skips disconnected devices when cycling", async () => {
		const service = fakeService({
			ok: true,
			missingCli: false,
			devices: ["Shure MV7i", "MacBook Pro Speakers"],
			current: "Shure MV7i",
		});
		const key = fakeKey({ outputs: ["Shure MV7i", "PA279CRV", "MacBook Pro Speakers"] });
		const action = new CycleOutputAction(service);

		await action.onKeyDown(keyDown(key, { outputs: ["Shure MV7i", "PA279CRV", "MacBook Pro Speakers"] }));
		expect(service.setCurrent).toHaveBeenCalledWith("MacBook Pro Speakers");
	});

	it("alerts when none of the configured devices are connected", async () => {
		const service = fakeService({
			ok: true,
			missingCli: false,
			devices: ["MacBook Pro Speakers"],
			current: "MacBook Pro Speakers",
		});
		const key = fakeKey({ outputs: ["PA279CRV"] });
		const action = new CycleOutputAction(service);

		await action.onKeyDown(keyDown(key, { outputs: ["PA279CRV"] }));
		expect(service.setCurrent).not.toHaveBeenCalled();
		expect(key.showAlert).toHaveBeenCalled();
	});

	it("shows install hint and alerts when SwitchAudioSource is missing", async () => {
		const service = fakeService({ ok: false, missingCli: true, devices: [], current: null });
		const key = fakeKey({ outputs: ["Shure MV7i"] });
		const dial = fakeDial({ outputs: ["Shure MV7i"] });
		const action = new CycleOutputAction(service);

		await action.onWillAppear(willAppear(key));
		expect(key.setTitle).toHaveBeenCalledWith("install\nswitchaudio");

		await action.onWillAppear(willAppear(dial));
		expect(dial.setFeedback).toHaveBeenCalledWith({
			title: "Audio Output",
			value: "Install switchaudio",
		});

		await action.onKeyDown(keyDown(key, { outputs: ["Shure MV7i"] }));
		expect(key.showAlert).toHaveBeenCalled();
	});

	it("alerts when switching fails", async () => {
		const service = fakeService(STATE);
		service.setCurrent.mockRejectedValueOnce(new Error("boom"));
		const key = fakeKey({ outputs: ["Shure MV7i", "MacBook Pro Speakers"] });
		const action = new CycleOutputAction(service);

		await action.onKeyDown(keyDown(key, { outputs: ["Shure MV7i", "MacBook Pro Speakers"] }));
		expect(key.showAlert).toHaveBeenCalled();
	});

	it("releases the previous visibility hold before registering a new one on repeated appear", async () => {
		const visibility = fakeVisibilityCounter();
		const service = fakeService(STATE);
		service.keyVisible = visibility.keyVisible;
		const key = fakeKey({ outputs: ["Shure MV7i"] });
		const action = new CycleOutputAction(service);

		await action.onWillAppear(willAppear(key));
		await action.onWillAppear(willAppear(key));
		expect(visibility.count()).toBe(1);

		await action.onWillDisappear(willDisappear(key));
		expect(visibility.count()).toBe(0);
	});

	it("repaints both keypad and dial instances on render()", async () => {
		const service = fakeService(STATE);
		const action = new CycleOutputAction(service);
		const key = fakeKey({ outputs: ["Shure MV7i", "MacBook Pro Speakers"] });
		const dial = fakeDial({ outputs: ["Shure MV7i", "MacBook Pro Speakers"] });
		Object.defineProperty(action, "actions", { value: [key, dial], configurable: true });

		await action.render();
		expect(key.setTitle).toHaveBeenCalledWith("Shure MV7i");
		expect(dial.setFeedback).toHaveBeenCalledWith({ title: "Audio Output", value: "Shure MV7i" });
	});
});
