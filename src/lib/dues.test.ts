import { test } from "node:test";
import assert from "node:assert/strict";
import { dues, ordinal, reminder, remindLinks, toPay } from "./dues.ts";
import type { Stay } from "./rent.ts";

const T = "2026-12-20";
test("cycle tenant is late only after their join day", () => {
  const t: Stay = { id: "a", join: "2026-12-15", plan: "cycle", rent: 6000 };
  assert.equal(dues(t, "2026-12", [], T, 5).late, true);
  const u: Stay = { id: "b", join: "2026-11-25", plan: "cycle", rent: 6000 };
  const r = dues(u, "2026-12", [{ tenantId: "b", month: "2026-11", amount: 6000 }], T, 5);
  assert.equal(r.day, 25);
  assert.equal(r.late, false); // due on the 25th, today is the 20th
});
test("calendar plans use the PG due day; earlier dues make it late", () => {
  const t: Stay = { id: "a", join: "2026-12-10", plan: "monthly", rent: 6000 };
  assert.equal(dues(t, "2026-12", [], T, 5).late, false); // joined after the 5th
  const u: Stay = { id: "b", join: "2026-11-01", plan: "monthly", rent: 6000 };
  assert.equal(dues(u, "2026-12", [{ tenantId: "b", month: "2026-12", amount: 6000 }], T, 5).late, true); // November unpaid
});
test("paid up and short stays are never late", () => {
  const t: Stay = { id: "a", join: "2026-12-01", plan: "monthly", rent: 6000 };
  assert.equal(dues(t, "2026-12", [{ tenantId: "a", month: "2026-12", amount: 6000 }], T, 5).late, false);
  assert.equal(dues({ id: "d", join: "2026-12-01", plan: "daily", rate: 300 }, "2026-12", [], T, 5).late, false);
});
test("ordinals and reminder links", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 31].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "31st"]);
  const text = reminder("Ravi", "Sai PG", 6000, "2026-12", 15, false);
  assert.match(text, /₹6,000 for December 2026 is pending\. Please pay by the 15th/);
  assert.equal(remindLinks("98765 43210", "hi").whatsapp, "https://wa.me/919876543210?text=hi");
  assert.equal(remindLinks("+91 98765 43210", "hi").sms, "sms:+919876543210?&body=hi");
});
test("what the owner sees a tenant has to pay", () => {
  const see = (t: Stay, pays: [string, number][] = []) => toPay(t, dues(t, "2026-12", pays.map(([month, amount]) => ({ tenantId: t.id!, month, amount })), T, 5), T);
  const t: Stay = { id: "a", join: "2026-11-15", plan: "cycle", rent: 6000 };
  const owes = see(t, [["2026-11", 4000], ["2026-12", 1000]]);
  assert.equal(owes.amount, "₹7,000");
  assert.equal(owes.note, "₹6,000 for December 2026, due the 15th · ₹2,000 from earlier months · ₹1,000 paid this month");
  assert.equal(owes.late, true);
  assert.equal(see(t, [["2026-11", 6000], ["2026-12", 6000]]).amount, "Paid up");
  assert.equal(see(t, [["2026-11", 6000], ["2026-12", 6500]]).amount, "₹500 paid ahead");
  // not here yet: nothing to pay is not the same as paid up
  assert.equal(see({ ...t, join: "2027-01-10" }).amount, "Nothing yet");
  // left without paying
  const left = see({ ...t, leave: "2026-12-10" });
  assert.deepEqual([left.label, left.amount], ["Rent still owed", "₹6,000"]);
});
