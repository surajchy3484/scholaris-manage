import { getAcademicYear } from "@/lib/academic-year";
import { supabase } from "@/lib/academic-data";
import { getAccessToken } from "./app-access";
import { deleteScoresForStudents, listExamScores, saveExamScore } from "./exam-scores.functions";
import { fetchAllRows } from "./fetch-all";
import type { School, Student } from "./types";

/**
 * Exam Report module — data layer.
 *
 * Scores live in `exam_scores` keyed by `exam_type`, so new exam types
 * (Final Exam, Unit Test, Midterm, Annual) and subject/year breakdowns can be
 * added later without a schema change.
 *
 * `ATTENDANCE` is stored as an exam_type too: it acts as a manual override of
 * the attendance percentage computed from the `attendance` table.
 */
export const EXAM_TYPES = ["ICA", "MCA", "FCA"] as const;
export type ExamType = (typeof EXAM_TYPES)[number];
export const ATTENDANCE_TYPE = "ATTENDANCE";

export type PerfStatus = "Excellent" | "Very Good" | "Good" | "Average" | "Needs Improvement";

export function performanceStatus(pct: number): PerfStatus {
  if (pct >= 90) return "Excellent";
  if (pct >= 75) return "Very Good";
  if (pct >= 60) return "Good";
  if (pct >= 40) return "Average";
  return "Needs Improvement";
}

export const STATUS_COLORS: Record<PerfStatus, string> = {
  Excellent: "bg-success/15 text-success border-success/30",
  "Very Good": "bg-primary/15 text-primary border-primary/30",
  Good: "bg-accent text-accent-foreground border-accent",
  Average: "bg-warm/50 text-warm-foreground border-warm",
  "Needs Improvement": "bg-destructive/15 text-destructive border-destructive/30",
};

/** Distribution buckets used by the pie chart. */
export const DISTRIBUTION_BUCKETS = ["Excellent", "Good", "Average", "Needs Improvement"] as const;

export function distributionBucket(pct: number): (typeof DISTRIBUTION_BUCKETS)[number] {
  if (pct >= 90) return "Excellent";
  if (pct >= 75) return "Good";
  if (pct >= 40) return "Average";
  return "Needs Improvement";
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return round1(values.reduce((a, b) => a + b, 0) / values.length);
}

/** Overall performance = (ICA + MCA + FCA) / 3. Missing scores count as 0. */
export function overallPerformance(
  ica: number | null,
  mca: number | null,
  fca: number | null,
): number {
  return round1(((ica ?? 0) + (mca ?? 0) + (fca ?? 0)) / 3);
}

export type StudentReport = Student & {
  academic_year?: string;
  enrollment_status?: string;
  school_name: string;
  school_code: string;
  attendance_pct: number;
  attendance_override: number | null;
  ica: number | null;
  mca: number | null;
  fca: number | null;
  performance: number;
  status: PerfStatus;
  remarks: string | null;
};

export type SchoolReport = {
  school: School;
  students: number;
  attendance: number;
  ica: number;
  mca: number;
  fca: number;
  performance: number;
  status: PerfStatus;
};

export type ExamData = {
  schools: School[];
  students: StudentReport[];
};

type EnrollmentStudent = Student & { academic_year: string; enrollment_status: string };

type ScoreRow = {
  student_id: string;
  exam_type: string;
  score: number;
  total_marks?: number | null;
  normalized_score?: number | null;
  percentage?: number | null;
  remarks: string | null;
};

export async function fetchExamData(): Promise<ExamData> {
  const [schoolRows, studentRows, attendanceRows, scoreRows] = await Promise.all([
    fetchAllRows<School>((from, to) =>
      supabase.from("schools").select("*").order("name").order("id").range(from, to),
    ),
    fetchAllRows<EnrollmentStudent>((from, to) =>
      supabase
        .from("students")
        .select(
          "id,school_id,student_code,name,class,division,roll_number,photo_url,enrollment_date,created_at,updated_at,academic_year,enrollment_status",
        )
        // The authorized proxy maps students reads to the academic_roster view.
        .order("id")
        .range(from, to)
        .returns<EnrollmentStudent[]>(),
    ),
    fetchAllRows<{ student_id: string; status: string }>((from, to) =>
      supabase.from("attendance").select("student_id,status").order("id").range(from, to),
    ),
    listExamScores({
      data: { token: getAccessToken(), academicYear: getAcademicYear() },
    }) as Promise<ScoreRow[]>,
  ]);
  const studentsRes = { data: studentRows };
  const attendanceRes = { data: attendanceRows };
  const scoresRes = { data: scoreRows };

  const schools = schoolRows;
  const schoolById = new Map(schools.map((s) => [s.id, s]));

  const attTotals = new Map<string, { present: number; total: number }>();
  for (const a of (attendanceRes.data ?? []) as { student_id: string; status: string }[]) {
    const cur = attTotals.get(a.student_id) ?? { present: 0, total: 0 };
    cur.total += 1;
    if (a.status === "present") cur.present += 1;
    attTotals.set(a.student_id, cur);
  }

  const scores = new Map<string, Map<string, ScoreRow>>();
  for (const row of (scoresRes.data ?? []) as ScoreRow[]) {
    const m = scores.get(row.student_id) ?? new Map<string, ScoreRow>();
    m.set(row.exam_type, row);
    scores.set(row.student_id, m);
  }

  const students: StudentReport[] = (studentsRes.data ?? []).map((s) => {
    const school = schoolById.get(s.school_id);
    const m = scores.get(s.id);
    const displayScore = (row: ScoreRow | undefined) =>
      row?.percentage != null ? row.percentage : (row?.score ?? null);
    const ica = displayScore(m?.get("ICA"));
    const legacyExamType = String.fromCharCode(73, 77, 70);
    const mca = displayScore(m?.get("MCA") ?? m?.get(legacyExamType));
    const fca = displayScore(m?.get("FCA"));
    const override = m?.get(ATTENDANCE_TYPE)?.score ?? null;
    const t = attTotals.get(s.id);
    const computed = t && t.total > 0 ? round1((t.present / t.total) * 100) : 0;
    const performance = overallPerformance(ica, mca, fca);
    return {
      ...s,
      school_name: school?.name ?? "—",
      school_code: school?.code ?? "—",
      attendance_override: override,
      attendance_pct: override ?? computed,
      ica,
      mca,
      fca,
      performance,
      status: performanceStatus(performance),
      remarks: m?.get("ICA")?.remarks ?? null,
    };
  });

  return { schools, students };
}

