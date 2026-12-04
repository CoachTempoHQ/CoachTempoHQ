/**
 * Pure parsing & normalization helpers for migrating Cathedral Distance Sheets (DB_*)
 * into Supabase Postgres (with FERPA PII separated into athlete_contacts).
 */

export function parseTabText(rawText) {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0])) {
      const headers = parsed[0].map((h) => String(h ?? '').trim());
      return parsed.slice(1).map((row) => {
        const obj = {};
        headers.forEach((h, i) => {
          if (h) obj[h] = row[i] ?? '';
        });
        return obj;
      });
    }
    return Array.isArray(parsed) ? parsed : [];
  }

  const lines = trimmed.split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split('\t').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split('\t');
    const obj = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = (cols[i] ?? '').trim();
    });
    return obj;
  });
}

export function parseSheetTimeToSeconds(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    if (raw < 0.1) return Math.round(raw * 86400 * 100) / 100;
    return Math.round(raw * 100) / 100;
  }
  const text = String(raw).trim();
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) {
    const num = Number(text);
    if (num > 0 && num < 0.1) return Math.round(num * 86400 * 100) / 100;
    return num > 0 ? Math.round(num * 100) / 100 : null;
  }
  const parts = text.split(':').map((p) => p.trim());
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s) && m >= 0 && s >= 0) {
      return Math.round((m * 60 + s) * 100) / 100;
    }
  }
  if (parts.length === 3) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    const c = Number(parts[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
      // Google Sheets quirk: "24:08:00" for 24m 08s 5K time
      if (a >= 14 && c === 0 && b < 60) {
        return a * 60 + b;
      }
      return Math.round((a * 3600 + b * 60 + c) * 100) / 100;
    }
  }
  return null;
}

export function normalizeIsoDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

export function parseBool(raw, defaultValue = false) {
  if (raw === '' || raw == null) return defaultValue;
  if (typeof raw === 'boolean') return raw;
  const norm = String(raw).trim().toLowerCase();
  if (['true', 'yes', '1', 'active', 'y'].includes(norm)) return true;
  if (['false', 'no', '0', 'inactive', 'archived', 'n'].includes(norm)) return false;
  return defaultValue;
}

