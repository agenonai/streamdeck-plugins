import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp from "sharp";

const root = "plugins/audio-output/ai.agenon.audio-output.sdPlugin/imgs";

/**
 * Speaker with sound waves inside a 24x24 viewBox, rendered in white.
 * Designed to scale cleanly both for list icons and key tiles.
 */
function speakerSvgPaths(opacity = 1) {
	return `<g opacity="${opacity}" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <polygon points="4,9 8.5,9 13.5,4.5 13.5,19.5 8.5,15 4,15" fill="#ffffff" stroke="none"/>
    <path d="M16.5 8.5a5 5 0 0 1 0 7"/>
    <path d="M19.3 5.8a8.8 8.8 0 0 1 0 12.4"/>
  </g>`;
}

/**
 * Speaker with a small cycle arc in a 24x24 viewBox for the Cycle action list icon.
 */
function cycleSpeakerSvgPaths() {
	return `<g fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <polygon points="3.5,9 7.5,9 12,4.8 12,19.2 7.5,15 3.5,15" fill="#ffffff" stroke="none"/>
    <path d="M15.5 7.5a5.5 5.5 0 0 1 4.2 3.2"/>
    <polyline points="17.8,11.2 20.1,11.2 20.1,8.9"/>
    <path d="M19.7 15.2a5.5 5.5 0 0 1-4.8 2.8"/>
    <polyline points="16.6,15.8 14.4,17.8 16.4,19.8"/>
  </g>`;
}

/** Centered speaker tile for the marketplace icon. */
function marketplaceTile(size, background) {
	const radius = Math.round(size * 0.18);
	const iconBox = size * 0.56;
	const offset = (size - iconBox) / 2;
	const scale = iconBox / 24;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="${background}"/>
  <g transform="translate(${offset}, ${offset}) scale(${scale})">
    ${speakerSvgPaths(1)}
  </g>
</svg>`;
}

/** Key tile with a compact speaker icon in the top third so bottom titles stay readable. */
function keyTile(size, background, opacity = 1, cycle = false) {
	const radius = Math.round(size * 0.18);
	const iconBox = size * 0.28;
	const offsetX = (size - iconBox) / 2;
	const offsetY = size * 0.1;
	const scale = iconBox / 24;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="${background}"/>
  <g transform="translate(${offsetX}, ${offsetY}) scale(${scale})">
    ${cycle ? cycleSpeakerSvgPaths() : speakerSvgPaths(opacity)}
  </g>
</svg>`;
}

/** Transparent monochrome glyph for category and action list icons. */
function listIcon(size, cycle = false) {
	const iconBox = size * 0.85;
	const offset = (size - iconBox) / 2;
	const scale = iconBox / 24;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <g transform="translate(${offset}, ${offset}) scale(${scale})">
    ${cycle ? cycleSpeakerSvgPaths() : speakerSvgPaths(1)}
  </g>
</svg>`;
}

const targets = [
	["plugin/marketplace", 288, (s) => marketplaceTile(s, "#0d9488")],
	["plugin/category-icon", 28, (s) => listIcon(s, false)],
	["actions/cycle/icon", 20, (s) => listIcon(s, true)],
	["actions/cycle/key", 72, (s) => keyTile(s, "#0f766e", 1, true)],
	["actions/pin/icon", 20, (s) => listIcon(s, false)],
	["actions/pin/key-inactive", 72, (s) => keyTile(s, "#3b4351", 0.65, false)],
	["actions/pin/key-active", 72, (s) => keyTile(s, "#0d9488", 1, false)],
];

for (const [name, size, render] of targets) {
	const out = join(root, name);
	await mkdir(dirname(out), { recursive: true });
	for (const [suffix, scale] of [["", 1], ["@2x", 2]]) {
		const px = size * scale;
		const png = await sharp(Buffer.from(render(px))).resize(px, px).png().toBuffer();
		await writeFile(`${out}${suffix}.png`, png);
		console.log(`wrote ${out}${suffix}.png (${px}x${px})`);
	}
}
