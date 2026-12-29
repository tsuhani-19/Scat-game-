import assert from "node:assert/strict";
import { test } from "node:test";
import { JUMP_TIME, RAMP_TIME } from "./planner.ts";
import { GROUND_TRICKS, RAMP_TRICKS } from "./tricks.ts";

test("every trick lands the right way up", () => {
  for (const t of [...GROUND_TRICKS, ...RAMP_TRICKS]) {
    for (const turns of [t.flip, t.spin, t.roll, t.shove]) assert.ok(Number.isInteger(turns ?? 0), t.name);
  }
});

test("tricks fit in the air, with time to react", () => {
  for (const t of GROUND_TRICKS) assert.ok(t.time < JUMP_TIME - 0.2, t.name);
  for (const a of RAMP_TRICKS) for (const b of RAMP_TRICKS) assert.ok(a.time + b.time < RAMP_TIME - 0.1, `${a.name}, ${b.name}`);
});
