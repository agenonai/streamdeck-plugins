import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadMicFrames, resolveMicFramesDir } from "./mic-frames.js";

const uri = (text: string) => `data:image/png;base64,${Buffer.from(text).toString("base64")}`;

describe("mic frames", () => {
	it("resolves the frames directory from bin/plugin.js", () => {
		expect(resolveMicFramesDir("file:///x.sdPlugin/bin/plugin.js")).toBe("/x.sdPlugin/imgs/actions/mic/frames");
	});

	it("loads each sequence sorted by name and ignores other files", () => {
		const dir = mkdtempSync(path.join(tmpdir(), "mic-frames-"));
		try {
			for (const name of ["to-muted-01.png", "to-muted-00.png", "live-00.png", "notes.txt"]) {
				writeFileSync(path.join(dir, name), name);
			}
			expect(loadMicFrames(dir)).toEqual({
				live: [uri("live-00.png")],
				toMuted: [uri("to-muted-00.png"), uri("to-muted-01.png")],
			});
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("returns empty sequences when the directory is missing", () => {
		expect(loadMicFrames("/nonexistent/frames")).toEqual({ live: [], toMuted: [] });
	});
});
