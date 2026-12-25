/**
 * Wraps an audio device name into compact lines that fit cleanly on a 72x72
 * Stream Deck key without overflowing horizontally.
 */
export function formatDeviceTitle(name: string, maxCharsPerLine = 11, maxLines = 3): string {
	const normalized = name.trim().replace(/\s+/g, " ");
	if (normalized === "") {
		return "";
	}

	const tokens = normalized.split(" ").flatMap((word) => {
		if (word.length <= maxCharsPerLine) {
			return [word];
		}
		const chunks: string[] = [];
		for (let i = 0; i < word.length; i += maxCharsPerLine) {
			chunks.push(word.slice(i, i + maxCharsPerLine));
		}
		return chunks;
	});

	const lines: string[] = [];
	for (const token of tokens) {
		const lastIndex = lines.length - 1;
		if (lastIndex >= 0 && lines[lastIndex]!.length + 1 + token.length <= maxCharsPerLine) {
			lines[lastIndex] = `${lines[lastIndex]} ${token}`;
			continue;
		}
		if (lines.length < maxLines) {
			lines.push(token);
			continue;
		}
		// Once maxLines is reached, keep the final characters compact with an ellipsis.
		const last = lines[maxLines - 1]!;
		lines[maxLines - 1] =
			last.length >= maxCharsPerLine
				? `${last.slice(0, Math.max(1, maxCharsPerLine - 1))}...`
				: `${last.slice(0, Math.max(1, maxCharsPerLine - 3))}...`;
		break;
	}

	return lines.join("\n");
}
