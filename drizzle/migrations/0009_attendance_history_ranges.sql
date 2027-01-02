-- Historical dashboards use the roster that applied to each recorded year.
-- The app server resolves the user and school allowlist before invoking this RPC.
CREATE OR REPLACE FUNCTION public.reap_dashboard_attendance_history(
  p_schools uuid[],
  p_start date DEFAULT NULL,
  p_end date DEFAULT NULL,
  p_class text DEFAULT NULL,
  p_division text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
WITH roster AS (
  SELECT DISTINCT student_id, school_id, class, coalesce(division, '') AS division, academic_year
  FROM student_enrollments
  WHERE school_id = ANY(p_schools)
    AND (p_class IS NULL OR class = p_class)
    AND (p_division IS NULL OR coalesce(division, '') = p_division)
), cohorts AS (
  SELECT school_id, class, division, academic_year, count(*)::integer AS students
  FROM roster
  GROUP BY school_id, class, division, academic_year
), marks AS (
  SELECT DISTINCT ON (a.student_id, a.school_id, a.academic_year, a.date)
    a.student_id, a.school_id, a.academic_year, a.date, a.status, r.class, r.division
  FROM attendance a
  JOIN roster r
    ON r.student_id = a.student_id
   AND r.school_id = a.school_id
   AND r.academic_year = a.academic_year
  WHERE a.school_id = ANY(p_schools)
    AND (p_start IS NULL OR a.date >= p_start)
    AND (p_end IS NULL OR a.date <= p_end)
    AND a.status IN ('present', 'absent')
  ORDER BY a.student_id, a.school_id, a.academic_year, a.date, a.created_at DESC, a.id DESC
), daily AS (
  SELECT
    m.school_id,
    m.class,
    m.division,
    m.date,
    count(*) FILTER (WHERE m.status = 'present')::integer AS present,
    count(*)::integer AS recorded,
    c.students AS expected
  FROM marks m
  JOIN cohorts c USING (school_id, class, division, academic_year)
  GROUP BY m.school_id, m.class, m.division, m.date, c.students
)
SELECT coalesce(
  jsonb_agg(
    jsonb_build_object(
      'school_id', school_id,
      'class', class,
      'division', division,
      'date', date,
      'present', present,
      'expected', expected,
      'recorded', recorded
    ) ORDER BY date, school_id, class, division
  ),
  '[]'::jsonb
)
FROM daily;
$$;

REVOKE ALL ON FUNCTION public.reap_dashboard_attendance_history(uuid[], date, date, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reap_dashboard_attendance_history(uuid[], date, date, text, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';