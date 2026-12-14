import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const TZID = "America/Indiana/Indianapolis";
const utf8Encoder = new TextEncoder();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

interface TrainingBandRow {
  id: string;
  name?: string;
  discipline?: string;
  autoCascade?: boolean;
  easyCutdownMin?: number;
  longCutdownMin?: number;
}

interface PrescriptionRow {
  title?: string;
  details?: string;
  workoutCategory?: string;
  primaryPaceZone?: string;
}

interface PracticeFlowBlockRow {
  kind?: string;
  routineName?: string;
}

interface DisciplineDayRow {
  practiceTime?: string;
  location?: string;
  isOyo?: boolean;
  workoutCategory?: string;
  primaryPaceZone?: string;
  routines?: string[];
  practiceFlow?: PracticeFlowBlockRow[];
  stridesRx?: string;
  coachNotes?: string;
}

interface WorkoutRow {
  id: string;
  workout_date: string;
  season_id: string | null;
  athlete_id: string | null;
  practice_time: string | null;
  location: string | null;
  is_oyo: boolean | null;
  workout_category: string | null;
  primary_pace_zone: string | null;
  group_prescriptions: Record<string, PrescriptionRow> | null;
  strides_rx: string | null;
  routines: string[] | null;
  practice_flow: PracticeFlowBlockRow[] | null;
  coach_notes: string | null;
  discipline_details: Record<string, DisciplineDayRow> | null;
}

interface TimelineItemRow {
  time?: string;
  title?: string;
  notes?: string;
}

interface AdditionalInfoRow {
  attire?: string;
  mealInfo?: string;
  costInfo?: string;
  parkingInfo?: string;
  whatToBring?: string;
  contactInfo?: string;
  externalUrl?: string;
}

interface EventRow {
  id: string;
  season_id: string | null;
  athlete_id: string | null;
  event_date: string;
  event_type: string | null;
  meet_type: string | null;
  event_category: string | null;
  title: string;
  start_time: string | null;
  end_time: string | null;
  include_parents: boolean | null;
  transport_policy: string | null;
  transport_details: string | null;
  timeline: TimelineItemRow[] | null;
  additional_info: AdditionalInfoRow | null;
  race_distance: string | null;
  goal_time: string | null;
  location: string | null;
  bus_time: string | null;
  race_schedule: string | null;
  events_offered: string[] | null;
  notes: string | null;
}

function escapeIcsText(val: string | null | undefined): string {
  return String(val ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n/g, "\\n")
    .replace(/\r/g, "\\n")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of line) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (current && currentBytes + chBytes > 74) {
      parts.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current || parts.length === 0) {
    parts.push(current);
  }
  return parts.join("\r\n");
}

function compactDate(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, "");
}

function addOneDayIso(isoDate: string): string {
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate.slice(0, 10);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

function formatIcsDateTime(isoDate: string, h: number, m: number): string {
  const hh = String(Math.max(0, Math.min(23, h))).padStart(2, "0");
  const mm = String(Math.max(0, Math.min(59, m))).padStart(2, "0");
  return `${compactDate(isoDate)}T${hh}${mm}00`;
}

function parseClockToken(token: string, fallbackPmHint?: string): { h: number; m: number } | null {
  const match = token.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(a|am|p|pm)?$/i);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const m = match[2] ? parseInt(match[2], 10) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return null;
  const meridiem = (match[3] || fallbackPmHint || "").toLowerCase();
  if (meridiem.startsWith("p") && h < 12) {
    h += 12;
  } else if (meridiem.startsWith("a") && h === 12) {
    h = 0;
  } else if (!meridiem && h >= 1 && h <= 6) {
    // Afternoon school practice hours default to PM if unannotated (e.g. "3:30 - 5:00")
    h += 12;
  }
  return { h, m };
}

