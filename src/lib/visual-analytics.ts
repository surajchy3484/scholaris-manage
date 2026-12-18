import type { Assessment, ClickerRecord, Question } from "./master";
import type { StudentReport } from "./exam";
import { normalizeScore } from "./score-normalization";

export type Thresholds = { strong: number; good: number; attention: number };
export const DEFAULT_THRESHOLDS: Thresholds = { strong: 85, good: 80, attention: 65 };
export function validThresholds(t: Thresholds) {
  return (
    [t.strong, t.good, t.attention].every(Number.isFinite) &&
    t.strong <= 100 &&
    t.strong > t.good &&
    t.good > t.attention &&
    t.attention >= 0
  );
}
export function classify(rate: number | null, t = DEFAULT_THRESHOLDS) {
  if (rate == null) return { status: "No data", priority: "Not assessed", color: "#64748b" };
  if (rate >= t.strong) return { status: "Strong", priority: "Low", color: "#059669" };
  if (rate >= t.good) return { status: "Good", priority: "Moderate", color: "#d97706" };
  if (rate >= t.attention) return { status: "Needs Attention", priority: "High", color: "#ea580c" };
  return { status: "Weak", priority: "Very High", color: "#dc2626" };
}
export const mean = (values: (number | null)[]) => {
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  return nums.length ? nums.reduce((sum, n) => sum + n, 0) / nums.length : null;
};
const percentage = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
const norm = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toUpperCase();
const key = (...parts: unknown[]) => JSON.stringify(parts.map(norm));
export type Attempt = {
  student: StudentReport;
  assessment: Assessment;
  record: ClickerRecord;
  score: number | null;
  rate: number | null;
  rank: number | null;
  responses: { question: Question; answer: string; correct: boolean }[];
};
export type AnalyticsData = {
  students: StudentReport[];
  attempts: Attempt[];
  excluded: number;
  duplicates: number;
};

/** Unique student IDs take precedence. Unlinked imports require a unique school/class/section/roll match. */
export function prepareAnalytics(
  students: StudentReport[],
  assessments: Assessment[],
  questions: Question[],
  records: ClickerRecord[],
): AnalyticsData {
  const byId = new Map(students.map((s) => [s.id, s]));
  const byRoll = new Map<string, StudentReport[]>();
  for (const s of students) {
    const k = key(s.school_id, s.class, s.division, s.roll_number);
    const group = byRoll.get(k) ?? [];
    group.push(s);
    byRoll.set(k, group);
  }
  const assessmentMap = new Map(assessments.map((a) => [a.assessment_id, a]));
  const questionMap = new Map<string, Map<number, Question>>();
  for (const q of questions) {
    if (!/^[ABCD]$/.test(norm(q.correct_answer))) continue;
    const group = questionMap.get(q.assessment_id) ?? new Map<number, Question>();
    group.set(q.question_no, q);
    questionMap.set(q.assessment_id, group);
  }
  const latest = new Map<
    string,
    { student: StudentReport; assessment: Assessment; record: ClickerRecord }
  >();
  let excluded = 0,
    duplicates = 0;
  for (const record of records) {
    const assessment = assessmentMap.get(record.assessment_id ?? "");
    const candidates = byRoll.get(
      key(
        record.school_id ?? assessment?.school_id,
        record.class ?? assessment?.class,
        record.section ?? assessment?.section,
        record.roll_number,
      ),
    );
    const student = record.student_id
      ? byId.get(record.student_id)
      : record.roll_number && candidates?.length === 1
        ? candidates[0]
        : undefined;
    if (
      !student ||
      !assessment ||
      (record.school_id && record.school_id !== student.school_id) ||
      (assessment.school_id && assessment.school_id !== student.school_id)
    ) {
      excluded++;
      continue;
    }
    const k = key(student.id, assessment.assessment_id);
    const old = latest.get(k);
    if (old) {
      duplicates++;
      if (`${old.record.updated_at}|${old.record.id}` >= `${record.updated_at}|${record.id}`)
        continue;
    }
    latest.set(k, { student, assessment, record });
  }
  const attempts: Attempt[] = [...latest.values()].map(({ student, assessment, record }) => {
    const answers = new Map(
      Object.entries(record.answers ?? {}).map(([k, v]) => [norm(k), norm(v)]),
    );
    const qs = record.question_snapshot ?? [
      ...(questionMap.get(assessment.assessment_id)?.values() ?? []),
    ];
    // Summary-only imports cannot support question-level analysis. Blank answers in a response sheet are incorrect.
    const hasResponses = !!record.evaluated_at || qs.some((q) => answers.has(`S${q.question_no}`));
    const responses = hasResponses
      ? qs.map((question) => ({
          question,
          answer: answers.get(`S${question.question_no}`) ?? "",
          correct: answers.get(`S${question.question_no}`) === norm(question.correct_answer),
        }))
      : [];
    const normalized = normalizeScore({
      examType: record.exam_type ?? assessment.exam_type,
      originalMarks: record.score,
      originalMaximum: record.total_marks ?? assessment.total_marks,
    });
    const score = percentage(normalized.percentage);
    return {
      student,
      assessment,
      record,
      score,
      rate: percentage(
        normalized.percentage ??
          record.percentage ??
          (record.total_marks != null ? record.correct_rate : null),
      ),
      rank: null,
      responses,
    };
  });
  const peers = new Map<string, Attempt[]>();
  for (const a of attempts) {
    if (a.score == null) continue;
    const k = key(
      a.student.school_id,
      a.student.class,
      a.student.division,
      a.assessment.assessment_id,
    );
    const group = peers.get(k) ?? [];
    group.push(a);
    peers.set(k, group);
  }
  for (const group of peers.values()) {
    group.sort((a, b) => b.score! - a.score!);
    group.forEach((a, i) => {
      a.rank = i && a.score === group[i - 1].score ? group[i - 1].rank : i + 1;
    });
  }
  return { students, attempts, excluded, duplicates };
}
export type Summary = {
  students: number;
  assessed: number;
  assessments: number;
  score: number | null;
  rate: number | null;
};
export function summarize(students: StudentReport[], attempts: Attempt[]): Summary {
  return {
    students: students.length,
    assessed: new Set(attempts.map((a) => a.student.id)).size,
    assessments: new Set(attempts.map((a) => a.assessment.assessment_id)).size,
    score: mean(attempts.map((a) => a.score)),
    rate: mean(attempts.map((a) => a.rate)),
  };
}
export type Area = {
  name: string;
  questions: number;
  responses: number;
  correct: number;
  rate: number;
};
export function parameterPerformance(attempts: Attempt[]) {
  const groups = new Map<
    string,
    {
      name: string;
      mapped: boolean;
      correct: number;
      incorrect: number;
      unanswered: number;
      topics: Set<string>;
    }
  >();
  for (const attempt of attempts)
    for (const response of attempt.responses) {
      const label = response.question.parameter?.trim();
      const key = label ? `named:${norm(label)}` : "missing";
      const group = groups.get(key) ?? {
        name: label || "Parameter not recorded",
        mapped: !!label,
        correct: 0,
        incorrect: 0,
        unanswered: 0,
        topics: new Set<string>(),
      };
      if (!response.answer.trim()) group.unanswered++;
      else if (response.correct) group.correct++;
      else group.incorrect++;
      if (!response.correct && response.question.topic?.trim()) {
        group.topics.add(
          [
            response.question.subject?.trim() || attempt.assessment.subject?.trim(),
            response.question.chapter?.trim(),
            response.question.topic.trim(),
          ]
            .filter(Boolean)
            .join(" / "),
        );
      }
      groups.set(key, group);
    }
  return [...groups.values()]
    .map((group) => {
      const total = group.correct + group.incorrect + group.unanswered;
      return { ...group, total, rate: (group.correct / total) * 100, topics: [...group.topics] };
    })
    .sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name));
}

