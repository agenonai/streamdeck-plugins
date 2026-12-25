import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["packages/**/*.test.ts", "plugins/**/*.test.ts"],
		environment: "node",
		// Child processes, because the setup file changes the working directory.
		pool: "forks",
		setupFiles: [fileURLToPath(new URL("./vitest.setup.ts", import.meta.url))],
		passWithNoTests: true,
	},
});
