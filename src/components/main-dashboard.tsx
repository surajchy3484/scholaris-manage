import { ClassSessionCoverage } from "@/components/class-session-coverage";
import { TOTAL_REAP_CENTRES } from "@/lib/organization-groups";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Layers3,
  RefreshCw,
  School,
  Users,
} from "lucide-react";
import { getMainDashboard, type AttendanceMetric } from "@/lib/dashboard.functions";
import { getAccessToken } from "@/lib/app-access";
import { getAcademicYear } from "@/lib/academic-year";
import { addDays, indiaToday, percentage, weekStart } from "@/lib/dashboard-analytics";
import { useAuth } from "@/lib/auth";
import { DateRangePicker } from "@/components/date-range-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";

const units = ["Unit-1", "Unit-2", "Unit-3", "Unit-4"] as const;
const statuses = [
  "Not Planned",
  "Not Conducted",
  "Less Conducted",
  "Frequently Conducted",
  "Completed",
];
const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
const trainerPct = (completed: number, planned: number) =>
  planned ? `${((completed / planned) * 100).toFixed(2).replace(/\.00$/, "")}%` : "Not Planned";
const trainerCardAccents = [
  "border-transparent bg-dashboard-deep-teal text-dashboard-on-strong",
  "border-transparent bg-dashboard-emerald text-dashboard-on-strong",
  "border-transparent bg-dashboard-teal text-dashboard-on-strong",
  "border-transparent bg-dashboard-jade text-dashboard-on-strong",
];
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dashboard-motion-block min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="mb-4 text-lg font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}
function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; name: string }[];
}) {
  return (
    <label className="grid gap-2 text-sm font-medium text-foreground">
      {label}
      <select
        className="min-w-0 rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">All {label.toLowerCase()}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}
const sumAttendance = (rows: AttendanceMetric[]) => {
  const present = rows.reduce((n, r) => n + Number(r.present), 0),
    expected = rows.reduce((n, r) => n + Number(r.expected), 0),
    recorded = rows.reduce((n, r) => n + Number(r.recorded), 0);
  return { present, expected, recorded, percentage: percentage(present, expected) };
};
function AttendanceBars({
  rows,
  horizontal = false,
  onSchool,
  maxHeight,
  minWidth,
}: {
  rows: { name: string; present: number; expected: number; id?: string }[];
  horizontal?: boolean;
  onSchool?: (id: string) => void;
  maxHeight?: number;
  minWidth?: number;
}) {
  const inner = Math.max(220, horizontal ? rows.length * 46 : 280);
  const short = (s: string) => (s.length > 26 ? `${s.slice(0, 25)}…` : s);
  const chartData = rows.map((r) => ({ ...r, fullName: r.name, name: short(r.name) }));
  return (
    <div
      className={
        maxHeight
          ? "scrollbar-thin overflow-auto pr-1"
          : minWidth
            ? "scrollbar-thin overflow-x-auto"
            : undefined
      }
      style={maxHeight ? { maxHeight } : undefined}
    >
      <div style={{ height: inner, ...(minWidth ? { minWidth } : {}) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            layout={horizontal ? "vertical" : "horizontal"}
            margin={{ left: horizontal ? 10 : 0, right: 20, bottom: 10 }}
            accessibilityLayer
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis
              type={horizontal ? "number" : "category"}
              dataKey={horizontal ? undefined : "name"}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              stroke="var(--border)"
              allowDecimals={false}
            />
            <YAxis
              type={horizontal ? "category" : "number"}
              dataKey={horizontal ? "name" : undefined}
              width={horizontal ? 165 : 40}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              stroke="var(--border)"
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={{
                background: "var(--popover)",
                borderColor: "var(--border)",
                color: "var(--popover-foreground)",
                borderRadius: 8,
              }}
              labelStyle={{ color: "var(--popover-foreground)" }}
              labelFormatter={(value, payload) => {
                const full = (payload as { payload?: { fullName?: string } }[] | undefined)?.[0]
                  ?.payload?.fullName;
                return full ?? value;
              }}
              cursor={{ fill: "var(--muted)", fillOpacity: 0.5 }}
            />
            <Legend />
            <Bar
              dataKey="present"
              name="Students present"
              fill="var(--dashboard-emerald)"
              radius={[3, 3, 3, 3]}
              onClick={(r) => r.id && onSchool?.(r.id)}
            />
            <Bar
              dataKey="expected"
              name="Expected (recorded cohorts)"
              fill="var(--dashboard-deep-teal)"
              radius={[3, 3, 3, 3]}
              onClick={(r) => r.id && onSchool?.(r.id)}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function historicalAttendanceTimeline(rows: AttendanceMetric[], monthly: boolean) {
  const grouped = new Map<
    string,
    { present: number; expected: number; recorded: number; name: string }
  >();
  for (const row of rows) {
    const key = monthly ? row.date.slice(0, 7) : row.date;
    const group = grouped.get(key) ?? {
      present: 0,
      expected: 0,
      recorded: 0,
      name: new Date(`${monthly ? `${key}-15` : key}T12:00:00Z`).toLocaleDateString("en-IN", {
        ...(monthly
          ? { month: "short", year: "numeric" }
          : { day: "numeric", month: "short", year: "numeric" }),
        timeZone: "Asia/Kolkata",
      }),
    };
    group.present += Number(row.present);
    group.expected += Number(row.expected);
    group.recorded += Number(row.recorded);
    grouped.set(key, group);
  }
  return [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, row]) => ({
      id,
      ...row,
      hasRecords: true,
      percentage: percentage(row.present, row.expected),
    }));
}

export function MainDashboard() {
  const { ready, profile, session: authSession } = useAuth();
  const qc = useQueryClient();
  const [coverageRevision, setCoverageRevision] = useState(0);
  const refreshDashboard = () =>
    qc.invalidateQueries({
      predicate: (q) =>
        ["main-dashboard", "class-session-coverage"].includes(String(q.queryKey[0])),
    });
  const [today, setToday] = useState(indiaToday);
  const [chosenWeek, setChosenWeek] = useState("");
  const week = chosenWeek || weekStart(today);
  const [attendanceRange, setAttendanceRange] = useState<"week" | "all" | "custom">("week");
  const [attendanceFrom, setAttendanceFrom] = useState("");
  const [attendanceTo, setAttendanceTo] = useState("");
  useEffect(() => {
    const id = window.setInterval(() => setToday(indiaToday()), 30_000);
    return () => clearInterval(id);
  }, []);
  const [centre, setCentre] = useState(""),
    [school, setSchool] = useState(""),
    [trainer, setTrainer] = useState(""),
    [klass, setClass] = useState(""),
    [division, setDivision] = useState(""),
    [unit, setUnit] = useState(""),
    [session, setSession] = useState(""),
    [status, setStatus] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const year = getAcademicYear();
  const filters = {
    academicYear: year,
    week,
    attendanceRange,
    attendanceFrom: attendanceRange === "custom" ? attendanceFrom || undefined : undefined,
    attendanceTo: attendanceRange === "custom" ? attendanceTo || undefined : undefined,
    centre: centre || undefined,
    school: school || undefined,
    trainer: trainer || undefined,
    class: klass || undefined,
    division: division === "__blank__" ? "" : division || undefined,
    unit: (unit as (typeof units)[number]) || undefined,
    session: session || undefined,
    status: status || undefined,
    from: from || undefined,
    to: to || undefined,
  };
  const query = useQuery({
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryKey: ["main-dashboard", profile?.userId ?? authSession?.user, filters, coverageRevision],
    queryFn: () => getMainDashboard({ data: { ...filters, token: getAccessToken() } }),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (profile?.userId ?? authSession?.user) ? previous : undefined,
    enabled: ready,
    staleTime: 0,
    retry: false,
  });
  const d = query.data;
  const visibleTrainerMetrics = d?.trainerMetrics.filter((t) => !trainer || t.id === trainer) ?? [];
  const daily = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(week, i),
      rows = d?.attendance.filter((r) => r.date === date) ?? [];
    return {
      id: date,
      name: new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "Asia/Kolkata",
      }),
      ...sumAttendance(rows),
      hasRecords: rows.length > 0,
    };
  });
  const customRangeDays =
    attendanceFrom && attendanceTo
      ? Math.floor(
          (Date.parse(`${attendanceTo}T00:00:00Z`) - Date.parse(`${attendanceFrom}T00:00:00Z`)) /
            86_400_000,
        ) + 1
      : 0;
  const monthlyAttendance = attendanceRange === "all" || customRangeDays > 90;
  const attendanceTimeline =
    attendanceRange === "week"
      ? daily
      : historicalAttendanceTimeline(d?.attendance ?? [], monthlyAttendance);
  const attendanceRangeReady =
    attendanceRange !== "custom" ||
    Boolean(attendanceFrom && attendanceTo && attendanceFrom <= attendanceTo);
  const schoolRows =
    d?.selectedSchools.map((s) => ({
      id: s.id,
      name: s.name,
      ...sumAttendance(d.attendance.filter((r) => r.school_id === s.id)),
    })) ?? [];
  const weekly = sumAttendance(d?.attendance ?? []);
  const attendanceLabel =
    attendanceRange === "week"
      ? "Weekly"
      : attendanceRange === "all"
        ? "All-history"
        : "Selected-date";
  const historicalCohorts = new Map<
    string,
    { school_id: string; class: string; division: string; students: number }
  >();
  for (const row of d?.attendance ?? []) {
    const key = JSON.stringify([row.school_id, row.class, row.division]);
    if (!historicalCohorts.has(key))
      historicalCohorts.set(key, {
        school_id: row.school_id,
        class: row.class,
        division: row.division,
        students: 0,
      });
  }
  const attendanceCohorts =
    attendanceRange === "week" ? (d?.cohorts ?? []) : [...historicalCohorts.values()];
  const centres = [...new Set(d?.schools.map((s) => s.group_name) ?? [])].sort();
  const classes = [
    ...new Set([
      "5",
      "6",
      "7",
      "8",
      "9",
      ...(d?.cohorts.map((c) => c.class) ?? []),
      ...(d?.attendance.map((row) => row.class) ?? []),
    ]),
  ].sort();
  const divisions = [
    ...new Set([
      ...(d?.cohorts.map((c) => c.division || "__blank__") ?? []),
      ...(d?.attendance.map((row) => row.division || "__blank__") ?? []),
    ]),
  ].sort();
  return (
    <div
      aria-busy={query.isFetching}
      className="space-y-6 rounded-2xl bg-background p-4 text-foreground sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-dashboard-emerald">
            Reach Education Action Program
          </p>
          <h1 className="mt-1 text-3xl font-bold">Main Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">Attendance and STEM delivery</p>
        </div>
        <Button
          variant="outline"
          onClick={() => void refreshDashboard()}
          disabled={query.isFetching}
        >
          <RefreshCw className={query.isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          Refresh
        </Button>
      </div>
      <section
        aria-labelledby="dashboard-scope-heading"
        className="dashboard-motion-block rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
      >
        <div className="mb-4">
          <h2 id="dashboard-scope-heading" className="text-base font-semibold">
            Filter by scope
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose a centre, school, class, or division to focus the dashboard.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Filter
            label="Clusters / REAP Centres"
            value={centre}
            onChange={(v) => {
              setCentre(v);
              setSchool("");
              setDivision("");
              setSession("");
            }}
            options={centres.map((id) => ({ id, name: id }))}
          />
          <Filter
            label="Schools"
            value={school}
            onChange={(v) => {
              setSchool(v);
              setDivision("");
              setSession("");
            }}
            options={(d?.schools ?? [])
              .filter((s) => !centre || s.group_name === centre)
              .map((s) => ({ id: s.id, name: s.name }))}
          />
          <Filter
            label="Classes"
            value={klass}
            onChange={(v) => {
              setClass(v);
              setDivision("");
            }}
            options={classes.map((id) => ({ id, name: id }))}
          />
          <Filter
            label="Divisions / sections"
            value={division}
            onChange={setDivision}
            options={divisions.map((id) => ({ id, name: id === "__blank__" ? "No division" : id }))}
          />
        </div>
      </section>
      {query.error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
        >
          {query.error.message}{" "}
          <button className="underline" onClick={() => void refreshDashboard()}>
            Retry
          </button>
          <button
            className="ml-4 underline"
            onClick={() => {
              setCentre("");
              setSchool("");
              setTrainer("");
              setDivision("");
              setUnit("");
              setSession("");
              setStatus("");
              setFrom("");
              setTo("");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : !d ? (
        <p role="status" className="p-12 text-center">
          Loading authorized dashboard data…
        </p>
      ) : (
        <>
          <section aria-labelledby="dashboard-overview-heading" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="dashboard-overview-heading" className="text-lg font-semibold">
                  Dashboard overview
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Key totals for the selected scope
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  label: "Clusters",
                  value: d.kpis.clusters,
                  note: `Of ${d.kpis.totalClusters} organizational clusters · selected scope`,
                  icon: Layers3,
                  cardClass: "bg-dashboard-deep-teal text-dashboard-on-strong",
                  mutedClass: "text-dashboard-on-strong-muted",
                  iconClass: "bg-dashboard-on-strong/15 text-dashboard-on-strong",
                },
                {
                  label: "Total REAP Centres",
                  value: TOTAL_REAP_CENTRES,
                  note: "Organization-wide · separate from clusters",
                  icon: School,
                  cardClass: "bg-dashboard-emerald text-dashboard-on-strong",
                  mutedClass: "text-dashboard-on-strong-muted",
                  iconClass: "bg-dashboard-on-strong/15 text-dashboard-on-strong",
                },
                {
                  label: "Enrolled Students",
                  value: d.kpis.students,
                  note: "Selected academic-year roster",
                  icon: Users,
                  cardClass: "bg-dashboard-teal text-dashboard-on-strong",
                  mutedClass: "text-dashboard-on-strong-muted",
                  iconClass: "bg-dashboard-on-strong/15 text-dashboard-on-strong",
                },
                {
                  label: "Sessions Completed",
                  value: d.sessionsAllowed ? d.kpis.completed : "—",
                  note: "School / class / division deliveries",
                  icon: CheckCircle2,
                  cardClass: "bg-dashboard-jade text-dashboard-on-strong",
                  mutedClass: "text-dashboard-on-strong-muted",
                  iconClass: "bg-dashboard-on-strong/15 text-dashboard-on-strong",
                },
              ].map(({ label, value, note, icon: Icon, cardClass, mutedClass, iconClass }) => (
                <div
                  key={label}
                  className={`dashboard-motion-block min-h-40 rounded-2xl border border-transparent p-5 shadow-sm ${cardClass}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className={`text-sm font-semibold ${mutedClass}`}>{label}</p>
                    <div className={`grid size-10 shrink-0 place-items-center rounded-xl ${iconClass}`}>
                      <Icon aria-hidden="true" className="size-5" />
                    </div>
                  </div>
                  <p className="my-2 text-4xl font-bold">
                    {typeof value === "number" ? value.toLocaleString() : value}
                  </p>
                  <p className={`text-xs ${mutedClass}`}>{note}</p>
                </div>
              ))}
            </div>
          </section>
          {d.attendanceAllowed ? (
            <>
              <div className="dashboard-motion-block flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div>
                  <h2 className="text-xl font-semibold">
                    {attendanceRange === "week"
                      ? "Weekly Attendance"
                      : attendanceRange === "all"
                        ? "Attendance History · All Dates"
                        : "Attendance History · Selected Dates"}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {attendanceRange === "week"
                      ? "Review attendance totals for a selected week."
                      : attendanceRange === "all"
                        ? "Review recorded attendance across every academic year."
                        : monthlyAttendance
                          ? "Review attendance by month across the selected date range."
                          : "Review attendance by date across the selected date range."}
                  </p>
                </div>
                <div className="grid w-full min-w-0 gap-3 sm:w-auto sm:min-w-[20rem]">
                  <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                    Attendance period
                    <Select
                      value={attendanceRange}
                      onValueChange={(value) =>
                        setAttendanceRange(value as "week" | "all" | "custom")
                      }
                    >
                      <SelectTrigger aria-label="Attendance period" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="week">Selected week</SelectItem>
                        <SelectItem value="all">All history</SelectItem>
                        <SelectItem value="custom">Choose dates</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  {attendanceRange === "week" && (
                    <div
                      className="flex flex-wrap items-end gap-2"
                      role="group"
                      aria-label="Weekly attendance controls"
                    >
                      <Button
                        variant="outline"
                        aria-label="Previous week"
                        onClick={() => setChosenWeek(addDays(week, -7))}
                      >
                        <ChevronLeft size={16} />
                      </Button>
                      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                        Week containing
                        <input
                          aria-label="Week containing"
                          type="date"
                          value={week}
                          onChange={(e) =>
                            e.target.value && setChosenWeek(weekStart(e.target.value))
                          }
                          className="rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                        />
                      </label>
                      <Button
                        variant="outline"
                        aria-label="Next week"
                        onClick={() => setChosenWeek(addDays(week, 7))}
                      >
                        <ChevronRight size={16} />
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setToday(indiaToday());
                          setChosenWeek("");
                        }}
                      >
                        Current week
                      </Button>
                    </div>
                  )}
                  {attendanceRange === "custom" && (
                    <DateRangePicker
                      from={attendanceFrom}
                      to={attendanceTo}
                      onFromChange={(value) => {
                        setAttendanceFrom(value);
                        if (attendanceTo && value > attendanceTo) setAttendanceTo("");
                      }}
                      onToChange={setAttendanceTo}
                    />
                  )}
                </div>
              </div>
              {!attendanceRangeReady ? (
                <p
                  role="status"
                  className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground"
                >
                  Choose both a start date and an end date to view attendance.
                </p>
              ) : (
                <>
                  <div className="grid gap-5 xl:grid-cols-2">
                    <Panel
                      title={`${attendanceLabel} attendance by ${attendanceRange === "week" || !monthlyAttendance ? "date" : "month"}`}
                    >
                      <p className="mb-3 text-sm text-muted-foreground">
                        Weighted attendance for this period:{" "}
                        <strong className="text-dashboard-emerald">{pct(weekly.percentage)}</strong>
                      </p>
                      <AttendanceBars
                        rows={attendanceTimeline}
                        {...(attendanceRange !== "week"
                          ? { minWidth: Math.max(760, attendanceTimeline.length * 46) }
                          : {})}
                      />
                      <div className="grid gap-2 text-sm">
                        {attendanceTimeline.map((r) => (
                          <div
                            key={r.id}
                            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border/70 py-2"
                          >
                            <span className="text-muted-foreground">{r.name}</span>
                            <span className="text-right font-medium tabular-nums">
                              {r.hasRecords
                                ? `${r.present} / ${r.expected} · ${pct(r.percentage)} · ${r.expected - r.recorded} unmarked`
                                : "Attendance Not Recorded"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </Panel>
                    <Panel title={`School-wise ${attendanceLabel} Attendance`}>
                      <p className="mb-2 text-xs text-muted-foreground">
                        {schoolRows.length} schools · scroll inside the chart to see all
                      </p>
                      <div
                        className="h-[280px] overflow-y-auto overscroll-contain"
                        tabIndex={0}
                        role="region"
                        aria-label="School attendance chart; scroll to see all schools"
                      >
                        <AttendanceBars rows={schoolRows} horizontal onSchool={setSchool} />
                      </div>
                      <div className="mt-3 max-h-48 overflow-auto">
                        {schoolRows.map((s) => (
                          <button
                            key={s.id}
                            onClick={() => {
                              setSchool(s.id);
                              setDivision("");
                            }}
                            className="flex w-full justify-between gap-3 border-b border-border/70 py-3 text-left text-sm hover:text-primary"
                          >
                            <span>{s.name}</span>
                            <span>
                              {s.expected
                                ? `${s.present} / ${s.expected} · ${pct(s.percentage)}`
                                : "Attendance Not Recorded"}
                            </span>
                          </button>
                        ))}
                      </div>
                    </Panel>
                  </div>
                  {school && (
                    <Panel title="Class-wise and division-wise attendance">
                      <div className="overflow-auto">
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr>
                              <th>Class</th>
                              <th>Division</th>
                              <th>Present</th>
                              <th>Expected</th>
                              <th>Attendance</th>
                            </tr>
                          </thead>
                          <tbody>
                            {attendanceCohorts
                              .filter((c) => c.school_id === school)
                              .map((c) => {
                                const n = sumAttendance(
                                  d.attendance.filter(
                                    (r) =>
                                      r.school_id === school &&
                                      r.class === c.class &&
                                      r.division === c.division,
                                  ),
                                );
                                return (
                                  <tr key={`${c.class}/${c.division}`} className="border-t">
                                    <td className="py-2">{c.class}</td>
                                    <td>{c.division || "No division"}</td>
                                    <td>{n.present}</td>
                                    <td>{n.expected || "—"}</td>
                                    <td>
                                      {n.expected ? pct(n.percentage) : "Attendance Not Recorded"}
                                    </td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    </Panel>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Expected uses the selected academic-year roster for a week, or each record’s own
                    academic-year roster for historical dates. Totals add student-days; days without
                    attendance marks are excluded, not treated as absent. This is recorded-cohort
                    coverage, not a scheduled-school-days rate.
                  </p>
                </>
              )}
            </>
          ) : (
            <Panel title="Weekly Attendance">
              <p>Attendance access is not assigned to your account.</p>
            </Panel>
          )}
          {d.sessionsAllowed ? (
            <>
              <section
                aria-labelledby="session-filters-heading"
                className="dashboard-motion-block rounded-2xl border border-dashboard-emerald/25 bg-dashboard-emerald/5 p-4 shadow-sm dark:border-dashboard-emerald/30 dark:bg-dashboard-deep-teal/15"
              >
                <div className="mb-4">
                  <h2 id="session-filters-heading" className="text-base font-semibold text-foreground">
                    Filter session delivery
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Focus the view by school, class, division, trainer, unit, session, status, or update date.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Filter
                    label="Trainers"
                    value={trainer}
                    onChange={(v) => {
                      setTrainer(v);
                      setSession("");
                    }}
                    options={d.trainers}
                  />
                  <Filter
                    label="Units"
                    value={unit}
                    onChange={(v) => {
                      setUnit(v);
                      setSession("");
                    }}
                    options={units.map((id) => ({ id, name: id }))}
                  />
                  <Filter
                    label="Sessions"
                    value={session}
                    onChange={setSession}
                    options={d.sessionOptions.map((s) => ({
                      id: s.id,
                      name: `${s.unit}: ${s.name} (${s.id.slice(0, 8)})`,
                    }))}
                  />
                  <Filter
                    label="Session status"
                    value={status}
                    onChange={setStatus}
                    options={statuses.map((id) => ({ id, name: id }))}
                  />
                  <label className="grid gap-2 text-sm font-medium text-foreground">
                    Completion updated from
                    <input
                      type="date"
                      value={from}
                      onChange={(e) => {
                        setFrom(e.target.value);
                        if (to && e.target.value > to) setTo("");
                      }}
                      className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
                    />
                  </label>
                  <label className="grid gap-2 text-sm font-medium text-foreground">
                    Completion updated to
                    <input
                      type="date"
                      value={to}
                      min={from}
                      onChange={(e) => setTo(e.target.value)}
                      className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
                    />
                  </label>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setCentre("");
                      setClass("");
                      setSchool("");
                      setDivision("");
                      setTrainer("");
                      setUnit("");
                      setSession("");
                      setStatus("");
                      setFrom("");
                      setTo("");
                    }}
                  >
                    Reset filters
                  </Button>
                </div>
              </section>
              <Panel title="Unit-wise Session Completion">
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[42rem] text-left text-sm">
                    <thead className="bg-dashboard-deep-teal text-dashboard-on-strong">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-left font-semibold">
                          Unit
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-semibold">
                          Planned
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-semibold">
                          Completed
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-semibold">
                          Remaining
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-semibold">
                          Completion
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {units
                        .filter((u) => !unit || u === unit)
                        .map((u) => {
                          const rows = d.metrics.filter((s) => s.unit === u),
                            totalPlanned = rows.reduce((n, s) => n + s.totalPlanned, 0),
                            na = rows.reduce((n, s) => n + s.na, 0),
                            planned = totalPlanned - na,
                            completed = rows.reduce((n, s) => n + s.completed, 0),
                            remaining = totalPlanned - completed - na;
                          return (
                            <tr
                              key={u}
                              className="border-t border-border odd:bg-card even:bg-muted/30 transition-colors hover:bg-dashboard-emerald/5"
                            >
                              <th scope="row" className="px-4 py-3 font-semibold text-foreground">
                                {u}
                              </th>
                              <td className="px-4 py-3 text-right font-medium tabular-nums">
                                {planned}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold tabular-nums">
                                {completed}
                              </td>
                              <td className="px-4 py-3 text-right font-medium tabular-nums">
                                {remaining}
                              </td>
                              <td className="px-4 py-3 text-right">
                                {planned > 0 ? (
                                  <span className="inline-flex min-w-24 justify-center rounded-full bg-dashboard-emerald/10 px-3 py-1 font-semibold text-dashboard-emerald">
                                    {pct(percentage(completed, planned))}
                                  </span>
                                ) : (
                                  <span className="inline-flex min-w-24 justify-center rounded-full bg-muted px-3 py-1 font-medium text-muted-foreground">
                                    Not Planned
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <ClassSessionCoverage
                dashboard={{
                  klass,
                  centre,
                  trainer,
                  school,
                  unit,
                  revision: JSON.stringify(filters),
                  setClass: (value) => {
                    setClass(value);
                    setDivision("");
                    setSession("");
                  },
                  setCentre: (value) => {
                    setCentre(value);
                    setSchool("");
                    setDivision("");
                    setSession("");
                  },
                  setTrainer: (value) => {
                    setTrainer(value);
                    setSession("");
                  },
                  onFilterChange: () => setCoverageRevision((value) => value + 1),
                  refresh: refreshDashboard,
                }}
              />
              <Panel title="Trainer-wise Session Completion">
                <p className="mb-3 text-xs text-muted-foreground">
                  Based on current school assignments, not who last edited a status. NA sessions are
                  excluded from planned and completion calculations. Shared schools may appear for
                  multiple trainers; these rows are not additive.
                </p>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleTrainerMetrics.map((t, trainerIndex) => (
                    <article
                      key={t.id}
                      className={`dashboard-motion-block overflow-hidden rounded-2xl border p-4 shadow-sm ${trainerCardAccents[trainerIndex % trainerCardAccents.length]}`}
                    >
                      <div className="mb-3 flex items-center justify-between gap-3 border-b border-current/10 pb-3">
                        <button
                          className="truncate text-left text-base font-semibold text-dashboard-on-strong hover:underline"
                          onClick={() => setTrainer(t.id)}
                        >
                          {t.name}
                        </button>
                        <span className="shrink-0 rounded-full bg-background/70 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                          {t.units.filter((u) => !unit || u.unit === unit).length} units
                        </span>
                      </div>
                      <div className="overflow-hidden rounded-xl border border-border/70 bg-background/75">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-muted/60 text-xs text-muted-foreground">
                            <tr>
                              <th className="px-3 py-2 font-medium">Unit</th>
                              <th className="px-3 py-2 text-right font-medium">Planned</th>
                              <th className="px-3 py-2 text-right font-medium">Completed</th>
                              <th className="px-3 py-2 text-right font-medium">Completion</th>
                            </tr>
                          </thead>
                          <tbody>
                            {t.units
                              .filter((u) => !unit || u.unit === unit)
                              .map((u) => (
                                <tr key={`${t.id}-${u.unit}`} className="border-t border-border/60">
                                  <td className="px-3 py-2.5 font-medium">{u.unit}</td>
                                  <td className="px-3 py-2.5 text-right">{u.planned}</td>
                                  <td className="px-3 py-2.5 text-right">{u.completed}</td>
                                  <td className="px-3 py-2.5 text-right font-medium">
                                    {trainerPct(u.completed, u.planned)}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </article>
                  ))}
                </div>
                {!visibleTrainerMetrics.length && (
                  <p className="py-5 text-muted-foreground">
                    No active trainers in the authorized scope.
                  </p>
                )}
              </Panel>
              <details className="dashboard-motion-block rounded-xl border border-dashboard-emerald/30 bg-dashboard-emerald/5 p-4 text-xs text-muted-foreground dark:border-dashboard-emerald/30 dark:bg-dashboard-deep-teal/20">
                <summary className="cursor-pointer font-semibold">
                  Calculation rules and data coverage
                </summary>
                <h3 className="mt-4 font-semibold">Stored assignment targets</h3>
                <p className="mt-1">
                  These are unit/class activity counts. Differences require plan reconciliation;
                  historical session rows are retained.
                </p>
                <div className="mt-2 max-h-48 overflow-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr>
                        <th>School / Unit / Class / Division</th>
                        <th>Target activities</th>
                        <th>Existing activities</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.targetCoverage.map((t) => (
                        <tr key={t.id} className="border-t">
                          <td className="py-2">
                            {t.school} · {t.unit} · {t.class} · {t.division || "All divisions"}
                          </td>
                          <td>{t.session_count}</td>
                          <td>
                            {t.materialized}
                            {t.materialized !== t.session_count ? " — reconcile" : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!d.targetCoverage.length && (
                    <p>
                      No explicit unit/class targets in this scope. Existing session assignments
                      remain the delivery-plan source.
                    </p>
                  )}
                </div>

                <p className="mt-3">
                  One planned delivery is an existing school/class session paired with each division
                  in the selected academic-year roster. Existing unit count targets cannot identify
                  which specific activity was planned; this dashboard does not distribute those
                  counts across invented activities. Completion uses the latest saved division
                  status. No roster means Not Planned.
                </p>
                <p className="mt-2">
                  The KPI, unit delivery table and trainer table retain their existing delivery
                  counts. Class-wise Session Completion uses the shared class catalogue and counts
                  each eligible school once, using the shared class, centre, school and trainer
                  filters.
                </p>
                <p className="mt-2">
                  The delivery-table date filters refer to status update timestamps in UTC, not
                  delivery dates. With a date filter, remaining plan includes completions outside
                  the selected period. Status updates are snapshots, so this is not a historical
                  as-of report. Centres use stored school clusters; no centre-active flag,
                  coordinator role, trainer delivery assignment or profile photo field exists in the
                  current schema.
                </p>
              </details>
            </>
          ) : (
            <Panel title="Session-wise Completion">
              <p>Session Status access is not assigned to your account.</p>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
