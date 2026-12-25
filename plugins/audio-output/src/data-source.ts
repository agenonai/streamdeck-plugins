import type { AudioOutputService } from "./audio-service.js";

export const OUTPUTS_EVENT = "getOutputs";

export type DataSourceReply = {
	event: string;
	items: { label: string; value: string }[];
};

/** Builds the sdpi-components datasource reply, or null for an event we do not serve. */
export function buildDataSourceReply(event: string, service: AudioOutputService): DataSourceReply | null {
	if (event !== OUTPUTS_EVENT) {
		return null;
	}
	return {
		event: OUTPUTS_EVENT,
		items: service.getState().devices.map((name) => ({ label: name, value: name })),
	};
}
