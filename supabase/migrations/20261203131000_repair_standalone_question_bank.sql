-- Repair migration for deployments where the standalone Question Bank migration
-- was recorded or deployed without creating its table.
CREATE TABLE IF NOT EXISTS public.question_bank_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_type text NOT NULL CHECK (exam_type = upper(btrim(exam_type)) AND length(exam_type) BETWEEN 1 AND 80),
  class text NOT NULL CHECK (length(btrim(class)) BETWEEN 1 AND 40),
  question_no integer NOT NULL CHECK (question_no BETWEEN 1 AND 10000),
  question_text text,
  correct_answer text NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
  subject text,
  parameter text,
  chapter text,
  topic text,
  marks numeric NOT NULL DEFAULT 1 CHECK (marks > 0),
  difficulty text NOT NULL DEFAULT 'Medium',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_type, class, question_no)
);

CREATE INDEX IF NOT EXISTS question_bank_uploads_exam_class_idx
  ON public.question_bank_uploads (exam_type, class, question_no);

ALTER TABLE public.question_bank_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.question_bank_uploads FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.question_bank_uploads TO service_role;
DROP POLICY IF EXISTS server_only ON public.question_bank_uploads;
CREATE POLICY server_only ON public.question_bank_uploads
  FOR ALL TO service_role USING (true) WITH CHECK (true);
