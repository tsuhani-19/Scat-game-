import { test } from "node:test";
import { MAPS } from "./maps.ts";
import { assertSurvivable } from "./testing/solver.ts";

// Split across three files so they run in parallel.
for (const map of MAPS.slice(2, 4)) {
  test(`${map.name}: every run is survivable`, () => assertSurvivable(map.rules));
}
