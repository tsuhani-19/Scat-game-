import { cleanName, readPlayer } from "./race.ts";
import { SKATERS, type SkaterId } from "./skaters.ts";

/*
 * The coin leaderboard: the most coins anyone collected in one run. It lives on
 * this device. Friends are added when they turn up in the same room, because
 * there is no server to ask about everyone else.
 */

export interface Row {
  /** The device, a dash, and the skater, so each skater on a device has a place of their own. */
  id: string;
  name: string;
  skater: SkaterId;
  coins: number;
}

/** Enough for everyone someone knows, without filling up the browser's storage. */
export const BOARD_LENGTH = 50;

export const rowId = (device: string, skater: SkaterId) => `${device}-${skater}`;
export const isFrom = (row: Row, device: string) => row.id.startsWith(`${device}-`);

/** Adds a run. A worse one than before only brings the name up to date. */
export function putRow(board: readonly Row[], row: Row): Row[] {
  const before = board.find((r) => r.id === row.id);
  if (!before && row.coins < 1) return [...board];
  const next = { ...row, coins: Math.max(row.coins, before?.coins ?? 0) };
  // On equal coins, whoever got there first stays ahead.
  const all = before ? board.map((r) => (r.id === row.id ? next : r)) : [...board, next];
  return all.sort((a, b) => b.coins - a.coins).slice(0, BOARD_LENGTH);
}

/** Reads a stored board, leaving out anything that makes no sense. */
export function readBoard(text: string | null): Row[] {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  let board: Row[] = [];
  for (const v of value) {
    const { player, coins } = readPlayer(v?.id, v?.coins);
    const skater = SKATERS.find((s) => s.id === v?.skater);
    if (player && skater) board = putRow(board, { id: player, name: cleanName(String(v.name ?? "")) || skater.name, skater: skater.id, coins });
  }
  return board;
}
