import assert from "node:assert/strict";
import { test } from "node:test";
import { BOARD_LENGTH, isFrom, putRow, readBoard, rowId, type Row } from "./coins.ts";
import { readRider } from "./race.ts";

const row = (id: string, coins: number, name = "A"): Row => ({ id: rowId(id, "asha"), name, skater: "asha", coins });
const rider = { name: "A", skater: "asha", host: false, since: 1, road: "sheher", phase: "ready", race: "", time: 0, metres: 0 };

test("the most coins comes first, and equal coins keep their order", () => {
  let board: Row[] = [];
  for (const r of [row("aaaaaaaa", 20), row("bbbbbbbb", 50), row("cccccccc", 20)]) board = putRow(board, r);
  assert.deepEqual(board.map((r) => r.id.slice(0, 1)), ["b", "a", "c"]);
});

test("a worse run keeps the best and takes the new name", () => {
  const board = putRow([row("aaaaaaaa", 40, "Old")], row("aaaaaaaa", 10, "New"));
  assert.deepEqual(board, [row("aaaaaaaa", 40, "New")]);
});

test("nobody is listed for no coins", () => assert.deepEqual(putRow([], row("aaaaaaaa", 0)), []));

test("the board stays a sensible length", () => {
  let board: Row[] = [];
  for (let i = 0; i < BOARD_LENGTH + 20; i++) board = putRow(board, row(`aaaa${1000 + i}`, i + 1));
  assert.equal(board.length, BOARD_LENGTH);
  assert.equal(board[0].coins, BOARD_LENGTH + 20);
});

test("a stored board survives, and damage to it is left out", () => {
  const board = [row("aaaaaaaa", 30), row("bbbbbbbb", 12)];
  assert.deepEqual(readBoard(JSON.stringify(board)), board);
  for (const bad of [null, "", "{", "7", "null", '{"a":1}', "[null, 3, {}]"]) assert.deepEqual(readBoard(bad), []);
  assert.deepEqual(readBoard(JSON.stringify([{ ...board[0], coins: "many" }, { ...board[0], skater: "x" }])), []);
});

test("each device knows its own skaters", () => {
  assert.equal(isFrom(row("aaaaaaaa", 1), "aaaaaaaa"), true);
  assert.equal(isFrom(row("aaaaaaaa", 1), "aaaa"), false);
});

test("a rider's coins are read, and older or odd ones are still let in without them", () => {
  assert.equal(readRider({ ...rider, player: "aaaaaaaa-asha", coins: 31 })?.coins, 31);
  assert.deepEqual([readRider(rider)?.player, readRider(rider)?.coins], ["", 0]);
  for (const player of ["<b>-asha", "aaaaaaaa-bob", 7, "a".repeat(90)]) assert.equal(readRider({ ...rider, player, coins: 9 })?.player, "");
  assert.equal(readRider({ ...rider, player: "aaaaaaaa-asha", coins: 1e12 })?.coins, 99_999);
});
