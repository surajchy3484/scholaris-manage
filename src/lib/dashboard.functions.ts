import {
  countGroups,
  countOrganizationGroups,
  isSessionStatusExcludedSchool,
  normalizeOrganizationGroup,
  schoolOrganizationGroup,
} from "./organization-groups";
import { loadDashboardAttendance, loadDashboardAttendanceHistory } from "./dashboard-data.server";
import { missingDashboardFeature, withDashboardFallback } from "./dashboard-compat";
export type { AttendanceMetric } from "./dashboard-compat";
import type { AttendanceMetric } from "./dashboard-compat";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { adminDb, requirePermission } from "./app-access.server";
import { academicDb, resolveAcademicYear } from "./academic-db.server";
import { can, canSeeSchool } from "./access-control";
import { fetchAllRows } from "./fetch-all";
import {
  sessionMetrics,
  type Cohort,
  type SessionRow,
  type StatusRow,
} from "./dashboard-analytics";

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)));
type School = { id: string; name: string; location: string; cluster_name: string | null };
type AssignmentTarget = {
  id: string;
  school_id: string;
  unit: string;
  class: string;
  division: string;
  session_count: number;
};
type Trainer = {
  id: string;
  full_name: string;
  username: string;
  school_ids: string[];
  all_schools: boolean;
};
const SESSION_UNITS = ["Unit-1", "Unit-2", "Unit-3", "Unit-4"] as const;
export const getMainDashboard = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) =>
    z
      .object({
        token: z.string().min(1),
        academicYear: z.string().optional(),
        week: date,
        attendanceRange: z.enum(["week", "all", "custom"]).optional(),
        attendanceFrom: date.optional(),
        attendanceTo: date.optional(),
        centre: z.string().max(200).optional(),
        school: z.string().uuid().optional(),
        trainer: z.string().uuid().optional(),
        class: z.string().max(60).optional(),
        division: z.string().max(60).optional(),
        unit: z.enum(["Unit-1", "Unit-2", "Unit-3", "Unit-4"]).optional(),
        session: z.string().uuid().optional(),
        from: date.optional(),
        to: date.optional(),
        status: z.string().max(40).optional(),
      })
      .refine((v) => !v.from || !v.to || v.from <= v.to, "Start date must precede end date")
      .refine(
        (v) => !v.attendanceFrom || !v.attendanceTo || v.attendanceFrom <= v.attendanceTo,
        "Attendance start date must precede end date",
      )
      .parse(value),
  )
  .handler(async ({ data }) => {
    const profile = await requirePermission(data.token, "main_dashboard", "view");
    const year = await resolveAcademicYear(data.academicYear);
    const db = await academicDb(year);
    const attendanceAllowed = can(profile, "attendance", "view");
    const attendanceRange = data.attendanceRange ?? "week";
    const sessionsAllowed = can(profile, "session_status", "view");
    const rawSchools = await fetchAllRows<School>((from, to) => {
      let q = db.from("schools").select("id,name,location,cluster_name").order("id");
      if (profile.role !== "admin" && !profile.allSchools)
        q = q.in(
          "id",
          profile.schoolIds.length ? profile.schoolIds : ["00000000-0000-0000-0000-000000000000"],
        );
      return q.range(from, to);
    });
    const schools = rawSchools.map((s) => ({ ...s, group_name: schoolOrganizationGroup(s) }));
    // Totals stay dynamic: saved clusters plus every group present on visible schools.
    const { data: clusterRows, error: clusterError } = await db
      .from("school_clusters")
      .select("name");
    const savedClusterNames = clusterError
      ? []
      : (clusterRows ?? []).map((row) => row.name as string).filter(Boolean);
    const totalGroups = countGroups([
      ...schools.map((s) => s.group_name),
      ...savedClusterNames.map(normalizeOrganizationGroup),
    ]);
    let trainers: Trainer[] = [];
    if (sessionsAllowed && profile.role === "admin") {
      trainers = await fetchAllRows<Trainer>((from, to) =>
        db
          .from("app_users")
          .select("id,full_name,username,school_ids,all_schools")
          .eq("role", "trainer")
          .eq("is_active", true)
          .order("id")
          .range(from, to),
      );
    } else if (sessionsAllowed && profile.userId) {
      trainers = [
        {
          id: profile.userId,
          full_name: profile.fullName,
          username: profile.username,
          school_ids: profile.schoolIds,
          all_schools: profile.allSchools,
        },
      ];
    }
    const trainer = data.trainer ? trainers.find((t) => t.id === data.trainer) : undefined;
    if (data.trainer && !trainer) throw new Error("Trainer access denied");
    if (data.school && !canSeeSchool(profile, data.school)) throw new Error("School access denied");
    const selected = schools.filter(
      (s) =>
        (!data.school || s.id === data.school) &&
        (!data.centre || s.group_name === data.centre) &&
        (!trainer || trainer.all_schools || trainer.school_ids.includes(s.id)),
    );
    const ids = selected.map((s) => s.id);
    const sessionIds = selected
      .filter((school) => !isSessionStatusExcludedSchool(school))
      .map((school) => school.id);
    const end = new Date(`${data.week}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 6);
    let cohorts: Cohort[] = [];
    let attendance: AttendanceMetric[] = [];
    let sessions: SessionRow[] = [];
    let statuses: StatusRow[] = [];
    let targets: AssignmentTarget[] = [];
    if (ids.length) {
      // Aggregate roster and marks in PostgreSQL; no student names or raw roster sent to browser.
      const raw = await adminDb();
      const result = await loadDashboardAttendance(raw, {
        year,
        schoolIds: ids,
        start: data.week,
        end: end.toISOString().slice(0, 10),
        class: data.class,
        division: data.division,
        includeAttendance: attendanceAllowed && attendanceRange === "week",
      });
      cohorts = result.cohorts;
      if (attendanceAllowed && attendanceRange === "week") {
        attendance = result.attendance;
      } else if (
        attendanceAllowed &&
        (attendanceRange === "all" || (data.attendanceFrom && data.attendanceTo))
      ) {
        attendance = await loadDashboardAttendanceHistory(raw, {
          schoolIds: ids,
          start: data.attendanceRange === "custom" ? (data.attendanceFrom ?? null) : null,
          end: data.attendanceRange === "custom" ? (data.attendanceTo ?? null) : null,
          class: data.class,
          division: data.division,
        });
      }
      if (sessionsAllowed && sessionIds.length) {
        const readSessions = (withActivity: boolean) =>
          fetchAllRows<SessionRow>((from, to) => {
            let q = db
              .from("sessions")
              .select(
                withActivity
                  ? "id,activity_id,school_id,unit,class,session_name,topic"
                  : "id,school_id,unit,class,session_name,topic",
              )
              .in("school_id", sessionIds)
              .order("id");
            if (data.unit) q = q.eq("unit", data.unit);
            if (data.class) q = q.eq("class", data.class);
            return q.range(from, to) as unknown as PromiseLike<{
              data: SessionRow[] | null;
              error: unknown;
            }>;
          });
        [sessions, statuses, targets] = await Promise.all([
          withDashboardFallback(
            () => readSessions(true),
            () => readSessions(false),
            (error) => missingDashboardFeature(error, "activity_id", ["42703", "PGRST204"]),
          ),
          fetchAllRows<StatusRow>((from, to) => {
            let q = db
              .from("session_division_status")
              .select("session_id,school_id,division,status,updated_at")
              .in("school_id", sessionIds)
              .order("id");
            if (data.unit) q = q.eq("unit", data.unit);
            if (data.class) q = q.eq("class", data.class);
            if (data.division !== undefined) q = q.eq("division", data.division);
            return q.range(from, to);
          }),
          fetchAllRows<AssignmentTarget>((from, to) => {
            let q = db
              .from("session_assignment_targets")
              .select("id,school_id,unit,class,division,session_count")
              .eq("academic_year", year)
              .in("school_id", sessionIds)
              .order("id");
            if (data.unit) q = q.eq("unit", data.unit);
            if (data.class) q = q.eq("class", data.class);
            return q.range(from, to);
          }),
        ]);
      }
    }
    const targetCoverage = targets
      .filter(
        (t) => data.division === undefined || t.division === "" || t.division === data.division,
      )
      .map((t) => ({
        ...t,
        school: schools.find((s) => s.id === t.school_id)?.name || t.school_id,
        materialized: sessions.filter(
          (s) => s.school_id === t.school_id && s.unit === t.unit && s.class === t.class,
        ).length,
      }));
    const relevant = sessions.filter(
      (s) => !data.session || s.id === data.session || s.activity_id === data.session,
    );
    const metrics = sessionMetrics(relevant, cohorts, statuses, {
      from: data.from,
      to: data.to,
    }).filter((s) => !data.status || s.status === data.status);
    const trainerMetrics = trainers.map((t) => {
      const owned = relevant.filter((s) => t.all_schools || t.school_ids.includes(s.school_id));
      const rows = sessionMetrics(owned, cohorts, statuses, {
        from: data.from,
        to: data.to,
      }).filter((s) => !data.status || s.status === data.status);
      return {
        id: t.id,
        name: t.full_name || t.username,
        units: SESSION_UNITS.map((unit) => {
          const unitRows = rows.filter((s) => s.unit === unit);
          return {
            unit,
            planned: unitRows.reduce((n, s) => n + s.planned, 0),
            completed: unitRows.reduce((n, s) => n + s.completed, 0),
          };
        }),
      };
    });
    return {
      year,
      schools,
      selectedSchools: selected,
      trainers: trainers.map((t) => ({ id: t.id, name: t.full_name || t.username })),
      attendanceAllowed,
      sessionsAllowed,
      cohorts,
      attendance,
      metrics,
      trainerMetrics,
      targetCoverage,
      sessionOptions: sessionMetrics(sessions, cohorts, statuses).map((s) => ({
        id: s.id,
        name: s.name,
        unit: s.unit,
      })),
      kpis: {
        ...countOrganizationGroups(selected),
        totalClusters: totalGroups.clusters,
        totalCentres: totalGroups.centres,
        students: cohorts.reduce((n, c) => n + Number(c.students), 0),
        completed: metrics.reduce((n, s) => n + s.completed, 0),
      },
    };
  });
