import { clickerImportPayload } from "@/lib/clicker-import-payload";
import { getAcademicYear } from "@/lib/academic-year";
import {
  fetchExamTypes,
  normalizeClass,
  normalizeExam,
  bankKey,
  answerColumn,
} from "@/lib/question-bank";
import { useAuth } from "@/lib/auth";
import { clickerFacets, listClickerQuestionKeys } from "@/lib/performance.functions";
import { getAccessToken } from "@/lib/app-access";
import type { Question } from "@/lib/master";
import { useMasterPage } from "@/hooks/use-master-page";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";

import { supabase } from "@/lib/academic-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DataGrid, type GridColumn } from "@/components/data-grid";
import { ClickerDialog } from "@/components/master/clicker-dialog";
import { SheetImportDialog, pick, type ParsedBase } from "@/components/master/sheet-import-dialog";
import {
  clickerQuestionColumns,
  deleteRowsByIds,
  fetchEvaluationAssessments,
  fetchClickerRecords,
  fetchQuestions,
  type ClickerRecord,
  insertRows,
  updateRowsByIds,
} from "@/lib/master";
import { clickerSample } from "@/lib/sample-templates";
import { RequireModule } from "@/components/require-module";
import { fetchAllRows } from "@/lib/fetch-all";
import { createStudentFromClicker } from "@/lib/performance.functions";
import { formatScore, normalizeScore } from "@/lib/score-normalization";

