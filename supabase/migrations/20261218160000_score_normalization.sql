-- Proportional score normalization.
-- Raw score remains score; total_marks is the original assessment maximum.
-- Normalized values are persisted for exports and consumers, while historical
-- rows with no known maximum remain NULL rather than being guessed.
ALTER TABLE public.clicker_records
  ADD COLUMN IF NOT EXISTS total_marks numeric,
  ADD COLUMN IF NOT EXISTS normalized_score numeric,
  ADD COLUMN IF NOT EXISTS percentage numeric;

ALTER TABLE public.assessment_results
  ADD COLUMN IF NOT EXISTS total_marks numeric,
  ADD COLUMN IF NOT EXISTS normalized_score numeric,
  ADD COLUMN IF NOT EXISTS percentage numeric;

ALTER TABLE public.exam_scores
  ADD COLUMN IF NOT EXISTS total_marks numeric,
  ADD COLUMN IF NOT EXISTS normalized_score numeric,
  ADD COLUMN IF NOT EXISTS percentage numeric;

CREATE OR REPLACE FUNCTION public.standard_exam_maximum(p_exam_type text)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE upper(btrim(coalesce(p_exam_type, '')))
    WHEN 'ICA' THEN 10 WHEN 'MCA' THEN 20 WHEN 'FCA' THEN 20 ELSE NULL END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_normalized_score(
  p_exam_type text, p_score numeric, p_total_marks numeric
) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN public.standard_exam_maximum(p_exam_type) IS NULL
      OR p_score IS NULL OR p_total_marks IS NULL OR p_total_marks <= 0
      OR p_score < 0 OR p_score > p_total_marks THEN NULL
    ELSE round((p_score / p_total_marks) * public.standard_exam_maximum(p_exam_type), 6)
  END;
$$;

CREATE OR REPLACE FUNCTION public.evaluate_universal_clicker()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  a assessments%ROWTYPE; s student_enrollments%ROWTYPE; enabled boolean;
  q record; k text; v text; answer text; keys jsonb := '{}';
  obtained numeric := 0; max_marks numeric;
