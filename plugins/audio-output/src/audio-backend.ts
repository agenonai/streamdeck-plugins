import { execFile as nodeExecFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(nodeExecFile);

const DEFAULT_TIMEOUT_MS = 5_000;
const CANDIDATE_PATHS = ["/opt/homebrew/bin/SwitchAudioSource", "/usr/local/bin/SwitchAudioSource"];

export type AudioOutputBackend = {
	listOutputs(): Promise<string[]>;
	getCurrentOutput(): Promise<string | null>;
	setCurrentOutput(name: string): Promise<void>;
};

export type ExecFileFn = (
	file: string,
	args: readonly string[],
	options: { timeout: number },
) => Promise<{ stdout: string; stderr: string }>;

export type SwitchAudioBackendOptions = {
	binaryPath?: string;
	env?: NodeJS.ProcessEnv;
	execFile?: ExecFileFn;
	timeoutMs?: number;
	isExecutable?: (path: string) => Promise<boolean>;
};

/** Raised when the SwitchAudioSource CLI binary cannot be found on the host. */
export class MissingCliError extends Error {
	constructor(binaryPath: string) {
		super(`SwitchAudioSource binary not found: ${binaryPath}`);
		this.name = "MissingCliError";
	}
}

async function defaultIsExecutable(filePath: string): Promise<boolean> {
	try {
		await access(filePath, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * Resolves the SwitchAudioSource executable path.
 * GUI apps on macOS (including Stream Deck) do not inherit Homebrew's PATH,
 * so standard Homebrew locations are probed explicitly before falling back.
 */
export async function resolveSwitchAudioBinary(opts: SwitchAudioBackendOptions = {}): Promise<string> {
	const env = opts.env ?? process.env;
	const explicit = opts.binaryPath ?? env.SWITCH_AUDIO_SOURCE_BIN;
	if (explicit !== undefined && explicit.trim() !== "") {
		return explicit.trim();
	}

	const check = opts.isExecutable ?? defaultIsExecutable;
	for (const candidate of CANDIDATE_PATHS) {
		if (await check(candidate)) {
			return candidate;
		}
	}
	return "SwitchAudioSource";
}

function parseJsonLine(line: string): string | null {
	const trimmed = line.trim();
	if (trimmed === "") {
		return null;
	}
	if (trimmed.startsWith("{")) {
		try {
			const parsed = JSON.parse(trimmed) as { name?: unknown };
			if (typeof parsed.name === "string" && parsed.name.trim() !== "") {
				return parsed.name;
			}
			return null;
		} catch {
			return null;
		}
	}
	return trimmed;
}

/** Parses NDJSON (or plain-text fallback) lines from `SwitchAudioSource -a -t output -f json`. */
export function parseDeviceListJson(stdout: string): string[] {
	const seen = new Set<string>();
	const devices: string[] = [];
	for (const line of stdout.split(/\r?\n/)) {
		const name = parseJsonLine(line);
		if (name !== null && !seen.has(name)) {
			seen.add(name);
			devices.push(name);
		}
	}
	return devices;
}

/** Parses NDJSON (or plain-text fallback) output from `SwitchAudioSource -c -t output -f json`. */
export function parseCurrentDeviceJson(stdout: string): string | null {
	for (const line of stdout.split(/\r?\n/)) {
		const name = parseJsonLine(line);
		if (name !== null) {
			return name;
		}
	}
	return null;
}

function isEnoent(err: unknown): boolean {
	return typeof err === "object" && err !== null && "code" in err && (err as { code?: unknown }).code === "ENOENT";
}

export function createSwitchAudioBackend(opts: SwitchAudioBackendOptions = {}): AudioOutputBackend {
	const runExec: ExecFileFn =
		opts.execFile ??
		(async (file, args, options) => {
			const res = await execFileAsync(file, [...args], { ...options, encoding: "utf8" });
			return { stdout: res.stdout, stderr: res.stderr };
		});
	const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	let cachedBinary: string | null = null;

	async function run(args: readonly string[]): Promise<string> {
		const binary = cachedBinary ?? (await resolveSwitchAudioBinary(opts));
		cachedBinary = binary;
		try {
			const { stdout } = await runExec(binary, args, { timeout: timeoutMs });
			return stdout;
		} catch (err) {
			if (isEnoent(err)) {
				cachedBinary = null;
				throw new MissingCliError(binary);
			}
			throw err;
		}
	}

	return {
		async listOutputs(): Promise<string[]> {
			const stdout = await run(["-a", "-t", "output", "-f", "json"]);
			return parseDeviceListJson(stdout);
		},
		async getCurrentOutput(): Promise<string | null> {
			const stdout = await run(["-c", "-t", "output", "-f", "json"]);
			return parseCurrentDeviceJson(stdout);
		},
		async setCurrentOutput(name: string): Promise<void> {
			await run(["-s", name, "-t", "output"]);
		},
	};
}
