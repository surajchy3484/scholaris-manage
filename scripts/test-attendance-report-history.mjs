import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, extra = {}) {
  const output = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(output, {
    exports,
    require: (name) => extra[name] ?? require(name),
  });
  return exports;
}

const report = load("src/lib/attendance-report.ts");
assert.equal(report.attendanceReportStartDate("all", new Date(2027, 0, 2, 12)), null);
assert.equal(report.attendanceReportStartDate("daily", new Date(2027, 0, 2, 12)), "2027-01-02");
assert.equal(report.attendanceReportStartDate("weekly", new Date(2027, 0, 2, 12)), "2026-12-28");
assert.equal(report.attendanceReportStartDate("monthly", new Date(2027, 0, 2, 12)), "2027-01-01");
assert.equal(report.normalizeAttendanceReportRange("invalid"), "all");
const summaries = report.summarizeAttendanceByStudent([
  { student_id: "student-a", status: "present" },
  { student_id: "student-a", status: "absent" },
  { student_id: "student-b", status: "present" },
]);
assert.equal(summaries.get("student-a").present, 1);
assert.equal(summaries.get("student-a").total, 2);
assert.equal(summaries.get("student-b").total, 1);
assert.equal(
  report.averageRecordedAttendance([
    { total: 2, pct: 50 },
    { total: 1, pct: 100 },
    { total: 0, pct: 0 },
  ]),
  75,
  "students without any attendance records do not lower the class average",
);
assert.equal(report.averageRecordedAttendance([{ total: 0, pct: 0 }]), 0);

const paging = load("src/lib/fetch-all.ts");
const sourceRows = Array.from({ length: 1_001 }, (_, id) => ({ id }));
const allRows = await paging.fetchAllRows(async (from, to) => ({
  data: sourceRows.slice(from, to + 1),
  error: null,
}));
assert.equal(allRows.length, 1_001, "all-time reports continue past the 1,000-row API page");
assert.equal(allRows[1_000].id, 1_000);

console.log(
  "PASS: all-time and date-window periods, stable history pagination, and recorded-only class averages.",
);
