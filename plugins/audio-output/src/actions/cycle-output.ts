import streamDeck, {
	action,
	SingletonAction,
	type DialAction,
	type DialDownEvent,
	type DialRotateEvent,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	type TouchTapEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { AudioOutputService } from "../audio-service.js";
import { nextOutput } from "../output-cycle.js";
import { formatDeviceTitle } from "../title.js";

export type CycleSettings = {
	/** Output device names to cycle through, in list order. */
	outputs?: string[];
};

type CycleActionInstance = DialAction<CycleSettings> | KeyAction<CycleSettings>;

@action({ UUID: "ai.agenon.audio-output.cycle" })
export class CycleOutputAction extends SingletonAction<CycleSettings> {
	// Tracks the visibility hold per action instance id so repeated onWillAppear
	// events (reconnect / profile switch) do not leak polling holds.
	private readonly visibility = new Map<string, () => void>();

	constructor(private readonly service: AudioOutputService) {
		super();
	}

	/** Re-renders every visible key and dial of this action. Called on audio state changes. */
	async render(): Promise<void> {
		for (const instance of this.actions) {
			const settings = await instance.getSettings<CycleSettings>();
			await this.paint(instance, settings.outputs ?? []);
		}
	}

	override async onWillAppear(ev: WillAppearEvent<CycleSettings>): Promise<void> {
		this.visibility.get(ev.action.id)?.();
		this.visibility.set(ev.action.id, this.service.keyVisible());
		const settings = await ev.action.getSettings<CycleSettings>();
		await this.paint(ev.action, settings.outputs ?? []);
	}

	override async onWillDisappear(ev: WillDisappearEvent<CycleSettings>): Promise<void> {
		this.visibility.get(ev.action.id)?.();
		this.visibility.delete(ev.action.id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<CycleSettings>): Promise<void> {
		await this.paint(ev.action, ev.payload.settings.outputs ?? []);
	}

	override async onKeyDown(ev: KeyDownEvent<CycleSettings>): Promise<void> {
		await this.switchOutput(ev.action, ev.payload.settings.outputs ?? [], 1);
	}

	override async onDialRotate(ev: DialRotateEvent<CycleSettings>): Promise<void> {
		if (ev.payload.ticks === 0) {
			return;
		}
		const direction: 1 | -1 = ev.payload.ticks > 0 ? 1 : -1;
		await this.switchOutput(ev.action, ev.payload.settings.outputs ?? [], direction);
	}

	override async onDialDown(ev: DialDownEvent<CycleSettings>): Promise<void> {
		await this.switchOutput(ev.action, ev.payload.settings.outputs ?? [], 1);
	}

	override async onTouchTap(ev: TouchTapEvent<CycleSettings>): Promise<void> {
		await this.switchOutput(ev.action, ev.payload.settings.outputs ?? [], 1);
	}

	private async switchOutput(
		instance: CycleActionInstance,
		cycle: string[],
		direction: 1 | -1,
	): Promise<void> {
		const state = await this.service.refresh();

		if (state.missingCli || !state.ok) {
			await this.paint(instance, cycle);
			await instance.showAlert();
			return;
		}

		if (cycle.length === 0) {
			await this.paint(instance, cycle);
			return;
		}

		const target = nextOutput(cycle, state.devices, state.current, direction);
		if (target === null) {
			await this.paint(instance, cycle);
			const anyConnected = cycle.some((name) => state.devices.includes(name));
			if (!anyConnected) {
				await instance.showAlert();
			}
			return;
		}

		try {
			await this.service.setCurrent(target);
			await this.paint(instance, cycle);
		} catch (err) {
			streamDeck.logger.error("failed to switch audio output", err);
			await instance.showAlert();
		}
	}

	private async paint(instance: CycleActionInstance, cycle: string[]): Promise<void> {
		if (instance.isDial()) {
			await instance.setFeedback({
				title: "Audio Output",
				value: this.dialValue(cycle),
			});
			return;
		}
		await instance.setTitle(this.title(cycle));
	}

	private title(cycle: string[]): string {
		const state = this.service.getState();
		if (state.missingCli) {
			return "install\nswitchaudio";
		}
		if (!state.ok) {
			return "audio\nerror";
		}
		if (cycle.length === 0) {
			return "pick\noutputs";
		}
		if (state.current === null) {
			return "no output";
		}
		return formatDeviceTitle(state.current);
	}

	private dialValue(cycle: string[]): string {
		const state = this.service.getState();
		if (state.missingCli) {
			return "Install switchaudio";
		}
		if (!state.ok) {
			return "Audio error";
		}
		if (cycle.length === 0) {
			return "Pick outputs";
		}
		if (state.current === null) {
			return "No output";
		}
		return state.current;
	}
}
