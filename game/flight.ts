/*
 * The song a player picks for their flights. It comes from their own device
 * and is only ever played there: it is never uploaded, and the game ships with
 * no songs, because songs belong to somebody.
 */

/** Seconds kept from the chosen moment on. Longer than any flight. */
export const CLIP = 12;
/** A flight is short, so the song goes on at least this long, to finish its line. */
export const HEARD = 3.2;
/** Largest file worth reading, in bytes, and the longest song in seconds. Unpacked, a song takes about 20 MB a minute. */
export const MOST = 60 * 1024 * 1024;
export const LONGEST = 12 * 60;

export interface Clip {
  /** Left and right, or just one. */
  sides: Float32Array<ArrayBuffer>[];
  rate: number;
  /** What to multiply it by, so a quiet song and a loud one come out alike. */
  gain: number;
}

/** The latest moment a song can start from and still have something to play. */
export const latest = (seconds: number) => Math.max(0, Math.floor(seconds) - 2);

/** Cuts out the part that plays, starting `from` seconds in. */
export function cut(sides: readonly Float32Array[], rate: number, from: number): Clip {
  const start = Math.round(Math.min(Math.max(0, from), latest(sides[0].length / rate)) * rate);
  const part = sides.slice(0, 2).map((side) => side.slice(start, start + CLIP * rate));
  let sum = 0;
  let peak = 0;
  for (const side of part) {
    for (const v of side) {
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
  }
  const loud = Math.sqrt(sum / Math.max(1, part.length * part[0].length));
  // Even, but never so loud that it breaks up.
  const gain = loud > 0.0005 ? Math.min(0.24 / loud, 1.2 / peak, 4) : 1;
  return { sides: part, rate, gain };
}

/** 65.5 becomes 1:05.5. */
export function clock(seconds: number) {
  const tenths = Math.round(seconds * 10);
  const rest = tenths % 600;
  return `${Math.floor(tenths / 600)}:${String(Math.floor(rest / 10)).padStart(2, "0")}.${rest % 10}`;
}
