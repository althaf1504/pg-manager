import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteBlock, nextLabel, sumUses } from "./rooms.ts";

const none = { current: 0, past: 0, pending: 0 };

test("only a never-used bed or room can be deleted", () => {
  assert.equal(deleteBlock("bed", none), null);
  assert.equal(deleteBlock("room", { ...none, complaints: 0 }), null);
  assert.match(deleteBlock("bed", { ...none, current: 1 })!, /staying/);
  assert.match(deleteBlock("bed", { ...none, past: 1 })!, /past tenant/);
  assert.match(deleteBlock("room", { ...none, pending: 1 })!, /request/);
  assert.match(deleteBlock("room", { ...none, complaints: 2 })!, /complaints/);
});

test("one used bed blocks the whole room", () => {
  assert.match(deleteBlock("room", sumUses([none, { ...none, past: 1 }, none]))!, /past tenant/);
  assert.equal(deleteBlock("room", sumUses([])), null);
});

test("the next bed gets the first unused letter", () => {
  assert.equal(nextLabel([]), "A");
  assert.equal(nextLabel(["A", "c"]), "B");
  assert.equal(nextLabel(["Window"]), "A");
  assert.equal(nextLabel([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]), "");
});
