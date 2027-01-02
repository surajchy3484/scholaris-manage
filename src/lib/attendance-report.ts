import { format, startOfMonth, startOfWeek } from "date-fns";

export type AttendanceReportRange = "all" | "daily" | "weekly" | "monthly";

export function normalizeAttendanceReportRange(value: string): AttendanceReportRange {
  switch (value) {
    case "daily":
    case "weekly":
    case "monthly":
    case "all":
      return value;
    default:
      return "all";
  }
}

export function attendanceReportStartDate(
  range: AttendanceReportRange,
  today = new Date(),
): string | null {
  if (range === "all") return null;
  if (range === "daily") return format(today, "yyyy-MM-dd");
  if (range === "weekly") return format(startOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd");
  return format(startOfMonth(today), "yyyy-MM-dd");
}

export type AttendanceStudentSummary = { present: number; total: number };

export function summarizeAttendanceByStudent(
  records: readonly { student_id: string; status: string }[],
): Map<string, AttendanceStudentSummary> {
  const summaries = new Map<string, AttendanceStudentSummary>();
  for (const record of records) {
    const summary = summaries.get(record.student_id) ?? { present: 0, total: 0 };
    summary.total++;
    if (record.status === "present") summary.present++;
    summaries.set(record.student_id, summary);
  }
  return summaries;
}

export function averageRecordedAttendance(rows: readonly { total: number; pct: number }[]): number {
  const recorded = rows.filter((row) => row.total > 0);
  if (!recorded.length) return 0;
  return Math.round(recorded.reduce((sum, row) => sum + row.pct, 0) / recorded.length);
}