export function buildSchoolReports(data: ExamData): SchoolReport[] {
  const bySchool = new Map<string, StudentReport[]>();
  for (const student of data.students) {
    const group = bySchool.get(student.school_id);
    if (group) group.push(student);
    else bySchool.set(student.school_id, [student]);
  }
  return data.schools.map((school) => {
    const list = bySchool.get(school.id) ?? [];
    const attendance = avg(list.map((s) => s.attendance_pct));
    const ica = avg(list.filter((s) => s.ica != null).map((s) => s.ica as number));
    const mca = avg(list.filter((s) => s.mca != null).map((s) => s.mca as number));
    const fca = avg(list.filter((s) => s.fca != null).map((s) => s.fca as number));
    const performance = round1((ica + mca + fca) / 3);
    return {
      school,
      students: list.length,
      attendance,
      ica,
      mca,
      fca,
      performance,
      status: performanceStatus(performance),
    };
  });
}

export type ClassReport = {
  key: string;
  class: string;
  division: string;
  students: number;
  attendance: number;
  ica: number;
  mca: number;
  fca: number;
  performance: number;
  status: PerfStatus;
};

export function buildClassReports(students: StudentReport[]): ClassReport[] {
  const groups = new Map<string, StudentReport[]>();
  for (const s of students) {
    const key = `${s.class}|${s.division}`;
    const group = groups.get(key);
    if (group) group.push(s);
    else groups.set(key, [s]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const attendance = avg(list.map((s) => s.attendance_pct));
      const ica = avg(list.filter((s) => s.ica != null).map((s) => s.ica as number));
      const mca = avg(list.filter((s) => s.mca != null).map((s) => s.mca as number));
      const fca = avg(list.filter((s) => s.fca != null).map((s) => s.fca as number));
      const performance = round1((ica + mca + fca) / 3);
      const [cls, division] = key.split("|");
      return {
        key,
        class: cls,
        division,
        students: list.length,
        attendance,
        ica,
        mca,
        fca,
        performance,
        status: performanceStatus(performance),
      };
    })
    .sort((a, b) => {
      const na = Number(a.class);
      const nb = Number(b.class);
      if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
      return a.class.localeCompare(b.class) || a.division.localeCompare(b.division);
    });
}

/** Upsert one score row (ICA / MCA / ATTENDANCE override) for a student. */
export async function saveScore(params: {
  schoolId: string;
  studentId: string;
  examType: string;
  score: number | null;
  originalTotalMarks?: number | null;
  remarks?: string | null;
}) {
  const { schoolId, studentId, examType, score, remarks } = params;
  await saveExamScore({
    data: {
      token: getAccessToken(),
      academicYear: getAcademicYear(),
      schoolId,
      studentId,
      examType,
      score,
      originalTotalMarks: params.originalTotalMarks,
      remarks: remarks ?? null,
    },
  });
}

/** Delete every exam score belonging to the given students. */
export async function deleteScoresForStudentIds(studentIds: string[]) {
  if (studentIds.length === 0) return;
  await deleteScoresForStudents({
    data: { token: getAccessToken(), academicYear: getAcademicYear(), studentIds },
  });
}

export const CLASS_OPTIONS = Array.from({ length: 12 }, (_, i) => String(i + 1));
export const DIVISION_OPTIONS = ["A", "B", "C", "D"];

/** Shared cache across Reports and Overall Report; year changes remain isolated. */
export function examDataQueryOptions() {
  return {
    queryKey: ["exam-data", getAcademicYear()],
    queryFn: fetchExamData,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  };
}
