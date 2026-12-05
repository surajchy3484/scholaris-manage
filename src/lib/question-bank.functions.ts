import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { adminDb, requirePermission } from "./app-access.server";
import { fetchAllRows } from "./fetch-all";
const token = z.object({ token: z.string().min(1) });
// Keep normalization server-local: importing client wrappers here creates a server-function cycle.
const exam = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .transform((v) => v.toUpperCase());
const klass = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((v) => {
    const c = v
      .replace(/^class\s*/i, "")
      .trim()
      .toUpperCase();
    return /^\d+$/.test(c) ? String(Number(c)) : c;
  })
  .refine((v) => v.length > 0);
const optionalText = z.string().max(10000).nullable().optional();
const question = z
  .object({
    exam_type: exam,
    class: klass,
    question_no: z.number().int().min(1).max(10000),
    question_text: optionalText,
    correct_answer: z.enum(["A", "B", "C", "D"]),
    parameter: optionalText,
    chapter: optionalText,
    topic: optionalText,
    subject: optionalText,
    marks: z.number().positive().default(1),
    difficulty: z.string().max(80).default("Medium"),
  })
  .strict();
function fail(error: { code?: string; message: string }) {
  throw new Error(
    ["PGRST205", "42P01", "PGRST202", "42883"].includes(error.code ?? "")
      ? "Universal Question Master needs its database migration. Existing records remain preserved."
      : error.code === "23505"
        ? "This Exam Type + Class + Question Number already exists."
        : error.message,
  );
}
function isMissingDatabaseObject(error: { code?: string }) {
  return ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "");
}
export const listExamTypes = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.parse(d))
  .handler(async ({ data }) => {
    // Dropdowns are also required by Clicker and Assessment users without question-edit permission.
    await requirePermission(data.token, "assessments", "view").catch(() =>
      requirePermission(data.token, "questions", "view").catch(() =>
        requirePermission(data.token, "clicker", "view"),
      ),
    );
    const db = await adminDb();
    const { data: rows, error } = await db.from("exam_types").select("name,visible").order("name");
    if (error) {
      if (!isMissingDatabaseObject(error)) fail(error);
      const { data: legacy, error: legacyError } = await db
        .from("assessments")
        .select("exam_type")
        .order("exam_type");
      if (legacyError) fail(legacyError);
      return [
        ...new Set(
          (legacy ?? []).map((row) =>
            String(row.exam_type ?? "")
              .trim()
              .toUpperCase(),
          ),
        ),
      ]
        .filter(Boolean)
        .map((name) => ({ name, visible: name === "ICA" }));
    }
    return rows ?? [];
  });
export const manageExamType = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.extend({ name: exam, visible: z.boolean().optional() }).parse(d))
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", data.visible === undefined ? "add" : "edit");
    const db = await adminDb();
    const result =
      data.visible === undefined
        ? await db.from("exam_types").insert({ name: data.name, visible: false })
        : await db.from("exam_types").update({ visible: data.visible }).eq("name", data.name);
    if (result.error) fail(result.error);
    return { ok: true };
  });
export const listUniversalQuestions = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token
      .extend({
        academicYear: z.string().max(80).optional(),
        examType: z.string().max(80).default(""),
        className: z.string().max(40).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "view");
    const db = await adminDb(data.academicYear);
    try {
      return await fetchAllRows((from, to) => {
        let q = db
          .from("question_bank")
          .select("*")
          .order("exam_type")
          .order("class")
          .order("question_no")
          .order("id")
          .range(from, to);
        if (data.examType) q = q.eq("exam_type", exam.parse(data.examType));
        if (data.className) q = q.eq("class", klass.parse(data.className));
        return q;
      });
    } catch (error) {
      if (!isMissingDatabaseObject(error as { code?: string })) throw error;
      const [{ data: legacy, error: legacyError }, { data: assessments, error: assessmentsError }] =
        await Promise.all([
          db.from("questions").select("*").order("question_no"),
          db.from("assessments").select("assessment_id,exam_type,class"),
        ]);
      if (legacyError) fail(legacyError);
      if (assessmentsError) fail(assessmentsError);
      const context = new Map((assessments ?? []).map((row) => [row.assessment_id, row] as const));
      return (legacy ?? [])
        .map((row) => {
          const assessment = context.get(row.assessment_id);
          if (!assessment) return null;
          try {
            return {
              ...row,
              exam_type: exam.parse(assessment.exam_type),
              class: klass.parse(assessment.class),
            };
          } catch {
            return null;
          }
        })
        .filter((row): row is NonNullable<typeof row> => {
          if (!row) return false;
          return (
            (!data.examType || row.exam_type === exam.parse(data.examType)) &&
            (!data.className || row.class === klass.parse(data.className))
          );
        });
    }
  });
