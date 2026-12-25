import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const plugin = "plugins/audio-output";
const out = join(plugin, "ai.agenon.audio-output.sdPlugin/imgs/actions/mic");
const framesDir = join(out, "frames");

const SIZE = 144;
const SUPERSAMPLE = 3;
const CAMERA_DISTANCE = 3;
// Odd, so no frame lands on 90 degrees, where the card is edge-on and the key goes blank.
const FLIP_FRAMES = 7;
const IDLE_FRAMES = 24;
const IDLE_SWAY = (14 * Math.PI) / 180;

// Region of the 1024px artwork that fills the key, and where its status LED sits.
const CROP = { x: 512, y: 497, half: 372 };
const LED = { x: 512, y: 537, radius: 95 };

async function loadArt(name) {
	const { data, info } = await sharp(join(plugin, "art", name))
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	return { data, width: info.width, height: info.height };
}

/** Bilinear sample, clamped to the artwork so a swaying card never shows an edge. */
function sample(art, px, py, channel) {
	const x = Math.min(Math.max(px, 0), art.width - 1.001);
	const y = Math.min(Math.max(py, 0), art.height - 1.001);
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const fx = x - x0;
	const fy = y - y0;
	const at = (ix, iy) => art.data[(iy * art.width + ix) * 3 + channel];
	return (
		(at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
		(at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
	);
}

/**
 * Renders the artwork as a card rotated around its vertical axis.
 * `bleed` lets artwork outside the crop fill the key instead of the card ending at its edge.
 */
async function renderCard(art, { angle = 0, glow = 0, bleed = false } = {}) {
	const n = SIZE * SUPERSAMPLE;
	const pixels = Buffer.alloc(n * n * 3);
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const light = bleed ? 1 : 0.35 + 0.65 * Math.abs(cos);
	for (let j = 0; j < n; j++) {
		const y = ((j + 0.5) / n) * 2 - 1;
		for (let i = 0; i < n; i++) {
			const x = ((i + 0.5) / n) * 2 - 1;
			const u = (x * CAMERA_DISTANCE) / (CAMERA_DISTANCE * cos - x * sin);
			const v = (y * (CAMERA_DISTANCE + u * sin)) / CAMERA_DISTANCE;
			if (!bleed && (Math.abs(u) > 1 || Math.abs(v) > 1)) {
				continue;
			}
			const px = CROP.x + u * CROP.half;
			const py = CROP.y + v * CROP.half;
			const distance = Math.hypot(px - LED.x, py - LED.y) / LED.radius;
			const halo = glow * Math.exp(-distance * distance);
			for (let c = 0; c < 3; c++) {
				const tint = [90, 255, 170][c];
				const base = sample(art, px, py, c) * light;
				pixels[(j * n + i) * 3 + c] = Math.round(base + (tint - base) * halo);
			}
		}
	}
	return sharp(pixels, { raw: { width: n, height: n, channels: 3 } })
		.resize(SIZE, SIZE, { kernel: "lanczos3" })
		.sharpen({ sigma: 0.6 })
		.png({ compressionLevel: 9 })
		.toBuffer();
}

const ease = (t) => t * t * (3 - 2 * t);
const frameName = (prefix, index) => `${prefix}-${String(index).padStart(2, "0")}.png`;

const live = await loadArt("mic-live.webp");
const muted = await loadArt("mic-muted.webp");

await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });

for (let i = 0; i < IDLE_FRAMES; i++) {
	const phase = (i / IDLE_FRAMES) * 2 * Math.PI;
	const frame = await renderCard(live, {
		angle: IDLE_SWAY * Math.sin(phase),
		glow: 0.35 * (1 - Math.cos(phase * 2)),
		bleed: true,
	});
	await writeFile(join(framesDir, frameName("live", i)), frame);
}

for (let i = 0; i < FLIP_FRAMES; i++) {
	const angle = Math.PI * ease((i + 1) / FLIP_FRAMES);
	const showsBack = angle > Math.PI / 2;
	const frame = await renderCard(showsBack ? muted : live, { angle: showsBack ? angle - Math.PI : angle });
	await writeFile(join(framesDir, frameName("to-muted", i)), frame);
}

for (const [name, art] of [
	["key-live", live],
	["key-muted", muted],
]) {
	const key = await renderCard(art);
	await writeFile(join(out, `${name}@2x.png`), key);
	await sharp(key).resize(72, 72).png().toFile(join(out, `${name}.png`));
}

/** Monochrome microphone for the Stream Deck action list. */
const listIcon = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">
  <g fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="#ffffff" stroke="none"/>
    <path d="M5 11.5a7 7 0 0 0 14 0"/>
    <path d="M12 18.5v3"/>
    <path d="M8.5 21.5h7"/>
  </g>
</svg>`;

await sharp(Buffer.from(listIcon(20))).png().toFile(join(out, "icon.png"));
await sharp(Buffer.from(listIcon(40))).png().toFile(join(out, "icon@2x.png"));
