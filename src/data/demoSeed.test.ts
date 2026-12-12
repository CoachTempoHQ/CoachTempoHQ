import { describe, expect, it } from 'vitest';
import { buildDemoDataset, DEMO_PROGRAM_SETTINGS } from './demoSeed';

describe('buildDemoDataset live showcase instances', () => {
  it('provides isolated 100% fictional HS and Adult demo settings without real school branding', () => {
    const hsSettings = DEMO_PROGRAM_SETTINGS.cathedral;
    const adultSettings = DEMO_PROGRAM_SETTINGS['demo-adult-coach'];

    expect(hsSettings.coachingMode).toBe('high_school');
    expect(hsSettings.teamName).toBe('Northridge Track & XC');
    expect(hsSettings.teamName).not.toContain('Cathedral');

    expect(adultSettings.coachingMode).toBe('adult');
    expect(adultSettings.teamName).toBe('Summit Endurance Coaching');
  });

  it('populates a rich fictional HS team instance including pace overrides and inline XT override', () => {
    const demo = buildDemoDataset(new Date('2027-03-10T12:00:00Z'));

    const hsAthletes = demo.athletes.filter((a) => a.programId === 'cathedral');
    const hsWorkouts = demo.workouts.filter((w) => w.programId === 'cathedral');
    const hsResults = demo.results.filter((r) => r.programId === 'cathedral');
    const hsLogs = demo.workoutLogs.filter((l) => l.programId === 'cathedral');
    const hsEvents = demo.events.filter((e) => e.programId === 'cathedral');

    expect(hsAthletes.length).toBeGreaterThanOrEqual(12);
    expect(hsAthletes.some((a) => Boolean(a.customPaceOverrides))).toBe(true);
    expect(hsWorkouts.length).toBeGreaterThanOrEqual(21);
    expect(hsWorkouts.every((w) => !w.athleteId)).toBe(true);

    // Inline per-group override example: Orange gets Recovery / XT on Friday while others run Easy/Premeet
    const friXt = hsWorkouts.find(
      (w) =>
        w.id === 'W-DEMO-W3-FRI' &&
        w.groupPrescriptions.Orange?.workoutCategory === 'Recovery / XT'
    );
    expect(friXt).toBeDefined();

    expect(hsResults.length).toBeGreaterThanOrEqual(8);
    expect(hsLogs.length).toBeGreaterThanOrEqual(18);
    expect(hsEvents.length).toBeGreaterThanOrEqual(3);
  });

  it('populates a rich fictional Adult coaching instance with per-athlete schedules and goal races', () => {
    const demo = buildDemoDataset(new Date('2027-03-10T12:00:00Z'));

    const adultAthletes = demo.athletes.filter((a) => a.programId === 'demo-adult-coach');
    const adultWorkouts = demo.workouts.filter((w) => w.programId === 'demo-adult-coach');
    const adultResults = demo.results.filter((r) => r.programId === 'demo-adult-coach');
    const adultLogs = demo.workoutLogs.filter((l) => l.programId === 'demo-adult-coach');
    const adultEvents = demo.events.filter((e) => e.programId === 'demo-adult-coach');

    expect(adultAthletes.length).toBeGreaterThanOrEqual(6);
    expect(adultAthletes.some((a) => Boolean(a.customPaceOverrides))).toBe(true);
    expect(adultWorkouts.length).toBeGreaterThanOrEqual(20);
    expect(adultWorkouts.every((w) => Boolean(w.athleteId))).toBe(true);

    expect(adultResults.length).toBeGreaterThanOrEqual(6);
    expect(adultLogs.length).toBeGreaterThanOrEqual(10);
    expect(adultEvents.length).toBeGreaterThanOrEqual(4);
    expect(adultEvents.every((e) => Boolean(e.athleteId))).toBe(true);
  });
});
