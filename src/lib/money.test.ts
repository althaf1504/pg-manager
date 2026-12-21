import { test } from "node:test";
import assert from "node:assert/strict";
import { istDate, monthSummary } from "./money.ts";

test("profit counts money received and spent in the month", () => {
  const s = monthSummary("2026-12",
    [{ amount: 7000, method: "upi", paid_on: "2026-12-03" }, { amount: 6000, method: "cash", paid_on: "2026-11-30" },
     { amount: 5000, method: "deposit", paid_on: "2026-12-15" }, { amount: 1000, method: "waived", paid_on: "2026-12-15" }],
    [{ amount: 4200, category: "electricity", spent_on: "2026-12-10" }, { amount: 800, category: "water", spent_on: "2026-12-01" },
     { amount: 9999, category: "other", spent_on: "2027-01-01" }],
    [{ amount: 1500, on: "2026-12-15" }]);
  assert.equal(s.rent, 7000);
  assert.equal(s.fromDeposit, 5000);
  assert.equal(s.kept, 1500);
  assert.equal(s.income, 13500);
  assert.equal(s.expenses, 5000);
  assert.equal(s.profit, 8500);
  assert.deepEqual(s.byCat, [["electricity", 4200], ["water", 800]]);
});
test("a loss is negative", () => {
  assert.equal(monthSummary("2026-12", [], [{ amount: 100, category: "gas", spent_on: "2026-12-02" }], []).profit, -100);
});
test("timestamps become India dates", () => {
  assert.equal(istDate("2026-11-30T19:00:00Z"), "2026-12-01");
});