export const writeUniversalQuestions = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token
      .extend({
        academicYear: z.string().max(80).optional(),
        mode: z.enum(["insert", "update", "delete"]),
        rows: z.array(z.record(z.unknown())).max(500),
        ids: z.array(z.string().uuid()).max(500),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(
      data.token,
      "questions",
      data.mode === "insert" ? "add" : data.mode === "update" ? "edit" : "delete",
    );
    const db = await adminDb(data.academicYear);
    if (data.mode === "delete") {
      const r = await db.from("question_bank").delete().in("id", data.ids);
      if (r.error) {
        if (!isMissingDatabaseObject(r.error)) fail(r.error);
        const legacy = await db.from("questions").delete().in("id", data.ids);
        if (legacy.error) fail(legacy.error);
      }
      return { ok: true };
    }
    const rows = data.rows.map((r) => question.parse(r));
    if (data.mode === "update" && (rows.length !== 1 || data.ids.length !== 1))
      throw new Error("Edit one question at a time");
    const r =
      data.mode === "insert"
        ? await db.from("question_bank").insert(rows)
        : await db.from("question_bank").update(rows[0]).eq("id", data.ids[0]);
    if (r.error) fail(r.error);
    return { ok: true };
  });

/**
 * Question Bank is intentionally separate from Question Master. These handlers
 * only read/write question_bank_uploads and must never fall back to shared
 * questions, assessments, or exam_types.
 */
export const listStandaloneQuestionBank = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token
      .extend({
        examType: z.string().max(80).default(""),
        className: z.string().max(40).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "view");
    const db = await adminDb();
    let query = db
      .from("question_bank_uploads")
      .select("*")
      .order("exam_type")
      .order("class")
      .order("question_no")
      .order("id");
    if (data.examType) query = query.eq("exam_type", exam.parse(data.examType));
    if (data.className) query = query.eq("class", klass.parse(data.className));
    const { data: rows, error } = await query;
    if (error) {
      if (isMissingDatabaseObject(error))
        throw new Error("Standalone Question Bank needs its database migration.");
      if (error.code === "42501") throw new Error("Question Bank access is not configured.");
      throw error;
    }
    return rows ?? [];
  });

export const listStandaloneQuestionBankFacets = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.parse(d))
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "view");
    const db = await adminDb();
    const { data: rows, error } = await db
      .from("question_bank_uploads")
      .select("exam_type,class")
      .order("exam_type")
      .order("class");
    if (error) {
      if (isMissingDatabaseObject(error))
        throw new Error("Standalone Question Bank needs its database migration.");
      throw error;
    }
    return {
      examTypes: [...new Set((rows ?? []).map((row) => row.exam_type))],
      classes: [...new Set((rows ?? []).map((row) => row.class))],
    };
  });

export const writeStandaloneQuestionBank = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token.extend({ rows: z.array(z.record(z.unknown())).min(1).max(500) }).parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "add");
    const rows = data.rows.map((row) => question.parse(row));
    const db = await adminDb();
    const { error } = await db.from("question_bank_uploads").insert(rows);
    if (error) {
      if (error.code === "23505")
        throw new Error(
          "This Exam Type + Class + Question Number already exists in Question Bank.",
        );
      if (isMissingDatabaseObject(error))
        throw new Error("Standalone Question Bank needs its database migration.");
      throw error;
    }
    return { ok: true };
  });

const bankLanguage = z.enum(["English", "Hindi", "Marathi"]);
const bankQuestionType = z.enum(["mcq", "multiple_select", "true_false"]);
const scopedQuestion = z
  .object({
    exam_type: exam,
    class: klass,
    language: bankLanguage,
    text: z.string().trim().min(1).max(10000),
    options: z.string().max(5000).default(""),
    correct_answer: z
      .string()
      .trim()
      .regex(/^\d+(,\d+)*$/),
    type: bankQuestionType,
    difficulty: z.string().trim().min(1).max(80).default("Medium"),
    marks: z.number().positive().max(1000).default(1),
    tags: z.string().max(1000).default(""),
    option_display: z.string().trim().min(1).max(40).default("vertical"),
    question_no: z.number().int().positive().nullable().optional(),
  })
  .strict();

function validateScopedQuestion(row: z.infer<typeof scopedQuestion>) {
  const options = row.options ? row.options.split("|") : [];
  const answers = row.correct_answer.split(",").map(Number);
  if (row.type !== "true_false" && options.length < 2)
    throw new Error("At least two options are required for this question type.");
  if (row.type === "true_false" && answers.some((answer) => answer < 0 || answer > 1))
    throw new Error("True/false correct_answer must be 0 or 1.");
  if (row.type === "mcq" && answers.length !== 1)
    throw new Error("MCQ correct_answer must contain one option index.");
  if (row.type === "multiple_select" && answers.length < 1)
    throw new Error("Multiple-select questions need at least one correct option.");
  if (row.type !== "true_false" && answers.some((answer) => answer < 0 || answer >= options.length))
    throw new Error("Correct answer index is outside the options list.");
  if (new Set(answers).size !== answers.length)
    throw new Error("Correct answer indexes must be unique.");
}

