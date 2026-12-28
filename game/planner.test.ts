import assert from "node:assert/strict";
import { test } from "node:test";
import { MAPS } from "./maps.ts";
import {
  CITY_RULES,
  RAMP_HEIGHT,
  RAMP_TIME,
  SIZE,
  SLOTS,
  TrafficPlanner,
  arc,
  isVehicle,
  seededRandom,
  speedAt,
  type Item,
} from "./planner.ts";
import { RUN, furthestReachable } from "./testing/solver.ts";

test("the solver notices a dead end", () => {
  const wall: Item[] = Array.from({ length: SLOTS }, (_, slot) => ({
    id: slot, kind: "scooter", slot, s: 300, k: 1.5, y: 0,
  }));
  assert.ok(furthestReachable(wall, CITY_RULES) < 305);
});

test("the solver knows when a jump is needed", () => {
  const at = (s: number): Item => ({ id: s, kind: "breaker", slot: -1, s, k: 1, y: 0 });
  assert.equal(furthestReachable([at(300)], CITY_RULES), RUN);
  // Breakers packed too tightly to land between.
  const carpet = Array.from({ length: 30 }, (_, i) => at(300 + i));
  assert.ok(furthestReachable(carpet, CITY_RULES) < 320);
});

for (const map of MAPS) test(`${map.name}: standing still does not survive`, () => {
  for (let seed = 1; seed <= 25; seed++) {
    const items = new TrafficPlanner(map.rules, seededRandom(seed)).planUntil(RUN);
    for (let slot = 0; slot < SLOTS; slot++) {
      assert.ok(
        items.some((i) => isVehicle(i.kind) && i.slot === slot && i.s < 600),
        `seed ${seed}: slot ${slot} is a free ride`,
      );
    }
  }
});

for (const map of MAPS) test(`${map.name}: vehicles in the same slot never overlap`, () => {
  for (let seed = 1; seed <= 25; seed++) {
    const items = new TrafficPlanner(map.rules, seededRandom(seed)).planUntil(RUN);
    for (let slot = 0; slot < SLOTS; slot++) {
      const line = items.filter((i) => isVehicle(i.kind) && i.slot === slot);
      for (let i = 1; i < line.length; i++) {
        const ahead = line[i - 1];
        const gap = (line[i].s - ahead.s) * ahead.k;
        if (isVehicle(ahead.kind)) assert.ok(gap > SIZE[ahead.kind].len, `seed ${seed}`);
      }
    }
  }
});

for (const map of MAPS) test(`${map.name}: a ramp clears all traffic below it`, () => {
  let ramps = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const items = new TrafficPlanner(map.rules, seededRandom(seed)).planUntil(RUN);
    for (const ramp of items.filter((i) => i.kind === "ramp")) {
      ramps++;
      for (const v of items) {
        if (!isVehicle(v.kind) || Math.abs(v.s - ramp.s) > 200) continue;
        // Walk the whole flight, in every slot, since skaters can steer in the air.
        let s = ramp.s;
        for (let t = 0; t < RAMP_TIME; t += 0.01) {
          s += speedAt(s, map.rules) * 0.01;
          if (s < v.s - 0.3 || s > v.s + SIZE[v.kind].len / v.k + 0.3) continue;
          // Beside the ramp a vehicle may still be passing just after take-off.
          if (t < 0.06 && v.slot !== ramp.slot) continue;
          const y = arc(t, RAMP_TIME, RAMP_HEIGHT);
          assert.ok(y > SIZE[v.kind].h, `seed ${seed}: ${v.kind} is hit at ${t.toFixed(2)}s, height ${y.toFixed(1)}`);
        }
      }
    }
  }
  assert.ok(ramps > 50, "ramps should be common enough to matter");
});

for (const map of MAPS) test(`${map.name}: corners are clear of traffic and far apart`, () => {
  for (let seed = 1; seed <= 25; seed++) {
    const planner = new TrafficPlanner(map.rules, seededRandom(seed));
    const items = planner.planUntil(RUN);
    assert.ok(planner.corners.length > 10, `seed ${seed}: too few corners`);
    planner.corners.slice(0, -1).forEach((corner, i) => {
      const end = corner.s + corner.length;
      const speed = speedAt(corner.s, map.rules);
      for (const item of items) {
        if (["coin", "helmet", "magnet", "turbo"].includes(item.kind)) continue;
        const gone = item.s + (isVehicle(item.kind) ? SIZE[item.kind].len / item.k : 1);
        assert.ok(gone < corner.s - speed * 0.4 || item.s > end + speed, `seed ${seed}: ${item.kind} in corner ${i}`);
      }
      // Time to straighten up and read the traffic before the next one.
      assert.ok(planner.corners[i + 1].s - end > 180, `seed ${seed}: only ${(planner.corners[i + 1].s - end).toFixed(0)} m to the next corner`);
      assert.ok(corner.radius >= map.rules.corner.radius);
    });
  }
});
