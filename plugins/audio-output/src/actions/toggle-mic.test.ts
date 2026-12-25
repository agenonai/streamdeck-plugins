import type { KeyDownEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MicFrames } from "../mic-frames.js";
import type { MicService, MicStatus } from "../mic-service.js";
import { ToggleMicAction } from "./toggle-mic.js";

const FRAMES: MicFrames = { live: ["L0", "L1"], toMuted: ["M0", "M1", "M2"] };
const NO_FRAMES: MicFrames = { live: [], toMuted: [] };

function fakeKey(id = "key-1") {
	const images: (string | undefined)[] = [];
	return {
		id,
		images,
		setImage: vi.fn(async (image?: string) => {
			images.push(image);
		}),
		setTitle: vi.fn(async (_title: string) => {}),
		setState: vi.fn(async (_state: number) => {}),
		showAlert: vi.fn(async () => {}),
	};
}

type FakeKey = ReturnType<typeof fakeKey>;

function setup(initial: MicStatus, frames: MicFrames = FRAMES) {
	let status = initial;
	const release = vi.fn();
	const toggle = vi.fn(async () => true);
	const service: MicService = {
		getState: () => ({ status, devices: [] }),
		refresh: async () => ({ status, devices: [] }),
		toggle,
		onChange: () => () => {},
		keyVisible: () => release,
		dispose: () => {},
	};
	const action = new ToggleMicAction(service, frames);
	return {
		action,
		release,
		toggle,
		change(next: MicStatus): void {
			status = next;
			void action.render();
		},
	};
}

const event = <T>(key: FakeKey): T => ({ action: key }) as unknown as T;
const appear = (action: ToggleMicAction, key: FakeKey) => action.onWillAppear(event<WillAppearEvent>(key));
const disappear = (action: ToggleMicAction, key: FakeKey) => action.onWillDisappear(event<WillDisappearEvent>(key));
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("ToggleMicAction", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("loops the idle frames while live", async () => {
		const { action } = setup("live");
		const key = fakeKey();
		await appear(action, key);
		await tick(300);

		expect(key.images).toEqual(["L0", "L1", "L0", "L1"]);
		expect(key.setState.mock.calls).toEqual([[0]]);
		expect(key.setTitle.mock.calls).toEqual([[""]]);
	});

	it("rests on the last muted frame on first paint, with no timer", async () => {
		const { action } = setup("muted");
		const key = fakeKey();
		await appear(action, key);

		expect(key.images).toEqual(["M2"]);
		expect(key.setState.mock.calls).toEqual([[1]]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("plays the transition forward to muted and in reverse back to live", async () => {
		const { action, change } = setup("live");
		const key = fakeKey();
		await appear(action, key);

		key.images.length = 0;
		change("muted");
		await tick(1_000);
		expect(key.images).toEqual(["M0", "M1", "M2"]);
		expect(vi.getTimerCount()).toBe(0);

		key.images.length = 0;
		change("live");
		await tick(400);
		expect(key.images).toEqual(["M2", "M1", "M0", "L0", "L1"]);
	});

	it("does not restart the animation when the look is unchanged", async () => {
		const { action, change } = setup("live");
		const key = fakeKey();
		await appear(action, key);
		await tick(100);

		change("live");
		change("unprotected");
		await tick(100);

		expect(key.images).toEqual(["L0", "L1", "L0"]);
		expect(key.setTitle).toHaveBeenLastCalledWith("can't\nmute");
	});

	it("shows an error title over the static live image", async () => {
		const { action, change } = setup("muted");
		const key = fakeKey();
		await appear(action, key);

		change("error");
		await tick(500);

		expect(key.images).toEqual(["M2", undefined]);
		expect(key.setState).toHaveBeenLastCalledWith(0);
		expect(key.setTitle).toHaveBeenLastCalledWith("mic\nerror");
		expect(vi.getTimerCount()).toBe(0);
	});

	it("never paints an old frame after a newer state, even with setImage in flight", async () => {
		const { action, change } = setup("live");
		const key = fakeKey();
		await appear(action, key);

		let release!: () => void;
		key.setImage.mockImplementationOnce(
			(image?: string) =>
				new Promise<void>((resolve) => {
					release = () => {
						key.images.push(image);
						resolve();
					};
				}),
		);
		await tick(100);
		change("muted");
		change("live");
		change("muted");
		await tick(0);
		release();
		await tick(1_000);

		expect(key.images).toEqual(["L0", "L1", "M0", "M1", "M2"]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("stops timers and releases polling when the key disappears", async () => {
		const { action, release, change } = setup("live");
		const key = fakeKey();
		await appear(action, key);
		await disappear(action, key);

		change("muted");
		await tick(1_000);

		expect(key.images).toEqual(["L0"]);
		expect(release).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("starts nothing for a key that disappears before its first read", async () => {
		const { action } = setup("live");
		const key = fakeKey();
		const appearing = appear(action, key);
		await disappear(action, key);
		await appearing;

		expect(key.setImage).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("falls back to the manifest images when frames are missing", async () => {
		const { action, change } = setup("live", NO_FRAMES);
		const key = fakeKey();
		await appear(action, key);
		change("muted");
		await tick(1_000);

		expect(key.images).toEqual([undefined, undefined]);
		expect(key.setState.mock.calls).toEqual([[0], [1]]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("alerts only when the toggle fails", async () => {
		const { action, toggle } = setup("live");
		const key = fakeKey();

		await action.onKeyDown(event<KeyDownEvent>(key));
		expect(key.showAlert).not.toHaveBeenCalled();

		toggle.mockResolvedValueOnce(false);
		await action.onKeyDown(event<KeyDownEvent>(key));
		expect(key.showAlert).toHaveBeenCalledTimes(1);
	});
});
