import assert from "node:assert/strict";
import { test } from "node:test";
import { MAPS } from "./maps.ts";
import { TrafficPlanner, seededRandom } from "./planner.ts";
import {
  MOVE, RACE_LENGTH, canRace, cleanName, clockTime, codeFrom, leaderOf, makeCode, ordinal, packMove, readMove, readRider, readStart, standings, type Move, type Rider,
} from "./race.ts";
import { SKATERS } from "./skaters.ts";

const rider = (over: Partial<Rider> = {}): Rider => ({
  name: "A", skater: "asha", host: false, since: 100, road: "sheher", phase: "ready", race: "r1", time: 0, metres: 0, player: "", coins: 0, ...over,
});

test("a friend still on their old road is not ready for the host's", () => {
  assert.equal(canRace(rider({ road: "raat" }), "raat"), true);
  assert.equal(canRace(rider({ road: "sheher" }), "raat"), false);
  assert.equal(canRace(rider({ road: "raat", phase: "loading" }), "raat"), false);
  assert.equal(canRace(rider({ road: "raat", phase: "racing" }), "raat"), false);
});

test("a room code survives the trip through a link", () => {
  for (let i = 0; i < 200; i++) {
    const code = makeCode();
    assert.equal(codeFrom(`#room=${code}`), code);
    assert.equal(codeFrom(`#room=${code.toLowerCase()}`), code);
  }
  for (const bad of ["", "#", "#room=", "#room=ABC", "#room=<script>", "#room=ABCDEFG0", "#other=ABCDEFGH"]) assert.equal(codeFrom(bad), null, bad);
});

for (const map of MAPS) test(`${map.name}: everyone in a race gets the same road`, () => {
  const lay = (stride: number) => {
    const planner = new TrafficPlanner(map.rules, seededRandom(4242));
    const items = [];
    // Faster and slower riders ask for the road in different pieces.
    for (let s = 240; s < RACE_LENGTH + 400; s += stride) items.push(...planner.planUntil(s));
    return JSON.stringify([items.filter((i) => i.s < RACE_LENGTH), planner.corners.filter((c) => c.s < RACE_LENGTH)]);
  };
  assert.equal(lay(0.12), lay(3.7));
});

test("every road and skater in the game can be sent", () => {
  for (const { id } of MAPS) assert.equal(readRider(rider({ road: id }))?.road, id);
  for (const { id } of SKATERS) assert.equal(readRider(rider({ skater: id }))?.skater, id);
});

test("nonsense from another browser is turned away", () => {
  for (const bad of [null, 3, "x", [], {}, { ...rider(), skater: "../x" }, { ...rider(), road: "moon" }, { ...rider(), time: NaN }, { ...rider(), name: 5 }]) assert.equal(readRider(bad), null);
  assert.equal(readRider({ ...rider(), name: "a\u0000b\n\n   cdefghijklmnopqrstuv" })?.name, "a b cdefghijkl");
  assert.equal(readRider({ ...rider(), name: "  " })?.name, "Skater");
  for (const bad of [null, {}, { id: "", seed: 1, road: "raat", who: [] }, { id: "a", seed: "1", road: "raat", who: [] }, { id: "a", seed: 1, road: "raat" }]) assert.equal(readStart(bad), null);
  assert.equal(readMove([1, 2]), null);
  assert.equal(readMove(MOVE.map(() => Infinity)), null);
  assert.ok(Math.abs(readMove(MOVE.map(() => 1e9))!.y) <= 12);
});

test("a move arrives as it was sent", () => {
  const move = Object.fromEntries(MOVE.map((key, i) => [key, i / 10])) as Move;
  assert.deepEqual(readMove(JSON.parse(JSON.stringify(packMove(move)))), move);
});

test("the maker leads, then whoever has been there longest", () => {
  const riders = new Map([["c", rider({ since: 1 })], ["b", rider({ since: 50, host: true })], ["a", rider({ since: 9 })]]);
  assert.equal(leaderOf(riders), "b");
  riders.delete("b");
  assert.equal(leaderOf(riders), "c");
  assert.equal(leaderOf(new Map()), null);
});

test("finishers come first, by time, then the rest by distance", () => {
  const riders = new Map([
    ["far", rider({ phase: "racing" })], ["slow", rider({ time: 90000 })], ["left", rider({ metres: 300 })], ["quick", rider({ time: 80000 })],
    ["near", rider({ phase: "racing" })], ["other", rider({ race: "r0", time: 1 })],
  ]);
  const order = standings(riders, "r1", (id) => ({ far: 1400, near: 200 })[id] ?? 0);
  assert.deepEqual(order.map((p) => [p.id, p.place, p.state]), [["quick", 1, "finished"], ["slow", 2, "finished"], ["far", 3, "racing"], ["left", 4, "out"], ["near", 5, "racing"]]);
  assert.deepEqual(standings(riders, ""), []);
});

test("places and times read well", () => {
  assert.deepEqual([1, 2, 3, 4, 6].map(ordinal), ["1st", "2nd", "3rd", "4th", "6th"]);
  assert.equal(clockTime(83456), "1:23.45");
  assert.equal(clockTime(59999), "0:59.99");
  assert.equal(cleanName("  Ria  "), "Ria");
});
