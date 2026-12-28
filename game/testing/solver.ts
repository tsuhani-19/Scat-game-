import assert from "node:assert/strict";
import {
  BREAKER_LEN,
  JUMP_TIME,
  PACE_MAX,
  PACE_MIN,
  POTHOLE_LEN,
  SIZE,
  SLOTS,
  TrafficPlanner,
  isVehicle,
  seededRandom,
  speedAt,
  type Item,
  type Rules,
} from "../planner.ts";

export const RUN = 9000;
const DS = 0.5;
/** Every hazard is padded by this many metres, to leave room for human error. */
const PAD = 1;

/** Stretch of road, in skater distance, during which an item can hit you. */
function span(item: Item): [number, number] {
  if (isVehicle(item.kind)) {
    return [item.s - PAD, item.s + SIZE[item.kind].len / item.k + PAD];
  }
  const half = (item.kind === "breaker" ? BREAKER_LEN : POTHOLE_LEN) / 2;
  return [item.s - half - 0.3, item.s + half + 0.3];
}

/**
 * Follows every possible sequence of moves and returns how far the best one
 * gets. While changing slot the skater counts as being in both. `pace` is how
 * hard they push: moves get quicker with it, but a jump then covers more road.
 */
export function furthestReachable(items: Item[], rules: Rules, pace = 1) {
  const steps = Math.ceil(RUN / DS);
  const solid = Array.from({ length: steps }, () => 0);
  const low = Array.from({ length: steps }, () => 0);
  for (const item of items) {
    if (["coin", "helmet", "magnet", "ramp", "turbo"].includes(item.kind)) continue;
    const [from, to] = span(item);
    const mask = item.slot < 0 ? (1 << SLOTS) - 1 : 1 << item.slot;
    const target = isVehicle(item.kind) ? solid : low;
    for (let i = Math.max(0, Math.floor(from / DS)); i <= to / DS && i < steps; i++) {
      target[i] |= mask;
    }
  }

  // One entry per (slot, slot being left, steps left in the move). Its value is
  // a 64-bit set, split into two words, of the possible steps left in the air:
  // bit 0 means on the ground.
  let lo = new Int32Array(STATES);
  let hi = new Int32Array(STATES);
  let nextLo = new Int32Array(STATES);
  let nextHi = new Int32Array(STATES);
  lo[encode(2, 2, 0)] = 1;

  for (let i = 0; i < steps; i++) {
    const speed = speedAt(i * DS, rules);
    const moveSteps = Math.ceil((rules.stepTime * speed) / DS);
    const airSteps = Math.floor((JUMP_TIME * 0.85 * speed * pace) / DS);
    assert.ok(moveSteps < MOVES && airSteps < 64);
    nextLo.fill(0);
    nextHi.fill(0);
    let alive = false;

    for (let slot = 0; slot < SLOTS; slot++) {
      for (let from = Math.max(0, slot - 1); from <= Math.min(SLOTS - 1, slot + 1); from++) {
        for (let move = 0; move <= moveSteps; move++) {
          const state = encode(slot, from, move);
          let l = lo[state];
          const h = hi[state];
          if ((l | h) === 0) continue;
          const mask = (1 << slot) | (move > 0 ? 1 << from : 0);
          if (solid[i] & mask) continue;
          if (low[i] & mask) l &= ~1;
          if ((l | h) === 0) continue;
          alive = true;

          // Time passes in the air; anyone on the ground may stay or jump.
          let outLo = (l >>> 1) | (h << 31) | (l & 1);
          let outHi = h >>> 1;
          if (l & 1) {
            if (airSteps < 32) outLo |= 1 << airSteps;
            else outHi |= 1 << (airSteps - 32);
          }
          const push = (to: number) => {
            nextLo[to] |= outLo;
            nextHi[to] |= outHi;
          };
          const m = Math.max(0, move - 1);
          push(encode(slot, m ? from : slot, m));
          if (m === 0) {
            if (slot > 0) push(encode(slot - 1, slot, moveSteps));
            if (slot < SLOTS - 1) push(encode(slot + 1, slot, moveSteps));
          }
        }
      }
    }
    if (!alive) return i * DS;
    [lo, nextLo] = [nextLo, lo];
    [hi, nextHi] = [nextHi, hi];
  }
  return RUN;
}

const MOVES = 16;
const STATES = 8 * 8 * MOVES;
const encode = (slot: number, from: number, move: number) =>
  slot | (from << 3) | (move << 6);

/** Fails if any of 25 long random runs on this road has a dead end. */
export function assertSurvivable(rules: Rules) {
  for (let seed = 1; seed <= 25; seed++) {
    const items = new TrafficPlanner(rules, seededRandom(seed)).planUntil(RUN);
    for (const pace of [PACE_MIN, 1, PACE_MAX]) {
      assert.equal(furthestReachable(items, rules, pace), RUN, `seed ${seed} has a dead end at pace ${pace}`);
    }
  }
}
