import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { DataGrid, type GridColumn } from "@/components/data-grid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RequireModule } from "@/components/require-module";
import { SheetImportDialog, pick, type ParsedBase } from "@/components/master/sheet-import-dialog";
import { useAuth } from "@/lib/auth";
import { QUESTION_SAMPLE } from "@/lib/sample-templates";
import {
  bankKey,
  fetchStandaloneQuestionBank,
  fetchStandaloneQuestionBankFacets,
  normalizeClass,
  normalizeExam,
  saveStandaloneQuestionBank,
  type BankQuestion,
} from "@/lib/question-bank";

export const Route = createFileRoute("/question-bank")({
  head: () => ({
    meta: [
      { title: "Question Bank — SchoolRise" },
      {
        name: "description",
        content: "Upload and filter standalone Question Bank records by class and exam type.",
      },
      { property: "og:title", content: "Question Bank — SchoolRise" },
      {
        property: "og:description",
        content: "Browse and upload standalone questions by class and exam type.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <RequireModule module="questions">
      <QuestionBankPage />
    </RequireModule>
  ),
});

type ParsedQuestion = ParsedBase & Omit<BankQuestion, "id" | "created_at" | "updated_at">;

function QuestionBankPage() {
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const [exam, setExam] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const facets = useQuery({
    queryKey: ["standalone-question-bank-facets"],
    queryFn: fetchStandaloneQuestionBankFacets,
  });
  const list = useQuery({
    queryKey: ["standalone-question-bank", exam, classFilter],
    queryFn: () => fetchStandaloneQuestionBank(exam, classFilter),
  });

  const columns = useMemo<GridColumn<BankQuestion>[]>(
    () => [
      { key: "exam_type", label: "Exam Type", value: (row) => row.exam_type },
      { key: "class", label: "Class", value: (row) => row.class },
      { key: "question_no", label: "Question Number", value: (row) => row.question_no },
      { key: "question_text", label: "Question", value: (row) => row.question_text ?? "" },
      { key: "correct_answer", label: "Answer Key", value: (row) => row.correct_answer },
      { key: "subject", label: "Subject", value: (row) => row.subject ?? "" },
      { key: "parameter", label: "Parameter", value: (row) => row.parameter ?? "" },
      { key: "chapter", label: "Chapter", value: (row) => row.chapter ?? "" },
      { key: "topic", label: "Topic", value: (row) => row.topic ?? "" },
      { key: "marks", label: "Marks", value: (row) => row.marks },
      { key: "difficulty", label: "Difficulty", value: (row) => row.difficulty },
    ],
    [],
  );

  return (
    <main className="mx-auto max-w-7xl space-y-4 px-3 py-6 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold">Question Bank</h1>
        <p className="text-sm text-muted-foreground">
          Import and view standalone questions. Filter only by class and exam type.
        </p>
      </header>
      {list.error && (
        <p role="alert" className="text-destructive">
          {list.error.message}
        </p>
      )}
      <DataGrid
        title="Uploaded question records"
        description={`${(list.data?.length ?? 0).toLocaleString()} questions`}
        rows={list.data ?? []}
        columns={columns}
        getId={(row) => row.id}
        filename="question-bank"
        loading={list.isLoading}
        filters={
          <>
            <select
              aria-label="Exam Type filter"
              className="rounded border bg-background p-2"
              value={exam}
              onChange={(event) => setExam(event.target.value)}
            >
              <option value="">All Exam Types</option>
              {facets.data?.examTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
            <Input
              aria-label="Class filter"
              className="w-36"
              placeholder="All classes"
              value={classFilter}
              onChange={(event) => setClassFilter(normalizeClass(event.target.value))}
            />
          </>
        }
        toolbar={
          can("questions", "add") ? (
            <Button onClick={() => setImportOpen(true)}>Import questions</Button>
          ) : null
        }
      />
      <SheetImportDialog<ParsedQuestion>
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Import Question Bank"
        sample={QUESTION_SAMPLE}
        description="Required: Exam Type, Class, Question Number and Correct Answer Key. Optional: Question, Subject, Parameter, Chapter, Topic, Marks and Difficulty."
        parse={async (raw) => {
          const existing = new Set(
            (await fetchStandaloneQuestionBank()).map((question) =>
              bankKey(question.exam_type, question.class, question.question_no),
            ),
          );
          const seen = new Set<string>();
          return raw.map((row, index) => {
            const exam_type = normalizeExam(pick(row, "Exam Type", "exam_type") || exam);
            const className = normalizeClass(pick(row, "Class") || classFilter);
            const question_no = Number(pick(row, "Question Number", "Question No", "question_no"));
            const correct_answer = pick(
              row,
              "Correct Answer Key",
              "Correct Ans",
              "Correct Answer",
              "correct_answer",
              "Answer",
            )
              .trim()
              .toUpperCase();
            const marks = Number(pick(row, "Marks", "mark") || 1);
            const key = bankKey(exam_type, className, question_no);
            const errors: string[] = [];
            if (!exam_type) errors.push("Exam Type required");
            if (!className) errors.push("Class required");
            if (!Number.isInteger(question_no) || question_no < 1 || question_no > 10000)
              errors.push("Invalid question number");
            if (!/^[ABCD]$/.test(correct_answer)) errors.push("Answer key must be A/B/C/D");
            if (!Number.isFinite(marks) || marks <= 0)
              errors.push("Marks must be greater than zero");
            const duplicate = existing.has(key) || seen.has(key);
            if (duplicate) errors.push("Duplicate key — skipped");
            seen.add(key);
            return {
              _row: index + 2,
              errors,
              duplicate,
              exam_type,
              class: className,
              question_no,
              correct_answer,
              question_text: pick(row, "Question", "Question Text", "question_text") || null,
              parameter: pick(row, "Parameter", "parameter") || null,
              chapter: pick(row, "Chapter", "chapter") || null,
              topic: pick(row, "Topic", "topic") || null,
              subject: pick(row, "Subject", "subject") || null,
              marks,
              difficulty: pick(row, "Difficulty", "difficulty") || "Medium",
            };
          });
        }}
        columns={[
          { label: "Exam Type", get: (row) => row.exam_type },
          { label: "Class", get: (row) => row.class },
          { label: "Question Number", get: (row) => row.question_no },
          { label: "Answer", get: (row) => row.correct_answer },
        ]}
        commit={async (valid, onProgress) => {
          for (let index = 0; index < valid.length; index += 500) {
            const batch = valid.slice(index, index + 500);
            await saveStandaloneQuestionBank(
              batch.map(
                ({ _row, _file, errors: _errors, duplicate: _duplicate, ...question }) => question,
              ),
            );
            onProgress?.(Math.min(index + 500, valid.length));
          }
          await queryClient.invalidateQueries({ queryKey: ["standalone-question-bank"] });
          await queryClient.invalidateQueries({ queryKey: ["standalone-question-bank-facets"] });
          return `Imported ${valid.length} questions.`;
        }}
      />
    </main>
  );
}
