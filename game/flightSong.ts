/*
 * The song every jump plays: "Paree Hoon Main" by Suneeta Rao. It is not part of
 * the game, because it belongs to her and her label. It comes from the video on her
 * own YouTube channel, which allows other sites to show it. YouTube asks that the
 * video can be seen while it is heard, and is at least 200 pixels each way.
 */
export const SONG = {
  id: "EmoEPIPe1sY",
  title: "Paree Hoon Main",
  singer: "Suneeta Rao",
  /** Seconds into the video where she sings the title. */
  from: 48.8,
  /** How many seconds that line lasts. */
  line: 4.5,
} as const;

/** The start a player has chosen, or ours if theirs makes no sense. */
export function startFrom(saved: string | null) {
  const from = Number(saved);
  return saved && Number.isFinite(from) && from >= 0 && from <= 240 ? from : SONG.from;
}

/** Seconds until the line is over, for a video that has reached `at`. Never cut off mid-breath. */
export const lineLeft = (at: number, from: number) => Math.min(SONG.line, Math.max(0.35, from + SONG.line - at));
