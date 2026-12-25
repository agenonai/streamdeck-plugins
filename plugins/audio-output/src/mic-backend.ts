import { execFile as nodeExecFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ExecFileFn } from "./audio-backend.js";

const execFileAsync = promisify(nodeExecFile);

const DEFAULT_TIMEOUT_MS = 5_000;

export type MicDevice = {
	uid: string;
	name: string;
	isDefault: boolean;
	canMute: boolean;
	muted: boolean;
};

/** Every call resolves with the state of all microphones after the operation. */
export type MicBackend = {
	status(): Promise<MicDevice[]>;
	mute(): Promise<MicDevice[]>;
	unmute(): Promise<MicDevice[]>;
};

export type MicBackendOptions = {
	binaryPath?: string;
	execFile?: ExecFileFn;
	timeoutMs?: number;
};

/** The helper is built next to the bundled plugin.js. */
export function resolveMicBinary(moduleUrl: string = import.meta.url): string {
	return fileURLToPath(new URL("./mic-mute", moduleUrl));
}

function isMicDevice(value: unknown): value is MicDevice {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const device = value as Record<string, unknown>;
	return (
		typeof device.uid === "string" &&
		typeof device.name === "string" &&
		typeof device.isDefault === "boolean" &&
		typeof device.canMute === "boolean" &&
		typeof device.muted === "boolean"
	);
}

export function parseMicState(stdout: string): MicDevice[] {
	const parsed = JSON.parse(stdout.trim()) as { devices?: unknown } | null;
	const devices = parsed?.devices;
	if (!Array.isArray(devices) || !devices.every(isMicDevice)) {
		throw new Error("unexpected output from mic-mute");
	}
	return devices;
}

export function createMicBackend(opts: MicBackendOptions = {}): MicBackend {
	const runExec: ExecFileFn =
		opts.execFile ??
		(async (file, args, options) => {
			const res = await execFileAsync(file, [...args], { ...options, encoding: "utf8" });
			return { stdout: res.stdout, stderr: res.stderr };
		});
	const binaryPath = opts.binaryPath ?? resolveMicBinary();
	const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	async function run(command: "status" | "mute" | "unmute"): Promise<MicDevice[]> {
		const { stdout } = await runExec(binaryPath, [command], { timeout: timeoutMs });
		return parseMicState(stdout);
	}

	return {
		status: () => run("status"),
		mute: () => run("mute"),
		unmute: () => run("unmute"),
	};
}
