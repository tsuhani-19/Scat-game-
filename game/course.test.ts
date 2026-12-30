import assert from "node:assert/strict";
import { test } from "node:test";
import { curvatureAt, hillAt } from "./course.ts";
import { MAPS } from "./maps.ts";
import { SLOT_WIDTH, TrafficPlanner, seededRandom } from "./planner.ts";

const RUN = 6000;
const TAU = Math.PI * 2;
/** Half the width of the road. A bend tighter than this would fold it over itself. */
const HALF_ROAD = SLOT_WIDTH * 3.4;

for (const map of MAPS) {
  const courses = [1, 2, 3, 4, 5].map((seed) => {
    const planner = new TrafficPlanner(map.rules, seededRandom(seed));
    planner.planUntil(RUN);
    return { seed, corners: planner.corners };
  });

  test(`${map.name}: bends are smooth and never fold the road`, () => {
    for (const { seed, corners } of courses) {
      let last = curvatureAt(0, corners, map.winding);
      for (let s = 1; s < RUN - 300; s++) {
        const now = curvatureAt(s, corners, map.winding);
        assert.ok(Math.abs(now) * HALF_ROAD < 0.5, `seed ${seed}: radius ${(1 / now).toFixed(0)} m at ${s} m`);
        assert.ok(Math.abs(now - last) < 0.006, `seed ${seed}: kink at ${s} m`);
        last = now;
      }
    }
  });

  test(`${map.name}: every corner turns the way its sign says`, () => {
    for (const { seed, corners } of courses) {
      for (const corner of corners.slice(0, -1)) {
        let turned = 0;
        for (let s = corner.s - 10; s < corner.s + corner.length + 10; s += 0.5) turned += curvatureAt(s, corners, map.winding) * 0.5;
        assert.equal(Math.sign(turned), corner.side, `seed ${seed}`);
        assert.ok(Math.abs(turned) > 0.9, `seed ${seed}: only ${turned.toFixed(2)} radians`);
      }
    }
  });

  test(`${map.name}: hills are continuous and their slope is right`, () => {
    const { hill, hillEvery } = map.winding;
    // Over a crest, a pothole must come into view in time to jump it: about 40 m off, from the camera.
    assert.ok(hill * (TAU / hillEvery) ** 2 * 0.75 < 0.0037);
    for (let s = 100; s < 1500; s += 7) {
      const { height, slope } = hillAt(s, map.winding);
      const rise = (hillAt(s + 0.5, map.winding).height - hillAt(s - 0.5, map.winding).height);
      assert.ok(Math.abs(rise - slope) < 0.002, `at ${s} m`);
      assert.ok(Math.abs(slope) < 0.2, `too steep at ${s} m`);
      assert.ok(Math.abs(height - (map.winding.climb ?? 0) * s) <= map.winding.hill + 1e-9);
    }
  });
}
