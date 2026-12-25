import { describe, expect, it, vi } from "vitest";
import {
	createSwitchAudioBackend,
	MissingCliError,
	parseCurrentDeviceJson,
	parseDeviceListJson,
	resolveSwitchAudioBinary,
} from "./audio-backend.js";

describe("parseDeviceListJson", () => {
	it("parses NDJSON output lines and deduplicates names in order", () => {
		const stdout = [
			'{"name": "PA279CRV", "type": "output", "id": "132", "uid": "uid-1"}',
			'{"name": "Shure MV7i", "type": "output", "id": "122", "uid": "uid-2"}',
			'{"name": "Shure MV7i", "type": "output", "id": "123", "uid": "uid-3"}',
			'{"name": "MacBook Pro Speakers", "type": "output", "id": "106", "uid": "uid-4"}',
			"",
		].join("\n");

		expect(parseDeviceListJson(stdout)).toEqual(["PA279CRV", "Shure MV7i", "MacBook Pro Speakers"]);
	});

	it("falls back to plain text lines and ignores malformed JSON lines", () => {
		const stdout = ["MacBook Pro Speakers", "{broken json", '{"name": ""}', "PA279CRV"].join("\n");
		expect(parseDeviceListJson(stdout)).toEqual(["MacBook Pro Speakers", "PA279CRV"]);
	});
});

describe("parseCurrentDeviceJson", () => {
	it("returns the active device name from NDJSON output", () => {
		const stdout = '{"name": "Shure MV7i", "type": "output", "id": "122", "uid": "uid-2"}\n';
		expect(parseCurrentDeviceJson(stdout)).toBe("Shure MV7i");
	});

	it("returns null on empty output", () => {
		expect(parseCurrentDeviceJson("   \n")).toBeNull();
	});
});

describe("resolveSwitchAudioBinary", () => {
	it("prefers explicit binaryPath and SWITCH_AUDIO_SOURCE_BIN", async () => {
		expect(await resolveSwitchAudioBinary({ binaryPath: "/custom/bin" })).toBe("/custom/bin");
		expect(
			await resolveSwitchAudioBinary({
				env: { SWITCH_AUDIO_SOURCE_BIN: "/env/SwitchAudioSource" },
			}),
		).toBe("/env/SwitchAudioSource");
	});

	it("probes Homebrew paths when no explicit binary is configured", async () => {
		const isExecutable = vi.fn(async (p: string) => p === "/opt/homebrew/bin/SwitchAudioSource");
		expect(await resolveSwitchAudioBinary({ env: {}, isExecutable })).toBe("/opt/homebrew/bin/SwitchAudioSource");
		expect(isExecutable).toHaveBeenCalledWith("/opt/homebrew/bin/SwitchAudioSource");
	});

	it("falls back to PATH command name when no Homebrew binary is executable", async () => {
		const isExecutable = vi.fn(async () => false);
		expect(await resolveSwitchAudioBinary({ env: {}, isExecutable })).toBe("SwitchAudioSource");
	});
});

describe("createSwitchAudioBackend", () => {
	it("passes expected arguments to SwitchAudioSource", async () => {
		const execFile = vi.fn(async (_file: string, args: readonly string[]) => {
			if (args[0] === "-a") {
				return {
					stdout: '{"name": "Shure MV7i", "type": "output"}\n{"name": "MacBook Pro Speakers", "type": "output"}\n',
					stderr: "",
				};
			}
			if (args[0] === "-c") {
				return { stdout: '{"name": "Shure MV7i", "type": "output"}\n', stderr: "" };
			}
			return { stdout: "", stderr: "" };
		});

		const backend = createSwitchAudioBackend({ binaryPath: "/opt/homebrew/bin/SwitchAudioSource", execFile });

		expect(await backend.listOutputs()).toEqual(["Shure MV7i", "MacBook Pro Speakers"]);
		expect(execFile).toHaveBeenCalledWith(
			"/opt/homebrew/bin/SwitchAudioSource",
			["-a", "-t", "output", "-f", "json"],
			{ timeout: 5_000 },
		);

		expect(await backend.getCurrentOutput()).toBe("Shure MV7i");
		expect(execFile).toHaveBeenCalledWith(
			"/opt/homebrew/bin/SwitchAudioSource",
			["-c", "-t", "output", "-f", "json"],
			{ timeout: 5_000 },
		);

		await backend.setCurrentOutput("MacBook Pro Speakers");
		expect(execFile).toHaveBeenCalledWith(
			"/opt/homebrew/bin/SwitchAudioSource",
			["-s", "MacBook Pro Speakers", "-t", "output"],
			{ timeout: 5_000 },
		);
	});

	it("converts ENOENT into MissingCliError", async () => {
		const execFile = vi.fn(async () => {
			const err = new Error("spawn ENOENT") as NodeJS.ErrnoException;
			err.code = "ENOENT";
			throw err;
		});
		const backend = createSwitchAudioBackend({ binaryPath: "/missing/SwitchAudioSource", execFile });

		await expect(backend.listOutputs()).rejects.toBeInstanceOf(MissingCliError);
	});
});
