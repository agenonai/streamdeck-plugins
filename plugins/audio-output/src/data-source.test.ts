import { describe, expect, it } from "vitest";
import type { AudioOutputService, AudioOutputState } from "./audio-service.js";
import { buildDataSourceReply, OUTPUTS_EVENT } from "./data-source.js";

function stubService(state: AudioOutputState): AudioOutputService {
	return {
		getState: () => state,
		refresh: async () => state,
		setCurrent: async () => {},
		onChange: () => () => {},
		keyVisible: () => () => {},
		dispose: () => {},
	};
}

describe("buildDataSourceReply", () => {
	it("returns output devices as sdpi items for getOutputs", () => {
		const reply = buildDataSourceReply(
			OUTPUTS_EVENT,
			stubService({
				ok: true,
				missingCli: false,
				devices: ["Shure MV7i", "MacBook Pro Speakers"],
				current: "Shure MV7i",
			}),
		);

		expect(reply).toEqual({
			event: "getOutputs",
			items: [
				{ label: "Shure MV7i", value: "Shure MV7i" },
				{ label: "MacBook Pro Speakers", value: "MacBook Pro Speakers" },
			],
		});
	});

	it("returns null for unknown events", () => {
		const reply = buildDataSourceReply(
			"otherEvent",
			stubService({ ok: true, missingCli: false, devices: [], current: null }),
		);
		expect(reply).toBeNull();
	});
});
