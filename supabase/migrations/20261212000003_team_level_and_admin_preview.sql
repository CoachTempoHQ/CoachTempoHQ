-- Team Competition Level Preset (`high_school` | `collegiate` | `club`)
-- + Super-Admin Read-Only Tenant Preview RPC (`admin_get_program_dataset`).
-- Idempotent migration: safe to run repeatedly on live database.

-- 1. Add team_level column on team_settings
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS team_level text
  CHECK (team_level IS NULL OR team_level IN ('high_school', 'collegiate', 'club'));

-- 2. Super-admin RPC returning the full workspace dataset for read-only live preview
CREATE OR REPLACE FUNCTION public.admin_get_program_dataset(
  p_program_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings public.team_settings%ROWTYPE;
  v_seasons jsonb := '[]'::jsonb;
  v_coaches jsonb := '[]'::jsonb;
  v_athletes jsonb := '[]'::jsonb;
  v_athlete_contacts jsonb := '[]'::jsonb;
  v_workouts jsonb := '[]'::jsonb;
  v_results jsonb := '[]'::jsonb;
  v_workout_logs jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
  v_event_rsvps jsonb := '[]'::jsonb;
  v_plan_templates jsonb := '[]'::jsonb;
  v_invite_codes jsonb := '[]'::jsonb;
  v_announcements jsonb := '[]'::jsonb;
  v_announcement_reads jsonb := '[]'::jsonb;
  v_member_profiles jsonb := '[]'::jsonb;
  v_join_requests jsonb := '[]'::jsonb;
  v_subscription jsonb := NULL;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT *
  INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = p_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program workspace not found';
  END IF;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_seasons
  FROM (
    SELECT to_jsonb(s) AS row_json
    FROM public.seasons s
    WHERE s.program_id = p_program_id
    ORDER BY s.start_date DESC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_coaches
  FROM (
    SELECT to_jsonb(c) AS row_json
    FROM public.coaches c
    WHERE c.program_id = p_program_id
    ORDER BY c.last_name ASC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_athletes
  FROM (
    SELECT to_jsonb(a) AS row_json
    FROM public.athletes a
    WHERE a.program_id = p_program_id
    ORDER BY a.last_name ASC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_athlete_contacts
  FROM (
    SELECT jsonb_build_object('athlete_id', ac.athlete_id, 'email', ac.email) AS row_json
    FROM public.athlete_contacts ac
    INNER JOIN public.athletes a ON a.id = ac.athlete_id
    WHERE a.program_id = p_program_id
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_workouts
  FROM (
    SELECT to_jsonb(w) AS row_json
    FROM public.workouts w
    WHERE w.program_id = p_program_id
    ORDER BY w.workout_date ASC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_results
  FROM (
    SELECT to_jsonb(r) AS row_json
    FROM public.results r
    WHERE r.program_id = p_program_id
    ORDER BY r.race_date DESC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_workout_logs
  FROM (
    SELECT to_jsonb(wl) AS row_json
    FROM public.workout_logs wl
    WHERE wl.program_id = p_program_id
    ORDER BY wl.log_date DESC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_events
  FROM (
    SELECT to_jsonb(e) AS row_json
    FROM public.events e
    WHERE e.program_id = p_program_id
    ORDER BY e.event_date ASC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_event_rsvps
  FROM (
    SELECT to_jsonb(er) AS row_json
    FROM public.event_rsvps er
    INNER JOIN public.events e ON e.id = er.event_id
    WHERE e.program_id = p_program_id
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_plan_templates
  FROM (
    SELECT to_jsonb(pt) AS row_json
    FROM public.plan_templates pt
    WHERE pt.program_id = p_program_id
    ORDER BY pt.updated_at DESC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_invite_codes
  FROM (
    SELECT to_jsonb(tic) AS row_json
    FROM public.team_invite_codes tic
    WHERE tic.program_id = p_program_id
    ORDER BY tic.created_at DESC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_announcements
  FROM (
    SELECT to_jsonb(an) AS row_json
    FROM public.announcements an
    WHERE an.program_id = p_program_id
    ORDER BY an.created_at DESC
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_announcement_reads
  FROM (
    SELECT to_jsonb(ar) AS row_json
    FROM public.announcement_reads ar
    WHERE ar.program_id = p_program_id
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_member_profiles
  FROM (
    SELECT jsonb_build_object(
      'user_id', up.user_id,
      'email', up.email,
      'role', up.role,
      'program_id', up.program_id,
      'athlete_id', up.athlete_id,
      'coach_id', up.coach_id,
      'display_name', up.display_name
    ) AS row_json
    FROM public.user_profiles up
    WHERE up.program_id = p_program_id
  ) q;

  SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
  INTO v_join_requests
  FROM (
    SELECT to_jsonb(rjr) AS row_json
    FROM public.roster_join_requests rjr
    WHERE rjr.program_id = p_program_id
    ORDER BY rjr.created_at DESC
  ) q;

  SELECT to_jsonb(ps)
  INTO v_subscription
  FROM public.program_subscriptions ps
  WHERE ps.program_id = p_program_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'teamSettings', to_jsonb(v_settings),
    'seasons', v_seasons,
    'coaches', v_coaches,
    'athletes', v_athletes,
    'athleteContacts', v_athlete_contacts,
    'workouts', v_workouts,
    'results', v_results,
    'workoutLogs', v_workout_logs,
    'events', v_events,
    'eventRsvps', v_event_rsvps,
    'planTemplates', v_plan_templates,
    'inviteCodes', v_invite_codes,
    'announcements', v_announcements,
    'announcementReads', v_announcement_reads,
    'memberProfiles', v_member_profiles,
    'joinRequests', v_join_requests,
    'subscription', v_subscription
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_program_dataset(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_program_dataset(text) TO authenticated;
