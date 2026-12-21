import { test } from "node:test";
import assert from "node:assert/strict";
import { ago } from "./tickets.ts";

test("ages are counted in India's days", () => {
  assert.equal(ago("2026-12-20T20:00:00Z", "2026-12-21"), "today"); // 1:30 am IST on the 21st
  assert.equal(ago("2026-12-20T10:00:00Z", "2026-12-21"), "yesterday");
  assert.equal(ago("2026-12-16T10:00:00Z", "2026-12-21"), "5 days ago");
});
