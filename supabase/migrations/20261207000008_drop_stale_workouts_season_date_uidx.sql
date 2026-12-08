-- Drop legacy single-team unique index on (season_id, workout_date) left behind when
-- 20261206000001_team_settings_and_custom_bands.sql added per-athlete 1-on-1 workouts
-- (it attempted to drop constraint workouts_season_id_workout_date_key instead of this index).
-- Partial unique indexes workouts_team_season_date_uniq (athlete_id IS NULL) and
-- workouts_athlete_date_uniq (athlete_id IS NOT NULL) remain active and enforce uniqueness.
DROP INDEX IF EXISTS public.workouts_season_date_uidx;
