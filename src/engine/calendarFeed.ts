import type {
  Athlete,
  CoachingMode,
  DisciplineId,
  TeamEvent,
  TrainingBand,
  Workout,
} from '../types/domain';
import { getBandDisplayName } from '../lib/groupColors';
import {
  getBandDiscipline,
  getDisciplineMeta,
  resolveDisciplineDayDetails,
} from '../lib/disciplines';
import { deriveTeamShortName } from '../lib/teamSettings';
import { isStridesRoutineName, stripStridesRoutineName } from '../lib/practiceFlow';
import { resolveGroupPrescription } from './schedule';
import { resolveAdultWorkoutPrescription } from './adultPlanner';
import { getTransportPolicyLabel } from './meets';

const TZID = 'America/Indiana/Indianapolis';
const utf8Encoder = new TextEncoder();

export interface ParsedTimeWindow {
  allDay: boolean;
  startH: number;
  startM: number;
  endH: number;
  endM: number;
}

function escapeIcsText(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\\n')
    .replace(/\r/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = '';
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
  return parts.join('\r\n');
}

function compactDate(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, '');
}

function addOneDayIso(isoDate: string): string {
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate.slice(0, 10);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

function formatIcsDateTime(isoDate: string, h: number, m: number): string {
  const hh = String(Math.max(0, Math.min(23, h))).padStart(2, '0');
  const mm = String(Math.max(0, Math.min(59, m))).padStart(2, '0');
  return `${compactDate(isoDate)}T${hh}${mm}00`;
}

function parseClockToken(token: string, fallbackMeridiem?: string): { h: number; m: number } | null {
  const match = token.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(a|am|p|pm)?$/i);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const m = match[2] ? parseInt(match[2], 10) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return null;
  const meridiem = (match[3] || fallbackMeridiem || '').toLowerCase();
  if (meridiem.startsWith('p') && h < 12) {
    h += 12;
  } else if (meridiem.startsWith('a') && h === 12) {
    h = 0;
  } else if (!meridiem && h >= 1 && h <= 6) {
    h += 12;
  }
  return { h, m };
}

