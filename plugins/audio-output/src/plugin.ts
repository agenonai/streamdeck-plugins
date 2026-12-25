import streamDeck from "@elgato/streamdeck";
import { createSwitchAudioBackend } from "./audio-backend.js";
import { createAudioOutputService } from "./audio-service.js";
import { CycleOutputAction } from "./actions/cycle-output.js";
import { PinOutputAction } from "./actions/pin-output.js";
import { ToggleMicAction } from "./actions/toggle-mic.js";
import { buildDataSourceReply } from "./data-source.js";
import { createMicBackend } from "./mic-backend.js";
import { loadMicFrames } from "./mic-frames.js";
import { createMicService } from "./mic-service.js";

streamDeck.logger.setLevel("info");

const backend = createSwitchAudioBackend();
const service = createAudioOutputService(backend, {
	onError: (err) => streamDeck.logger.error("failed to read audio output devices", err),
});

const cycle = new CycleOutputAction(service);
const pin = new PinOutputAction(service);

streamDeck.actions.registerAction(cycle);
streamDeck.actions.registerAction(pin);

service.onChange(() => {
	void cycle.render();
	void pin.render();
});

const micService = createMicService(createMicBackend(), {
	onError: (err) => streamDeck.logger.error("microphone helper failed", err),
});
const mic = new ToggleMicAction(micService, loadMicFrames());

streamDeck.actions.registerAction(mic);

micService.onChange(() => {
	void mic.render();
});

streamDeck.ui.onSendToPlugin(async (ev) => {
	const payload = ev.payload as { event?: string } | undefined;
	if (payload?.event === undefined) {
		return;
	}
	await service.refresh();
	const reply = buildDataSourceReply(payload.event, service);
	if (reply !== null) {
		await streamDeck.ui.sendToPropertyInspector(reply);
	}
});

await service.refresh();
await streamDeck.connect();