export function splitAliases(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[,;/|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeNameKey(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildAthleteLookup(athletes) {
  const map = new Map();
  for (const ath of athletes) {
    const candidates = [
      ath.display_name,
      `${ath.first_name} ${ath.last_name}`,
      `${ath.last_name} ${ath.first_name}`,
      ...(ath.aliases ?? []).map((alias) => `${alias} ${ath.last_name}`),
      ...(ath.aliases ?? []),
    ];
    for (const c of candidates) {
      const key = normalizeNameKey(c);
      if (key && !map.has(key)) {
        map.set(key, ath.id);
      }
    }
  }
  return map;
}

export function resolveAthleteIdByName(nameOrId, lookup) {
  const key = normalizeNameKey(nameOrId);
  return lookup.get(key) ?? null;
}

export function parsePrescriptionCell(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const parts = text
    .split(/\r?\n|\s*\|\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return {
    title: parts[0],
    details: parts.slice(1).join(' • '),
    rawText: text,
  };
}

export function normalizeCompletionStatus(raw) {
  const s = String(raw || '').trim();
  const allowed = [
    'Completed',
    'OYO Completed',
    'Modified',
    'Cross-Train',
    'Rest/Injured',
    'Missed',
  ];
  if (allowed.includes(s)) return s;
  const lower = s.toLowerCase();
  if (lower === 'done' || lower === 'complete') return 'Completed';
  if (lower.includes('oyo')) return 'OYO Completed';
  if (lower === 'xt' || lower.includes('cross')) return 'Cross-Train';
  if (lower.includes('injur') || lower === 'rest') return 'Rest/Injured';
  if (lower.includes('modif')) return 'Modified';
  if (lower.includes('miss')) return 'Missed';
  return 'Completed';
}

export function normalizeInjuryFields(raw) {
  const text = String(raw || '').trim();
  if (!text || /^none$/i.test(text)) {
    return { injury_flag: 'None', injury_body_parts: [] };
  }
  if (text === 'Pain - Need Trainer' || text === 'Tightness') {
    return { injury_flag: text, injury_body_parts: [] };
  }
  // Historical sheet logs stored body parts like "Ankle, Hip/Groin" or "Knee" directly in InjuryFlag
  const parts = String(text)
    .split(/[,;|]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const flag = /pain|trainer|severe/i.test(text) ? 'Pain - Need Trainer' : 'Tightness';
  return { injury_flag: flag, injury_body_parts: parts };
}

export function normalizeLogSource(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('garmin')) return 'garmin';
  if (s.includes('strava')) return 'strava';
  if (s.includes('intervals')) return 'intervals';
  return 'manual';
}

export function splitAthleteRow(row) {
  const id = String(row.AthleteID || '').trim();
  const first = String(row.FirstName || '').trim();
  const last = String(row.LastName || '').trim();
  const display = String(row.FullName || `${first} ${last}`).trim();
  const aliases = splitAliases(row.Aliases);
  const gradYear = row.GradYear ? Number(row.GradYear) : null;
  const genderRaw = String(row.Gender || 'X').trim().toUpperCase();
  const gender =
    genderRaw.startsWith('F') || genderRaw === 'G'
      ? 'F'
      : genderRaw.startsWith('M') || genderRaw === 'B'
        ? 'M'
        : 'X';
  const validGroups = ['Blue', 'Red', 'Gold', 'Green', 'Orange'];
  const group = validGroups.includes(String(row.TrainingGroup).trim())
    ? String(row.TrainingGroup).trim()
    : 'Blue';
  const postseasonRaw = String(row.PostseasonGroup || '').trim();
  const postseasonGroup = ['Varsity', 'JV', 'Alt'].includes(postseasonRaw) ? postseasonRaw : null;
  const manualVdot =
    row.CoachVDOTOverride && Number.isFinite(Number(row.CoachVDOTOverride))
      ? Math.max(30, Math.min(85, Math.round(Number(row.CoachVDOTOverride))))
      : null;
  const activeStatus = String(row.ActiveStatus ?? 'TRUE').trim().toLowerCase();
  const isActive = !['false', 'inactive', 'archived', 'no', '0'].includes(activeStatus);

  const athlete = {
    id,
    first_name: first,
    last_name: last,
    display_name: display,
    aliases,
    grad_year: Number.isFinite(gradYear) && gradYear > 2000 ? gradYear : null,
    gender,
    training_group: group,
    postseason_group: postseasonGroup,
    manual_vdot: manualVdot,
    is_active: isActive,
  };

  const stravaRaw = Number(row.StravaAthleteID);
  const contact = {
    athlete_id: id,
    email: String(row.Email || '').trim().toLowerCase() || null,
    student_phone: null,
    parent_emails: String(row.ParentEmails || '').trim() || null,
    physical_cleared: parseBool(row.PhysicalCleared, false),
    watch_device_brand: String(row.WatchDeviceBrand || '').trim() || null,
    strava_athlete_id: Number.isFinite(stravaRaw) && stravaRaw > 0 ? Math.trunc(stravaRaw) : null,
  };

  return { athlete, contact };
}

export function jsonbLiteral(val) {
  return `'${JSON.stringify(val ?? []).replace(/'/g, "''")}'::jsonb`;
}

export function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (Array.isArray(val)) {
    const escaped = val.map((item) => `'${String(item).replace(/'/g, "''")}'`).join(',');
    return `ARRAY[${escaped}]::text[]`;
  }
  if (typeof val === 'object') {
    return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

export function transformSheetsToNormalized(sheets) {
  const seasonByNameMap = new Map();
  for (const r of sheets.DB_Seasons ?? []) {
    if (!r.SeasonID && !r.SeasonName) continue;
    const name = String(r.SeasonName || r.SeasonID).trim();
    const id = String(r.SeasonID || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).trim();
    const sport = /track/i.test(name) ? 'Track' : 'XC';
    seasonByNameMap.set(name.toLowerCase(), {
      id,
      name,
      sport,
      start_date: normalizeIsoDate(r.PreseasonStart) ?? '2026-06-01',
      end_date: normalizeIsoDate(r.FinishDate) ?? '2027-06-15',
      preseason_start: normalizeIsoDate(r.PreseasonStart),
      in_season_start: normalizeIsoDate(r.InSeasonStart),
      comp_start_date: normalizeIsoDate(r.CompetitionStart),
      postseason_start: normalizeIsoDate(r.PostseasonStart),
      finish_date: normalizeIsoDate(r.FinishDate),
      state_meet_date: normalizeIsoDate(r.FinishDate),
      is_active: parseBool(r.IsActive, false),
    });
  }

  const ensureSeason = (rawSeasonName) => {
    const name = String(rawSeasonName || '').trim();
    if (!name) return null;
    const lower = name.toLowerCase();
    for (const s of seasonByNameMap.values()) {
      if (s.name.toLowerCase() === lower || s.id.toLowerCase() === lower) {
        return s.id;
      }
    }
    const yearMatch = name.match(/(20\d{2})/);
    const yr = yearMatch ? yearMatch[1] : '2025';
    const isTrack = /track/i.test(name);
    const id = `SEASON-${name.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`;
    seasonByNameMap.set(lower, {
      id,
      name,
      sport: isTrack ? 'Track' : 'XC',
      start_date: isTrack ? `${yr}-01-15` : `${yr}-06-01`,
      end_date: isTrack ? `${yr}-06-15` : `${yr}-11-15`,
      preseason_start: null,
      in_season_start: null,
      comp_start_date: null,
      postseason_start: null,
      finish_date: null,
      state_meet_date: null,
      is_active: false,
    });
    return id;
  };

  for (const r of [...(sheets.DB_Workouts ?? []), ...(sheets.DB_Results ?? [])]) {
    if (r.Season) ensureSeason(r.Season);
  }

  const seasons = Array.from(seasonByNameMap.values());
  const seasonIdByName = new Map();
  for (const s of seasons) {
    seasonIdByName.set(s.name.toLowerCase(), s.id);
    seasonIdByName.set(s.id.toLowerCase(), s.id);
  }
  const fallbackSeasonId =
    seasons.find((s) => s.is_active)?.id ?? seasons[0]?.id ?? 'season-default';

  // Dedupe coaches by lower(email)
  const coachMap = new Map();
  for (const r of sheets.DB_Coaches ?? []) {
    if (!r.CoachID || !r.Email) continue;
    const email = String(r.Email).trim().toLowerCase();
    coachMap.set(email, {
      id: String(r.CoachID).trim(),
      first_name: String(r.FirstName || '').trim(),
      last_name: String(r.LastName || '').trim(),
      display_name: String(r.FullName || `${r.FirstName} ${r.LastName}`).trim(),
      email,
      role_title: String(r.Role || 'Coach').trim(),
      is_active: parseBool(r.ActiveStatus, true),
    });
  }
  const coaches = Array.from(coachMap.values());

  // Dedupe athlete_contacts lower(email)
  const athletes = [];
  const athleteContacts = [];
  const seenContactEmails = new Set();
  const athleteIdSet = new Set();
  for (const row of sheets.DB_Athletes ?? []) {
    if (!row.AthleteID) continue;
    const { athlete, contact } = splitAthleteRow(row);
    if (athleteIdSet.has(athlete.id)) continue;
    athleteIdSet.add(athlete.id);
    if (contact.email) {
      if (seenContactEmails.has(contact.email)) {
        contact.email = null;
      } else {
        seenContactEmails.add(contact.email);
      }
    }
    athletes.push(athlete);
    athleteContacts.push(contact);
  }

  const lookup = buildAthleteLookup(athletes);

  // Dedupe workouts by (season_id, workout_date)
  const workoutBySeasonDate = new Map();
  for (const r of sheets.DB_Workouts ?? []) {
    const workoutDate = normalizeIsoDate(r.Date);
    if (!r.WorkoutID || !workoutDate) continue;
    const seasonKey = String(r.Season || '').trim().toLowerCase();
    const seasonId = seasonIdByName.get(seasonKey) ?? fallbackSeasonId;
    const rxMap = {};
    for (const grp of ['Blue', 'Red', 'Gold', 'Green', 'Orange', 'Varsity', 'JV']) {
      const parsed = parsePrescriptionCell(r[`${grp}_Rx`]);
      if (parsed) rxMap[grp] = parsed;
    }
    const routines = splitAliases(r.Routines);
    let structured = [];
    try {
      if (r.WorkoutStructureJSON) structured = JSON.parse(r.WorkoutStructureJSON);
    } catch {
      structured = [];
    }
    let customPaces = {};
    try {
      if (r.CustomAthletePacesJSON) customPaces = JSON.parse(r.CustomAthletePacesJSON);
    } catch {
      customPaces = {};
    }
    const repDist = Number(r.RepDistanceMeters);
    const pracTime = String(r.PracticeTime || '').trim();
    const loc = String(r.Location || '').trim();
    const isOyo = /oyo|on your own/i.test(`${pracTime} ${loc}`);
    const rawZone = String(r.PrimaryPaceZone || 'Easy').trim();
    const primaryPaceZone =
      rawZone === 'None' || rawZone === 'Off' || !rawZone ? 'Easy' : rawZone;

    workoutBySeasonDate.set(`${seasonId}::${workoutDate}`, {
      id: String(r.WorkoutID).trim(),
      workout_date: workoutDate,
      season_id: seasonId,
      week_num: Math.max(1, Number(r.WeekNum) || 1),
      phase: String(r.Phase || 'In Season').trim(),
      practice_time: pracTime,
      location: loc,
      is_oyo: isOyo,
      workout_category: String(r.WorkoutCategory || 'Easy / Base Run').trim(),
      primary_pace_zone: primaryPaceZone,
      rep_distance_m: Number.isFinite(repDist) && repDist > 0 ? Math.round(repDist) : null,
      group_prescriptions: rxMap,
      structured_steps: Array.isArray(structured) ? structured : [],
      strides_rx: String(r.StridesRx || '').trim(),
      routines,
      custom_athlete_paces: customPaces,
      coach_notes: '',
    });
  }
  const workouts = Array.from(workoutBySeasonDate.values());
  const validWorkoutIds = new Set(workouts.map((w) => w.id));

  const results = (sheets.DB_Results ?? [])
    .map((r) => {
      const athleteId =
        (r.AthleteID && athleteIdSet.has(r.AthleteID) ? r.AthleteID : null) ??
        resolveAthleteIdByName(r.AthleteName, lookup);
      const raceDate = normalizeIsoDate(r.Date);
      const secs = parseSheetTimeToSeconds(r.TimeSeconds || r.FormattedTime);
      if (!athleteId || !raceDate || !secs || secs <= 0) return null;
      const seasonKey = String(r.Season || '').trim().toLowerCase();
      const seasonId = seasonIdByName.get(seasonKey) ?? fallbackSeasonId;
      const vdot = Math.max(30, Math.min(85, Math.round(Number(r.CalculatedVDOT) || 45)));
      return {
        id: String(r.ResultID || `RES-${athleteId}-${raceDate}-${secs}`).trim(),
        race_date: raceDate,
        season_id: seasonId,
        meet_name: String(r.MeetName || 'Meet').trim(),
        distance: String(r.Distance || '5K').trim(),
        athlete_id: athleteId,
        formatted_time: String(r.FormattedTime || '').trim(),
        time_seconds: secs,
        calculated_vdot: vdot,
        team_place: r.TeamPlace && Number.isFinite(Number(r.TeamPlace)) ? Number(r.TeamPlace) : null,
        is_pr: parseBool(r.IsPR, false),
        is_sb: parseBool(r.IsSB, false),
        count_for_vdot: parseBool(r.CountForVDOT, true),
        notes: '',
      };
    })
    .filter(Boolean);

  const workoutLogs = (sheets.DB_WorkoutLogs ?? [])
    .map((r) => {
      const athleteId =
        (r.AthleteID && athleteIdSet.has(r.AthleteID) ? r.AthleteID : null) ??
        resolveAthleteIdByName(r.AthleteName, lookup);
      const logDate = normalizeIsoDate(r.Date);
      if (!athleteId || !logDate) return null;
      const rawWid = String(r.WorkoutID || '').trim();
      const workoutId = rawWid && validWorkoutIds.has(rawWid) ? rawWid : null;
      const injury = normalizeInjuryFields(r.InjuryFlag);
      return {
        id: String(r.LogID || `log-${athleteId}-${logDate}`).trim(),
        log_date: logDate,
        season_id: fallbackSeasonId,
        workout_id: workoutId,
        athlete_id: athleteId,
        training_group: String(r.TrainingGroup || 'Blue').trim(),
        completion_status: normalizeCompletionStatus(r.Status),
        actual_minutes:
          r.DurationMin && Number.isFinite(Number(r.DurationMin)) ? Number(r.DurationMin) : null,
        actual_miles:
          r.DistanceMiles && Number.isFinite(Number(r.DistanceMiles))
            ? Number(r.DistanceMiles)
            : null,
        rpe:
          r.RPE && Number.isFinite(Number(r.RPE))
            ? Math.max(1, Math.min(10, Math.round(Number(r.RPE))))
            : null,
        feel_rating:
          r.FeelRating && Number.isFinite(Number(r.FeelRating))
            ? Math.max(1, Math.min(5, Math.round(Number(r.FeelRating))))
            : null,
        splits_hit: String(r.SplitsLogged || '').trim(),
        routines_completed: splitAliases(r.RoutinesCompleted),
        injury_flag: injury.injury_flag,
        injury_body_parts: injury.injury_body_parts,
        notes: String(r.Notes || '').trim(),
        source: normalizeLogSource(r.SyncSource),
        external_activity_id: String(r.ExternalActivityID || '').trim() || null,
        check_in_pending: parseBool(r.CheckInPending, false),
      };
    })
    .filter(Boolean);

  const events = (sheets.DB_Events ?? [])
    .filter((r) => r.EventID && normalizeIsoDate(r.Date))
    .map((r) => {
      const eventDate = normalizeIsoDate(r.Date);
      const rawType = String(r.EventType || '').trim();
      const eventType = /meet|relay|invite|sectional|regional|state/i.test(rawType)
        ? 'Meet'
        : 'Team Event';
      let relayRosters = {};
      try {
        if (r.RelayLineupsJSON) relayRosters = JSON.parse(r.RelayLineupsJSON);
      } catch {
        relayRosters = {};
      }
      const eventsOffered = [];
      if (parseBool(r.IncludeDMR, false)) eventsOffered.push('DMR');
      if (r.MeetRegistrationsJSON) {
        try {
          const reg = JSON.parse(r.MeetRegistrationsJSON);
          if (reg && typeof reg === 'object' && !Array.isArray(reg)) {
            for (const k of Object.keys(reg)) eventsOffered.push(k);
          }
        } catch {
          // ignore
        }
      }
      const busParts = [
        r.VarsityBusTime ? `Varsity: ${r.VarsityBusTime}` : '',
        r.JVBusTime ? `JV: ${r.JVBusTime}` : '',
      ].filter(Boolean);
      const raceParts = [
        r.GirlsRaceTime ? `Girls: ${r.GirlsRaceTime}` : '',
        r.BoysRaceTime ? `Boys: ${r.BoysRaceTime}` : '',
      ].filter(Boolean);

      return {
        id: String(r.EventID).trim(),
        season_id: fallbackSeasonId,
        event_date: eventDate,
        event_type: eventType,
        title: String(r.EventName || 'Team Event').trim(),
        location: String(r.Location || '').trim(),
        bus_time: busParts.join(' • '),
        race_schedule: raceParts.join(' • '),
        is_indoor: /indoor/i.test(`${r.EventName || ''} ${r.Location || ''}`),
        events_offered: Array.from(new Set(eventsOffered)),
        relay_rosters: typeof relayRosters === 'object' && relayRosters ? relayRosters : {},
        notes: String(r.Details || '').trim(),
      };
    });

  const validEventIds = new Set(events.map((e) => e.id));
  const rsvpByPair = new Map();
  for (const r of sheets.DB_EventRSVPs ?? []) {
    const eventId = String(r.EventID || '').trim();
    const athleteId =
      (r.AthleteID && athleteIdSet.has(r.AthleteID) ? r.AthleteID : null) ??
      resolveAthleteIdByName(r.AthleteName, lookup);
    if (!eventId || !validEventIds.has(eventId) || !athleteId) continue;
    const guests = Number(r.GuestCount);
    rsvpByPair.set(`${eventId}::${athleteId}`, {
      id: String(r.RSVPID || `rsvp-${eventId}-${athleteId}`).trim(),
      event_id: eventId,
      athlete_id: athleteId,
      rsvp_status: String(r.Status || 'Pending').trim() || 'Pending',
      transport_mode: '',
      registered_events: [],
      guest_count: Number.isFinite(guests) && guests >= 0 ? Math.trunc(guests) : 0,
      notes: String(r.Notes || '').trim(),
    });
  }
  const eventRsvps = Array.from(rsvpByPair.values());

  return {
    seasons,
    coaches,
    athletes,
    athleteContacts,
    workouts,
    results,
    workoutLogs,
    events,
    eventRsvps,
  };
}

export function generateSupabaseImportSql(norm) {
  const lines = [
    '-- Generated Cathedral Distance Hub Data Import (KEEP GITIGNORED - CONTAINS FERPA PII)',
    'BEGIN;',
    '',
  ];

  for (const s of norm.seasons) {
    lines.push(
      `INSERT INTO public.seasons (id, name, sport, start_date, end_date, state_meet_date, preseason_start, in_season_start, comp_start_date, postseason_start, finish_date, is_active) VALUES (${sqlLiteral(s.id)}, ${sqlLiteral(s.name)}, ${sqlLiteral(s.sport)}, ${sqlLiteral(s.start_date)}, ${sqlLiteral(s.end_date)}, ${sqlLiteral(s.state_meet_date)}, ${sqlLiteral(s.preseason_start)}, ${sqlLiteral(s.in_season_start)}, ${sqlLiteral(s.comp_start_date)}, ${sqlLiteral(s.postseason_start)}, ${sqlLiteral(s.finish_date)}, ${sqlLiteral(s.is_active)}) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active;`
    );
  }
  lines.push('');

  for (const c of norm.coaches) {
    lines.push(
      `INSERT INTO public.coaches (id, first_name, last_name, display_name, email, role_title, is_active) VALUES (${sqlLiteral(c.id)}, ${sqlLiteral(c.first_name)}, ${sqlLiteral(c.last_name)}, ${sqlLiteral(c.display_name)}, ${sqlLiteral(c.email)}, ${sqlLiteral(c.role_title)}, ${sqlLiteral(c.is_active)}) ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, display_name = EXCLUDED.display_name, is_active = EXCLUDED.is_active;`
    );
  }
  lines.push('');

  for (const a of norm.athletes) {
    lines.push(
      `INSERT INTO public.athletes (id, first_name, last_name, display_name, aliases, grad_year, gender, training_group, postseason_group, manual_vdot, is_active) VALUES (${sqlLiteral(a.id)}, ${sqlLiteral(a.first_name)}, ${sqlLiteral(a.last_name)}, ${sqlLiteral(a.display_name)}, ${sqlLiteral(a.aliases)}, ${sqlLiteral(a.grad_year)}, ${sqlLiteral(a.gender)}, ${sqlLiteral(a.training_group)}, ${sqlLiteral(a.postseason_group)}, ${sqlLiteral(a.manual_vdot)}, ${sqlLiteral(a.is_active)}) ON CONFLICT (id) DO UPDATE SET training_group = EXCLUDED.training_group, postseason_group = EXCLUDED.postseason_group, is_active = EXCLUDED.is_active;`
    );
  }
  lines.push('');

  for (const ac of norm.athleteContacts) {
    lines.push(
      `INSERT INTO public.athlete_contacts (athlete_id, email, parent_emails, physical_cleared, watch_device_brand, strava_athlete_id) VALUES (${sqlLiteral(ac.athlete_id)}, ${sqlLiteral(ac.email)}, ${sqlLiteral(ac.parent_emails)}, ${sqlLiteral(ac.physical_cleared)}, ${sqlLiteral(ac.watch_device_brand)}, ${sqlLiteral(ac.strava_athlete_id)}) ON CONFLICT (athlete_id) DO UPDATE SET email = EXCLUDED.email, parent_emails = EXCLUDED.parent_emails, physical_cleared = EXCLUDED.physical_cleared;`
    );
  }
  lines.push('');

  for (const w of norm.workouts) {
    lines.push(
      `INSERT INTO public.workouts (id, workout_date, season_id, week_num, phase, practice_time, location, is_oyo, workout_category, primary_pace_zone, rep_distance_m, group_prescriptions, structured_steps, strides_rx, routines, custom_athlete_paces) VALUES (${sqlLiteral(w.id)}, ${sqlLiteral(w.workout_date)}, ${sqlLiteral(w.season_id)}, ${sqlLiteral(w.week_num)}, ${sqlLiteral(w.phase)}, ${sqlLiteral(w.practice_time)}, ${sqlLiteral(w.location)}, ${sqlLiteral(w.is_oyo)}, ${sqlLiteral(w.workout_category)}, ${sqlLiteral(w.primary_pace_zone)}, ${sqlLiteral(w.rep_distance_m)}, ${jsonbLiteral(w.group_prescriptions)}, ${jsonbLiteral(w.structured_steps)}, ${sqlLiteral(w.strides_rx)}, ${sqlLiteral(w.routines)}, ${jsonbLiteral(w.custom_athlete_paces)}) ON CONFLICT (season_id, workout_date) DO UPDATE SET workout_category = EXCLUDED.workout_category, primary_pace_zone = EXCLUDED.primary_pace_zone, group_prescriptions = EXCLUDED.group_prescriptions, strides_rx = EXCLUDED.strides_rx, routines = EXCLUDED.routines;`
    );
  }
  lines.push('');

  for (const r of norm.results) {
    lines.push(
      `INSERT INTO public.results (id, race_date, season_id, meet_name, distance, athlete_id, formatted_time, time_seconds, calculated_vdot, team_place, is_pr, is_sb, count_for_vdot) VALUES (${sqlLiteral(r.id)}, ${sqlLiteral(r.race_date)}, ${sqlLiteral(r.season_id)}, ${sqlLiteral(r.meet_name)}, ${sqlLiteral(r.distance)}, ${sqlLiteral(r.athlete_id)}, ${sqlLiteral(r.formatted_time)}, ${sqlLiteral(r.time_seconds)}, ${sqlLiteral(r.calculated_vdot)}, ${sqlLiteral(r.team_place)}, ${sqlLiteral(r.is_pr)}, ${sqlLiteral(r.is_sb)}, ${sqlLiteral(r.count_for_vdot)}) ON CONFLICT (id) DO UPDATE SET calculated_vdot = EXCLUDED.calculated_vdot, count_for_vdot = EXCLUDED.count_for_vdot;`
    );
  }
  lines.push('');

  for (const l of norm.workoutLogs) {
    lines.push(
      `INSERT INTO public.workout_logs (id, log_date, season_id, workout_id, athlete_id, training_group, completion_status, actual_minutes, actual_miles, rpe, feel_rating, splits_hit, routines_completed, injury_flag, injury_body_parts, notes, source, external_activity_id, check_in_pending) VALUES (${sqlLiteral(l.id)}, ${sqlLiteral(l.log_date)}, ${sqlLiteral(l.season_id)}, ${sqlLiteral(l.workout_id)}, ${sqlLiteral(l.athlete_id)}, ${sqlLiteral(l.training_group)}, ${sqlLiteral(l.completion_status)}, ${sqlLiteral(l.actual_minutes)}, ${sqlLiteral(l.actual_miles)}, ${sqlLiteral(l.rpe)}, ${sqlLiteral(l.feel_rating)}, ${sqlLiteral(l.splits_hit)}, ${sqlLiteral(l.routines_completed)}, ${sqlLiteral(l.injury_flag)}, ${sqlLiteral(l.injury_body_parts)}, ${sqlLiteral(l.notes)}, ${sqlLiteral(l.source)}, ${sqlLiteral(l.external_activity_id)}, ${sqlLiteral(l.check_in_pending)}) ON CONFLICT (id) DO NOTHING;`
    );
  }
  lines.push('');

  for (const e of norm.events ?? []) {
    lines.push(
      `INSERT INTO public.events (id, season_id, event_date, event_type, title, location, bus_time, race_schedule, is_indoor, events_offered, relay_rosters, notes) VALUES (${sqlLiteral(e.id)}, ${sqlLiteral(e.season_id)}, ${sqlLiteral(e.event_date)}, ${sqlLiteral(e.event_type)}, ${sqlLiteral(e.title)}, ${sqlLiteral(e.location)}, ${sqlLiteral(e.bus_time)}, ${sqlLiteral(e.race_schedule)}, ${sqlLiteral(e.is_indoor)}, ${sqlLiteral(e.events_offered)}, ${jsonbLiteral(e.relay_rosters)}, ${sqlLiteral(e.notes)}) ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, event_date = EXCLUDED.event_date, location = EXCLUDED.location;`
    );
  }
  lines.push('');

  for (const rsvp of norm.eventRsvps ?? []) {
    lines.push(
      `INSERT INTO public.event_rsvps (id, event_id, athlete_id, rsvp_status, transport_mode, registered_events, guest_count, notes) VALUES (${sqlLiteral(rsvp.id)}, ${sqlLiteral(rsvp.event_id)}, ${sqlLiteral(rsvp.athlete_id)}, ${sqlLiteral(rsvp.rsvp_status)}, ${sqlLiteral(rsvp.transport_mode)}, ${sqlLiteral(rsvp.registered_events)}, ${sqlLiteral(rsvp.guest_count)}, ${sqlLiteral(rsvp.notes)}) ON CONFLICT (event_id, athlete_id) DO UPDATE SET rsvp_status = EXCLUDED.rsvp_status, guest_count = EXCLUDED.guest_count;`
    );
  }

  lines.push('', 'COMMIT;', '');
  return lines.join('\n');
}
