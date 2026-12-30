/*
 * The cow, drawn for this game as a sticker. Another character can be added to CAST.
 *
 *     node tools/cow/make.mjs     (needs Playwright with Chromium)
 *
 * She is nobody from any film or show. Keep it that way: characters belong to somebody.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const INK = "#15122b";
const shades = (x, y, w, h) => `
  <path d="M${x - w} ${y - h * 0.4}H${x + w}L${x + w * 0.88} ${y + h * 0.45}Q${x + w * 0.5} ${y + h} ${x + w * 0.16} ${y + h * 0.3}L${x} ${y}L${x - w * 0.16} ${y + h * 0.3}Q${x - w * 0.5} ${y + h} ${x - w * 0.88} ${y + h * 0.45}z" fill="${INK}"/>
  <path d="M${x - w * 0.74} ${y + h * 0.3}l${w * 0.24} ${-h * 0.48}M${x + w * 0.3} ${y + h * 0.3}l${w * 0.24} ${-h * 0.48}" stroke="#7fd8ff" stroke-width="5"/>`;
const flowers = (points) => points.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="10" fill="${i % 2 ? "#ffc21a" : "#ff7a1a"}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="3" fill="${i % 2 ? "#ff7a1a" : "#ffc21a"}" stroke="none"/>`).join("");

const CAST = {
  // The real owner of every road.
  cow: `
    <path d="M70 66Q34 60 36 22Q62 40 92 44M170 66Q206 60 204 22Q178 40 148 44" fill="#f4dfb4"/>
    <path d="M64 88Q18 70 12 100Q30 124 70 112M176 88Q222 70 228 100Q210 124 170 112" fill="#fff"/>
    <path d="M56 96Q34 90 28 100Q40 110 60 107M184 96Q206 90 212 100Q200 110 180 107" fill="#ff9fb2" stroke="none"/>
    <path d="M44 236Q46 196 84 186H156Q194 196 196 236z" fill="#fff"/>
    <path d="M66 74Q72 38 120 38T174 74L170 150Q166 190 120 190T70 150z" fill="#fff"/>
    <path d="M124 41Q172 42 171 78L169 118Q138 116 130 84z" fill="#8a4b2a" stroke="none"/>
    <path d="M100 40Q108 12 124 32Q138 12 142 42Q122 58 100 40z" fill="#8a4b2a"/>
    ${shades(120, 90, 58, 30)}
    <path d="M64 150Q66 126 120 126T176 150Q176 196 120 196T64 150z" fill="#ffb3c1"/>
    <ellipse cx="94" cy="148" rx="7" ry="9" fill="${INK}" stroke="none"/><ellipse cx="146" cy="148" rx="7" ry="9" fill="${INK}" stroke="none"/>
    <path d="M92 172q28 14 58-4" fill="none"/>
    <path d="M148 170q26 4 44-14M190 156q8-10 16-6q2 10-14 10" fill="none" stroke="#2f9e44" stroke-width="7"/>
    ${flowers([[52, 206], [68, 218], [87, 226], [108, 230], [130, 230], [151, 226], [171, 218], [187, 206]])}`,
};

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(here, "../../public/stickers");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, art] of Object.entries(CAST)) {
  // The white edge is the drawing itself, swollen.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 268 268" width="420" height="420">
    <defs><filter id="cut" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="6" result="fat"/><feGaussianBlur in="fat" stdDeviation="1.6"/><feComponentTransfer><feFuncA type="linear" slope="6" intercept="-2"/></feComponentTransfer><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0" result="white"/><feMerge><feMergeNode in="white"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <g filter="url(#cut)" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${art}</g></svg>`;
  const data = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: 420, height: 420 });
    canvas.getContext("2d").drawImage(image, 0, 0, 420, 420);
    return canvas.toDataURL("image/webp", 0.9);
  }, svg);
  writeFileSync(join(out, `${name}.webp`), Buffer.from(data.split(",")[1], "base64"));
}
await browser.close();
