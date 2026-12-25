import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

// Importing the Stream Deck SDK rotates log files in `<cwd>/logs`. Test files run in
// parallel processes, so sharing one cwd makes them race on the same renames.
const originalCwd = process.cwd();
const cwd = mkdtempSync(path.join(tmpdir(), "streamdeck-plugins-test-"));
process.chdir(cwd);

afterAll(() => {
	process.chdir(originalCwd);
	rmSync(cwd, { recursive: true, force: true });
});
