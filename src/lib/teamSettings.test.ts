import { describe, expect, it } from 'vitest';
import { PLATFORM_NAME, formatPlatformDocumentTitle } from './platform';
import {
  DEFAULT_TEAM_SETTINGS,
  DEFAULT_TRAINING_BANDS,
  deriveTeamShortName,
  generateBandId,
  getContrastTextColor,
  getTeamModeLabel,
  normalizeHexColor,
  sanitizeTeamSettings,
} from './teamSettings';
import {
  getBandColor,
  getBandDisplayName,
  getBandPillProps,
  getBandToggleProps,
} from './groupColors';

describe('teamSettings & dynamic group colors', () => {
  it('normalizes 3-digit and 6-digit hex colors and falls back cleanly on invalid input', () => {
    expect(normalizeHexColor('#abc', '#0B1D3A')).toBe('#AABBCC');
    expect(normalizeHexColor('c8a951', '#0B1D3A')).toBe('#C8A951');
    expect(normalizeHexColor('not-a-color', '#0B1D3A')).toBe('#0B1D3A');
  });

  it('chooses accessible contrast text colors based on WCAG luminance', () => {
    expect(getContrastTextColor('#0B1D3A')).toBe('#FFFFFF');
    expect(getContrastTextColor('#2563EB')).toBe('#FFFFFF');
    expect(getContrastTextColor('#C8A951')).toBe('#0B1D3A');
    expect(getContrastTextColor('#F8FAFC')).toBe('#0B1D3A');
  });

  it('sanitizes partial team settings, rejects invalid data URLs, and deduplicates band IDs', () => {
    const clean = sanitizeTeamSettings({
      teamName: '   ',
      primaryColor: '#123',
      accentColor: 'not-a-color',
      logoType: 'image',
      logoDataUrl: 'javascript:alert(1)',
      trainingBands: [
        { id: 'Blue', name: 'Varsity 1', color: '#1d4ed8' },
        { id: 'Blue', name: 'Duplicate Blue', color: '#000000' },
        { id: 'Purple', name: 'Purple', color: '#7c3aed' },
      ],
    });

    expect(clean.teamName).toBe(DEFAULT_TEAM_SETTINGS.teamName);
    expect(clean.primaryColor).toBe('#112233');
    expect(clean.accentColor).toBe(DEFAULT_TEAM_SETTINGS.accentColor);
    expect(clean.logoType).toBe('icon');
    expect(clean.logoDataUrl).toBeNull();
    expect(clean.trainingBands).toEqual([
      { id: 'Blue', name: 'Varsity 1', color: '#1D4ED8' },
      { id: 'Purple', name: 'Purple', color: '#7C3AED' },
    ]);

    const emptyFallback = sanitizeTeamSettings({ trainingBands: [] });
    expect(emptyFallback.trainingBands).toEqual(DEFAULT_TRAINING_BANDS);
    expect(emptyFallback.coachingMode).toBe('high_school');
    expect(emptyFallback.programId).toBe('cathedral');

    const adultCustom = sanitizeTeamSettings({
      programId: 'demo-adult-coach',
      coachingMode: 'adult',
    });
    expect(adultCustom.programId).toBe('demo-adult-coach');
    expect(adultCustom.coachingMode).toBe('adult');

    const invalidModeFallback = sanitizeTeamSettings({
      coachingMode: 'invalid' as never,
      programId: '   ',
      weatherLat: 200,
      weatherLon: -400,
      weatherLabel: '  Boulder, CO  ',
      practiceLocations: [' Track ', '', 'Track', 'Trail'],
    });
    expect(invalidModeFallback.coachingMode).toBe('high_school');
    expect(invalidModeFallback.programId).toBe('cathedral');
    expect(invalidModeFallback.weatherLat).toBeNull();
    expect(invalidModeFallback.weatherLon).toBeNull();
    expect(invalidModeFallback.weatherLabel).toBe('Boulder, CO');
    expect(invalidModeFallback.practiceLocations).toEqual(['Track', 'Trail']);
  });

  it('generates collision-free band IDs avoiding existing bands and reserved keys', () => {
    const bands = [
      { id: 'Blue', name: 'Blue', color: '#2563EB' },
      { id: 'Purple', name: 'Purple', color: '#7C3AED' },
    ];
    expect(generateBandId('Teal', bands)).toBe('Teal');
    expect(generateBandId('Purple', bands)).toBe('band-purple');
    expect(generateBandId('Varsity', bands)).toBe('band-varsity');
  });

  it('computes dynamic band display names, pill styles, and active toggle contrast styles', () => {
    const customBands = [
      { id: 'Blue', name: 'Emerald 1', color: '#059669' },
      { id: 'band-gold', name: 'Sunburst', color: '#FACC15' },
    ];

    expect(getBandDisplayName('Blue', customBands)).toBe('Emerald 1');
    expect(getBandColor('band-gold', customBands)).toBe('#FACC15');

    const pill = getBandPillProps('Blue', customBands);
    expect(pill.className).toBe('band-pill');
    expect((pill.style as Record<string, string>)['--band-color']).toBe('#059669');

    const activeToggle = getBandToggleProps('band-gold', true, customBands);
    expect(activeToggle.className).toContain('band-toggle-active');
    expect((activeToggle.style as Record<string, string>)['--band-contrast']).toBe('#0B1D3A');
  });

  it('sanitizes per-band Easy and Long cut-down minutes while stripping leader overrides', () => {
    const clean = sanitizeTeamSettings({
      trainingBands: [
        { id: 'Blue', name: 'Blue', color: '#2563EB', easyCutdownMin: 5, longCutdownMin: 10 },
        { id: 'Red', name: 'Red', color: '#DC2626', easyCutdownMin: 0, longCutdownMin: 8 },
        { id: 'Gold', name: 'Gold', color: '#C8A951', easyCutdownMin: -4, longCutdownMin: 200 },
      ],
    });

    expect(clean.trainingBands[0]).toEqual({ id: 'Blue', name: 'Blue', color: '#2563EB' });
    expect(clean.trainingBands[1]).toEqual({
      id: 'Red',
      name: 'Red',
      color: '#DC2626',
      easyCutdownMin: 0,
      longCutdownMin: 8,
    });
    expect(clean.trainingBands[2]).toEqual({
      id: 'Gold',
      name: 'Gold',
      color: '#C8A951',
      easyCutdownMin: 0,
      longCutdownMin: 120,
    });
  });

  it('formats platform and workspace document titles with TempoHQ branding', () => {
    expect(PLATFORM_NAME).toBe('TempoHQ');
    expect(formatPlatformDocumentTitle()).toBe('TempoHQ — Distance Running Coaching Platform');
    expect(
      formatPlatformDocumentTitle('Cathedral Distance Hub', 'Irish Cross Country & Distance Track')
    ).toBe('Cathedral Distance Hub — Irish Cross Country & Distance Track | TempoHQ');
    expect(formatPlatformDocumentTitle('TM Distance')).toBe('TM Distance | TempoHQ');
  });

  it('sanitizes and preserves per-meet-type event defaults on TeamSettings', () => {
    const clean = sanitizeTeamSettings({
      meetEventDefaults: {
        xc: [' Varsity ', 'Varsity', 'JV'],
        indoor_track: ['60m', '60mH', '3200m'],
        outdoor_track: ['100m', '1600m', '4x400m'],
      },
    });
    expect(clean.meetEventDefaults).toEqual({
      xc: ['Varsity', 'JV'],
      indoor_track: ['60m', '60mH', '3200m'],
      outdoor_track: ['100m', '1600m', '4x400m'],
    });
  });

  it('preserves valid defaultVolumeUnit and ignores invalid values', () => {
    expect(sanitizeTeamSettings({ defaultVolumeUnit: 'mi' }).defaultVolumeUnit).toBe('mi');
    expect(sanitizeTeamSettings({ defaultVolumeUnit: 'min' }).defaultVolumeUnit).toBe('min');
    expect(
      sanitizeTeamSettings({ defaultVolumeUnit: 'km' as never }).defaultVolumeUnit
    ).toBeUndefined();
  });

  it('preserves collegiate & club teamLevel only in Team Mode and formats mode badges cleanly', () => {
    expect(
      sanitizeTeamSettings({ coachingMode: 'high_school', teamLevel: 'collegiate' }).teamLevel
    ).toBe('collegiate');
    expect(
      sanitizeTeamSettings({ coachingMode: 'high_school', teamLevel: 'club' }).teamLevel
    ).toBe('club');
    expect(
      sanitizeTeamSettings({ coachingMode: 'adult', teamLevel: 'collegiate' }).teamLevel
    ).toBeUndefined();
    expect(
      sanitizeTeamSettings({ coachingMode: 'high_school', teamLevel: 'pro' as never }).teamLevel
    ).toBeUndefined();

    expect(getTeamModeLabel('high_school', 'collegiate')).toBe('Collegiate Team');
    expect(getTeamModeLabel('high_school', 'club')).toBe('Club Team');
    expect(getTeamModeLabel('high_school', 'high_school')).toBe('Team Mode');
    expect(getTeamModeLabel('adult')).toBe('Adult 1-on-1');
  });

  it('strips cut-down overrides per discipline leader even when another discipline precedes it', () => {
    const clean = sanitizeTeamSettings({
      trainingBands: [
        {
          id: 'ShortSprints',
          name: 'Short Sprints',
          color: '#DC2626',
          discipline: 'sprints',
          easyCutdownMin: 4,
          longCutdownMin: 6,
        },
        {
          id: 'LongSprints',
          name: 'Long Sprints',
          color: '#F97316',
          discipline: 'sprints',
          autoCascade: true,
          easyCutdownMin: 5,
          longCutdownMin: 8,
        },
        {
          id: 'Blue',
          name: 'Blue',
          color: '#2563EB',
          discipline: 'distance',
          easyCutdownMin: 3,
          longCutdownMin: 5,
        },
        {
          id: 'Red',
          name: 'Red',
          color: '#DC2626',
          discipline: 'distance',
          easyCutdownMin: 3,
          longCutdownMin: 5,
        },
      ],
    });

    expect(clean.trainingBands[0]).toEqual({
      id: 'ShortSprints',
      name: 'Short Sprints',
      color: '#DC2626',
      discipline: 'sprints',
    });
    expect(clean.trainingBands[1].easyCutdownMin).toBe(5);
    expect(clean.trainingBands[2]).toEqual({
      id: 'Blue',
      name: 'Blue',
      color: '#2563EB',
      discipline: 'distance',
    });
    expect(clean.trainingBands[3].easyCutdownMin).toBe(3);
  });

  it('derives and sanitizes abbreviated teamShortName cleanly', () => {
    expect(deriveTeamShortName('Cathedral High School')).toBe('CHS');
    expect(deriveTeamShortName('Cathedral High School', 'CHS')).toBe('CHS');
    expect(deriveTeamShortName('Summit Endurance Coaching')).toBe('Summit');
    expect(deriveTeamShortName('Irish XC')).toBe('Irish XC');
    expect(
      sanitizeTeamSettings({ teamShortName: '  CHS  ' }).teamShortName
    ).toBe('CHS');
  });

  it('normalizes allowedJoinDomains, enforces requireStudentEmailDomain only when domains exist, and preserves Cathedral defaults', () => {
    const cathedral = sanitizeTeamSettings({ programId: 'cathedral' });
    expect(cathedral.allowedJoinDomains).toEqual(['gocathedral.com']);
    expect(cathedral.requireStudentEmailDomain).toBe(true);

    const custom = sanitizeTeamSettings({
      programId: 'PRG-1',
      allowedJoinDomains: [' @Carmel.K12.IN.US ', 'badtoken', 'coach@carmel.k12.in.us'],
      requireStudentEmailDomain: true,
    });
    expect(custom.allowedJoinDomains).toEqual(['carmel.k12.in.us']);
    expect(custom.requireStudentEmailDomain).toBe(true);

    const empty = sanitizeTeamSettings({
      programId: 'PRG-1',
      allowedJoinDomains: [],
      requireStudentEmailDomain: true,
    });
    expect(empty.allowedJoinDomains).toEqual([]);
    expect(empty.requireStudentEmailDomain).toBe(false);

    const adult = sanitizeTeamSettings({
      programId: 'PRG-2',
      coachingMode: 'adult',
      allowedJoinDomains: ['example.com'],
      requireStudentEmailDomain: true,
    });
    expect(adult.allowedJoinDomains).toEqual([]);
    expect(adult.requireStudentEmailDomain).toBe(false);
  });
});
