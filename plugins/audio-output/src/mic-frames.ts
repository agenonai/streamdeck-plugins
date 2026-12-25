import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Animation frames as PNG data URIs. An empty list means "use the manifest image". */
export type MicFrames = {
	/** Idle loop while the microphone is live. */
	live: string[];
	/** Live to muted transition, played in reverse for muted to live. */
	toMuted: string[];
};

/** Resolved from the bundled bin/plugin.js. */
export function resolveMicFramesDir(moduleUrl: string = import.meta.url): string {
	return fileURLToPath(new URL("../imgs/actions/mic/frames", moduleUrl));
}

function readSequence(dir: string, names: readonly string[], prefix: string): string[] {
	const pattern = new RegExp(`^${prefix}-\\d+\\.png$`);
	return names
		.filter((name) => pattern.test(name))
		.sort()
		.map((name) => `data:image/png;base64,${readFileSync(path.join(dir, name)).toString("base64")}`);
}

export function loadMicFrames(dir: string = resolveMicFramesDir()): MicFrames {
	try {
		const names = readdirSync(dir);
		return { live: readSequence(dir, names, "live"), toMuted: readSequence(dir, names, "to-muted") };
	} catch {
		return { live: [], toMuted: [] };
	}
}
