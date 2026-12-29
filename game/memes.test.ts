import assert from "node:assert/strict";
import { test } from "node:test";
import { CRASH_LINES, Chooser, LINES, REST, type Moment } from "./memes.ts";

test("every line is in Hindi, with a caption anyone can read", () => {
  for (const [hindi, caption] of [...Object.values(LINES).flat(), ...Object.values(CRASH_LINES)]) {
    assert.match(hindi, /^[\p{Script=Devanagari}\s,.!?]+$/u);
    assert.match(caption, /^[A-Za-z\s,.!?]+$/);
    assert.ok(caption.length < 48, caption);
  }
});

test("lines leave room to breathe, but a crash never waits", () => {
  const chooser = new Chooser();
  assert.ok(chooser.pick("speed", 10));
  assert.equal(chooser.pick("ramp", 10 + REST - 0.1), null);
  assert.ok(chooser.pick("crash", 10 + REST - 0.1));
  assert.equal(chooser.pick("speed", 12 + REST), null);
  assert.ok(chooser.pick("speed", 20 + REST));
});

test("no line comes twice running", () => {
  const chooser = new Chooser();
  let now = 0;
  for (const moment of Object.keys(LINES) as Moment[]) {
    let last = null;
    for (let i = 0; i < 60; i++) {
      const line = chooser.pick(moment, (now += 100), moment === "crash" ? "bus" : undefined);
      assert.ok(line);
      assert.notEqual(line, last);
      last = line;
    }
  }
});

test("a bus has a line of its own", () => {
  const chooser = new Chooser(() => 0.999);
  assert.equal(chooser.pick("crash", 0, "bus"), CRASH_LINES.bus);
});
