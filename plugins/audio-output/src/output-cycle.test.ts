import { describe, expect, it } from "vitest";
import { nextOutput } from "./output-cycle.js";

describe("nextOutput", () => {
	it("returns null when the cycle list is empty", () => {
		expect(nextOutput([], ["Shure MV7i", "MacBook Pro Speakers"], "Shure MV7i")).toBeNull();
	});

	it("cycles through connected devices and wraps around", () => {
		const available = ["Shure MV7i", "MacBook Pro Speakers", "PA279CRV"];
		const cycle = ["Shure MV7i", "MacBook Pro Speakers", "PA279CRV"];

		expect(nextOutput(cycle, available, "Shure MV7i")).toBe("MacBook Pro Speakers");
		expect(nextOutput(cycle, available, "MacBook Pro Speakers")).toBe("PA279CRV");
		expect(nextOutput(cycle, available, "PA279CRV")).toBe("Shure MV7i");
	});

	it("cycles backward when direction is -1", () => {
		const available = ["Shure MV7i", "MacBook Pro Speakers", "PA279CRV"];
		const cycle = ["Shure MV7i", "MacBook Pro Speakers", "PA279CRV"];

		expect(nextOutput(cycle, available, "Shure MV7i", -1)).toBe("PA279CRV");
		expect(nextOutput(cycle, available, "PA279CRV", -1)).toBe("MacBook Pro Speakers");
		expect(nextOutput(cycle, available, "MacBook Pro Speakers", -1)).toBe("Shure MV7i");
	});

	it("skips disconnected devices in both directions", () => {
		const cycle = ["Shure MV7i", "PA279CRV", "MacBook Pro Speakers"];
		const available = ["Shure MV7i", "MacBook Pro Speakers"];

		expect(nextOutput(cycle, available, "Shure MV7i", 1)).toBe("MacBook Pro Speakers");
		expect(nextOutput(cycle, available, "MacBook Pro Speakers", 1)).toBe("Shure MV7i");
		expect(nextOutput(cycle, available, "Shure MV7i", -1)).toBe("MacBook Pro Speakers");
		expect(nextOutput(cycle, available, "MacBook Pro Speakers", -1)).toBe("Shure MV7i");
	});

	it("selects first or last connected device when active device is outside the cycle", () => {
		const cycle = ["PA279CRV", "MacBook Pro Speakers", "MOTIV Mix Virtual"];
		const available = ["Shure MV7i", "MacBook Pro Speakers", "MOTIV Mix Virtual"];

		expect(nextOutput(cycle, available, "Shure MV7i", 1)).toBe("MacBook Pro Speakers");
		expect(nextOutput(cycle, available, "Shure MV7i", -1)).toBe("MOTIV Mix Virtual");
	});

	it("returns null when only the already-active device is connected", () => {
		expect(nextOutput(["Shure MV7i", "PA279CRV"], ["Shure MV7i"], "Shure MV7i")).toBeNull();
		expect(nextOutput(["Shure MV7i", "PA279CRV"], ["Shure MV7i"], "Shure MV7i", -1)).toBeNull();
	});

	it("returns null when none of the cycle devices are connected", () => {
		expect(nextOutput(["PA279CRV"], ["MacBook Pro Speakers"], "MacBook Pro Speakers")).toBeNull();
	});
});