function parseTimeWindow(
  raw: string | null | undefined,
  forceAllDay = false
): { allDay: boolean; startH: number; startM: number; endH: number; endM: number } {
  const cleaned = String(raw ?? "").trim();
  if (
    forceAllDay ||
    !cleaned ||
    /^(on your own|oyo|tbd|meet schedule|all[- ]?day)$/i.test(cleaned)
  ) {
    return { allDay: forceAllDay || !cleaned || /^(on your own|oyo|all[- ]?day)$/i.test(cleaned), startH: 15, startM: 30, endH: 17, endM: 0 };
  }

  const parts = cleaned.split(/\s*[–—-]\s*/);
  const trailingMeridiem = cleaned.match(/(am|pm|a|p)\s*$/i)?.[1];
  const start = parseClockToken(parts[0] ?? "", parts.length > 1 ? trailingMeridiem : undefined);
  if (!start) {
    return { allDay: true, startH: 15, startM: 30, endH: 17, endM: 0 };
  }
  const end = parts[1] ? parseClockToken(parts[1], trailingMeridiem) : null;
  if (end) {
    return {
      allDay: false,
      startH: start.h,
      startM: start.m,
      endH: end.h,
      endM: end.m,
    };
  }
  const endTotalMin = Math.min(23 * 60 + 59, start.h * 60 + start.m + 90);
  return {
    allDay: false,
    startH: start.h,
    startM: start.m,
    endH: Math.floor(endTotalMin / 60),
    endM: endTotalMin % 60,
  };
}

function getBandDiscipline(band: TrainingBandRow | undefined): string {
  return band?.discipline || "distance";
}

function getDisciplineLabel(disciplineId: string): string {
  switch (disciplineId) {
    case "distance":
      return "Distance";
    case "mid_distance":
      return "Mid-Distance";
    case "sprints":
      return "Sprints";
    case "hurdles":
      return "Hurdles";
    default:
      return disciplineId;
  }
}