export function parsePracticeTimeWindow(
  raw: string | null | undefined,
  forceAllDay = false
): ParsedTimeWindow {
  const cleaned = String(raw ?? '').trim();
  if (
    forceAllDay ||
    !cleaned ||
    /^(on your own|oyo|tbd|meet schedule|all[- ]?day)$/i.test(cleaned)
  ) {
    return {
      allDay: forceAllDay || !cleaned || /^(on your own|oyo|all[- ]?day)$/i.test(cleaned),
      startH: 15,
      startM: 30,
      endH: 17,
      endM: 0,
    };
  }

  const parts = cleaned.split(/\s*[–—-]\s*/);
  const trailingMeridiem = cleaned.match(/(am|pm|a|p)\s*$/i)?.[1];
  const start = parseClockToken(parts[0] ?? '', parts.length > 1 ? trailingMeridiem : undefined);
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

export function buildCalendarSubscribeUrls(feedHttpsUrl: string): {
  httpsUrl: string;
  webcalUrl: string;
  googleCalendarUrl: string;
} {
  const cleanHttps = feedHttpsUrl.trim();
  const webcalUrl = cleanHttps.replace(/^https?:\/\//i, 'webcal://');
  const googleCalendarUrl = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(
    webcalUrl
  )}`;
  return {
    httpsUrl: cleanHttps,
    webcalUrl,
    googleCalendarUrl,
  };
}

export function buildLogicalCalendarTitle(params: {
  teamName: string;
  teamShortName?: string | null;
  scope: 'athlete' | 'group' | 'coach';
  disciplineFilter?: DisciplineId | null;
  groupName?: string;
  athleteName?: string;
  seasonName?: string | null;
  seasonSport?: string | null;
  includeWorkouts?: boolean;
  coachingMode?: CoachingMode;
}): {
  calTitle: string;
  calDescription: string;
  fileSlug: string;
  shortPrefix: string;
} {
  const {
    teamName,
    teamShortName,
    scope,
    disciplineFilter = null,
    groupName = '',
    athleteName = '',
    seasonName = null,
    seasonSport = null,
    includeWorkouts = true,
  } = params;

  const shortPrefix = deriveTeamShortName(teamName, teamShortName);
  const sportWord =
    seasonSport === 'Track' ? 'Track' : seasonSport === 'XC' ? 'XC' : 'Schedule';

  let calTitle: string;
  let scopeDesc: string;

  if (!includeWorkouts) {
    calTitle = `${shortPrefix} Meets & Events`;
    scopeDesc = 'Meets & Events';
  } else if (scope === 'coach' && disciplineFilter) {
    const discLabel = getDisciplineMeta(disciplineFilter).label;
    calTitle = `${shortPrefix} ${discLabel}`;
    scopeDesc = `All ${discLabel} Groups`;
  } else if (scope === 'coach') {
    calTitle = `${shortPrefix} ${sportWord}`;
    scopeDesc = 'Coach Master Schedule';
  } else if (scope === 'group') {
    const cleanGroup = groupName.trim() || 'Group';
    calTitle = `${shortPrefix} ${cleanGroup}`;
    scopeDesc = `${cleanGroup} Group`;
  } else {
    const cleanAthlete = athleteName.trim();
    const cleanGroup = groupName.trim();
    calTitle = cleanAthlete
      ? `${shortPrefix} - ${cleanAthlete}`
      : `${shortPrefix} ${cleanGroup || 'Schedule'}`;
    scopeDesc = cleanAthlete
      ? cleanGroup
        ? `${cleanAthlete} (${cleanGroup})`
        : cleanAthlete
      : cleanGroup
        ? `${cleanGroup} Group`
        : 'Training Schedule';
  }

  const baseDesc = `${(teamName || shortPrefix).trim()} - ${scopeDesc}`;
  const calDescription = seasonName ? `${baseDesc} (${seasonName})` : baseDesc;
  const fileSlug =
    calTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tempohq-schedule';

  return {
    calTitle,
    calDescription,
    fileSlug,
    shortPrefix,
  };
}

export function generateScheduleIcs(params: {
  teamName: string;
  teamShortName?: string | null;
  seasonName?: string;
  seasonSport?: string | null;
  scope: 'athlete' | 'group' | 'coach';
  groupId?: string;
  disciplineFilter?: DisciplineId | null;
  athlete?: Athlete | null;
  workouts: Workout[];
  events: TeamEvent[];
  trainingBands: TrainingBand[];
  coachingMode?: CoachingMode;
  includeWorkouts?: boolean;
  includeEvents?: boolean;
  weekNum?: number | null;
}): string {
  const {
    teamName,
    teamShortName,
    seasonName,
    seasonSport,
    scope,
    groupId,
    disciplineFilter,
    athlete,
    workouts,
    events,
    trainingBands,
    coachingMode = 'high_school',
    includeWorkouts = true,
    includeEvents = true,
    weekNum = null,
  } = params;

  const isAdult = coachingMode === 'adult';
  const resolvedDisciplineFilter =
    scope === 'coach' && !isAdult
      ? (disciplineFilter ??
        (groupId?.startsWith('discipline:')
          ? (groupId.slice('discipline:'.length) as DisciplineId)
          : null))
      : null;

  const targetGroup =
    scope === 'athlete'
      ? athlete?.trainingGroup || groupId || trainingBands[0]?.id || 'Blue'
      : groupId || trainingBands[0]?.id || 'Blue';
  const targetGroupName = getBandDisplayName(targetGroup, trainingBands);

  const calMeta = buildLogicalCalendarTitle({
    teamName,
    teamShortName,
    scope,
    disciplineFilter: resolvedDisciplineFilter,
    groupName: targetGroupName,
    athleteName: athlete?.displayName ?? '',
    seasonName: seasonName ?? null,
    seasonSport: seasonSport ?? null,
    includeWorkouts,
    coachingMode,
  });
  const shortPrefix = calMeta.shortPrefix;
  const calTitle =
    weekNum != null ? `${calMeta.calTitle} (Week ${weekNum})` : calMeta.calTitle;
  const calDescription = calMeta.calDescription;

  const filteredWorkouts = includeWorkouts
    ? workouts.filter((w) => {
        if (isAdult) {
          if (athlete && w.athleteId !== athlete.id) return false;
        } else if (w.athleteId) {
          return false;
        }
        if (weekNum != null && w.weekNum !== weekNum) return false;
        return true;
      })
    : [];

  const weekDates = new Set(filteredWorkouts.map((w) => w.workoutDate.slice(0, 10)));
  const minWeekDate =
    weekNum != null && filteredWorkouts.length > 0
      ? [...weekDates].sort()[0]
      : null;
  const maxWeekDate =
    weekNum != null && filteredWorkouts.length > 0
      ? [...weekDates].sort().slice(-1)[0]
      : null;

  const filteredEvents = includeEvents
    ? events.filter((ev) => {
        if (isAdult && athlete && ev.athleteId && ev.athleteId !== athlete.id) {
          return false;
        }
        if (!isAdult && ev.athleteId) return false;
        if (weekNum != null && minWeekDate && maxWeekDate) {
          const d = ev.eventDate.slice(0, 10);
          return (d >= minWeekDate && d <= maxWeekDate) || weekDates.has(d);
        }
        return true;
      })
    : [];

  const nowStamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TempoHQ//Training Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `NAME:${escapeIcsText(calTitle)}`,
    `X-WR-CALNAME:${escapeIcsText(calTitle)}`,
    `X-WR-CALDESC:${escapeIcsText(calDescription)}`,
    `DESCRIPTION:${escapeIcsText(calDescription)}`,
    `X-WR-TIMEZONE:${TZID}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    'BEGIN:VTIMEZONE',
    `TZID:${TZID}`,
    `X-LIC-LOCATION:${TZID}`,
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0400',
    'TZNAME:EDT',
    'DTSTART:19700308T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0400',
    'TZOFFSETTO:-0500',
    'TZNAME:EST',
    'DTSTART:19701101T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  const uidScope =
    scope === 'coach'
      ? resolvedDisciplineFilter
        ? `coach-${resolvedDisciplineFilter}`
        : 'coach'
      : scope === 'athlete'
        ? `ath-${athlete?.id ?? targetGroup}`
        : `grp-${targetGroup}`;

  for (const w of filteredWorkouts) {
    if (!w.workoutDate) continue;

    if (scope === 'coach' && !isAdult) {
      const allSummaryBands =
        trainingBands.length > 0
          ? trainingBands
          : [{ id: 'Blue', name: 'Blue', color: '#2563EB' }];
      const filteredSummaryBands = resolvedDisciplineFilter
        ? allSummaryBands.filter((b) => getBandDiscipline(b) === resolvedDisciplineFilter)
        : allSummaryBands;
      const summaryBands =
        filteredSummaryBands.length > 0 ? filteredSummaryBands : allSummaryBands;

      const dayDetails = resolvedDisciplineFilter
        ? resolveDisciplineDayDetails(w, resolvedDisciplineFilter)
        : {
            practiceTime: w.practiceTime,
            location: w.location,
            isOyo: w.isOyo,
            workoutCategory: w.workoutCategory,
            primaryPaceZone: w.primaryPaceZone,
            stridesRx: w.stridesRx,
            routines: w.routines,
            coachNotes: w.coachNotes,
          };

      const resolvedPerBand = summaryBands.map((b) => {
        const rx = resolveGroupPrescription(w, b.id, w.phase === 'Post-Season', trainingBands);
        const category = rx.workoutCategory ?? dayDetails.workoutCategory;
        return { band: b, rx, category };
      });
      if (resolvedPerBand.every((entry) => entry.category.toLowerCase() === 'off')) continue;

      const win = parsePracticeTimeWindow(dayDetails.practiceTime, dayDetails.isOyo);
      const bandLines = resolvedPerBand.map(({ band: b, rx, category }) => {
        if (category.toLowerCase() === 'off') {
          return `${b.name}: Off`;
        }
        const text =
          rx.details && rx.details !== rx.title ? `${rx.title} (${rx.details})` : rx.title;
        if (category !== dayDetails.workoutCategory) {
          return `${b.name}: [${category}] ${text}`;
        }
        return `${b.name}: ${text}`;
      });
      const nonStridesRoutines = stripStridesRoutineName(dayDetails.routines);
      const effectiveStrides =
        dayDetails.stridesRx.trim() ||
        (dayDetails.routines.some(isStridesRoutineName) ? 'Scheduled' : '');
      const desc = [
        `Workout Category: ${dayDetails.workoutCategory}`,
        ...bandLines,
        dayDetails.primaryPaceZone ? `Primary Pace Zone: ${dayDetails.primaryPaceZone}` : '',
        effectiveStrides ? `Strides: ${effectiveStrides}` : '',
        nonStridesRoutines.length > 0 ? `Routines: ${nonStridesRoutines.join(', ')}` : '',
        dayDetails.coachNotes ? `Notes: ${dayDetails.coachNotes}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const summaryTitle = resolvedDisciplineFilter
        ? `${shortPrefix} ${getDisciplineMeta(resolvedDisciplineFilter).label}: ${dayDetails.workoutCategory}`
        : `${shortPrefix}: ${dayDetails.workoutCategory}`;

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:tempohq-w-${w.id}-${uidScope}@tempohq.app`);
      lines.push(`DTSTAMP:${nowStamp}`);
      if (win.allDay) {
        lines.push(`DTSTART;VALUE=DATE:${compactDate(w.workoutDate)}`);
        lines.push(`DTEND;VALUE=DATE:${compactDate(addOneDayIso(w.workoutDate))}`);
      } else {
        lines.push(
          `DTSTART;TZID=${TZID}:${formatIcsDateTime(w.workoutDate, win.startH, win.startM)}`
        );
        lines.push(
          `DTEND;TZID=${TZID}:${formatIcsDateTime(w.workoutDate, win.endH, win.endM)}`
        );
      }
      lines.push(`SUMMARY:${escapeIcsText(summaryTitle)}`);
      lines.push(
        `LOCATION:${escapeIcsText(win.allDay ? 'On Your Own' : dayDetails.location || 'Track')}`
      );
      lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
      lines.push('STATUS:CONFIRMED');
      lines.push('END:VEVENT');
      continue;
    }

    const targetBandObj = trainingBands.find((b) => b.id === targetGroup);
    const bandDisc = targetBandObj?.discipline ?? 'distance';
    const dayDetails = isAdult ? w : resolveDisciplineDayDetails(w, bandDisc);
    const rx = isAdult
      ? resolveAdultWorkoutPrescription(w)
      : resolveGroupPrescription(w, targetGroup, w.phase === 'Post-Season', trainingBands);
    const category = rx.workoutCategory ?? dayDetails.workoutCategory ?? w.workoutCategory;
    if (category.toLowerCase() === 'off') continue;

    const paceZone = rx.primaryPaceZone ?? dayDetails.primaryPaceZone ?? w.primaryPaceZone;
    const win = parsePracticeTimeWindow(dayDetails.practiceTime, dayDetails.isOyo);
    const summary = isAdult
      ? `${shortPrefix}: ${rx.title || category}`
      : `${shortPrefix} Practice (${category})`;
    const nonStridesRoutines = stripStridesRoutineName(dayDetails.routines);
    const effectiveStrides =
      dayDetails.stridesRx.trim() ||
      (dayDetails.routines.some(isStridesRoutineName) ? 'Scheduled' : '');
    const desc = [
      `${isAdult ? 'Workout' : `${targetGroupName} Group`} — ${rx.title || category}`,
      rx.details && rx.details !== rx.title ? rx.details : '',
      paceZone ? `Pace Zone: ${paceZone}` : '',
      effectiveStrides ? `Strides: ${effectiveStrides}` : '',
      nonStridesRoutines.length > 0 ? `Routines: ${nonStridesRoutines.join(', ')}` : '',
      dayDetails.coachNotes ? `Coach Notes: ${dayDetails.coachNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:tempohq-w-${w.id}-${uidScope}@tempohq.app`);
    lines.push(`DTSTAMP:${nowStamp}`);
    if (win.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(w.workoutDate)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(addOneDayIso(w.workoutDate))}`);
    } else {
      lines.push(
        `DTSTART;TZID=${TZID}:${formatIcsDateTime(w.workoutDate, win.startH, win.startM)}`
      );
      lines.push(
        `DTEND;TZID=${TZID}:${formatIcsDateTime(w.workoutDate, win.endH, win.endM)}`
      );
    }
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(
      `LOCATION:${escapeIcsText(dayDetails.isOyo ? 'On Your Own' : dayDetails.location || 'Track')}`
    );
    lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
    lines.push('STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  }

  for (const ev of filteredEvents) {
    if (!ev.eventDate || !ev.title) continue;
    const timelineLines = Array.isArray(ev.timeline)
      ? ev.timeline
          .filter((t) => t && (t.time || t.title))
          .map(
            (t) => `${t.time ? `${t.time} — ` : ''}${t.title}${t.notes ? ` (${t.notes})` : ''}`
          )
      : [];
    const info = ev.additionalInfo;
    const infoLines = [
      info?.attire ? `Attire: ${info.attire}` : '',
      info?.mealInfo ? `Meals: ${info.mealInfo}` : '',
      info?.costInfo ? `Cost: ${info.costInfo}` : '',
      info?.parkingInfo ? `Parking: ${info.parkingInfo}` : '',
      info?.whatToBring ? `Bring: ${info.whatToBring}` : '',
      info?.contactInfo ? `Contact: ${info.contactInfo}` : '',
      info?.externalUrl ? `Link: ${info.externalUrl}` : '',
    ].filter(Boolean);
    const transportLabel =
      ev.transportPolicy && ev.transportPolicy !== 'none'
        ? getTransportPolicyLabel(ev.transportPolicy)
        : '';
    const timeWindow =
      ev.startTime && ev.endTime ? `${ev.startTime} – ${ev.endTime}` : ev.startTime || '';
    const desc = [
      ev.eventCategory ? `Category: ${ev.eventCategory}` : '',
      timeWindow ? `Time: ${timeWindow}` : '',
      ev.includeParents ? 'Audience: Athletes & Parents Invited' : '',
      transportLabel
        ? `Transportation: ${transportLabel}${
            ev.transportDetails ? ` — ${ev.transportDetails}` : ''
          }`
        : ev.transportDetails
          ? `Transportation: ${ev.transportDetails}`
          : '',
      ev.busTime ? `Bus: ${ev.busTime}` : '',
      ev.raceSchedule ? `Schedule: ${ev.raceSchedule}` : '',
      ev.raceDistance ? `Distance: ${ev.raceDistance}` : '',
      ev.goalTime ? `Goal Time: ${ev.goalTime}` : '',
      ev.eventsOffered.length ? `Events: ${ev.eventsOffered.join(', ')}` : '',
      timelineLines.length ? `Timeline:\n${timelineLines.join('\n')}` : '',
      ...infoLines,
      ev.notes || '',
    ]
      .filter(Boolean)
      .join('\n');

    const hasExplicitStart = Boolean(ev.startTime && ev.startTime.trim());
    const evWin = hasExplicitStart
      ? parsePracticeTimeWindow(
          ev.endTime ? `${ev.startTime} - ${ev.endTime}` : ev.startTime,
          false
        )
      : null;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:tempohq-e-${ev.id}@tempohq.app`);
    lines.push(`DTSTAMP:${nowStamp}`);
    if (evWin && !evWin.allDay) {
      lines.push(
        `DTSTART;TZID=${TZID}:${formatIcsDateTime(ev.eventDate, evWin.startH, evWin.startM)}`
      );
      lines.push(
        `DTEND;TZID=${TZID}:${formatIcsDateTime(ev.eventDate, evWin.endH, evWin.endM)}`
      );
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(ev.eventDate)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(addOneDayIso(ev.eventDate))}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    lines.push(`LOCATION:${escapeIcsText(ev.location || 'TBD')}`);
    lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
    lines.push('STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
