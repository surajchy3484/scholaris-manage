import { useCallback, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";

import { DataGrid, type GridColumn } from "@/components/data-grid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RequireModule } from "@/components/require-module";
import { SheetImportDialog, pick, type ParsedBase } from "@/components/master/sheet-import-dialog";
import { useAuth } from "@/lib/auth";
import {
  createScopedQuestions,
  deleteScopedQuestion,
  deleteScopedQuestions,
  fetchScopedQuestionBank,
  updateScopedQuestion,
  type ScopedQuestion,
  type ScopedQuestionInput,
} from "@/lib/question-bank";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const ALL = "all" as const;
const EXAM_TYPES = [ALL, "ICA", "MCA", "FCA"] as const;
const CLASSES = [ALL, "5", "6", "7", "8", "9"] as const;
const LANGUAGES = [ALL, "English", "Hindi", "Marathi"] as const;
const QUESTION_TYPES = ["mcq", "multiple_select", "true_false"] as const;
type Language = Exclude<(typeof LANGUAGES)[number], typeof ALL>;
type QuestionType = (typeof QUESTION_TYPES)[number];

type BankScope = {
  examType: (typeof EXAM_TYPES)[number];
  className: (typeof CLASSES)[number];
  language: (typeof LANGUAGES)[number];
};

type ParsedQuestion = ParsedBase & ScopedQuestionInput;

const QUESTION_BANK_SAMPLE = {
  fileName: "question-bank-template.xlsx",
  sheetName: "Question Bank",
  rows: [
    {
      text: "What is 2 + 2?",
      options: "3|4|5|6",
      correct_answer: "1",
      type: "mcq",
      difficulty: "Easy",
      marks: 1,
      tags: "arithmetic|addition",
      option_display: "vertical",
    },
    {
      text: "Select the prime numbers.",
      options: "2|3|4|5",
      correct_answer: "0,1,3",
      type: "multiple_select",
      difficulty: "Medium",
      marks: 2,
      tags: "numbers",
      option_display: "vertical",
    },
  ],
};

export const Route = createFileRoute("/question-bank")({
  head: () => ({
    meta: [
      { title: "Question Bank — SchoolRise" },
      {
        name: "description",
        content: "Manage separate Question Banks by Exam Type, Class, and Language.",
      },
    ],
  }),
  component: () => (
    <RequireModule module="questions">
      <QuestionBankPage />
    </RequireModule>
  ),
});

function validateAnswer(value: string, type: QuestionType, options: string) {
  const errors: string[] = [];
  const answers = value
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((part) => Number.isFinite(part));
  const optionCount = options ? options.split("|").length : 0;
  if (!/^\d+(,\d+)*$/.test(value)) errors.push("correct_answer must use zero-based index values");
  if (type === "mcq" && answers.length !== 1) errors.push("MCQ requires one correct index");
  if (type === "multiple_select" && answers.length < 1)
    errors.push("Multiple-select requires at least one correct index");
  if (type === "true_false" && answers.some((answer) => answer < 0 || answer > 1))
    errors.push("True/false index must be 0 or 1");
  if (type !== "true_false" && optionCount < 2) errors.push("At least two options are required");
  if (type !== "true_false" && answers.some((answer) => answer < 0 || answer >= optionCount))
    errors.push("Correct index is outside the options list");
  if (new Set(answers).size !== answers.length) errors.push("Correct indexes must be unique");
  return errors;
}

function QuestionBankPage() {
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const [scope, setScope] = useState<BankScope | null>(null);
  const [selection, setSelection] = useState<Partial<BankScope>>({});
  const [importOpen, setImportOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ScopedQuestionInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const list = useQuery({
    queryKey: ["scoped-question-bank", scope?.examType, scope?.className, scope?.language],
    queryFn: () =>
      fetchScopedQuestionBank(
        scope!.examType === ALL ? undefined : scope!.examType,
        scope!.className === ALL ? undefined : scope!.className,
        scope!.language === ALL ? undefined : scope!.language,
      ),
    enabled: scope !== null,
  });
  const rows = useMemo(() => (list.data ?? []) as ScopedQuestion[], [list.data]);
  const removeQuestion = useCallback(
    async (id: string) => {
      if (!window.confirm("Delete this question? This cannot be undone.")) return;
      try {
        await deleteScopedQuestion(id);
        setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
        await queryClient.invalidateQueries({ queryKey: ["scoped-question-bank"] });
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Could not delete question");
      }
    },
    [queryClient],
  );
  const visibleRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          (!typeFilter || row.type === typeFilter) &&
          (!difficultyFilter || row.difficulty === difficultyFilter),
      ),
    [difficultyFilter, rows, typeFilter],
  );
  const difficulties = [...new Set(rows.map((row) => row.difficulty))].sort();
  const exactScope =
    scope !== null && scope.examType !== ALL && scope.className !== ALL && scope.language !== ALL;
  const allVisibleSelected =
    visibleRows.length > 0 && visibleRows.every((row) => selectedIds.includes(row.id));
  const allBankSelected = allVisibleSelected && visibleRows.length === rows.length;

  const columns = useMemo<GridColumn<ScopedQuestion>[]>(
    () => [
      { key: "exam_type", label: "Exam Type", value: (row) => row.exam_type, export: false },
      { key: "grade", label: "Grade", value: (row) => row.class, export: false },
      { key: "text", label: "text", value: (row) => row.text },
      { key: "options", label: "options", value: (row) => row.options },
      { key: "correct_answer", label: "correct_answer", value: (row) => row.correct_answer },
      { key: "type", label: "type", value: (row) => row.type },
      { key: "difficulty", label: "difficulty", value: (row) => row.difficulty },
      { key: "marks", label: "marks", value: (row) => row.marks },
      { key: "tags", label: "tags", value: (row) => row.tags },
      { key: "option_display", label: "option_display", value: (row) => row.option_display },
      {
        key: "actions",
        label: "Actions",
        value: () => "",
        render: (row) => (
          <div className="flex items-center gap-1">
            {can("questions", "edit") && exactScope && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Edit question ${row.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setEditingId(row.id);
                  setDraft(toInput(row));
                }}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {can("questions", "delete") && exactScope && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete question ${row.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void removeQuestion(row.id);
                }}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            )}
          </div>
        ),
      },
    ],
    [can, exactScope, removeQuestion],
  );

  function openNewQuestion() {
    if (!scope || !exactScope) return;
    setEditingId(null);
    setDraft({
      exam_type: scope.examType,
      class: scope.className,
      language: scope.language as Language,
      text: "",
      options: "",
      correct_answer: "0",
      type: "mcq",
      difficulty: "Medium",
      marks: 1,
      tags: "",
      option_display: "vertical",
      question_no: null,
    });
  }

  async function saveQuestion() {
    if (!draft) return;
    setSaving(true);
    try {
      if (editingId) await updateScopedQuestion(editingId, draft);
      else await createScopedQuestions([draft]);
      setDraft(null);
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ["scoped-question-bank"] });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not save question");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSelectedQuestions() {
    if (!exactScope || selectedIds.length === 0) return;
    if (
      !window.confirm(
        allBankSelected
          ? `Delete all ${selectedIds.length} questions in this Question Bank? This cannot be undone.`
          : `Delete ${selectedIds.length} selected question${selectedIds.length === 1 ? "" : "s"}? This cannot be undone.`,
      )
    )
      return;
    try {
      for (let start = 0; start < selectedIds.length; start += 500) {
        await deleteScopedQuestions(selectedIds.slice(start, start + 500));
      }
      setSelectedIds([]);
      await queryClient.invalidateQueries({ queryKey: ["scoped-question-bank"] });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not delete selected questions");
    }
  }

  if (!scope) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-3 py-10 sm:px-6">
        <header>
          <h1 className="font-display text-3xl font-bold">Question Bank</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Select the exact bank to open. Questions from other Exam Types, Classes, or Languages
            will not be shown.
          </p>
        </header>
        <section className="grid gap-5 rounded-2xl border bg-card p-6 shadow-sm sm:grid-cols-3">
          <ScopeSelect
            label="Exam Type"
            value={selection.examType ?? ""}
            options={EXAM_TYPES}
            onChange={(value) =>
              setSelection((current) => ({ ...current, examType: value as BankScope["examType"] }))
            }
          />
          <ScopeSelect
            label="Class"
            value={selection.className ?? ""}
            options={CLASSES}
            onChange={(value) =>
              setSelection((current) => ({
                ...current,
                className: value as BankScope["className"],
              }))
            }
          />
          <ScopeSelect
            label="Language"
            value={selection.language ?? ""}
            options={LANGUAGES}
            onChange={(value) =>
              setSelection((current) => ({ ...current, language: value as BankScope["language"] }))
            }
          />
          <div className="sm:col-span-3">
            <Button
              disabled={!selection.examType || !selection.className || !selection.language}
              onClick={() => {
                setSelectedIds([]);
                setScope(selection as BankScope);
              }}
            >
              Continue
            </Button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-3 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Question Bank</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {scope.examType} · Class {scope.className} · {scope.language}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setSelectedIds([]);
            setScope(null);
          }}
        >
          Change selection
        </Button>
      </header>
      {list.error && (
        <p className="text-destructive" role="alert">
          {list.error.message}
        </p>
      )}
      <DataGrid
        title={`${scope.examType} · Class ${scope.className} · ${scope.language}`}
        description={`${visibleRows.length.toLocaleString()} questions`}
        rows={visibleRows}
        columns={columns}
        getId={(row) => row.id}
        initialPageSize={100}
        selectedIds={exactScope ? selectedIds : undefined}
        onSelectedChange={exactScope ? setSelectedIds : undefined}
        initialPageSize={50}
        filename={`question-bank-${scope.examType}-${scope.className}-${scope.language}`}
        loading={list.isLoading}
        filters={
          <>
            <select
              aria-label="Question type filter"
              className="rounded border bg-background p-2"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
            >
              <option value="">All types</option>
              {QUESTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
            <select
              aria-label="Difficulty filter"
              className="rounded border bg-background p-2"
              value={difficultyFilter}
              onChange={(event) => setDifficultyFilter(event.target.value)}
            >
              <option value="">All difficulties</option>
              {difficulties.map((difficulty) => (
                <option key={difficulty} value={difficulty}>
                  {difficulty}
                </option>
              ))}
            </select>
          </>
        }
        toolbar={
          <>
            {can("questions", "delete") && exactScope && (
              <Button
                variant="outline"
                disabled={visibleRows.length === 0}
                onClick={() =>
                  setSelectedIds(allVisibleSelected ? [] : visibleRows.map((row) => row.id))
                }
              >
                {allVisibleSelected ? "Clear Selection" : "Select All Questions"}
              </Button>
            )}
            {can("questions", "delete") && exactScope && selectedIds.length > 0 && (
              <Button variant="destructive" onClick={() => void deleteSelectedQuestions()}>
                {allBankSelected
                  ? "Delete All Questions"
                  : `Delete Selected (${selectedIds.length})`}
              </Button>
            )}
            {can("questions", "add") && exactScope && (
              <Button onClick={openNewQuestion}>Add Question</Button>
            )}
            {can("questions", "add") && exactScope && (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                Upload Excel/CSV
              </Button>
            )}
          </>
        }
        emptyMessage="No questions exist in the selected Question Bank scope."
      />
      {!exactScope && (
        <p className="text-sm text-muted-foreground">
          This is an aggregate view. Select a specific Exam Type, Class, and Language to add or
          upload questions.
        </p>
      )}
      <SheetImportDialog<ParsedQuestion>
        open={importOpen}
        onOpenChange={setImportOpen}
        title={`Upload ${scope.examType} · Class ${scope.className} · ${scope.language}`}
        sample={QUESTION_BANK_SAMPLE}
        description="Use the exact columns: text, options, correct_answer, type, difficulty, marks, tags, option_display. Separate options with | and use zero-based correct indexes."
        parse={async (raw) => {
          const existing = new Set(rows.map((row) => row.text.trim().toLowerCase()));
          const seen = new Set<string>();
          return raw.map((row, index) => {
            const text = pick(row, "text");
            const options = pick(row, "options");
            const type = pick(row, "type").toLowerCase() as QuestionType;
            const correct_answer = pick(row, "correct_answer");
            const marks = Number(pick(row, "marks") || 1);
            const errors: string[] = [];
            if (!text) errors.push("text is required");
            if (!QUESTION_TYPES.includes(type))
              errors.push("type must be mcq, multiple_select, or true_false");
            if (!Number.isFinite(marks) || marks <= 0)
              errors.push("marks must be greater than zero");
            errors.push(...validateAnswer(correct_answer, type, options));
            const duplicateKey = text.trim().toLowerCase();
            const duplicate = Boolean(
              duplicateKey && (existing.has(duplicateKey) || seen.has(duplicateKey)),
            );
            if (duplicate) errors.push("Duplicate question text in this bank");
            if (duplicateKey) seen.add(duplicateKey);
            return {
              _row: index + 2,
              errors,
              duplicate,
              exam_type: scope.examType,
              class: scope.className,
              language: scope.language,
              text,
              options,
              correct_answer,
              type,
              difficulty: pick(row, "difficulty") || "Medium",
              marks,
              tags: pick(row, "tags"),
              option_display: pick(row, "option_display") || "vertical",
              question_no: null,
            } as ParsedQuestion;
          });
        }}
        columns={[
          { label: "text", get: (row) => row.text },
          { label: "options", get: (row) => row.options },
          { label: "correct_answer", get: (row) => row.correct_answer },
          { label: "type", get: (row) => row.type },
          { label: "difficulty", get: (row) => row.difficulty },
          { label: "marks", get: (row) => row.marks },
          { label: "tags", get: (row) => row.tags },
          { label: "option_display", get: (row) => row.option_display },
        ]}
        commit={async (valid, onProgress) => {
          for (let index = 0; index < valid.length; index += 500) {
            const batch = valid.slice(index, index + 500);
            await createScopedQuestions(
              batch.map(
                ({ _row, _file, errors: _errors, duplicate: _duplicate, ...question }) => question,
              ),
            );
            onProgress?.(Math.min(index + 500, valid.length));
          }
          await queryClient.invalidateQueries({ queryKey: ["scoped-question-bank"] });
          return `Imported ${valid.length} questions into ${scope.examType} · Class ${scope.className} · ${scope.language}.`;
        }}
      />
      <QuestionEditorDialog
        open={draft !== null}
        draft={draft}
        editing={editingId !== null}
        saving={saving}
        onChange={setDraft}
        onClose={() => setDraft(null)}
        onSave={() => void saveQuestion()}
      />
    </main>
  );
}

function ScopeSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      <select
        required
        className="rounded-lg border bg-background p-2.5"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select {label}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option === ALL ? "All" : option}
          </option>
        ))}
      </select>
    </label>
  );
}

function toInput(row: ScopedQuestion): ScopedQuestionInput {
  const { id: _id, created_at: _created, updated_at: _updated, ...input } = row;
  return input;
}

function QuestionEditorDialog({
  open,
  draft,
  editing,
  saving,
  onChange,
  onClose,
  onSave,
}: {
  open: boolean;
  draft: ScopedQuestionInput | null;
  editing: boolean;
  saving: boolean;
  onChange: (draft: ScopedQuestionInput | null) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  if (!draft) return null;
  const set = <K extends keyof ScopedQuestionInput>(key: K, value: ScopedQuestionInput[K]) =>
    onChange({ ...draft, [key]: value });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Question" : "Add Question"}</DialogTitle>
          <DialogDescription>
            {draft.exam_type} · Class {draft.class} · {draft.language}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <label className="grid gap-1 text-sm font-medium">
            Question text
            <textarea
              className="min-h-24 rounded-lg border bg-background p-2"
              value={draft.text}
              onChange={(event) => set("text", event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Options{" "}
            <Input
              placeholder="Option A|Option B|Option C"
              value={draft.options}
              onChange={(event) => set("options", event.target.value)}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Correct answer index{" "}
              <Input
                value={draft.correct_answer}
                onChange={(event) => set("correct_answer", event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Question type{" "}
              <select
                className="rounded-lg border bg-background p-2"
                value={draft.type}
                onChange={(event) => set("type", event.target.value as QuestionType)}
              >
                {QUESTION_TYPES.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Difficulty{" "}
              <Input
                value={draft.difficulty}
                onChange={(event) => set("difficulty", event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Marks{" "}
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={draft.marks}
                onChange={(event) => set("marks", Number(event.target.value))}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Tags{" "}
              <Input value={draft.tags} onChange={(event) => set("tags", event.target.value)} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Option display{" "}
              <Input
                value={draft.option_display}
                onChange={(event) => set("option_display", event.target.value)}
              />
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving || !draft.text.trim()} onClick={onSave}>
            {saving ? "Saving…" : "Save Question"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
