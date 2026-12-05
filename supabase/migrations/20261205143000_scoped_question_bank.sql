-- Scoped Question Bank records for Exam Type + Class + Language.
-- This table has no foreign keys, triggers, or references to Question Master,
-- assessments, Clicker, or any other application module.
CREATE TABLE IF NOT EXISTS public.question_bank_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_type text NOT NULL CHECK (exam_type = upper(btrim(exam_type)) AND length(exam_type) BETWEEN 1 AND 80),
  class text NOT NULL CHECK (length(btrim(class)) BETWEEN 1 AND 40),
  language text NOT NULL CHECK (language IN ('English', 'Hindi', 'Marathi')),
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 10000),
  options text NOT NULL DEFAULT '',
  correct_answer text NOT NULL CHECK (correct_answer ~ '^[0-9]+(,[0-9]+)*$'),
  type text NOT NULL CHECK (type IN ('mcq', 'multiple_select', 'true_false')),
  difficulty text NOT NULL DEFAULT 'Medium',
  marks numeric NOT NULL DEFAULT 1 CHECK (marks > 0),
  tags text NOT NULL DEFAULT '',
  option_display text NOT NULL DEFAULT 'vertical',
  question_no integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_type, class, language, text)
);

CREATE INDEX IF NOT EXISTS question_bank_questions_scope_idx
  ON public.question_bank_questions (exam_type, class, language, created_at, id);

ALTER TABLE public.question_bank_questions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.question_bank_questions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.question_bank_questions TO service_role;
DROP POLICY IF EXISTS server_only ON public.question_bank_questions;
CREATE POLICY server_only ON public.question_bank_questions
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Preserve existing standalone Question Bank records when the previous table exists.
DO $$
BEGIN
  IF to_regclass('public.question_bank_uploads') IS NOT NULL THEN
    INSERT INTO public.question_bank_questions
      (exam_type, class, language, text, options, correct_answer, type, difficulty, marks, tags, option_display, question_no)
    SELECT
      exam_type,
      class,
      'English',
      coalesce(nullif(btrim(question_text), ''), 'Imported question ' || question_no::text),
      '',
      CASE upper(correct_answer)
        WHEN 'A' THEN '0'
        WHEN 'B' THEN '1'
        WHEN 'C' THEN '2'
        WHEN 'D' THEN '3'
        ELSE '0'
      END,
      'mcq',
      coalesce(nullif(btrim(difficulty), ''), 'Medium'),
      coalesce(marks, 1),
      '',
      'vertical',
      question_no
    FROM public.question_bank_uploads
    ON CONFLICT (exam_type, class, language, text) DO NOTHING;
  END IF;
END $$;
