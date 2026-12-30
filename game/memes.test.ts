import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { CRASH_MEMES, Chooser, MEMES, REST, STICKERS, type Moment } from "./memes.ts";
import { AIR, FX, PIP } from "./soundBank.ts";

const all = [...Object.values(MEMES).flat(), ...Object.values(CRASH_MEMES)];

test("every joke has a sticker, and words that fit on a phone", () => {
  for (const { sticker, text } of all) {
    assert.ok(existsSync(new URL(`../public/stickers/${sticker}.webp`, import.meta.url)), sticker);
    assert.match(text, /^[A-Za-z\s,.!?]+$/);
    assert.ok(text.length < 48, text);
  }
  for (const s of STICKERS) assert.ok(all.some((m) => m.sticker === s), `${s} is never used`);
});

test("sounds do not run into each other in their files", () => {
  for (const bank of [FX]) {
    let end = PIP + 0.1;
    for (const [name, [start, length]] of Object.entries(bank)) {
      assert.ok(start >= end && length > 0.1, name);
      end = start + length + 0.05;
    }
  }
  for (const file of ["fx", ...Object.keys(AIR).map((road) => `air_${road}`)]) {
    assert.ok(existsSync(new URL(`../public/sounds/${file}.mp3`, import.meta.url)), file);
  }
});

test("jokes leave room to breathe, but a crash never waits", () => {
  const chooser = new Chooser();
  assert.ok(chooser.pick("speed", 10));
  assert.equal(chooser.pick("ramp", 10 + REST - 0.1), null);
  assert.ok(chooser.pick("crash", 10 + REST - 0.1));
  assert.equal(chooser.pick("speed", 9 + 2 * REST), null);
  assert.ok(chooser.pick("speed", 20 + 2 * REST));
});

test("no joke comes twice running", () => {
  const chooser = new Chooser();
  let now = 0;
  for (const moment of Object.keys(MEMES) as Moment[]) {
    if (MEMES[moment].length < 2) continue;
    let last = null;
    for (let i = 0; i < 60; i++) {
      const meme = chooser.pick(moment, (now += 100), moment === "crash" ? "bus" : undefined);
      assert.ok(meme);
      assert.notEqual(meme, last);
      last = meme;
    }
  }
});

test("most crashes go FAAAH", () => {
  const chooser = new Chooser();
  const crashes = Array.from({ length: 4000 }, (_, i) => chooser.pick("crash", i)!);
  const share = crashes.filter((m) => m.text.startsWith("FAAA")).length / crashes.length;
  assert.ok(share > 0.4 && share < 0.65, String(share));
});

test("a bus has a joke of its own", () => {
  assert.equal(new Chooser(() => 0.999).pick("crash", 0, "bus"), CRASH_MEMES.bus);
  assert.notEqual(new Chooser(() => 0.999).pick("crash", 0, "car"), CRASH_MEMES.bus);
});
