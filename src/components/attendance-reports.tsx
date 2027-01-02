import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import { BarChart3 } from "lucide-react";

import { supabase } from "@/lib/academic-data";
import { fetchAllRows } from "@/lib/fetch-all";
import {
  attendanceReportStartDate,
  averageRecordedAttendance,
  normalizeAttendanceReportRange,
  summarizeAttendanceByStudent,
} from "@/lib/attendance-report";
import type { Student, AttendanceRecord } from "@/lib/types";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type View = "student" | "class";

export function AttendanceReports({
  schoolId,
  students,
}: {
  schoolId: string;
  students: Student[];
}) {
  const search = useSearch({ from: "/schools/$schoolId" });
  const navigate = useNavigate({ from: "/schools/$schoolId" });
  const range = normalizeAttendanceReportRange(search.attendancePeriod);
  const [view, setView] = useState<View>("student");
  const from = useMemo(() => attendanceReportStartDate(range), [range]);

  const {
    data: records = [],
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ["attendance-range", schoolId, from ?? "all-time", range],
    queryFn: async () => {
      const rows = await fetchAllRows<Omit<AttendanceRecord, "status"> & { status: string }>(
        (start, end) => {
          let query = supabase.from("attendance").select("*").eq("school_id", schoolId);
          if (from) query = query.gte("date", from);
          return query.order("id").range(start, end);
        },
      );
      return rows.map((row) => ({
        ...row,
        status: row.status as AttendanceRecord["status"],
      }));
    },
  });

  const setRange = (value: string) => {
    void navigate({
      search: (previous) => ({
        ...previous,
        attendancePeriod: normalizeAttendanceReportRange(value),
      }),
    });
  };

  const summaries = summarizeAttendanceByStudent(records);
  const studentRows = students.map((s) => {
    const { present, total } = summaries.get(s.id) ?? { present: 0, total: 0 };
    return {
      s,
      present,
      absent: total - present,
      total,
      pct: total ? Math.round((present / total) * 100) : 0,
    };
  });

  const classGroups = new Map<string, typeof studentRows>();
  studentRows.forEach((row) => {
    const k = `${row.s.class}-${row.s.division}`;
    if (!classGroups.has(k)) classGroups.set(k, []);
    classGroups.get(k)!.push(row);
  });

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-32 flex-1 space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Report period</label>
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All time</SelectItem>
              <SelectItem value="daily">Today</SelectItem>
              <SelectItem value="weekly">This week</SelectItem>
              <SelectItem value="monthly">This month</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-32 flex-1 space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Grouped by</label>
          <Select value={view} onValueChange={(v) => setView(v as View)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="student">Student</SelectItem>
              <SelectItem value="class">Class &amp; Division</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <BarChart3 className="h-4 w-4" />
          {isPending
            ? "Loading records…"
            : isError
              ? "Unable to load records"
              : `${records.length} records`}
        </div>
      </Card>

      {isPending ? (
        <Card className="p-4">
          <p role="status">Loading attendance records…</p>
        </Card>
      ) : isError ? (
        <Card className="p-4">
          <p role="alert">
            Unable to load attendance records:{" "}
            {error instanceof Error ? error.message : "Try again."}
          </p>
        </Card>
      ) : view === "student" ? (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Div</TableHead>
                <TableHead className="text-right">Present</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">%</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {studentRows.map(({ s, present, absent, pct }) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <div className="font-medium">{s.name}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      {s.student_code}
                    </div>
                  </TableCell>
                  <TableCell>{s.class}</TableCell>
                  <TableCell>{s.division}</TableCell>
                  <TableCell className="text-right text-success">{present}</TableCell>
                  <TableCell className="text-right text-destructive">{absent}</TableCell>
                  <TableCell className="text-right font-semibold">{pct}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Class · Division</TableHead>
                <TableHead className="text-right">Students</TableHead>
                <TableHead className="text-right">Present</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">Avg %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...classGroups.entries()].map(([k, rows]) => {
                const present = rows.reduce((n, r) => n + r.present, 0);
                const absent = rows.reduce((n, r) => n + r.absent, 0);
                const avg = averageRecordedAttendance(rows);
                return (
                  <TableRow key={k}>
                    <TableCell className="font-medium">Class {k.replace("-", " · Div ")}</TableCell>
                    <TableCell className="text-right">{rows.length}</TableCell>
                    <TableCell className="text-right text-success">{present}</TableCell>
                    <TableCell className="text-right text-destructive">{absent}</TableCell>
                    <TableCell className="text-right font-semibold">{avg}%</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        {from
          ? `Showing data since ${format(parseISO(from), "PPP")}. `
          : "Showing all recorded attendance dates. "}
        Only students with at least one record contribute to averages.
      </p>
    </div>
  );
}
