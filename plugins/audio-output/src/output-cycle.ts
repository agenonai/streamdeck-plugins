/**
 * Computes the next connected output device to switch to, or null when there
 * is nothing to switch to (no connected device in the cycle, or only the
 * already-active device is connected).
 */
export function nextOutput(
	cycle: string[],
	available: string[],
	current: string | null,
	direction: 1 | -1 = 1,
): string | null {
	const availableSet = new Set(available);
	const connected: string[] = [];
	const seen = new Set<string>();
	for (const name of cycle) {
		if (availableSet.has(name) && !seen.has(name)) {
			seen.add(name);
			connected.push(name);
		}
	}

	if (connected.length === 0) {
		return null;
	}

	const index = current === null ? -1 : connected.indexOf(current);
	if (index === -1) {
		return direction === 1 ? (connected[0] ?? null) : (connected[connected.length - 1] ?? null);
	}
	const next = connected[(index + direction + connected.length) % connected.length];
	return next === current ? null : (next ?? null);
}
