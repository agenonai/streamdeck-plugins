// Compiles native/mic-mute.swift into a universal (arm64 + x86_64) binary.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") {
	console.log(`build:native skipped: mic-mute needs macOS and swiftc (platform is ${process.platform}).`);
	process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "native/mic-mute.swift");
const binDir = path.join(root, "ai.agenon.audio-output.sdPlugin/bin");
const output = path.join(binDir, "mic-mute");

mkdirSync(binDir, { recursive: true });
const workDir = mkdtempSync(path.join(binDir, ".native-"));
try {
	const slices = ["arm64", "x86_64"].map((arch) => {
		const slice = path.join(workDir, arch);
		execFileSync("xcrun", ["swiftc", "-O", "-target", `${arch}-apple-macos12`, source, "-o", slice], {
			stdio: "inherit",
		});
		return slice;
	});
	const universal = path.join(workDir, "universal");
	execFileSync("xcrun", ["lipo", "-create", ...slices, "-output", universal], { stdio: "inherit" });
	renameSync(universal, output);
} finally {
	rmSync(workDir, { recursive: true, force: true });
}
console.log(`built ${path.relative(root, output)}`);
