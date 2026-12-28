-- Preserve all supported imported question formats in the live exam schema.
BEGIN;
ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_question_type_check;
ALTER TABLE public.questions
  ADD CONSTRAINT questions_question_type_check
  CHECK (question_type IN ('single_choice','multiple_choice','true_false','short_answer','essay','checkbox','fill_blank','matching'));
GRANT SELECT (question_type, prompt, options, points) ON public.questions TO examguard_runtime;
GRANT INSERT (question_type, prompt, options, answer_key, points) ON public.questions TO examguard_runtime;
COMMIT;
