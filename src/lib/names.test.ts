import { test } from "node:test";
import assert from "node:assert/strict";
import { istStart, nameAt, namesFrom } from "./names.ts";
import { due, ledger, rentFor, type Stay } from "./rent.ts";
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
