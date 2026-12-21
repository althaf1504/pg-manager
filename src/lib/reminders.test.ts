import { test } from "node:test";
import assert from "node:assert/strict";
import { recentlyReminded, reminderDue, reminderText } from "./reminders.ts";
import type { Stay } from "./rent.ts";

const cyc: Stay = { id: "a", join: "2026-10-15", plan: "cycle", rent: 6000 };
const paidUpTo = (id: string, months: string[]) => months.map(m => ({ tenantId: id, month: m, amount: 6000 }));

test("heads-up 3 days before, not 4", () => {
  const pays = paidUpTo("a", ["2026-10", "2026-11"]);
  assert.equal(reminderDue(cyc, pays, "2026-12-11", 5), null);
  const d = reminderDue(cyc, pays, "2026-12-12", 5)!;
  assert.deepEqual([d.kind, d.date, d.amount, d.days], ["heads-up", "2026-12-15", 6000, 3]);
  assert.equal(reminderDue(cyc, pays, "2026-12-15", 5)!.kind, "heads-up"); // due today
  assert.equal(reminderDue(cyc, pays, "2026-12-12", 5, 2), null); // owner set 2 days
});
test("one buffer day after the due date, then overdue", () => {
  const pays = paidUpTo("a", ["2026-10", "2026-11"]);
  assert.equal(reminderDue(cyc, pays, "2026-12-16", 5), null);
  const d = reminderDue(cyc, pays, "2026-12-17", 5)!;
  assert.deepEqual([d.kind, d.date, d.amount, d.days, d.hasEarlier], ["overdue", "2026-12-15", 6000, 2, false]);
});
test("paid up: nothing", () => {
  assert.equal(reminderDue(cyc, paidUpTo("a", ["2026-10", "2026-11", "2026-12"]), "2026-12-20", 5), null);
});
test("heads-up crosses into next month", () => {
  const m: Stay = { id: "m", join: "2026-11-01", plan: "monthly", rent: 6000 };
  const d = reminderDue(m, paidUpTo("m", ["2026-11", "2026-12"]), "2026-12-30", 2)!;
  assert.deepEqual([d.kind, d.ym, d.date, d.amount], ["heads-up", "2027-01", "2027-01-02", 6000]);
});
test("earlier month unpaid while this month isn't due yet: overdue for the earlier month only", () => {
  const u: Stay = { id: "b", join: "2026-10-25", plan: "cycle", rent: 6000 };
  const d = reminderDue(u, paidUpTo("b", ["2026-10"]), "2026-12-10", 5)!;
  assert.deepEqual([d.kind, d.ym, d.date, d.amount], ["overdue", "2026-11", "2026-11-25", 6000]);
});
test("no reminders for daily stays, future joiners or people who left", () => {
  assert.equal(reminderDue({ id: "d", join: "2026-12-01", plan: "daily", rate: 300 }, [], "2026-12-20", 5), null);
  assert.equal(reminderDue({ ...cyc, join: "2026-12-25" }, [], "2026-12-20", 5), null);
  assert.equal(reminderDue({ ...cyc, leave: "2026-12-10" }, [], "2026-12-20", 5), null);
  // leaving before the next due date: no heads-up
  assert.equal(reminderDue({ ...cyc, leave: "2026-12-14" }, paidUpTo("a", ["2026-10", "2026-11"]), "2026-12-12", 5), null);
});
test("texts in each language carry amount, date, fee and link", () => {
  const d = reminderDue(cyc, paidUpTo("a", ["2026-10", "2026-11"]), "2026-12-17", 5)!;
  const en = reminderText("en", d, "Ravi", "Sai PG", 200, "https://x.app/pay/abc");
  assert.match(en, /^Hi Ravi, this is a reminder from Sai PG: your rent of ₹6,000 for December 2026 was due on 15 December/);
  assert.match(en, /late fee of ₹200/); assert.match(en, /https:\/\/x\.app\/pay\/abc/);
  for (const l of ["hi", "te", "ta", "kn"] as const) {
    const s = reminderText(l, d, "Ravi", "Sai PG", 200, "https://x.app/pay/abc");
    assert.ok(s.includes("₹6,000") && s.includes("₹200") && s.includes("https://x.app/pay/abc") && s.includes("15"), l + ": " + s);
    assert.ok(!/December/.test(s), l + " month not translated: " + s);
  }
  assert.ok(!/late fee/.test(reminderText("en", d, "R", "P", 0, "")));
  assert.ok(!/Pay or see/.test(reminderText("en", d, "R", "P", 0, "")));
});
test("recently reminded", () => {
  assert.equal(recentlyReminded("2026-12-18", "2026-12-20"), true);
  assert.equal(recentlyReminded("2026-12-17", "2026-12-20"), false);
  assert.equal(recentlyReminded(null, "2026-12-20"), false);
});