export const listScopedQuestionBank = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token
      .extend({
        examType: z.string().max(80).optional(),
        className: z.string().max(40).optional(),
        language: bankLanguage.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "view");
    const db = await adminDb();
    let query = db
      .from("question_bank_questions")
      .select("*")
      .order("question_no", { ascending: true, nullsFirst: false })
      .order("created_at")
      .order("id");
    if (data.examType) query = query.eq("exam_type", exam.parse(data.examType));
    if (data.className) query = query.eq("class", klass.parse(data.className));
    if (data.language) query = query.eq("language", data.language);
    const { data: rows, error } = await query;
    if (error) {
      if (isMissingDatabaseObject(error))
        throw new Error("Question Bank needs its scoped database migration.");
      throw error;
    }
    return rows ?? [];
  });

export const createScopedQuestionBankQuestions = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token.extend({ rows: z.array(scopedQuestion).min(1).max(500) }).parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "add");
    data.rows.forEach(validateScopedQuestion);
    const db = await adminDb();
    const { error } = await db.from("question_bank_questions").insert(data.rows);
    if (error) {
      if (error.code === "23505")
        throw new Error("A question with the same text already exists in this Question Bank.");
      if (isMissingDatabaseObject(error))
        throw new Error("Question Bank needs its scoped database migration.");
      throw error;
    }
    return { ok: true };
  });

export const updateScopedQuestionBankQuestion = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.extend({ id: z.string().uuid(), row: scopedQuestion }).parse(d))
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "edit");
    validateScopedQuestion(data.row);
    const db = await adminDb();
    const { error } = await db.from("question_bank_questions").update(data.row).eq("id", data.id);
    if (error) {
      if (error.code === "23505")
        throw new Error("A question with the same text already exists in this Question Bank.");
      if (isMissingDatabaseObject(error))
        throw new Error("Question Bank needs its scoped database migration.");
      throw error;
    }
    return { ok: true };
  });

export const deleteScopedQuestionBankQuestion = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "delete");
    const db = await adminDb();
    const { error } = await db.from("question_bank_questions").delete().eq("id", data.id);
    if (error) {
      if (isMissingDatabaseObject(error))
        throw new Error("Question Bank needs its scoped database migration.");
      throw error;
    }
    return { ok: true };
  });

export const deleteScopedQuestionBankQuestions = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    token.extend({ ids: z.array(z.string().uuid()).min(1).max(500) }).parse(d),
  )
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "delete");
    const db = await adminDb();
    const { error } = await db.from("question_bank_questions").delete().in("id", data.ids);
    if (error) {
      if (isMissingDatabaseObject(error))
        throw new Error("Question Bank needs its scoped database migration.");
      throw error;
    }
    return { ok: true, deleted: data.ids.length };
  });

export const legacyQuestionIssues = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.parse(d))
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "view");
    const db = await adminDb();
    try {
      return await fetchAllRows((from, to) =>
        db
          .from("question_bank_migration_issues")
          .select("*")
          .eq("resolved", false)
          .order("assessment_id")
          .range(from, to),
      );
    } catch (error) {
      if (isMissingDatabaseObject(error as { code?: string })) return [];
      throw error;
    }
  });
export const promoteLegacySet = createServerFn({ method: "POST" })
  .validator((d: unknown) => token.extend({ assessmentId: z.string().min(1).max(120) }).parse(d))
  .handler(async ({ data }) => {
    await requirePermission(data.token, "questions", "add");
    const db = await adminDb();
    const { data: issue, error } = await db
      .from("question_bank_migration_issues")
      .select("*")
      .eq("assessment_id", data.assessmentId)
      .single();
    if (error) fail(error);
    if (!issue) throw new Error("Source not found");
    const rows = (issue.questions as Record<string, unknown>[]).map((q) =>
      question.parse({ ...q, exam_type: issue.exam_type, class: issue.class }),
    );
    const { error: saveError } = await db.from("question_bank").insert(rows);
    if (saveError) fail(saveError);
    // Resolving a legacy issue does not delete or rewrite its archived source.
    await db
      .from("question_bank_migration_issues")
      .update({ resolved: true })
      .eq("exam_type", issue.exam_type!)
      .eq("class", issue.class!);
    return { ok: true };
  });
