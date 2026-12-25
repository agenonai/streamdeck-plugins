import streamDeck, {
	action,
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { AudioOutputService } from "../audio-service.js";
import { formatDeviceTitle } from "../title.js";

export type PinSettings = {
	/** The single output device this key switches to. */
	output?: string;
	/** Optional custom label displayed on the key instead of the device name. */
	label?: string;
};

@action({ UUID: "ai.agenon.audio-output.pin" })
export class PinOutputAction extends SingletonAction<PinSettings> {
	// Tracks the visibility hold per key instance id so repeated onWillAppear
	// events (reconnect / profile switch) do not leak polling holds.
	private readonly visibility = new Map<string, () => void>();

	constructor(private readonly service: AudioOutputService) {
		super();
	}

	/** Re-renders every visible key of this action. Called on audio state changes. */
	async render(): Promise<void> {
		for (const instance of this.actions) {
			const settings = await instance.getSettings<PinSettings>();
			await this.paint(instance as KeyAction<PinSettings>, settings);
		}
	}

	override async onWillAppear(ev: WillAppearEvent<PinSettings>): Promise<void> {
		this.visibility.get(ev.action.id)?.();
		this.visibility.set(ev.action.id, this.service.keyVisible());
		const settings = await ev.action.getSettings<PinSettings>();
		await this.paint(ev.action as KeyAction<PinSettings>, settings);
	}

	override async onWillDisappear(ev: WillDisappearEvent<PinSettings>): Promise<void> {
		this.visibility.get(ev.action.id)?.();
		this.visibility.delete(ev.action.id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<PinSettings>): Promise<void> {
		await this.paint(ev.action as KeyAction<PinSettings>, ev.payload.settings);
	}

	override async onKeyDown(ev: KeyDownEvent<PinSettings>): Promise<void> {
		const settings = ev.payload.settings;
		const pinned = settings.output;
		const state = await this.service.refresh();

		if (pinned === undefined || pinned === "" || !state.ok || !state.devices.includes(pinned)) {
			await this.paint(ev.action as KeyAction<PinSettings>, settings);
			await ev.action.showAlert();
			return;
		}
		if (state.current === pinned) {
			return;
		}

		try {
			await this.service.setCurrent(pinned);
			await this.paint(ev.action as KeyAction<PinSettings>, settings);
		} catch (err) {
			streamDeck.logger.error("failed to switch audio output", err);
			await ev.action.showAlert();
		}
	}

	private async paint(target: KeyAction<PinSettings>, settings: PinSettings): Promise<void> {
		const state = this.service.getState();
		if (state.missingCli) {
			await target.setTitle("install\nswitchaudio");
			await target.setState(0);
			return;
		}
		const pinned = settings.output;
		if (pinned === undefined || pinned === "") {
			await target.setTitle("pick\noutput");
			await target.setState(0);
			return;
		}
		const custom = settings.label?.trim();
		const displayName = custom !== undefined && custom !== "" ? custom : pinned;
		const active = state.ok && state.current === pinned;
		await target.setTitle(formatDeviceTitle(displayName));
		await target.setState(active ? 1 : 0);
	}
}
