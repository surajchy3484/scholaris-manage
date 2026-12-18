import assert from "node:assert/strict";

const maximum = { ICA: 10, MCA: 20, FCA: 20 };
function normalize(examType, obtained, total, alreadyNormalized = false) {
  const standard = maximum[examType];
  if (alreadyNormalized) return { status: "already_normalized", normalized: obtained, percentage: null };
  if (!standard) return { status: "invalid" };
  if (total == null) return { status: "unknown_total" };
  if (!(total > 0) || obtained < 0 || obtained > total) return { status: "invalid" };
  return { status: "valid", normalized: (obtained / total) * standard, percentage: (obtained / total) * 100 };
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !== ${expected}`);

for (const [exam, obtained, total, score, pct] of [
  ["ICA", 8, 10, 8, 80],
  ["ICA", 16, 20, 8, 80],
  ["MCA", 16, 20, 16, 80],
  ["MCA", 40, 50, 16, 80],
  ["FCA", 15, 20, 15, 75],
  ["FCA", 40, 50, 16, 80],
]) {
  const result = normalize(exam, obtained, total);
  assert.equal(result.status, "valid");
  close(result.normalized, score);
  close(result.percentage, pct);
}
assert.equal(normalize("MCA", 12, 10).status, "invalid");
assert.equal(normalize("ICA", 8, 0).status, "invalid");
assert.equal(normalize("ICA", 8, null).status, "unknown_total");
assert.equal(normalize("ICA", 8, 10, true).status, "already_normalized");
close(normalize("MCA", 12.5, 25).normalized, 10);
console.log("score normalization tests passed");
