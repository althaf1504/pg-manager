import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteBlock, nextLabel, sumUses } from "./rooms.ts";

const none = { current: 0, past: 0, pending: 0 };

test("a bed or room can be deleted once nobody is staying", () => {
  assert.equal(deleteBlock("bed", none), null);
  assert.equal(deleteBlock("room", { ...none, past: 3 }), null);
  assert.match(deleteBlock("bed", { ...none, current: 1 })!, /^1 tenant is staying in this bed/);
  assert.match(deleteBlock("room", { ...none, current: 2, past: 1 })!, /^2 tenants are staying in this room.*another room first/);
  assert.match(deleteBlock("room", { ...none, pending: 1 })!, /request/);
});

test("one occupied bed blocks the whole room", () => {
  assert.match(deleteBlock("room", sumUses([none, { ...none, current: 1 }, none]))!, /staying/);
  assert.equal(deleteBlock("room", sumUses([])), null);
});

test("the next bed gets the first unused letter", () => {
  assert.equal(nextLabel([]), "A");
  assert.equal(nextLabel(["A", "c"]), "B");
  assert.equal(nextLabel(["Window"]), "A");
  assert.equal(nextLabel([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]), "");
});