export function parameterPractice(name: string) {
  if (/reason|analys|critical|तर्क/i.test(name))
    return "Work through a problem step by step and explain the evidence for each answer.";
  if (/recall|knowledge|remember|memory/i.test(name))
    return "Review key terms with flashcards, then answer a short recall quiz without notes.";
  if (/applic|problem.solv/i.test(name))
    return "Practise a worked example, then solve a similar real-life problem independently.";
  if (/concept|understand|comprehension/i.test(name))
    return "Explain the concept in your own words using a diagram and one everyday example.";
  if (/observ|experiment|practical/i.test(name))
    return "Repeat a short hands-on activity, record observations and explain the conclusion.";
  return "Review the missed questions with a teacher, practise similar questions and explain each answer.";
}

export type Dimension = "subject" | "parameter" | "topic" | "chapter";
export function areas(attempts: Attempt[], dimension: Dimension): Area[] {
  const groups = new Map<
    string,
    { name: string; questions: Set<string>; responses: number; correct: number }
  >();
  for (const a of attempts)
    for (const r of a.responses) {
      const subject = r.question.subject?.trim() || a.assessment.subject?.trim() || "";
      const value =
        dimension === "subject"
          ? subject
          : r.question[dimension]?.trim() || `Unspecified ${dimension}`;
      // Keep identically named topics in different subjects/chapters distinct.
      const name =
        dimension === "topic"
          ? [subject, r.question.chapter?.trim() || "Unspecified chapter", value]
              .filter(Boolean)
              .join(" / ")
          : dimension === "chapter"
            ? [subject, value].filter(Boolean).join(" / ")
            : value;
      const k = norm(name);
      const g = groups.get(k) ?? { name, questions: new Set<string>(), responses: 0, correct: 0 };
      g.questions.add(key(a.assessment.assessment_id, r.question.question_no));
      g.responses++;
      g.correct += Number(r.correct);
      groups.set(k, g);
    }
  return [...groups.values()]
    .map((g) => ({ ...g, questions: g.questions.size, rate: (g.correct / g.responses) * 100 }))
    .sort((a, b) => b.rate - a.rate || a.name.localeCompare(b.name));
}
export type AnalyticsView = ReturnType<typeof buildAnalyticsView>;
export function buildAnalyticsView(
  data: AnalyticsData,
  schoolId: string,
  classKey = "all",
  studentId = "",
) {
  const schoolStudents = data.students.filter((s) => s.school_id === schoolId);
  const schoolAttempts = data.attempts.filter((a) => a.student.school_id === schoolId);
  const students = schoolStudents.filter(
    (s) =>
      (classKey === "all" || `${s.class}|${s.division}` === classKey) &&
      (!studentId || s.id === studentId),
  );
  const ids = new Set(students.map((s) => s.id));
  const attempts = schoolAttempts.filter((a) => ids.has(a.student.id));
  const studentAttempts = new Map<string, Attempt[]>();
  const classAttempts = new Map<string, Attempt[]>();
  const classStudents = new Map<string, StudentReport[]>();
  const byAssessment = new Map<string, Attempt[]>();
  for (const s of schoolStudents) {
    const g = classStudents.get(s.class) ?? [];
    g.push(s);
    classStudents.set(s.class, g);
  }
  for (const a of schoolAttempts) {
    const g = classAttempts.get(a.student.class) ?? [];
    g.push(a);
    classAttempts.set(a.student.class, g);
  }
  for (const a of attempts) {
    const g = studentAttempts.get(a.student.id) ?? [];
    g.push(a);
    studentAttempts.set(a.student.id, g);
    const h = byAssessment.get(a.assessment.assessment_id) ?? [];
    h.push(a);
    byAssessment.set(a.assessment.assessment_id, h);
  }
  const compare = students.map((s) => ({
    student: s,
    ...summarize([s], studentAttempts.get(s.id) ?? []),
  }));
  const classes = [...classStudents.entries()]
    .map(([name, ss]) => ({ name, ...summarize(ss, classAttempts.get(name) ?? []) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const trend = [...byAssessment.values()]
    .map((rows) => ({
      assessment: rows[0].assessment,
      rank: studentId ? rows[0].rank : null,
      ...summarize(students, rows),
    }))
    .sort(
      (a, b) =>
        (a.assessment.date || "9999").localeCompare(b.assessment.date || "9999") ||
        a.assessment.assessment_id.localeCompare(b.assessment.assessment_id),
    );
  const schoolByAssessment = new Map<string, Attempt[]>();
  for (const a of schoolAttempts) {
    const rows = schoolByAssessment.get(a.assessment.assessment_id) ?? [];
    rows.push(a);
    schoolByAssessment.set(a.assessment.assessment_id, rows);
  }
  const schoolTrend = [...schoolByAssessment.values()]
    .map((rows) => ({
      assessment: rows[0].assessment,
      rank: null,
      ...summarize(schoolStudents, rows),
    }))
    .sort(
      (a, b) =>
        (a.assessment.date || "9999").localeCompare(b.assessment.date || "9999") ||
        a.assessment.assessment_id.localeCompare(b.assessment.assessment_id),
    );
  return {
    students,
    attempts,
    compare,
    schoolTrend,
    classes,
    trend,
    schoolStudents,
    schoolAttempts,
    summary: summarize(students, attempts),
    school: summarize(schoolStudents, schoolAttempts),
    subjects: areas(attempts, "subject"),
    parameters: areas(attempts, "parameter"),
    topics: areas(attempts, "topic"),
    chapters: areas(attempts, "chapter"),
  };
}
export function distribution(values: (number | null)[]) {
  const ranges = [
    [0, 40],
    [40, 60],
    [60, 80],
    [80, 90],
    [90, 101],
  ];
  return ranges.map(([lo, hi]) => ({
    name: hi === 101 ? "90–100%" : `${lo}–<${hi}%`,
    count: values.filter((v) => v != null && v >= lo && v < hi).length,
  }));
}

/** Compare every school, including empty schools, without mixing schools that share a name. */
export function buildSchoolComparison(
  data: AnalyticsData,
  schools: { id: string; name: string; code: string }[],
) {
  const studentsBySchool = new Map<string, StudentReport[]>();
  const attemptsBySchool = new Map<string, Attempt[]>();
  for (const student of data.students) {
    const group = studentsBySchool.get(student.school_id) ?? [];
    group.push(student);
    studentsBySchool.set(student.school_id, group);
  }
  for (const attempt of data.attempts) {
    const id = attempt.student.school_id;
    const group = attemptsBySchool.get(id) ?? [];
    group.push(attempt);
    attemptsBySchool.set(id, group);
  }
  return schools
    .map((school) => ({
      school,
      ...summarize(studentsBySchool.get(school.id) ?? [], attemptsBySchool.get(school.id) ?? []),
    }))
    .sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) ||
        a.school.name.localeCompare(b.school.name) ||
        a.school.id.localeCompare(b.school.id),
    );
}
