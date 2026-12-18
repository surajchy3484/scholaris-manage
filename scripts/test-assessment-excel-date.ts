import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { pickDate } from "../src/components/master/sheet-import-dialog";

const workbook = XLSX.utils.book_new();
const worksheet = XLSX.utils.aoa_to_sheet([["Exam Date"], [46357]]);
const dateCell = worksheet["A2"];
if (!dateCell) throw new Error("Test workbook is missing its date cell");
dateCell.z = "dd-mm-yyyy";
XLSX.utils.book_append_sheet(workbook, worksheet, "Assessments");

const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
const imported = XLSX.read(bytes, { type: "array", cellDates: false });
const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
  imported.Sheets["Assessments"],
  { defval: "" },
);
const row = rows[0];
if (!row) throw new Error("Test workbook did not produce an import row");

assert.equal(typeof row["Exam Date"], "number");
assert.equal(pickDate(row, "Exam Date"), "2026-12-01");
assert.equal(pickDate({ "Exam Date": "01-12-2026" }, "Exam Date"), "2026-12-01");

console.log("Assessment Excel date import preserves 01-12-2026 as 2026-12-01.");