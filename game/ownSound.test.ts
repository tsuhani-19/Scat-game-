import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIP, clock, cut, latest } from "./ownSound.ts";

const RATE = 1000;
/** A minute in which every sample says when it is. */
const song = (level = 1) => Float32Array.from({ length: 60 * RATE }, (_, i) => (i / (60 * RATE)) * level);

test("the clip starts where the player said, and is long enough for a flight", () => {
  const { sides, rate } = cut([song(), song()], RATE, 30);
  assert.equal(rate, RATE);
  assert.equal(sides.length, 2);
  assert.equal(sides[0].length, CLIP * RATE);
  assert.ok(Math.abs(sides[0][0] - 0.5) < 1e-6);
});

test("a start past the end still leaves something to hear", () => {
  for (const from of [59, 600, Infinity]) assert.ok(cut([song()], RATE, from).sides[0].length >= RATE);
  assert.ok(cut([song()], RATE, -5).sides[0][0] === 0);
  assert.equal(cut([new Float32Array(500).fill(0.1)], RATE, 0).sides[0].length, 500);
  assert.equal(latest(1), 0);
});

test("quiet and loud songs come out about as loud, without breaking up", () => {
  const loudness = (level: number) => {
    const wave = Float32Array.from({ length: 20 * RATE }, (_, i) => Math.sin(i) * level);
    return cut([wave], RATE, 0).gain * level;
  };
  assert.ok(Math.abs(loudness(0.15) - loudness(0.9)) < 0.02);
  const spiky = new Float32Array(5 * RATE).fill(0.01);
  spiky[10] = 1;
  assert.ok(cut([spiky], RATE, 0).gain <= 1.2);
  assert.equal(cut([new Float32Array(RATE)], RATE, 0).gain, 1);
});

test("times read as minutes and seconds", () => {
  assert.equal(clock(0), "0:00.0");
  assert.equal(clock(65.5), "1:05.5");
  assert.equal(clock(59.96), "1:00.0");
});
