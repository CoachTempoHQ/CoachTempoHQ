import { describe, expect, it } from 'vitest';
import {
  buildAthleteLookup,
  generateSupabaseImportSql,
  normalizeCompletionStatus,
  normalizeInjuryFields,
  normalizeLogSource,
  parseSheetTimeToSeconds,
  resolveAthleteIdByName,
  splitAthleteRow,
  transformSheetsToNormalized,
} from './sheetParsers.mjs';

describe('Google Sheets migration parsers', () => {
  it('normalizes mixed Sheet time values cleanly', () => {
    expect(parseSheetTimeToSeconds('19:17.5')).toBe(1157.5);
    expect(parseSheetTimeToSeconds('0:20:13')).toBe(1213);
    expect(parseSheetTimeToSeconds('24:08:00')).toBe(1448);
  });

  it('normalizes completion status, injury body parts, and sync sources cleanly', () => {
    expect(normalizeCompletionStatus('Done')).toBe('Completed');
    expect(normalizeCompletionStatus('XT')).toBe('Cross-Train');
    expect(normalizeInjuryFields('Ankle, Hip/Groin')).toEqual({
      injury_flag: 'Tightness',
      injury_body_parts: ['Ankle', 'Hip/Groin'],
    });
    expect(normalizeInjuryFields('None')).toEqual({
      injury_flag: 'None',
      injury_body_parts: [],
    });
    expect(normalizeLogSource('Garmin via Strava')).toBe('garmin');
  });

  it('isolates student PII into athlete_contacts while keeping aliases in athletes', () => {
    const { athlete, contact } = splitAthleteRow({
      AthleteID: 'ATH-TEST-01',
      FirstName: 'Fictional',
      LastName: 'Runner',
      FullName: 'Fictional Runner',
      Aliases: 'Fic, F. Runner',
      GradYear: '2028',
      Gender: 'F',
      TrainingGroup: 'Blue',
      Email: 'FRUNNER28@GOCATHEDRAL.COM',
      ParentEmails: 'parent@example.org',
      PhysicalCleared: 'TRUE',
    });

    expect(athlete).not.toHaveProperty('email');
    expect(athlete).not.toHaveProperty('parent_emails');
    expect(athlete.aliases).toEqual(['Fic', 'F. Runner']);
    expect(contact.email).toBe('frunner28@gocathedral.com');
    expect(contact.parent_emails).toBe('parent@example.org');
    expect(contact.physical_cleared).toBe(true);

    const lookup = buildAthleteLookup([athlete]);
    expect(resolveAthleteIdByName('Fic Runner', lookup)).toBe('ATH-TEST-01');
  });

  it('transforms normalized Sheet rows, dedupes constraints, and generates idempotent Postgres SQL', () => {
    const norm = transformSheetsToNormalized({
      DB_Seasons: [
        {
          SeasonID: 'season-2027',
          SeasonName: '2027 Track',
          PreseasonStart: '2027-01-10',
          FinishDate: '2027-06-05',
          IsActive: 'TRUE',
        },
      ],
      DB_Athletes: [
        {
          AthleteID: 'ATH-TEST-01',
          FirstName: 'Fictional',
          LastName: 'Runner',
          FullName: 'Fictional Runner',
          TrainingGroup: 'Red',
          Gender: 'M',
        },
      ],
      DB_Workouts: [
        {
          WorkoutID: 'W-1',
          Date: '2027-02-01',
          Season: '2027 Track',
          WeekNum: '4',
          PracticeTime: 'OYO',
          Location: 'On Your Own',
          WorkoutCategory: 'Easy / Base Run',
          PrimaryPaceZone: 'None',
          Blue_Rx: '40 min Easy\nStay relaxed',
          Routines: 'Alpha Easy, CORE',
        },
      ],
      DB_Results: [
        {
          ResultID: 'R-2025',
          Date: '2025-10-10',
          Season: '2025 XC',
          MeetName: 'Regional',
          Distance: '5K',
          AthleteID: 'ATH-TEST-01',
          FormattedTime: '18:40',
          TimeSeconds: '1120',
          CalculatedVDOT: '54',
          CountForVDOT: 'TRUE',
        },
      ],
      DB_WorkoutLogs: [
        {
          LogID: 'L-1',
          Date: '2027-02-01',
          WorkoutID: 'W-MISSING',
          AthleteID: 'ATH-TEST-01',
          Status: 'Completed',
          InjuryFlag: 'Knee',
          SyncSource: 'Garmin via Strava',
        },
      ],
      DB_Events: [
        {
          EventID: 'EVT-1',
          Date: '2027-05-15',
          EventName: 'State Banquet',
          EventType: 'Banquet',
          Location: 'Cathedral Cafeteria',
        },
      ],
      DB_EventRSVPs: [
        {
          RSVPID: 'RSVP-1',
          EventID: 'EVT-1',
          AthleteID: 'ATH-TEST-01',
          Status: 'Attending',
          GuestCount: '2',
        },
      ],
      DB_Coaches: [],
    });

    expect(norm.seasons).toHaveLength(2);
    expect(norm.workouts[0].is_oyo).toBe(true);
    expect(norm.workouts[0].primary_pace_zone).toBe('Easy');
    expect(norm.workoutLogs[0].workout_id).toBeNull();
    expect(norm.workoutLogs[0].injury_flag).toBe('Tightness');
    expect(norm.workoutLogs[0].injury_body_parts).toEqual(['Knee']);
    expect(norm.workoutLogs[0].source).toBe('garmin');
    expect(norm.events[0].event_type).toBe('Team Event');
    expect(norm.eventRsvps[0].guest_count).toBe(2);

    const sql = generateSupabaseImportSql(norm);
    expect(sql).toContain('INSERT INTO public.athletes');
    expect(sql).toContain('INSERT INTO public.athlete_contacts');
    expect(sql).toContain('INSERT INTO public.events');
    expect(sql).toContain("'[]'::jsonb");
    expect(sql).toContain('ON CONFLICT (season_id, workout_date) DO UPDATE');
  });
});
