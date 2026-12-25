import { describe, expect, it } from "vitest";
import { formatDeviceTitle } from "./title.js";

describe("formatDeviceTitle", () => {
	it("keeps short names on one line", () => {
		expect(formatDeviceTitle("PA279CRV")).toBe("PA279CRV");
		expect(formatDeviceTitle("Shure MV7i")).toBe("Shure MV7i");
	});

	it("wraps multi-word device names cleanly", () => {
		expect(formatDeviceTitle("MacBook Pro Speakers")).toBe("MacBook Pro\nSpeakers");
		expect(formatDeviceTitle("MOTIV Mix Virtual")).toBe("MOTIV Mix\nVirtual");
		expect(formatDeviceTitle("Microsoft Teams Audio")).toBe("Microsoft\nTeams Audio");
	});

	it("splits overly long single tokens and caps lines", () => {
		expect(formatDeviceTitle("VeryLongSingleDeviceNameHere")).toBe("VeryLongSin\ngleDeviceNa\nmeHere");
		expect(formatDeviceTitle("One Two Three Four Five Six Seven Eight")).toBe("One Two\nThree Four\nFive Six...");
	});
});