export const Route = createFileRoute("/clicker")({
  head: () => ({
    meta: [
      { title: "Clicker Data — SchoolRise" },
      {
        name: "description",
        content:
          "Import, edit and export clicker responses with automatically detected question columns.",
      },
      { property: "og:title", content: "Clicker Data — SchoolRise" },
      {
        property: "og:description",
        content: "Student clicker responses with dynamic question columns and inline editing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <RequireModule module="clicker">
      <ClickerPage />
    </RequireModule>
  ),
});

type ParsedClicker = ParsedBase & {
  exam_type: string;
  assessment_id: string | null;
  keypad_id: string;
  student_id: string | null;
  student_name: string;
  roll_number: string | null;
  class: string | null;
  section: string | null;
  team: string | null;
  score: number;
  correct_rate: number;
  ranking: number | null;
  answers: Record<string, string>;
  _existingId?: string | null;
  _importSaved?: boolean;
  _match?: "matched" | "create" | "created" | "update" | "unmatched" | "duplicate";
};

function sameValue(left: string | null | undefined, right: string | null | undefined) {
  const normalize = (value: string | null | undefined) =>
    (value ?? "")
      .trim()
      .toLowerCase()
      .replace(/^class\s*/, "")
      .replace(/^section\s*/, "");
  return normalize(left) === normalize(right);
}

function normalizeAssessmentId(value: string | null | undefined) {
  return (value ?? "").trim().toUpperCase();
}

function assessmentIdFromFilename(filename: string) {
  const match = filename.match(/^(.+?)_(?:ICA|MCA|FCA)(?:_|\.)/i);
  return match?.[1]?.trim() ?? "";
}

function resolveAssessmentId(
  row: ParsedClicker,
  available: Awaited<ReturnType<typeof fetchEvaluationAssessments>>,
) {
  const assessmentId = normalizeAssessmentId(row.assessment_id);
  if (assessmentId) {
    const exact = available.find(
      (assessment) => normalizeAssessmentId(assessment.assessment_id) === assessmentId,
    );
    if (!exact) return null;
    if (
      normalizeExam(exact.exam_type) !== normalizeExam(row.exam_type) ||
      normalizeClass(exact.class) !== normalizeClass(row.class) ||
      (row.section && exact.section && !sameValue(exact.section, row.section))
    )
      return null;
    return exact.assessment_id;
  }
  const matches = available.filter(
    (a) =>
      normalizeExam(a.exam_type) === normalizeExam(row.exam_type) &&
      normalizeClass(a.class) === normalizeClass(row.class) &&
      (!row.section || !a.section || sameValue(a.section, row.section)),
  );
  const uniqueIds = [...new Set(matches.map((match) => match.assessment_id))];
  return uniqueIds.length === 1 ? uniqueIds[0] : null;
}

type StudentLookup = {
  id: string;
  student_code: string;
  name: string;
  roll_number: string;
  class: string;
  division: string;
  school_id: string;
};

function normalizeMatch(value: string | null | undefined) {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^class\s*/, "")
    .replace(/^section\s*/, "")
    .replace(/\s+/g, " ");
}

async function fetchStudentLookup(schoolIds: string[]) {
  const entries = await Promise.all(
    schoolIds.map(async (schoolId) => {
      const rows = await fetchAllRows<StudentLookup>((from, to) =>
        supabase
          .from("students")
          .select("id,student_code,name,roll_number,class,division,school_id")
          .eq("school_id", schoolId)
          .order("id")
          .range(from, to),
      );
      return [schoolId, rows] as const;
    }),
  );
  return new Map(entries);
}

/**
 * Student Master is the identity source. Student ID (internal id or the
 * printed student code) wins; otherwise Name + Roll + Class + Section must
 * point to exactly one student in the assessment's school. Never guesses.
 */
function resolveStudentId(row: ParsedClicker, students: StudentLookup[]) {
  const sid = normalizeMatch(row.student_id);
  if (sid) {
    const hit = students.find(
      (s) => s.id.toLowerCase() === sid || normalizeMatch(s.student_code) === sid,
    );
    if (hit) return hit.id;
    // A stale Student ID should not block a safe fallback match using the
    // unique Roll Number + Class + Section identity below.
  }
  const name = normalizeMatch(row.student_name);
  const roll = normalizeMatch(row.roll_number);
  const cls = normalizeMatch(row.class);
  const section = normalizeMatch(row.section);
  if (!name && !roll) return null;
  const matches = students.filter((student) => {
    if (name && normalizeMatch(student.name) !== name) return false;
    if (roll && normalizeMatch(student.roll_number) !== roll) return false;
    if (cls && normalizeMatch(student.class) !== cls) return false;
    if (section && normalizeMatch(student.division) !== section) return false;
    return true;
  });
  if (matches.length === 1) return matches[0].id;

  // Roll Number is unique within a school/class/section. Use it as a safe
  // fallback when the spreadsheet contains a different name spelling or
  // punctuation from Student Master.
  if (roll && cls && section) {
    const rollMatches = students.filter(
      (student) =>
        normalizeMatch(student.roll_number) === roll &&
        normalizeMatch(student.class) === cls &&
        normalizeMatch(student.division) === section,
    );
    if (rollMatches.length === 1) return rollMatches[0].id;
  }
  return null;
}

/**
 * Links every parsed row to an assessment and a Student Master record, and
 * flags rows that would update an existing result or repeat one in the file.
 * Unmatched rows get an error so they can be reviewed and are never imported.
 */
async function linkStudents(
  rows: ParsedClicker[],
  available: Awaited<ReturnType<typeof fetchEvaluationAssessments>>,
): Promise<ParsedClicker[]> {
  for (const row of rows) {
    if (row.errors.length) continue;
    const aid = resolveAssessmentId(row, available);
    if (!aid) {
      row.errors.push(
        row.assessment_id
          ? `Assessment ID "${row.assessment_id}" was not found or does not match Exam Type ${row.exam_type}, Class ${row.class ?? "—"}, Section ${row.section ?? "—"}`
          : `No unique assessment for ${row.exam_type}, Class ${row.class ?? "—"}, Section ${row.section ?? "—"}`,
      );
      row._match = "unmatched";
    }
    row.assessment_id = aid;
  }
  const byAid = new Map(available.map((a) => [a.assessment_id, a]));
  const aids = [...new Set(rows.map((r) => r.assessment_id).filter(Boolean))] as string[];
  const schoolIds = [
    ...new Set(aids.map((id) => byAid.get(id)?.school_id).filter((id): id is string => !!id)),
  ];
  const [lookup, existingLists] = await Promise.all([
    fetchStudentLookup(schoolIds),
    Promise.all(aids.map((id) => fetchClickerRecords(id))),
  ]);
  const existing = existingLists.flat();
  const seen = new Set<string>();
  const rollOwners = new Map<string, string>();
  for (const [schoolId, students] of lookup) {
    for (const student of students) {
      const key = [
        schoolId,
        normalizeMatch(student.class),
        normalizeMatch(student.division),
        normalizeMatch(student.roll_number),
      ].join("|");
      if (student.roll_number) rollOwners.set(key, student.id);
    }
  }
  const keypadOwners = new Map<string, string>();
  for (const record of existing) {
    const key = `${record.assessment_id}|${normalizeMatch(record.keypad_id)}`;
    if (record.keypad_id) keypadOwners.set(key, record.student_id ?? record.id);
  }
  for (const row of rows) {
    if (!row.assessment_id || row.errors.length) {
      row._match ??= "unmatched";
      continue;
    }
    const school = byAid.get(row.assessment_id)?.school_id;
    const rollKey =
      school && row.class && row.section && row.roll_number
        ? [
            school,
            normalizeMatch(row.class),
            normalizeMatch(row.section),
            normalizeMatch(row.roll_number),
          ].join("|")
        : null;
    const keypadKey = `${row.assessment_id}|${normalizeMatch(row.keypad_id)}`;
    const studentId = resolveStudentId(row, school ? (lookup.get(school) ?? []) : []);
    if (!studentId) {
      if (school && row.student_name && row.class && row.section && row.roll_number) {
        const createKey = [
          school,
          normalizeMatch(row.student_name),
          normalizeMatch(row.class),
          normalizeMatch(row.section),
          normalizeMatch(row.roll_number),
        ].join("|");
        if (rollKey && rollOwners.has(rollKey)) {
          row.errors.push(
            `Roll number "${row.roll_number}" already exists in Class ${row.class} Section ${row.section}`,
          );
          row._match = "unmatched";
          continue;
        }
        const keypadOwner = keypadOwners.get(keypadKey);
        if (keypadOwner) {
          row.errors.push(`Keypad ID "${row.keypad_id}" is already used in this assessment`);
          row._match = "unmatched";
          continue;
        }
        if (seen.has(`create|${createKey}`)) {
          row.duplicate = true;
          row.errors.push("Duplicate new student details in the selected files");
          row._match = "duplicate";
          continue;
        }
        seen.add(`create|${createKey}`);
        if (rollKey) rollOwners.set(rollKey, `pending:${createKey}`);
        keypadOwners.set(keypadKey, `pending:${createKey}`);
        row._match = "create";
        continue;
      }
      row.errors.push(
        row.student_id
          ? `Student ID "${row.student_id}" not found in this school's Student Master`
          : `Unmatched student "${row.student_name}". Name, Roll, Class and Section are required to create the student`,
      );
      row._match = "unmatched";
      continue;
    }
    row.student_id = studentId;
    if (rollKey) {
      const rollOwner = rollOwners.get(rollKey);
      if (rollOwner && rollOwner !== studentId) {
        row.errors.push(
          `Roll number "${row.roll_number}" is already assigned in Class ${row.class} Section ${row.section}`,
        );
        row._match = "unmatched";
        continue;
      }
      rollOwners.set(rollKey, studentId);
    }
    const keypadOwner = keypadOwners.get(keypadKey);
    if (keypadOwner && keypadOwner !== studentId) {
      row.errors.push(
        `Keypad ID "${row.keypad_id}" is already used by another student in this assessment`,
      );
      row._match = "unmatched";
      continue;
    }
    keypadOwners.set(keypadKey, studentId);
    const key = `${row.assessment_id}|${studentId}`;
    if (seen.has(key)) {
      row.duplicate = true;
      row.errors.push("Duplicate record for this student and assessment in the file");
      row._match = "duplicate";
      continue;
    }
    seen.add(key);
    const prior = existing.find(
      (e) =>
        e.assessment_id === row.assessment_id &&
        (e.student_id === studentId || e.keypad_id === row.keypad_id),
    );
    if (prior && prior.student_id && prior.student_id !== studentId) {
      row.errors.push(
        `Keypad ${row.keypad_id} is already used by another student in this assessment`,
      );
      row._match = "unmatched";
      continue;
    }
    row._existingId = prior?.id ?? null;
    row._match = prior ? "update" : "matched";
  }
  return rows;
}

/** Answer cell that supports inline edit, keyboard save/cancel and undo. */
function AnswerCell({
  value,
  correctAnswer,
  onSave,
  editable = true,
}: {
  value: string;
  correctAnswer?: string;
  editable?: boolean;
  onSave: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const normalized = value.trim().toUpperCase();
  const isCorrect = !!normalized && !!correctAnswer && normalized === correctAnswer.toUpperCase();
  const answerClass = correctAnswer
    ? isCorrect
      ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
      : normalized
        ? "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
        : "border-border text-muted-foreground"
    : "border-border text-foreground";

  if (!editing)
    return (
      <button
        type="button"
        className={`min-w-8 rounded-full border px-2 py-0.5 text-center font-semibold transition-colors hover:opacity-80 focus-visible:outline-none ${answerClass}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!editable) return;
          setDraft(value);
          setEditing(true);
        }}
      >
        {value || "—"}
      </button>
    );

  return (
    <Input
      autoFocus
      value={draft}
      maxLength={1}
      className="h-7 w-12 px-1 text-center text-xs uppercase"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value.toUpperCase())}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          const next = draft.trim().toUpperCase();
          if (next && !"ABCD".includes(next)) {
            toast.error("Answer must be A, B, C, D or blank.");
            return;
          }
          setEditing(false);
          if (next !== value) onSave(next);
        }
        if (e.key === "Escape") {
          setDraft(value);
          setEditing(false);
        }
      }}
    />
  );
}

function ClickerPage() {
  const { can } = useAuth();
  const types = useQuery({ queryKey: ["exam-types"], queryFn: fetchExamTypes });
  const qc = useQueryClient();
  const [assessment, setAssessment] = useState("all");
  const [minScore, setMinScore] = useState("");
  const [className, setClassName] = useState("");
  const [section, setSection] = useState("");
  const [team, setTeam] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<ClickerRecord | null>(null);
  const [dialog, setDialog] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [confirm, setConfirm] = useState<"single" | "bulk" | null>(null);
  const [target, setTarget] = useState<ClickerRecord | null>(null);

  const assessments = useQuery({
    queryKey: ["evaluation-assessments"],
    queryFn: fetchEvaluationAssessments,
  });
  const facets = useQuery({
    queryKey: ["clicker-filter-options"],
    queryFn: () =>
      clickerFacets({ data: { token: getAccessToken(), academicYear: getAcademicYear() } }),
    staleTime: 60_000,
  });
  const sortedAssessments = useMemo(
    () =>
      [...(assessments.data ?? [])].sort((a, b) =>
        a.assessment_id.localeCompare(b.assessment_id, undefined, { numeric: true }),
      ),
    [assessments.data],
  );
  const list = useMasterPage<ClickerRecord>("clicker_records", {
    assessmentId: assessment,
    minScore: minScore.trim() && Number.isFinite(Number(minScore)) ? Number(minScore) : undefined,
    className: className === "all" ? "" : className,
    section: section === "all" ? "" : section,
    team: team === "all" ? "" : team,
  });
  const rows = useMemo(() => list.data?.rows ?? [], [list.data?.rows]);
  const visibleAssessmentIds = [
    ...new Set(rows.map((row) => row.assessment_id).filter((id): id is string => !!id)),
  ].sort();
  const questionKeys = useQuery({
    queryKey: ["clicker-question-keys", visibleAssessmentIds, types.data],
    enabled: visibleAssessmentIds.length > 0,
    queryFn: async () => {
      const questions = await listClickerQuestionKeys({
        data: {
          token: getAccessToken(),
          academicYear: getAcademicYear(),
          assessmentIds: visibleAssessmentIds,
        },
      });
      const grouped = new Map<string, typeof questions>();
      for (const question of questions) {
        const group = grouped.get(question.assessment_id) ?? [];
        group.push(question);
        grouped.set(question.assessment_id, group);
      }
      return grouped;
    },
  });
  const [knownColumns, setKnownColumns] = useState<{ assessment: string; columns: string[] }>({
    assessment: "",
    columns: [],
  });
  const columnsFromPage = list.data?.questionColumns;
  if (
    columnsFromPage?.length &&
    (knownColumns.assessment !== assessment ||
      JSON.stringify(knownColumns.columns) !== JSON.stringify(columnsFromPage))
  )
    setKnownColumns({ assessment, columns: columnsFromPage });
  const questionCols = useMemo(
    () =>
      [
        ...new Set([
          ...(knownColumns.assessment === assessment ? knownColumns.columns : []),
          ...clickerQuestionColumns(rows),
        ]),
      ].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
    [knownColumns, assessment, rows],
  );
  const questionKeysByAssessment = useMemo(() => {
    const keys = new Map<string, string>();
    for (const [assessmentId, questions] of questionKeys.data ?? []) {
      for (const question of questions)
        keys.set(
          bankKey(question.exam_type, question.class, question.question_no),
          question.correct_answer,
        );
    }
    return keys;
  }, [questionKeys.data]);

  const saveAnswer = useMutation({
    mutationFn: async ({ row, col, value }: { row: ClickerRecord; col: string; value: string }) => {
      const answers = { ...row.answers };
      if (value) answers[col] = value;
      else delete answers[col];
      await updateRowsByIds("clicker_records", [row.id], { answers });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clicker"] });
      qc.invalidateQueries({ queryKey: ["visual-analytics-source"] });
      qc.invalidateQueries({ queryKey: ["exam-data"] });
      toast.success("Answer saved and results recalculated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (ids: string[]) => deleteRowsByIds("clicker_records", ids),
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["clicker"] });
      setSelected([]);
      toast.success(`${n} record(s) deleted`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const columns = useMemo<GridColumn<ClickerRecord>[]>(() => {
    const assessmentById = new Map((assessments.data ?? []).map((a) => [a.assessment_id, a]));
    const normalized = (r: ClickerRecord) => {
      const total = r.total_marks ?? assessmentById.get(r.assessment_id ?? "")?.total_marks ?? null;
      return normalizeScore({ examType: r.exam_type, originalMarks: r.score, originalMaximum: total });
    };
    const base: GridColumn<ClickerRecord>[] = [
      {
        key: "academic_year",
        label: "Academic Year",
        value: (r) => r.academic_year ?? "Unassigned",
      },
      { key: "exam_type", label: "Exam Type", value: (r) => r.exam_type ?? "Unassigned" },
      {
        key: "assessment_id",
        label: "Assessment ID",
        value: (r) => r.assessment_id ?? "Unassigned",
      },
      { key: "keypad_id", label: "Keypad ID", value: (r) => r.keypad_id },
      { key: "student_name", label: "Student Name", value: (r) => r.student_name },
      { key: "roll_number", label: "Roll", value: (r) => r.roll_number ?? "—" },
      { key: "class", label: "Class", value: (r) => r.class ?? "—" },
      { key: "section", label: "Section", value: (r) => r.section ?? "—" },
      { key: "team", label: "Team", value: (r) => r.team ?? "—" },
      { key: "score", label: "Original Score", value: (r) => r.score },
      {
        key: "total_marks",
        label: "Original Maximum",
        value: (r) => r.total_marks ?? assessmentById.get(r.assessment_id ?? "")?.total_marks ?? "—",
      },
      {
        key: "normalized_score",
        label: "Standardized Score",
        value: (r) => normalized(r).normalizedMarks ?? "—",
        render: (r) => {
          const n = normalized(r);
          return n.normalizedMarks == null || n.normalizedMaximum == null
            ? n.status === "unknown_total"
              ? "Unknown"
              : "Invalid"
            : `${formatScore(n.normalizedMarks)}/${n.normalizedMaximum}`;
        },
      },
      {
        key: "percentage",
        label: "Percentage",
        value: (r) => normalized(r).percentage ?? r.percentage ?? "—",
        render: (r) => {
          const value = normalized(r).percentage ?? r.percentage;
          return value == null ? "—" : `${formatScore(value)}%`;
        },
      },
      { key: "ranking", label: "Ranking", value: (r) => r.ranking ?? 0 },
    ];
    const dyn: GridColumn<ClickerRecord>[] = questionCols.map((c) => ({
      key: c,
      label: `${c.slice(1)}-${c}`,
      value: (r) => r.answers[c] ?? "",
      render: (r) => (
        <AnswerCell
          value={r.answers[c] ?? ""}
          correctAnswer={
            r.question_snapshot?.length ||
            types.data?.some((t) => t.name === r.exam_type && t.visible)
              ? /* Question Master keys do not have Section; match Exam Type + Class + number only. */
                (r.question_snapshot?.find(
                  (q) =>
                    normalizeExam(q.exam_type) === normalizeExam(r.exam_type) &&
                    normalizeClass(q.class) === normalizeClass(r.class) &&
                    q.question_no === Number(c.slice(1)),
                )?.correct_answer ??
                questionKeysByAssessment.get(bankKey(r.exam_type, r.class, c.slice(1))))
              : undefined
          }
          editable={can("clicker", "edit")}
          onSave={(next) => saveAnswer.mutate({ row: r, col: c, value: next })}
        />
      ),
    }));
    return [
      ...base,
      ...dyn,
      {
        key: "actions",
        label: "Actions",
        value: () => "",
        render: (r) => (
          <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
            {can("clicker", "edit") && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Edit"
                onClick={() => {
                  setEditing(r);
                  setDialog(true);
                }}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {can("clicker", "delete") && (
              <Button
                size="icon"
                variant="ghost"
                className="text-destructive"
                aria-label="Delete"
                onClick={() => {
                  setTarget(r);
                  setConfirm("single");
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </span>
        ),
      },
    ];
  }, [questionCols, questionKeysByAssessment, saveAnswer, can, types.data, assessments.data]);

  return (
    <>
      {(types.error || questionKeys.error) && (
        <p role="alert" className="p-4 text-destructive">
          {types.error?.message ?? questionKeys.error?.message}
        </p>
      )}
      {list.isError && (
        <p role="alert" className="p-4 text-destructive">
          {list.error.message}
        </p>
      )}
      <main className="mx-auto max-w-7xl space-y-4 px-3 py-6 sm:px-6">
        <header className="min-w-0">
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Clicker Data</h1>
          <p className="text-sm text-muted-foreground">
            {questionCols.length > 0
              ? `${questionCols.length} question column(s) detected automatically.`
              : "Import a sheet to detect question columns automatically."}
          </p>
        </header>

        <DataGrid
          title="Clicker responses"
          description={`${list.data?.total ?? 0} record(s)`}
          remote={list.remote}
          rows={rows}
          columns={columns}
          getId={(r) => r.id}
          loading={list.isLoading}
          filename="clicker-data"
          emptyMessage="No clicker records yet. Import a sheet or add one manually."
          selectedIds={selected}
          onSelectedChange={setSelected}
          filters={
            <>
              <Select value={assessment} onValueChange={setAssessment}>
                <SelectTrigger className="h-9 w-[190px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All assessments</SelectItem>
                  {sortedAssessments.map((a) => (
                    <SelectItem key={a.id} value={a.assessment_id}>
                      {a.assessment_id} — {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                value={minScore}
                onChange={(e) => setMinScore(e.target.value)}
                inputMode="numeric"
                placeholder="Min score"
                className="h-9 w-[120px]"
              />
              <Select value={className || "all"} onValueChange={setClassName}>
                <SelectTrigger className="h-9 w-[110px]">
                  <SelectValue placeholder="Class" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All classes</SelectItem>
                  {(facets.data?.classes ?? []).map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={section || "all"} onValueChange={setSection}>
                <SelectTrigger className="h-9 w-[120px]">
                  <SelectValue placeholder="Section" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All sections</SelectItem>
                  {(facets.data?.sections ?? []).map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={team || "all"} onValueChange={setTeam}>
                <SelectTrigger className="h-9 w-[110px]">
                  <SelectValue placeholder="Team" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All teams</SelectItem>
                  {(facets.data?.teams ?? []).map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
          toolbar={
            <>
              {selected.length > 0 && can("clicker", "delete") && (
                <Button variant="destructive" size="sm" onClick={() => setConfirm("bulk")}>
                  <Trash2 className="h-4 w-4" /> Delete {selected.length}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={!can("clicker", "add")}
                onClick={() => setImportOpen(true)}
              >
                <Upload className="h-4 w-4" /> Import
              </Button>
              <Button
                size="sm"
                disabled={!can("clicker", "add")}
                onClick={() => {
                  if (!can("clicker", "add")) return;
                  setEditing(null);
                  setDialog(true);
                }}
              >
                <Plus className="h-4 w-4" /> Add Record
              </Button>
            </>
          }
        />
      </main>

      <ClickerDialog
        open={dialog}
        onOpenChange={setDialog}
        record={editing}
        assessments={assessments.data ?? []}
        questionColumns={questionCols}
        defaultAssessmentId={assessment !== "all" ? assessment : undefined}
        examTypes={types.data ?? []}
      />

      <SheetImportDialog<ParsedClicker>
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Import clicker data"
        sample={clickerSample(questionCols)}
        multiple
        description="Columns: Assessment ID, Exam Type, Keypad ID, Student ID, Student Name, Roll Number, Class, Section, Team and one answer column per question (for example, 1-S1). Student ID is optional; Student Name, Class and the student’s roll/section identify the student. Assessment ID is required unless one assessment is selected. Scores and rankings are calculated automatically."
        parse={(raw) => {
          const known = new Set([
            "assessment id",
            "exam type",
            "keypad id",
            "keypad",
            "student id",
            "student_id",
            "student name",
            "student",
            "name",
            "roll",
            "roll number",
            "class",
            "section",
            "team",
            "score",
            "correct rate",
            "ranking",
          ]);
          const parsed = raw.map((row, i) => {
            const keypad = pick(row, "Keypad ID", "keypad_id", "Keypad");
            const name = pick(row, "Student Name", "student_name", "Student", "Name");
            const errors: string[] = [];
            const importedYear = pick(row, "Academic Year", "academic_year");
            if (importedYear && importedYear !== getAcademicYear())
              errors.push("Academic Year must match the selected year");
            if (!keypad) errors.push("Keypad ID required");
            if (!name) errors.push("Student name required");
            const answers: Record<string, string> = {};
            for (const key of Object.keys(row)) {
              const k = key.trim().toUpperCase();
              if (known.has(k.toLowerCase())) continue;
              const column = answerColumn(k);
              if (!column) {
                if (/S\d+/i.test(k)) errors.push(`Invalid question column: ${key}`);
                continue;
              }
              if (Object.prototype.hasOwnProperty.call(answers, column)) {
                errors.push(`Duplicate question column: ${key}`);
                continue;
              }
              const v = String(row[key] ?? "")
                .trim()
                .toUpperCase();
              if (v && !/^[ABCD]$/.test(v)) errors.push(`Invalid answer in ${key}`);
              answers[column] = v;
            }
            const aid =
              pick(row, "Assessment ID", "assessment_id") ||
              (assessment !== "all" ? assessment : "") ||
              assessmentIdFromFilename(pick(row, "__source_file"));
            const exam_type = normalizeExam(
              pick(row, "Exam Type", "exam_type") ||
                (assessments.data ?? []).find((a) => a.assessment_id === aid)?.exam_type,
            );
            if (!exam_type) errors.push("Exam Type required");
            if (!normalizeClass(pick(row, "Class"))) errors.push("Class required");
            const scoreText = pick(row, "Score", "score");
            const score = scoreText === "" ? null : Number(scoreText);
            const assessmentRow = (assessments.data ?? []).find((a) => a.assessment_id === aid);
            const totalMarks = assessmentRow?.total_marks ?? null;
            if (score != null && !Number.isFinite(score)) errors.push("Score must be a number");
            if (score != null && score < 0) errors.push("Score cannot be negative");
            if (score != null && totalMarks == null)
              errors.push("Original maximum marks are unknown for this assessment");
            if (score != null && totalMarks != null && totalMarks <= 0)
              errors.push("Assessment Total Marks must be greater than zero");
            if (score != null && totalMarks != null && score > totalMarks)
              errors.push("Score cannot exceed Assessment Total Marks");
            return {
              exam_type,
              _row: i + 2,
              errors,
              assessment_id: aid || null,
              keypad_id: keypad,
              student_id: pick(row, "Student ID", "student_id") || null,
              student_name: name,
              roll_number: pick(row, "Roll", "Roll No", "Roll Number", "roll_number") || null,
              class: normalizeClass(pick(row, "Class", "class")) || null,
              section: pick(row, "Section", "section") || null,
              team: pick(row, "Team", "team") || null,
              score: score ?? 0,
              correct_rate: Number(pick(row, "Correct Rate", "correct_rate")) || 0,
              ranking: Number(pick(row, "Ranking", "ranking")) || null,
              answers,
            } as ParsedClicker;
          });
          return linkStudents(parsed, assessments.data ?? []);
        }}
        columns={[
          { label: "Exam Type", get: (r) => r.exam_type },
          { label: "Keypad", get: (r) => r.keypad_id },
          { label: "Student", get: (r) => r.student_name },
          { label: "Class", get: (r) => r.class ?? "—" },
          {
            label: "Match",
            get: (r) =>
              r._match === "update"
                ? "Updates score"
                : r._match === "create"
                  ? "Creates student"
                  : r._match === "created"
                    ? "Student created"
                    : r._match === "matched"
                      ? "Matched"
                      : r._match === "duplicate"
                        ? "Duplicate"
                        : "Unmatched",
          },
        ]}
        stats={(rows) => {
          const count = (m: ParsedClicker["_match"]) => rows.filter((r) => r._match === m).length;
          const updated = count("update");
          const fresh = count("matched");
          const created = count("create") + count("created");
          return (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs sm:grid-cols-6">
              <span>
                <b>Matched Students:</b> {fresh + updated}
              </span>
              <span>
                <b>New Results:</b> {fresh}
              </span>
              <span>
                <b>New Students:</b> {created}
              </span>
              <span>
                <b>Updated Scores:</b> {updated}
              </span>
              <span>
                <b>Unmatched Students:</b> {count("unmatched")}
              </span>
              <span>
                <b>Duplicate Records:</b> {count("duplicate")}
              </span>
            </div>
          );
        }}
        commit={async (valid, onProgress) => {
          const availableTypes = await fetchExamTypes();
          for (const row of valid) {
            if (!availableTypes.some((t) => t.name === row.exam_type && t.visible))
              throw new Error(
                "Question Set Inactive: This Exam Type is currently hidden in Question Bank and cannot be used for Clicker evaluation.",
              );
          }
          const toPayload = (row: ParsedClicker) =>
            clickerImportPayload(
              row,
              (assessments.data ?? []).find((a) => a.assessment_id === row.assessment_id),
              normalizeClass(row.class),
            );
          const toCreate = valid.filter((r) => r._match === "create");
          let done = 0;
          for (const row of toCreate) {
            const assessmentRow = (assessments.data ?? []).find(
              (a) => a.assessment_id === row.assessment_id,
            );
            if (!assessmentRow?.school_id || !row.class || !row.section || !row.roll_number)
              throw new Error(
                `Cannot create student "${row.student_name}": missing school or student details`,
              );
            const created = await createStudentFromClicker({
              data: {
                token: getAccessToken(),
                academicYear: getAcademicYear(),
                schoolId: assessmentRow.school_id,
                name: row.student_name,
                class: row.class,
                division: row.section,
                roll_number: row.roll_number,
              },
            });
            row.student_id = created.id;
            row._match = "created";
            done++;
            onProgress?.(done);
          }
          const inserts = valid.filter((r) => !r._existingId);
          const updates = valid.filter((r) => r._existingId);
          done = valid.filter((r) => r._importSaved).length;
          onProgress?.(done);
          // Small sequential transactions avoid timeout and lock contention.
          // Mark only acknowledged rows so retrying this preview skips saved batches.
          const pending = inserts.filter((r) => !r._importSaved);
          try {
            for (let i = 0; i < pending.length; i += 25) {
              const batch = pending.slice(i, i + 25);
              await insertRows("clicker_records", batch.map(toPayload), 25);
              batch.forEach((r) => {
                r._importSaved = true;
              });
              done += batch.length;
              onProgress?.(done);
            }
            for (const row of updates.filter((r) => !r._importSaved)) {
              await updateRowsByIds("clicker_records", [row._existingId!], toPayload(row));
              row._importSaved = true;
              onProgress?.(++done);
            }
          } catch (error) {
            await qc.invalidateQueries({ queryKey: ["clicker"] });
            throw new Error(
              `${done} of ${valid.length} results saved. ${error instanceof Error ? error.message : "Import failed"} Confirmed batches will be skipped on retry. If the connection was lost, reopen the import to check saved records first.`,
            );
          }
          await qc.invalidateQueries({ queryKey: ["visual-analytics-source"] });
          await qc.invalidateQueries({ queryKey: ["exam-data"] });
          qc.invalidateQueries({ queryKey: ["clicker"] });
          qc.invalidateQueries({ queryKey: ["student-history"] });
          return `Saved ${inserts.length} new result(s) and updated ${updates.length} existing score(s). Scores now appear in every report.`;
        }}
      />

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete clicker record(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "bulk"
                ? `${selected.length} record(s) will be permanently removed.`
                : `"${target?.student_name ?? ""}" will be permanently removed.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                remove.mutate(confirm === "bulk" ? selected : target ? [target.id] : []);
                setConfirm(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
