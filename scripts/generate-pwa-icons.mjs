// Generate PWA icons from an inline SVG template (FINEX Trader brand).
// Usage: node scripts/generate-pwa-icons.mjs
// Outputs: public/icons/icon-192.png, icon-512.png, icon-maskable-512.png,
//          apple-touch-icon.png (180), favicon.png (32)
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "icons");
mkdirSync(outDir, { recursive: true });

// Brand: blue gradient tile + white candlestick/arrow motif + "F" bar.
const svg = (pad = 0) => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2563eb"/>
      <stop offset="1" stop-color="#1e3a8a"/>
    </linearGradient>
  </defs>
  <rect x="${pad}" y="${pad}" width="${512 - pad * 2}" height="${512 - pad * 2}" rx="${96 - pad / 3}" fill="url(#bg)"/>
  <!-- rising candles -->
  <g stroke="#ffffff" stroke-width="26" stroke-linecap="round">
    <line x1="150" y1="150" x2="150" y2="330"/>
    <line x1="256" y1="110" x2="256" y2="290"/>
    <line x1="362" y1="170" x2="362" y2="360"/>
  </g>
  <g fill="#ffffff">
    <rect x="122" y="200" width="56" height="90" rx="10"/>
    <rect x="228" y="140" width="56" height="120" rx="10"/>
    <rect x="334" y="230" width="56" height="100" rx="10"/>
  </g>
  <!-- upward arrow -->
  <path d="M256 96 L318 60 L310 132 Z" fill="#4ade80"/>
  <g fill="#4ade80">
    <rect x="242" y="60" width="28" height="70" rx="8"/>
  </g>
</svg>`;

const jobs = [
  { file: "icon-192.png", size: 192, pad: 0 },
  { file: "icon-512.png", size: 512, pad: 0 },
  { file: "icon-maskable-512.png", size: 512, pad: 64 }, // safe-zone padding for maskable
  { file: "apple-touch-icon.png", size: 180, pad: 0 },
  { file: "favicon.png", size: 32, pad: 0 },
];

for (const j of jobs) {
  await sharp(Buffer.from(svg(j.pad)))
    .resize(j.size, j.size)
    .png()
    .toFile(join(outDir, j.file));
  console.log(`OK ${j.file} (${j.size}x${j.size})`);
}
console.log("PWA icons generated in public/icons/");
