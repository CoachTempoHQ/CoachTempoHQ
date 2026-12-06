-- Allow athletes and coaches to store a personal weather ZIP/city override on their user profile.
-- Existing user_profiles RLS and guard_user_profile_update() trigger permit updating weather_override.
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS weather_override jsonb;
