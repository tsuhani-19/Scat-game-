import type { MapId } from "./maps.ts";
import type { SkaterId } from "./skaters.ts";

/*
 * The rules of a race between friends, and the checks on what other players'
 * browsers send. No network and no three.js here, so it can all be tested.
 */

/** First to skate this many metres wins. */
export const RACE_LENGTH = 1500;
export const MAX_PLAYERS = 6;
/** Seconds between the host pressing start and the off. */
export const COUNTDOWN = 4;
/** Once someone has finished, seconds the others have left. */
export const LAST_CALL = 45;

const MAPS: readonly MapId[] = ["sheher", "pahadi", "barf", "registan", "samundar", "raat"];
const SKATERS: readonly SkaterId[] = ["asha", "kabir", "riya", "arjun"];

/** No letters or digits that look alike. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

/** Rooms are found by their code alone, so it has to be hard to guess. */
export function makeCode() {
  // 32 letters, so every byte gives an even choice.
  return Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (n) => LETTERS[n % LETTERS.length]).join("");
}

/** The room in a link's `#room=...`, or null. */
export function codeFrom(hash: string) {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("room")?.toUpperCase() ?? "";
  return code.length === CODE_LENGTH && [...code].every((c) => LETTERS.includes(c)) ? code : null;
}

/** What each player tells the others about themselves. */
export interface Rider {
  name: string;
  skater: SkaterId;
  /** Made the room. */
  host: boolean;
  /** When they came in, by their own clock. */
  since: number;
  road: MapId;
  phase: "loading" | "ready" | "racing";
  /** The last race they took part in. */
  race: string;
  /** Milliseconds they took, or 0 if they have not finished it. */
  time: number;
  metres: number;
  /** Their row on the coin leaderboard, or "" if they did not say. */
  player: string;
  /** Their most coins in one run. */
  coins: number;
}

export interface Start {
  id: string;
  seed: number;
  road: MapId;
  /** Everyone who was in the room, in order. */
  who: string[];
}

export const NAME_LENGTH = 14;
export const cleanName = (name: string) => name.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, NAME_LENGTH).trim();

const number = (v: unknown, low: number, high: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : null);
const one = <T extends string>(v: unknown, of: readonly T[]) => of.find((x) => x === v) ?? null;

/** Reads a leaderboard row's owner and coins. Without a proper owner there is no row. */
export function readPlayer(player: unknown, coins: unknown) {
  const [device, skater, ...rest] = typeof player === "string" ? player.split("-") : [];
  const most = number(coins, 0, 99_999);
  const ok = device && /^[a-z0-9]{8}$/.test(device) && one(skater, SKATERS) && !rest.length && most !== null;
  return ok ? { player: `${device}-${skater}`, coins: Math.floor(most) } : { player: "", coins: 0 };
}

/** Reads a rider another browser sent, or null if it makes no sense. */
export function readRider(value: unknown): Rider | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const skater = one(v.skater, SKATERS);
  const road = one(v.road, MAPS);
  const phase = one(v.phase, ["loading", "ready", "racing"] as const);
  const since = number(v.since, 0, Number.MAX_SAFE_INTEGER);
  const time = number(v.time, 0, 3_600_000);
  const metres = number(v.metres, 0, 1e6);
  if (!skater || !road || !phase || since === null || time === null || metres === null) return null;
  if (typeof v.name !== "string" || typeof v.race !== "string") return null;
  return { name: cleanName(v.name) || "Skater", skater, host: v.host === true, since, road, phase, race: v.race.slice(0, 40), time, metres, ...readPlayer(v.player, v.coins) };
}

export function readStart(value: unknown): Start | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const road = one(v.road, MAPS);
  const seed = number(v.seed, 0, 0xffffffff);
  if (!road || seed === null || typeof v.id !== "string" || !v.id || !Array.isArray(v.who)) return null;
  const who = v.who.filter((id): id is string => typeof id === "string").slice(0, MAX_PLAYERS);
  return { id: v.id.slice(0, 40), seed: Math.floor(seed), road, who };
}

/** Everything needed to draw a rider, in the order it is sent. */
export const MOVE = [
  "s", "x", "y", "speed", "lateral", "carve", "slide", "push", "brake", "air", "flight", "trick", "turn", "soar", "turbo", "fall", "side", "helmet",
] as const;
export type Move = Record<(typeof MOVE)[number], number>;
const LIMITS: Partial<Move> = { s: 1e6, y: 12, x: 6, speed: 90, trick: 40, fall: 30 };

export const packMove = (move: Move) => MOVE.map((key) => Math.round(move[key] * 1000) / 1000);

export function readMove(value: unknown): Move | null {
  if (!Array.isArray(value) || value.length !== MOVE.length) return null;
  const move = {} as Move;
  for (const [i, key] of MOVE.entries()) {
    const limit = LIMITS[key] ?? 2;
    const n = number(value[i], -limit, limit);
    if (n === null) return null;
    move[key] = n;
  }
  return move;
}

/** Whether a rider can race on this road now. One who has yet to follow the host to it is ready for the wrong one. */
export const canRace = (rider: Rider, road: MapId) => rider.phase === "ready" && rider.road === road;

/** Who runs the room: whoever made it, or the one who has been there longest if they have left. */
export function leaderOf(riders: ReadonlyMap<string, Rider>) {
  return [...riders].sort(([a, p], [b, q]) => Number(q.host) - Number(p.host) || p.since - q.since || (a < b ? -1 : 1))[0]?.[0] ?? null;
}

export interface Place {
  id: string;
  rider: Rider;
  /** 1 for the winner. */
  place: number;
  state: "finished" | "racing" | "out";
}

/** The order in a race: finishers by time, then everyone else by how far they got. */
export function standings(riders: ReadonlyMap<string, Rider>, race: string, metres: (id: string) => number = () => 0): Place[] {
  // Not Infinity: taking that from itself is not a number.
  const order = (time: number) => time || Number.MAX_SAFE_INTEGER;
  const far = (id: string, r: Rider) => Math.max(r.metres, r.phase === "racing" ? metres(id) : 0);
  return [...riders]
    .filter(([, r]) => race !== "" && r.race === race)
    .sort(([a, p], [b, q]) => order(p.time) - order(q.time) || far(b, q) - far(a, p) || (a < b ? -1 : 1))
    .map(([id, rider], i) => ({
      id, rider: { ...rider, metres: far(id, rider) }, place: i + 1,
      state: rider.time > 0 ? "finished" : rider.phase === "racing" ? "racing" : "out",
    }));
}

export function ordinal(n: number) {
  const end = n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
}

export const clockTime = (ms: number) => `${Math.floor(ms / 60000)}:${(Math.floor((ms % 60000) / 10) / 100).toFixed(2).padStart(5, "0")}`;
