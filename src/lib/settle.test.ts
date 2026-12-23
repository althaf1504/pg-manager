import { test } from "node:test";
import assert from "node:assert/strict";
import { rentCharged, settle } from "./settle.ts";
import { pastFilter } from "./past.ts";
import type { Stay } from "./rent.ts";

const T = "2026-12-21";
test("cycle rent is charged for each cycle that starts before the leaving day", () => {
  const t: Stay = { id: "a", join: "2026-10-15", plan: "cycle", rent: 6000 };
  assert.equal(rentCharged(t, "2026-12-15", T), 12000); // Oct 15 and Nov 15; Dec 15 is the leaving day
  assert.equal(rentCharged(t, "2026-12-16", T), 18000);
});
test("leaving on the 1st does not charge the new month", () => {
  const t: Stay = { id: "a", join: "2026-10-01", plan: "monthly", rent: 6000 };
  assert.equal(rentCharged(t, "2026-12-01", T), 12000);
});
test("prorated and daily stop at the leaving day", () => {
  assert.equal(rentCharged({ id: "a", join: "2026-11-01", plan: "prorated", rent: 3000 }, "2026-11-11", T), 1000);
  assert.equal(rentCharged({ id: "a", join: "2026-12-01", plan: "daily", rate: 400 }, "2026-12-06", T), 2000);
});
test("deposit covers dues and deductions; the rest is refunded", () => {
  const t = { id: "a", join: "2026-10-15", plan: "cycle" as const, rent: 6000, deposit: 10000 };
  const s = settle(t, "2026-12-15", [{ tenantId: "a", month: "2026-10", amount: 6000 }], T, 1000, 1500);
  assert.deepEqual(s, { charged: 12000, paid: 6000, owed: 6000, ahead: 0, dues: 5000, fromDeposit: 5000, refund: 3500 });
});
test("a tenant who owes more than the deposit ends with a negative refund", () => {
  const s = settle({ id: "a", join: "2026-10-15", plan: "cycle", rent: 6000, deposit: 2000 }, "2026-12-15", [], T);
  assert.equal(s.refund, -10000);
  assert.equal(s.fromDeposit, 2000);
});
test("rent paid ahead comes back with the deposit", () => {
  const s = settle({ id: "a", join: "2026-11-15", plan: "cycle", rent: 6000, deposit: 5000 }, "2026-12-15", [{ tenantId: "a", month: "2026-11", amount: 9000 }], T);
  assert.equal(s.ahead, 3000);
  assert.equal(s.refund, 8000);
});

test("past tenant search: name words in any order, phone by digits, nothing else reaches the filter", () => {
  assert.equal(pastFilter("  "), null);
  assert.equal(pastFilter(",)(*%"), null);
  assert.equal(pastFilter("Kumar, ra)vi"), "and(name.ilike.*Kumar*,name.ilike.*ra*,name.ilike.*vi*)");
  assert.equal(pastFilter("98 7"), 'and(name.ilike.*98*,name.ilike.*7*),phone.match."9[^0-9]*8[^0-9]*7"');
  assert.ok(pastFilter("+91 98")!.endsWith(',phone.match."9[^0-9]*1[^0-9]*9[^0-9]*8",phone.match."9[^0-9]*8"'));
});
