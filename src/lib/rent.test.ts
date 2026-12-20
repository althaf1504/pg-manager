import { test } from "node:test";
import assert from "node:assert/strict";
import { due, firstPayment, ledger, type Stay } from "./rent.ts";

const T = "2026-12-20";
test("cycle: due on join day, moved to month end", () => {
  const t: Stay = { join: "2026-01-31", plan: "cycle", rent: 7000 };
  assert.equal(due(t, "2026-01", T), 7000);
  assert.equal(due(t, "2026-02", T), 7000); // Feb 28
  assert.equal(due({ ...t, leave: "2026-02-28" }, "2026-02", T), 0); // leaves before cycle day
});
test("monthly: full rent each calendar month touched", () => {
  const t: Stay = { join: "2026-03-28", leave: "2026-04-02", plan: "monthly", rent: 6000 };
  assert.equal(due(t, "2026-03", T), 6000);
  assert.equal(due(t, "2026-04", T), 6000);
  assert.equal(due(t, "2026-05", T), 0);
});
test("prorated: first month by nights", () => {
  assert.equal(due({ join: "2026-12-20", plan: "prorated", rent: 7000 }, "2026-12", T), 2710);
});
test("daily: rate x nights, leave day not charged", () => {
  const t: Stay = { join: "2026-12-18", leave: "2026-12-23", plan: "daily", rate: 250 };
  assert.equal(firstPayment(t, T), 1250);
  assert.equal(due({ join: "2026-12-18", plan: "daily", rate: 250 }, "2026-12", T), 750); // 18,19,20
});
test("ledger carries earlier dues", () => {
  const t: Stay = { id: "x", join: "2026-10-05", plan: "cycle", rent: 5000 };
  const l = ledger(t, "2026-12", [{ tenantId: "x", month: "2026-10", amount: 5000 }], T);
  assert.deepEqual(l, { due: 5000, earlier: 5000, paid: 0, balance: 10000 });
});