BEGIN
  NEW.exam_type:=upper(btrim(coalesce(NEW.exam_type,''))); NEW.class:=question_class(NEW.class);
  IF NEW.exam_type='' OR NEW.class='' THEN RAISE EXCEPTION 'Exam Type and Class are required for Clicker evaluation'; END IF;
  SELECT visible INTO enabled FROM exam_types WHERE name=NEW.exam_type FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown Exam Type: %',NEW.exam_type; END IF;
  IF NOT enabled THEN RAISE EXCEPTION 'Question Set Inactive: This Exam Type is currently hidden in Question Master and cannot be used for Clicker evaluation.'; END IF;
  SELECT * INTO a FROM assessments WHERE assessment_id=NEW.assessment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an assessment for school and session context'; END IF;
  IF upper(btrim(a.exam_type))<>NEW.exam_type OR question_class(a.class)<>NEW.class THEN RAISE EXCEPTION 'Assessment Exam Type and Class must match the Clicker row exactly'; END IF;
  IF a.school_id IS NULL OR (NEW.school_id IS NOT NULL AND NEW.school_id<>a.school_id) THEN RAISE EXCEPTION 'Assessment school does not match Clicker school'; END IF;
  NEW.school_id:=a.school_id; NEW.school_name:=a.school_name; NEW.total_marks:=NULLIF(a.total_marks,0);
  IF EXISTS(SELECT 1 FROM clicker_records c WHERE c.assessment_id=NEW.assessment_id AND c.id<>NEW.id AND (c.keypad_id=NEW.keypad_id OR (NEW.student_id IS NOT NULL AND c.student_id=NEW.student_id))) THEN RAISE EXCEPTION 'Duplicate Clicker record for this assessment and keypad/student. Edit the existing record.'; END IF;
  IF NEW.student_id IS NOT NULL THEN
    SELECT * INTO s FROM student_enrollments WHERE student_id=NEW.student_id AND academic_year=a.academic_year;
    IF NOT FOUND OR s.school_id<>NEW.school_id OR question_class(s.class)<>NEW.class OR (NEW.section IS NOT NULL AND upper(btrim(s.division))<>upper(btrim(NEW.section))) THEN RAISE EXCEPTION 'Student school, class or section does not match'; END IF;
  END IF;
  IF jsonb_typeof(NEW.answers) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Answers must be an object'; END IF;
  LOCK TABLE question_bank IN SHARE MODE;
  IF TG_OP='UPDATE' AND OLD.question_snapshot IS NOT NULL THEN
    IF (NEW.exam_type,NEW.class,NEW.assessment_id) IS DISTINCT FROM (OLD.exam_type,OLD.class,OLD.assessment_id) THEN RAISE EXCEPTION 'Evaluated exam context cannot change. Create a new assessment record'; END IF;
    NEW.question_snapshot:=OLD.question_snapshot;
  ELSE
    IF a.question_snapshot IS NULL THEN
      SELECT jsonb_agg(to_jsonb(b) ORDER BY question_no) INTO a.question_snapshot FROM question_bank b WHERE exam_type=NEW.exam_type AND class=NEW.class;
      UPDATE assessments SET question_snapshot=a.question_snapshot WHERE id=a.id;
    END IF;
    NEW.question_snapshot:=a.question_snapshot;
  END IF;
  IF NEW.question_snapshot IS NULL THEN RAISE EXCEPTION 'No universal questions for Exam Type % and Class %. No fallback key was used.',NEW.exam_type,NEW.class; END IF;
  FOR k,v IN SELECT key,value FROM jsonb_each_text(NEW.answers) LOOP
    k:=upper(btrim(k)); v:=upper(btrim(coalesce(v,'')));
    IF k ~ '^[0-9]+-S[0-9]+$' THEN
      IF split_part(k,'-',1)::integer<>substring(k FROM 'S([0-9]+)$')::integer THEN RAISE EXCEPTION 'Mismatched question column: %',k; END IF;
      k:=split_part(k,'-',2);
    END IF;
    IF k !~ '^S[1-9][0-9]{0,3}$' AND k<>'S10000' THEN RAISE EXCEPTION 'Invalid question column: %',k; END IF;
    IF v NOT IN ('','A','B','C','D') THEN RAISE EXCEPTION 'Invalid response for %: use A/B/C/D or blank',k; END IF;
    IF keys ? k THEN RAISE EXCEPTION 'Duplicate question column: %',k; END IF;
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.question_snapshot) b WHERE (b->>'question_no')::int=substring(k FROM 2)::int) THEN
      IF v<>'' THEN RAISE EXCEPTION 'No answer key for % / Class % / %',NEW.exam_type,NEW.class,k; END IF;
    ELSE keys:=keys||jsonb_build_object(k,v); END IF;
  END LOOP;
  NEW.answers:=keys; NEW.total_questions:=jsonb_array_length(NEW.question_snapshot); NEW.correct_answers:=0; NEW.attempted_questions:=0;
  FOR q IN SELECT value FROM jsonb_array_elements(NEW.question_snapshot) LOOP
    answer:=coalesce(keys->>('S'||(q.value->>'question_no')),'');
    IF answer<>'' THEN NEW.attempted_questions:=NEW.attempted_questions+1; END IF;
    IF answer=q.value->>'correct_answer' THEN
      NEW.correct_answers:=NEW.correct_answers+1;
      obtained:=obtained+coalesce((q.value->>'marks')::numeric,1);
    END IF;
  END LOOP;
  NEW.wrong_answers:=NEW.attempted_questions-NEW.correct_answers; NEW.score:=obtained;
  NEW.correct_rate:=CASE WHEN NEW.total_marks IS NOT NULL AND NEW.total_marks>0 THEN round(obtained/NEW.total_marks*100,1) ELSE 0 END;
  NEW.normalized_score:=public.calculate_normalized_score(NEW.exam_type,obtained,NEW.total_marks);
  NEW.percentage:=NEW.correct_rate; NEW.ranking:=NULL; NEW.evaluated_at:=now(); RETURN NEW;
END $$;

-- Rebuild already-evaluated rows from their assessment maximum without changing
-- unknown historical rows. New writes use the trigger above.
UPDATE public.clicker_records c SET total_marks=NULLIF(a.total_marks,0),
  normalized_score=public.calculate_normalized_score(c.exam_type,c.score,NULLIF(a.total_marks,0)),
  percentage=CASE WHEN NULLIF(a.total_marks,0)>0 THEN round(c.score/NULLIF(a.total_marks,0)*100,1) ELSE NULL END
