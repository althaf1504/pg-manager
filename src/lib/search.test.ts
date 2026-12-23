import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesTenant } from "./search.ts";

const ravi = { name: "Ravi Kumar", phone: "98765 43210" };
const asha = { name: "Asha Rao", phone: "+919123456780" };

test("name matches part of any word, in any case and order", () => {
  for (const q of ["ravi", "KUM", "kumar ravi", "  ravi  ", ""]) assert.ok(matchesTenant(q, ravi), q);
  assert.ok(!matchesTenant("ravi rao", ravi));
});

test("phone matches however it was saved or typed", () => {
  for (const q of ["9876543210", "98765 43210", "43210", "+91 98765-43210", "919876543210", "09876543210"]) assert.ok(matchesTenant(q, ravi), q);
  for (const q of ["9123456780", "+91 91234", "09123456780"]) assert.ok(matchesTenant(q, asha), q);
  assert.ok(!matchesTenant("9123456780", ravi));
});

test("text with letters is never treated as a phone number", () => {
  assert.ok(!matchesTenant("room 98765", ravi));
  assert.ok(!matchesTenant("-", ravi));
});
