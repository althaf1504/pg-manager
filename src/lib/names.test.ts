import { test } from "node:test";
import assert from "node:assert/strict";
import { istStart, nameAt, namesFrom, placeBefore } from "./names.ts";
import { changeRentFrom, due, ledger, nextUnpaid, rentFor, type Stay } from "./rent.ts";
import { rentCharged } from "./settle.ts";

test("a record shows the name from its own time", () => {
  const n = namesFrom([
    { room_id: "r", bed_id: null, old_name: "Terrace", changed_at: "2026-12-01T10:00:00+00:00" },
    { room_id: "r", bed_id: null, old_name: "101", changed_at: "2026-10-10T10:00:00+00:00" },
  ]);
  const at = (d: string) => nameAt(n, "r", "Sky", istStart(d));
  assert.equal(at("2026-09-01"), "101");
  assert.equal(at("2026-10-10"), "101");     // left the morning of the rename
  assert.equal(at("2026-10-11"), "Terrace");
  assert.equal(at("2026-12-02"), "Sky");
  assert.equal(nameAt(n, "other", "102", 0), "102");
});

const stay = (o: Partial<Stay> = {}): Stay => ({ id: "t", join: "2026-09-20", plan: "cycle", rent: 8000,
  pastRents: [{ before: "2026-12", rent: 7500 }, { before: "2026-11", rent: 7000 }], ...o });

test("each month uses the rent of its time", () => {
  assert.deepEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01"].map(m => rentFor(stay(), m)), [7000, 7000, 7500, 8000, 8000]);
  assert.equal(rentFor(stay({ pastRents: undefined }), "2026-09"), 8000);
  assert.equal(due(stay({ plan: "prorated", join: "2026-11-16" }), "2026-11", "2026-12-23"), 3750);
  assert.equal(due(stay({ plan: "daily", rate: 300, leave: "2026-09-22" }), "2026-09", "2026-12-23"), 600);
});

test("a raise leaves paid months settled and only this month short", () => {
  const pays = [["2026-09", 7000], ["2026-10", 7000], ["2026-11", 7500], ["2026-12", 7500]].map(([month, amount]) => ({ tenantId: "t", month: month as string, amount: amount as number }));
  assert.deepEqual(ledger(stay(), "2026-12", pays, "2026-12-23"), { due: 8000, earlier: 0, paid: 7500, balance: 500 });
  assert.equal(rentCharged(stay(), "2026-12-25", "2026-12-23"), 29500);
});

const today = "2026-12-23", pay = (month: string, amount: number) => ({ tenantId: "t", month, amount });
const plain = (o: Partial<Stay> = {}) => stay({ join: "2026-11-05", rent: 7000, pastRents: [], ...o });

test("a new rent starts in the next unpaid month", () => {
  const nov = pay("2026-11", 7000), dec = pay("2026-12", 7000);
  assert.equal(nextUnpaid(plain(), [nov], today), "2026-12");
  assert.equal(nextUnpaid(plain(), [nov, dec], today), "2027-01");
  assert.equal(nextUnpaid(plain(), [nov, pay("2026-12", 3000)], today), "2027-01");              // part paid: this month stays as agreed
  assert.equal(nextUnpaid(plain(), [dec], today), "2027-01");                                     // November owed, December paid
  assert.equal(nextUnpaid(plain(), [nov, dec, pay("2027-01", 7000)], today), "2027-02");
  assert.equal(nextUnpaid(plain(), [nov, pay("2026-12", 21000)], today), "2027-03");             // three months paid in one go
  assert.equal(nextUnpaid(plain({ rent: 0 }), [], today), "2026-12");
  assert.equal(nextUnpaid(plain({ join: "2027-01-10" }), [], today), "2026-12");
});

test("changing the rent never adds dues to paid months, and doing it twice changes nothing", () => {
  const pays = [pay("2026-11", 7000), pay("2026-12", 7000)], from = nextUnpaid(plain(), pays, today);
  const c = changeRentFrom(plain(), 7500, from), after = plain({ rent: c.rent, pastRents: c.past_rents });
  assert.deepEqual(c, { rent: 7500, past_rents: [{ before: "2027-01", rent: 7000 }] });
  assert.equal(ledger(after, "2026-12", pays, today).balance, 0);
  assert.equal(ledger(after, "2027-01", pays, today).balance, 7500);
  assert.deepEqual(changeRentFrom(after, 7500, from), c);
  assert.deepEqual(changeRentFrom(after, 8000, from), { rent: 8000, past_rents: [{ before: "2027-01", rent: 7000 }] });
  assert.deepEqual(changeRentFrom(after, 8000, "2026-12"), { rent: 8000, past_rents: [{ before: "2026-12", rent: 7000 }] });
});

test("a tenant's earlier months show the bed they had then", () => {
  const p = [{ until: "2026-12-10T05:00:00+00:00", room: "102", bed: "B" }, { until: "2026-10-10T05:00:00+00:00", room: "101", bed: "A" }];
  assert.equal(placeBefore(p, istStart("2026-10-01"))?.room, "101");
  assert.equal(placeBefore(p, istStart("2026-11-01"))?.room, "102");
  assert.equal(placeBefore(p, istStart("2026-12-20")), undefined);   // where they are now
});
