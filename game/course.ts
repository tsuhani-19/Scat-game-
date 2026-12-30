import type { Corner } from "./planner.ts";

/*
 * The shape of the road. The game itself runs on a straight one, so collisions
 * and lanes stay simple; this says how the picture of it bends. No three.js
 * here, so it can be tested on its own.
 */

/** How a road winds between its corners. */
export interface Winding {
  /** Tightest gentle bend, as 1 / radius, and roughly how far apart they are. */
  bend: number;
  every: number;
  /** Height of the hills, and roughly how far apart they are, in metres. */
  hill: number;
  hillEvery: number;
  /** Metres it rises for every metre along, on top of the hills. A mountain road never stops climbing. */
  climb?: number;
  /** How high up it starts, in metres. */
  from?: number;
}

/** Metres over which a corner tightens and opens out again. */
const EASE = 16;
const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => clamp01(v) ** 2 * (3 - 2 * clamp01(v));

/** 1 inside a corner, easing to 0 at both ends. */
const inside = (s: number, { s: start, length }: Corner, ease: number) =>
  smooth((s - start) / ease + 0.5) * smooth((start + length - s) / ease + 0.5);

/** How sharply the road turns at `s`, as 1 / radius. Positive turns right. */
export function curvatureAt(s: number, corners: readonly Corner[], { bend, every }: Winding) {
  let sharp = 0;
  let quiet = 1;
  for (const corner of corners) {
    if (s < corner.s - 60 || s > corner.s + corner.length + 60) continue;
    sharp += (corner.side / corner.radius) * inside(s, corner, EASE);
    // The gentle bends straighten out on the way into a corner.
    quiet *= 1 - inside(s, corner, 70);
  }
  // The start is straight, to ease people in.
  const wave = 0.68 * Math.sin((s * TAU) / every) + 0.45 * Math.sin((s * TAU) / (every * 1.73) + 1.3);
  return sharp + bend * wave * quiet * smooth((s - 30) / 90);
}

/** Height of the road at `s`, and how steeply it climbs there. */
export function hillAt(s: number, { hill, hillEvery, climb = 0 }: Winding) {
  if (!hill) return { height: 0, slope: 0 };
  const a = TAU / hillEvery;
  const b = a * 0.61;
  const ease = smooth(s / 90);
  return {
    height: climb * Math.max(0, s) + hill * ease * (Math.sin(s * a) * 0.6 + Math.sin(s * b + 2) * 0.4),
    slope: (s > 0 ? climb : 0) + hill * ease * (Math.cos(s * a) * a * 0.6 + Math.cos(s * b + 2) * b * 0.4),
  };
}