FROM public.assessments a WHERE a.assessment_id=c.assessment_id;
UPDATE public.assessment_results r SET total_marks=NULLIF(a.total_marks,0),
  normalized_score=public.calculate_normalized_score(r.exam_type,r.score,NULLIF(a.total_marks,0)),
  percentage=CASE WHEN NULLIF(a.total_marks,0)>0 THEN round(r.score/NULLIF(a.total_marks,0)*100,1) ELSE NULL END
FROM public.assessments a WHERE a.assessment_id=r.assessment_id;

-- Keep the existing atomic Clicker write behavior, but rank by proportional
-- performance and carry all score representations into dependent tables.
CREATE OR REPLACE FUNCTION public.universal_clicker_write(p_mode text,p_rows jsonb DEFAULT '[]',p_ids uuid[] DEFAULT '{}',p_patch jsonb DEFAULT '{}',p_schools uuid[] DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE ids uuid[]:='{}';sids uuid[]:='{}';before_sids uuid[];aids text[]:='{}';before_aids text[];item jsonb;newid uuid;n integer:=0;col text;assignments text;
BEGIN
 LOCK TABLE clicker_records IN SHARE ROW EXCLUSIVE MODE; LOCK TABLE assessments IN SHARE MODE;
 IF cardinality(p_ids)<>(SELECT count(*) FROM clicker_records WHERE id=ANY(p_ids)) THEN RAISE EXCEPTION 'A Clicker record no longer exists. Refresh and retry.'; END IF;
 IF p_schools IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM clicker_records WHERE id=ANY(p_ids) AND (school_id IS NULL OR NOT school_id=ANY(p_schools))) THEN RAISE EXCEPTION 'School access denied'; END IF;
  IF EXISTS(SELECT 1 FROM assessments WHERE assessment_id IN (SELECT value->>'assessment_id' FROM jsonb_array_elements(p_rows) UNION SELECT p_patch->>'assessment_id') AND (school_id IS NULL OR NOT school_id=ANY(p_schools))) THEN RAISE EXCEPTION 'School access denied'; END IF;
 END IF;
 IF jsonb_array_length(p_rows)>500 OR cardinality(p_ids)>500 THEN RAISE EXCEPTION 'Maximum 500 records per batch'; END IF;
 SELECT array_agg(DISTINCT student_id) INTO before_sids FROM clicker_records WHERE id=ANY(p_ids);
 SELECT array_agg(DISTINCT assessment_id) INTO before_aids FROM clicker_records WHERE id=ANY(p_ids);
 IF p_mode='insert' THEN
  FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   INSERT INTO clicker_records(assessment_id,exam_type,keypad_id,student_id,student_name,roll_number,school_id,school_name,class,section,team,answers)
   VALUES(item->>'assessment_id',item->>'exam_type',item->>'keypad_id',nullif(item->>'student_id','')::uuid,item->>'student_name',item->>'roll_number',nullif(item->>'school_id','')::uuid,item->>'school_name',item->>'class',item->>'section',item->>'team',coalesce(item->'answers','{}')) RETURNING id INTO newid;
   ids:=array_append(ids,newid);n:=n+1;
  END LOOP;
 ELSIF p_mode='update' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_patch) k WHERE k<>ALL(ARRAY['assessment_id','exam_type','keypad_id','student_id','student_name','roll_number','school_id','school_name','class','section','team','answers'])) THEN RAISE EXCEPTION 'Calculated Clicker fields are read-only'; END IF;
  IF p_patch='{}'::jsonb THEN RETURN 0; END IF;
  SELECT string_agg(format('%I=r.%I',k,k),',') INTO assignments FROM jsonb_object_keys(p_patch) k;
  IF NOT p_patch ? 'answers' THEN assignments:=assignments||',answers=t.answers'; END IF;
  EXECUTE format('UPDATE clicker_records t SET %s FROM jsonb_populate_record(NULL::clicker_records,$1) r WHERE t.id=ANY($2)',assignments) USING p_patch,p_ids;
  GET DIAGNOSTICS n=ROW_COUNT;ids:=p_ids;
 ELSIF p_mode='delete' THEN DELETE FROM clicker_records WHERE id=ANY(p_ids);GET DIAGNOSTICS n=ROW_COUNT;
 ELSE RAISE EXCEPTION 'Unknown write mode'; END IF;
 IF p_schools IS NOT NULL AND EXISTS(SELECT 1 FROM clicker_records WHERE id=ANY(ids) AND (school_id IS NULL OR NOT school_id=ANY(p_schools))) THEN RAISE EXCEPTION 'School access denied'; END IF;
 SELECT array_agg(DISTINCT assessment_id) INTO aids FROM clicker_records WHERE id=ANY(ids); aids:=coalesce(aids,'{}')||coalesce(before_aids,'{}');
 SELECT array_agg(DISTINCT student_id) INTO sids FROM clicker_records WHERE id=ANY(ids); sids:=coalesce(sids,'{}')||coalesce(before_sids,'{}');
 DELETE FROM assessment_results WHERE clicker_id=ANY(ids);
 WITH ranks AS(SELECT id,rank() OVER(PARTITION BY school_id,assessment_id,exam_type,class,section ORDER BY percentage DESC NULLS LAST) r FROM clicker_records WHERE assessment_id=ANY(aids) AND evaluated_at IS NOT NULL)
 UPDATE clicker_records c SET ranking=r.r FROM ranks r WHERE c.id=r.id;
 INSERT INTO assessment_results(assessment_id,keypad_id,student_id,student_name,school_id,school_name,class,section,score,total_marks,normalized_score,percentage,total_questions,correct_answers,wrong_answers,correct_rate,ranking,answers,exam_type,attempted_questions,unattempted_questions,question_snapshot,clicker_id)
 SELECT assessment_id,keypad_id,student_id,student_name,school_id,school_name,class,section,score,total_marks,normalized_score,percentage,total_questions,correct_answers,wrong_answers,correct_rate,ranking,answers,exam_type,attempted_questions,unattempted_questions,question_snapshot,id FROM clicker_records WHERE assessment_id=ANY(aids) AND evaluated_at IS NOT NULL
 ON CONFLICT(assessment_id,keypad_id) DO UPDATE SET student_id=excluded.student_id,student_name=excluded.student_name,school_id=excluded.school_id,school_name=excluded.school_name,class=excluded.class,section=excluded.section,score=excluded.score,total_marks=excluded.total_marks,normalized_score=excluded.normalized_score,percentage=excluded.percentage,total_questions=excluded.total_questions,correct_answers=excluded.correct_answers,wrong_answers=excluded.wrong_answers,correct_rate=excluded.correct_rate,ranking=excluded.ranking,answers=excluded.answers,exam_type=excluded.exam_type,attempted_questions=excluded.attempted_questions,unattempted_questions=excluded.unattempted_questions,question_snapshot=excluded.question_snapshot,clicker_id=excluded.clicker_id,calculated_at=now();
 INSERT INTO exam_scores(school_id,student_id,exam_type,academic_year,subject,score,total_marks,normalized_score,percentage)
 SELECT DISTINCT ON(c.student_id,c.exam_type,a.academic_year,coalesce(a.subject,'')) c.school_id,c.student_id,c.exam_type,a.academic_year,a.subject,c.score,c.total_marks,c.normalized_score,c.percentage
 FROM clicker_records c JOIN assessments a USING(assessment_id) WHERE c.student_id=ANY(sids) AND c.evaluated_at IS NOT NULL
 AND EXISTS(SELECT 1 FROM assessments changed WHERE changed.assessment_id=ANY(aids) AND upper(btrim(changed.exam_type))=c.exam_type)
 ORDER BY c.student_id,c.exam_type,a.academic_year,coalesce(a.subject,''),a.date DESC NULLS LAST,c.evaluated_at DESC,c.id DESC
 ON CONFLICT(student_id,exam_type,academic_year,(coalesce(subject,''))) DO UPDATE SET score=excluded.score,total_marks=excluded.total_marks,normalized_score=excluded.normalized_score,percentage=excluded.percentage,school_id=excluded.school_id;
 RETURN n;
END $$;