function deriveTeamShortName(teamName: string, teamShortName?: string | null): string {
  const explicit = (teamShortName ?? "").trim();
  if (explicit) return explicit.slice(0, 20);
  const clean = (teamName ?? "").trim();
  if (!clean) return "TempoHQ";
  if (clean.length <= 12) return clean;
  const hsMatch = clean.match(/^([A-Za-z][A-Za-z0-9'-]*)\s+High\s+School\b/i);
  if (hsMatch) {
    return `${hsMatch[1][0].toUpperCase()}HS`;
  }
  const fillers = new Set(["&", "of", "the", "and", "for", "at"]);
  const words = clean.split(/\s+/).filter((w) => w && !fillers.has(w.toLowerCase()));
  if (words.length === 0) return clean.slice(0, 14);
  return words[0].slice(0, 14);
}

function buildLogicalCalendarTitle(params: {
  teamName: string;
  teamShortName?: string | null;
  scope: string;
  disciplineFilter: string | null;
  groupName: string;
  athleteName: string;
  seasonName: string | null;
  seasonSport: string | null;
  includeWorkouts: boolean;
}): { calTitle: string; calDescription: string; fileSlug: string; shortPrefix: string } {
  const {
    teamName,
    teamShortName,
    scope,
    disciplineFilter,
    groupName,
    athleteName,
    seasonName,
    seasonSport,
    includeWorkouts,
  } = params;

  const shortPrefix = deriveTeamShortName(teamName, teamShortName);
  const sportWord = seasonSport === "Track" ? "Track" : seasonSport === "XC" ? "XC" : "Schedule";

  let calTitle: string;
  let scopeDesc: string;

  if (!includeWorkouts) {
    calTitle = `${shortPrefix} Meets & Events`;
    scopeDesc = "Meets & Events";
  } else if (scope === "coach" && disciplineFilter) {
    const discLabel = getDisciplineLabel(disciplineFilter);
    calTitle = `${shortPrefix} ${discLabel}`;
    scopeDesc = `All ${discLabel} Groups`;
  } else if (scope === "coach") {
    calTitle = `${shortPrefix} ${sportWord}`;
    scopeDesc = "Coach Master Schedule";
  } else if (scope === "group") {
    const cleanGroup = groupName.trim() || "Group";
    calTitle = `${shortPrefix} ${cleanGroup}`;
    scopeDesc = `${cleanGroup} Group`;
  } else {
    const cleanAthlete = athleteName.trim();
    const cleanGroup = groupName.trim();
    calTitle = cleanAthlete
      ? `${shortPrefix} - ${cleanAthlete}`
      : `${shortPrefix} ${cleanGroup || "Schedule"}`;
    scopeDesc = cleanAthlete
      ? cleanGroup
        ? `${cleanAthlete} (${cleanGroup})`
        : cleanAthlete
      : cleanGroup
        ? `${cleanGroup} Group`
        : "Training Schedule";
  }

  const baseDesc = `${(teamName || shortPrefix).trim()} - ${scopeDesc}`;
  const calDescription = seasonName ? `${baseDesc} (${seasonName})` : baseDesc;
  const fileSlug =
    calTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "tempohq-schedule";

  return { calTitle, calDescription, fileSlug, shortPrefix };
}

function doesBandAutoCascade(band: TrainingBandRow | undefined): boolean {
  if (!band) return true;
  if (typeof band.autoCascade === "boolean") return band.autoCascade;
  const d = getBandDiscipline(band);
  return d === "distance" || d === "mid_distance";
}

function getBandCutdownMinutes(
  groupId: string,
  isLongRun: boolean,
  bands: TrainingBandRow[]
): number {
  const entry = bands.find((b) => b.id === groupId);
  if (!entry || !doesBandAutoCascade(entry)) return 0;
  const disc = getBandDiscipline(entry);
  const discCascading = bands.filter(
    (b) => getBandDiscipline(b) === disc && doesBandAutoCascade(b)
  );
  const discIdx = discCascading.findIndex((b) => b.id === groupId);
  if (discIdx <= 0) return 0;
  const custom = isLongRun ? entry.longCutdownMin : entry.easyCutdownMin;
  if (typeof custom === "number" && Number.isFinite(custom) && custom >= 0) {
    return Math.min(120, Math.round(custom));
  }
  return discIdx * (isLongRun ? 5 : 3);
}

function stepDownTitle(title: string, isLongRun: boolean, cutdownMin: number): string {
  if (!title || cutdownMin <= 0) return title;
  const minMatch = title.match(/^(\d+(?:\.\d+)?)\s*(min|minutes|m\b)(.*)$/i);
  if (minMatch) {
    const baseMin = Number(minMatch[1]);
    const floor = isLongRun ? 25 : 15;
    const nextMin = Math.max(Math.min(Math.round(baseMin), floor), Math.round(baseMin - cutdownMin));
    return `${nextMin} ${minMatch[2]}${minMatch[3]}`;
  }
  return title;
}

function resolveWorkoutForGroup(
  workout: WorkoutRow,
  groupId: string,
  bands: TrainingBandRow[]
): { category: string; title: string; details: string; practiceTime: string; location: string; isOyo: boolean; routines: string[]; stridesRx: string; coachNotes: string; paceZone: string } {
  const bandObj = bands.find((b) => b.id === groupId);
  const disc = getBandDiscipline(bandObj);
  const overrideDay = workout.discipline_details?.[disc];
  const category =
    workout.group_prescriptions?.[groupId]?.workoutCategory ||
    overrideDay?.workoutCategory ||
    workout.workout_category ||
    "Easy / Base Run";
  const paceZone =
    workout.group_prescriptions?.[groupId]?.primaryPaceZone ||
    overrideDay?.primaryPaceZone ||
    workout.primary_pace_zone ||
    "Easy";
  const practiceTime = overrideDay?.practiceTime ?? workout.practice_time ?? "3:30 – 5:00p";
  const location = overrideDay?.location ?? workout.location ?? "Track";
  const isOyo = overrideDay?.isOyo ?? Boolean(workout.is_oyo);
  const routines = overrideDay?.routines ?? workout.routines ?? [];
  const stridesRx = overrideDay?.stridesRx ?? workout.strides_rx ?? "";
  const coachNotes = overrideDay?.coachNotes ?? workout.coach_notes ?? "";

  const direct = workout.group_prescriptions?.[groupId];
  if (direct && (direct.title || direct.details)) {
    return {
      category,
      title: direct.title || category,
      details: direct.details || "",
      practiceTime,
      location,
      isOyo,
      routines,
      stridesRx,
      coachNotes,
      paceZone,
    };
  }

  const sameDisc = bands.filter((b) => getBandDiscipline(b) === disc);
  const leaderBand = sameDisc.find((b) => doesBandAutoCascade(b)) ?? sameDisc[0] ?? bands[0];
  const leaderRx = leaderBand ? workout.group_prescriptions?.[leaderBand.id] : undefined;
  if (leaderRx && (leaderRx.title || leaderRx.details)) {
    const isAuto = category === "Easy / Base Run" || category === "Long Run";
    const isLongRun = category === "Long Run";
    const cutdown = isAuto && doesBandAutoCascade(bandObj) ? getBandCutdownMinutes(groupId, isLongRun, bands) : 0;
    return {
      category,
      title: isAuto && cutdown > 0 ? stepDownTitle(leaderRx.title || "", isLongRun, cutdown) : leaderRx.title || category,
      details: leaderRx.details || "",
      practiceTime,
      location,
      isOyo,
      routines,
      stridesRx,
      coachNotes,
      paceZone,
    };
  }

  return {
    category,
    title: category,
    details: "",
    practiceTime,
    location,
    isOyo,
    routines,
    stridesRx,
    coachNotes,
    paceZone,
  };
}

function getTransportLabel(policy: string | null | undefined): string {
  switch (policy) {
    case "team_bus":
      return "Team Bus";
    case "bus_optional":
      return "Bus Optional";
    case "self_transport":
      return "Self-Transport";
    case "carpool":
      return "Carpool";
    default:
      return "";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const token = (url.searchParams.get("token") ?? "").trim();
    const only = (url.searchParams.get("only") ?? "all").trim().toLowerCase();

    if (!token) {
      return new Response("Missing calendar subscription token.", {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response("Server configuration error.", { status: 500, headers: corsHeaders });
    }

    const sb = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: tokenRow, error: tokenErr } = await sb
      .from("calendar_feed_tokens")
      .select("id, program_id, scope, athlete_id, training_group, revoked_at")
      .eq("token", token)
      .maybeSingle();

    if (tokenErr || !tokenRow || tokenRow.revoked_at) {
      return new Response("Calendar subscription not found or revoked.", {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    const [settingsRes, seasonsRes, workoutsRes, eventsRes, athleteRes] = await Promise.all([
      sb
        .from("team_settings")
        .select("program_id, team_name, team_short_name, coaching_mode, training_bands")
        .eq("program_id", tokenRow.program_id)
        .maybeSingle(),
      sb
        .from("seasons")
        .select("id, name, sport, is_active")
        .eq("program_id", tokenRow.program_id),
      only === "events"
        ? Promise.resolve({ data: [] as WorkoutRow[], error: null })
        : sb
            .from("workouts")
            .select(
              "id, workout_date, season_id, athlete_id, practice_time, location, is_oyo, workout_category, primary_pace_zone, group_prescriptions, strides_rx, routines, practice_flow, coach_notes, discipline_details"
            )
            .eq("program_id", tokenRow.program_id)
            .order("workout_date", { ascending: true }),
      only === "workouts"
        ? Promise.resolve({ data: [] as EventRow[], error: null })
        : sb
            .from("events")
            .select(
              "id, season_id, athlete_id, event_date, event_type, meet_type, event_category, title, start_time, end_time, include_parents, transport_policy, transport_details, timeline, additional_info, race_distance, goal_time, location, bus_time, race_schedule, events_offered, notes"
            )
            .eq("program_id", tokenRow.program_id)
            .order("event_date", { ascending: true }),
      tokenRow.athlete_id
        ? sb
            .from("athletes")
            .select("id, display_name, training_group")
            .eq("id", tokenRow.athlete_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      sb
        .from("calendar_feed_tokens")
        .update({ last_accessed_at: new Date().toISOString() })
        .eq("id", tokenRow.id),
    ]);

    const teamName = settingsRes.data?.team_name || "TempoHQ";
    const teamShortName = settingsRes.data?.team_short_name || "";
    const isAdultMode = settingsRes.data?.coaching_mode === "adult";
    const bands: TrainingBandRow[] = Array.isArray(settingsRes.data?.training_bands)
      ? (settingsRes.data.training_bands as TrainingBandRow[])
      : [];

    const athleteRow = athleteRes.data as {
      id: string;
      display_name: string;
      training_group: string | null;
    } | null;

    const targetGroup =
      tokenRow.scope === "athlete"
        ? athleteRow?.training_group || tokenRow.training_group || bands[0]?.id || "Blue"
        : tokenRow.training_group || bands[0]?.id || "Blue";

    const targetBandName = bands.find((b) => b.id === targetGroup)?.name || targetGroup;
    const coachDisciplineFilter =
      tokenRow.scope === "coach" &&
      !isAdultMode &&
      typeof tokenRow.training_group === "string" &&
      tokenRow.training_group.startsWith("discipline:")
        ? tokenRow.training_group.slice("discipline:".length)
        : null;

    const activeSeason = (seasonsRes.data ?? []).find((s: { is_active?: boolean }) => s.is_active) as
      | { id?: string; name?: string | null; sport?: string | null; is_active?: boolean }
      | undefined;

    const calMeta = buildLogicalCalendarTitle({
      teamName,
      teamShortName,
      scope: tokenRow.scope,
      disciplineFilter: coachDisciplineFilter,
      groupName: targetBandName,
      athleteName: athleteRow?.display_name || "",
      seasonName: activeSeason?.name ?? null,
      seasonSport: activeSeason?.sport ?? null,
      includeWorkouts: only !== "events",
    });
    const { calTitle, calDescription, fileSlug, shortPrefix } = calMeta;

    const rawWorkouts = ((workoutsRes.data ?? []) as WorkoutRow[]).filter((w) =>
      isAdultMode ? w.athlete_id === tokenRow.athlete_id : !w.athlete_id
    );
    const rawEvents = ((eventsRes.data ?? []) as EventRow[]).filter((e) =>
      isAdultMode ? e.athlete_id === tokenRow.athlete_id || !e.athlete_id : !e.athlete_id
    );

    const nowStamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//TempoHQ//Training Schedule Feed//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `NAME:${escapeIcsText(calTitle)}`,
      `X-WR-CALNAME:${escapeIcsText(calTitle)}`,
      `X-WR-CALDESC:${escapeIcsText(calDescription)}`,
      `DESCRIPTION:${escapeIcsText(calDescription)}`,
      `X-WR-TIMEZONE:${TZID}`,
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      "X-PUBLISHED-TTL:PT1H",
      "BEGIN:VTIMEZONE",
      `TZID:${TZID}`,
      `X-LIC-LOCATION:${TZID}`,
      "BEGIN:DAYLIGHT",
      "TZOFFSETFROM:-0500",
      "TZOFFSETTO:-0400",
      "TZNAME:EDT",
      "DTSTART:19700308T020000",
      "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
      "END:DAYLIGHT",
      "BEGIN:STANDARD",
      "TZOFFSETFROM:-0400",
      "TZOFFSETTO:-0500",
      "TZNAME:EST",
      "DTSTART:19701101T020000",
      "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
      "END:STANDARD",
      "END:VTIMEZONE",
    ];

    const scopeUidKey =
      tokenRow.scope === "coach"
        ? coachDisciplineFilter
          ? `coach-${coachDisciplineFilter}`
          : "coach"
        : tokenRow.scope === "athlete"
          ? `ath-${tokenRow.athlete_id ?? targetGroup}`
          : `grp-${targetGroup}`;

    for (const w of rawWorkouts) {
      if (!w.workout_date) continue;

      if (tokenRow.scope === "coach" && !isAdultMode) {
        const allSummaryBands = bands.length > 0 ? bands : [{ id: "Blue", name: "Blue" }];
        const filteredSummaryBands = coachDisciplineFilter
          ? allSummaryBands.filter((b) => getBandDiscipline(b) === coachDisciplineFilter)
          : allSummaryBands;
        const summaryBands = filteredSummaryBands.length > 0 ? filteredSummaryBands : allSummaryBands;

        const discOverride = coachDisciplineFilter ? w.discipline_details?.[coachDisciplineFilter] : undefined;
        const dayCat = discOverride?.workoutCategory || w.workout_category || "Easy / Base Run";
        const dayPracticeTime = discOverride?.practiceTime ?? w.practice_time;
        const dayLocation = discOverride?.location ?? w.location ?? "Track";
        const dayIsOyo = discOverride?.isOyo ?? Boolean(w.is_oyo);
        const dayPaceZone = discOverride?.primaryPaceZone ?? w.primary_pace_zone ?? "";
        const dayStrides = discOverride?.stridesRx ?? w.strides_rx ?? "";
        const dayRoutines = discOverride?.routines ?? w.routines ?? [];
        const dayNotes = discOverride?.coachNotes ?? w.coach_notes ?? "";

        const resolvedPerBand = summaryBands.map((b) => ({
          band: b,
          res: resolveWorkoutForGroup(w, b.id, bands),
        }));
        if (resolvedPerBand.every((entry) => entry.res.category.toLowerCase() === "off")) continue;

        const win = parseTimeWindow(dayPracticeTime, Boolean(dayIsOyo));
        const rxLines = resolvedPerBand.map(({ band: b, res }) => {
          const bandLabel = b.name || b.id;
          if (res.category.toLowerCase() === "off") {
            return `${bandLabel}: Off`;
          }
          const rxText = res.details && res.details !== res.title ? `${res.title} (${res.details})` : res.title;
          if (res.category !== dayCat) {
            return `${bandLabel}: [${res.category}] ${rxText}`;
          }
          return `${bandLabel}: ${rxText}`;
        });
        const nonStridesRoutines = dayRoutines.filter((r) => r.trim().toLowerCase() !== "strides");
        const effectiveStrides =
          dayStrides.trim() ||
          (dayRoutines.some((r) => r.trim().toLowerCase() === "strides") ? "Scheduled" : "");
        const desc = [
          `Workout Category: ${dayCat}`,
          ...rxLines,
          dayPaceZone ? `Primary Pace Zone: ${dayPaceZone}` : "",
          effectiveStrides ? `Strides: ${effectiveStrides}` : "",
          nonStridesRoutines.length ? `Routines: ${nonStridesRoutines.join(", ")}` : "",
          dayNotes ? `Notes: ${dayNotes}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        lines.push("BEGIN:VEVENT");
        lines.push(`UID:tempohq-w-${w.id}-${scopeUidKey}@tempohq.app`);
        lines.push(`DTSTAMP:${nowStamp}`);
        if (win.allDay) {
          lines.push(`DTSTART;VALUE=DATE:${compactDate(w.workout_date)}`);
          lines.push(`DTEND;VALUE=DATE:${compactDate(addOneDayIso(w.workout_date))}`);
        } else {
          lines.push(`DTSTART;TZID=${TZID}:${formatIcsDateTime(w.workout_date, win.startH, win.startM)}`);
          lines.push(`DTEND;TZID=${TZID}:${formatIcsDateTime(w.workout_date, win.endH, win.endM)}`);
        }
        lines.push(
          `SUMMARY:${escapeIcsText(
            coachDisciplineFilter
              ? `${shortPrefix} ${getDisciplineLabel(coachDisciplineFilter)}: ${dayCat}`
              : `${shortPrefix}: ${dayCat}`
          )}`
        );
        lines.push(`LOCATION:${escapeIcsText(win.allDay ? "On Your Own" : dayLocation || "Track")}`);
        lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
        lines.push("STATUS:CONFIRMED");
        lines.push("END:VEVENT");
        continue;
      }

      const resolved = resolveWorkoutForGroup(w, targetGroup, bands);
      if (resolved.category.toLowerCase() === "off") continue;
      const win = parseTimeWindow(resolved.practiceTime, resolved.isOyo);
      const summary = isAdultMode
        ? `${shortPrefix}: ${resolved.title || resolved.category}`
        : `${shortPrefix} Practice (${resolved.category})`;
      const nonStridesRoutines = resolved.routines.filter((r) => r.trim().toLowerCase() !== "strides");
      const effectiveStrides =
        resolved.stridesRx.trim() ||
        (resolved.routines.some((r) => r.trim().toLowerCase() === "strides") ? "Scheduled" : "");
      const desc = [
        `${isAdultMode ? "Workout" : `${targetBandName} Group`} — ${resolved.title || resolved.category}`,
        resolved.details && resolved.details !== resolved.title ? resolved.details : "",
        resolved.paceZone ? `Pace Zone: ${resolved.paceZone}` : "",
        effectiveStrides ? `Strides: ${effectiveStrides}` : "",
        nonStridesRoutines.length > 0 ? `Routines: ${nonStridesRoutines.join(", ")}` : "",
        resolved.coachNotes ? `Coach Notes: ${resolved.coachNotes}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      lines.push("BEGIN:VEVENT");
      lines.push(`UID:tempohq-w-${w.id}-${scopeUidKey}@tempohq.app`);
      lines.push(`DTSTAMP:${nowStamp}`);
      if (win.allDay) {
        lines.push(`DTSTART;VALUE=DATE:${compactDate(w.workout_date)}`);
        lines.push(`DTEND;VALUE=DATE:${compactDate(addOneDayIso(w.workout_date))}`);
      } else {
        lines.push(
          `DTSTART;TZID=${TZID}:${formatIcsDateTime(w.workout_date, win.startH, win.startM)}`
        );
        lines.push(
          `DTEND;TZID=${TZID}:${formatIcsDateTime(w.workout_date, win.endH, win.endM)}`
        );
      }
      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      lines.push(
        `LOCATION:${escapeIcsText(resolved.isOyo ? "On Your Own" : resolved.location || "Track")}`
      );
      lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
      lines.push("STATUS:CONFIRMED");
      lines.push("END:VEVENT");
    }

    for (const ev of rawEvents) {
      if (!ev.event_date || !ev.title) continue;
      const timelineLines = Array.isArray(ev.timeline)
        ? ev.timeline
            .filter((t) => t && (t.time || t.title))
            .map((t) => `${t.time ? `${t.time} — ` : ""}${t.title ?? ""}${t.notes ? ` (${t.notes})` : ""}`)
        : [];
      const info = ev.additional_info;
      const infoLines = [
        info?.attire ? `Attire: ${info.attire}` : "",
        info?.mealInfo ? `Meals: ${info.mealInfo}` : "",
        info?.costInfo ? `Cost: ${info.costInfo}` : "",
        info?.parkingInfo ? `Parking: ${info.parkingInfo}` : "",
        info?.whatToBring ? `Bring: ${info.whatToBring}` : "",
        info?.contactInfo ? `Contact: ${info.contactInfo}` : "",
        info?.externalUrl ? `Link: ${info.externalUrl}` : "",
      ].filter(Boolean);
      const transportLabel = getTransportLabel(ev.transport_policy);
      const timeWindow =
        ev.start_time && ev.end_time
          ? `${ev.start_time} – ${ev.end_time}`
          : ev.start_time || "";
      const desc = [
        ev.event_category ? `Category: ${ev.event_category}` : "",
        timeWindow ? `Time: ${timeWindow}` : "",
        ev.include_parents ? "Audience: Athletes & Parents Invited" : "",
        transportLabel
          ? `Transportation: ${transportLabel}${ev.transport_details ? ` — ${ev.transport_details}` : ""}`
          : ev.transport_details
            ? `Transportation: ${ev.transport_details}`
            : "",
        ev.bus_time ? `Bus: ${ev.bus_time}` : "",
        ev.race_schedule ? `Schedule: ${ev.race_schedule}` : "",
        ev.race_distance ? `Distance: ${ev.race_distance}` : "",
        ev.goal_time ? `Goal Time: ${ev.goal_time}` : "",
        ev.events_offered?.length ? `Events: ${ev.events_offered.join(", ")}` : "",
        timelineLines.length ? `Timeline:\n${timelineLines.join("\n")}` : "",
        ...infoLines,
        ev.notes || "",
      ]
        .filter(Boolean)
        .join("\n");

      const hasExplicitStart = Boolean(ev.start_time && ev.start_time.trim());
      const evWin = hasExplicitStart
        ? parseTimeWindow(
            ev.end_time ? `${ev.start_time} - ${ev.end_time}` : ev.start_time,
            false
          )
        : null;

      lines.push("BEGIN:VEVENT");
      lines.push(`UID:tempohq-e-${ev.id}@tempohq.app`);
      lines.push(`DTSTAMP:${nowStamp}`);
      if (evWin && !evWin.allDay) {
        lines.push(
          `DTSTART;TZID=${TZID}:${formatIcsDateTime(ev.event_date, evWin.startH, evWin.startM)}`
        );
        lines.push(
          `DTEND;TZID=${TZID}:${formatIcsDateTime(ev.event_date, evWin.endH, evWin.endM)}`
        );
      } else {
        lines.push(`DTSTART;VALUE=DATE:${compactDate(ev.event_date)}`);
        lines.push(`DTEND;VALUE=DATE:${compactDate(addOneDayIso(ev.event_date))}`);
      }
      lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
      lines.push(`LOCATION:${escapeIcsText(ev.location || "TBD")}`);
      lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
      lines.push("STATUS:CONFIRMED");
      lines.push("END:VEVENT");
    }

    lines.push("END:VCALENDAR");
    const body = `${lines.map(foldIcsLine).join("\r\n")}\r\n`;

    return new Response(body, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `inline; filename="${fileSlug}.ics"`,
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to generate calendar feed";
    return new Response(msg, {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
});
