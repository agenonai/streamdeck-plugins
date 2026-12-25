import { describe, expect, it, vi } from "vitest";
import { createMicBackend, parseMicState, resolveMicBinary } from "./mic-backend.js";

const DEVICE = { uid: "u1", name: "MacBook Pro Microphone", isDefault: true, canMute: true, muted: false };
const STDOUT = `${JSON.stringify({ devices: [DEVICE] })}\n`;

describe("mic backend", () => {
	it("resolves the helper next to the running module", () => {
		expect(resolveMicBinary("file:///plugins/x.sdPlugin/bin/plugin.js")).toBe("/plugins/x.sdPlugin/bin/mic-mute");
	});

	it("runs each command with a timeout and returns the devices", async () => {
		const execFile = vi.fn(async () => ({ stdout: STDOUT, stderr: "" }));
		const backend = createMicBackend({ binaryPath: "/bin/mic-mute", execFile, timeoutMs: 123 });

		for (const command of ["status", "mute", "unmute"] as const) {
			await expect(backend[command]()).resolves.toEqual([DEVICE]);
			expect(execFile).toHaveBeenLastCalledWith("/bin/mic-mute", [command], { timeout: 123 });
		}
	});

	it("rejects malformed output", () => {
		expect(() => parseMicState("")).toThrow();
		expect(() => parseMicState("null")).toThrow();
		expect(() => parseMicState('{"devices":[{"uid":"u1"}]}')).toThrow();
	});
});
