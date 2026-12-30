import assert from "node:assert/strict";
import { test } from "node:test";
import { lineLeft, SONG, startFrom } from "./flightSong.ts";

test("a saved start is used only if it makes sense", () => {
  assert.equal(startFrom("50.5"), 50.5);
  assert.equal(startFrom("0"), 0);
  for (const bad of [null, "", "x", "-3", "9999"]) assert.equal(startFrom(bad), SONG.from);
});

test("the line is always finished, and never drags on", () => {
  assert.equal(lineLeft(SONG.from, SONG.from), SONG.line);
  assert.ok(Math.abs(lineLeft(SONG.from + 1, SONG.from) - (SONG.line - 1)) < 1e-9);
  assert.equal(lineLeft(SONG.from + 60, SONG.from), 0.35);
  // Still at the beginning, or somewhere else entirely.
  assert.equal(lineLeft(0, SONG.from), SONG.line);
});
