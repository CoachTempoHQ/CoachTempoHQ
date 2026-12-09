-- Season milestone dates: Call Out Meeting, Boys/Girls State Championships, End of Year Banquet
-- Fully idempotent migration (safe to re-run).

ALTER TABLE public.seasons
  ADD COLUMN IF NOT EXISTS call_out_meeting_date date,
  ADD COLUMN IF NOT EXISTS boys_state_meet_date date,
  ADD COLUMN IF NOT EXISTS girls_state_meet_date date,
  ADD COLUMN IF NOT EXISTS banquet_date date;
