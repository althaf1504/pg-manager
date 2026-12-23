import test from "node:test";
import assert from "node:assert/strict";
import { age, isIdPath, sniffType } from "./ids.ts";

test("age counts full years only", () => {
  assert.equal(age("2008-12-24", "2026-12-23"), 17);
  assert.equal(age("2008-12-23", "2026-12-23"), 18);
  assert.equal(age("2004-02-29", "2026-02-28"), 21);
});
test("file type comes from the bytes, not the name", () => {
  assert.equal(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffType(new TextEncoder().encode("%PDF-1.7")), "application/pdf");
  assert.equal(sniffType(new TextEncoder().encode("RIFF1234WEBPVP8 ")), "image/webp");
  assert.equal(sniffType(new TextEncoder().encode("<html><script>")), null);
  assert.equal(sniffType(new Uint8Array()), null);
});
test("only our own storage paths are accepted", () => {
  const u = "0b9f6c1e-1111-4222-8333-444455556666";
  assert.ok(isIdPath(`${u}/${u}/front`));
  assert.ok(!isIdPath(`${u}/${u}/other`));
  assert.ok(!isIdPath(`${u}/../${u}/front`));
  assert.ok(!isIdPath(null));
});
