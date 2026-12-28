-- Teacher-controlled examination lifecycle and planned calendar date.
BEGIN;
ALTER TABLE public.examinations
  ADD COLUMN IF NOT EXISTS scheduled_date DATE,
  ADD COLUMN IF NOT EXISTS actual_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS actual_stopped_at TIMESTAMPTZ;
GRANT SELECT (scheduled_date, actual_started_at, actual_stopped_at) ON public.examinations TO examguard_runtime;
GRANT INSERT (scheduled_date) ON public.examinations TO examguard_runtime;
GRANT UPDATE (status, actual_started_at, actual_stopped_at) ON public.examinations TO examguard_runtime;
COMMIT;
