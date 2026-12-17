import { describe, expect, it } from 'vitest';
import { DEFAULT_TEAM_SETTINGS } from './teamSettings';
import {
  computeDirtySettingsSections,
  mapSubtabToDesktopSection,
  resolveVisibleDesktopSection,
} from './settingsNav';

describe('settingsNav helpers', () => {
  it('maps legacy subtabs to desktop sidebar sections for coaches and athletes', () => {
    expect(mapSubtabToDesktopSection('branding', true)).toBe('identity');
    expect(mapSubtabToDesktopSection('training', true)).toBe('bands');
    expect(mapSubtabToDesktopSection('billing', true)).toBe('billing');
    expect(mapSubtabToDesktopSection('account', true)).toBe('account');
    expect(mapSubtabToDesktopSection('admin', true)).toBe('admin');

    expect(mapSubtabToDesktopSection('branding', false)).toBe('account');
    expect(mapSubtabToDesktopSection('training', false)).toBe('account');
    expect(mapSubtabToDesktopSection('billing', false)).toBe('account');
  });

  it('resolves visible desktop section with role and mode fallbacks', () => {
    expect(
      resolveVisibleDesktopSection('bands', {
        canEditTeamSettings: false,
        isAdmin: false,
        coachingMode: 'high_school',
        hasSeasonManager: true,
      })
    ).toBe('account');

    expect(
      resolveVisibleDesktopSection('admin', {
        canEditTeamSettings: true,
        isAdmin: false,
        coachingMode: 'high_school',
        hasSeasonManager: true,
      })
    ).toBe('identity');

    expect(
      resolveVisibleDesktopSection('seasons', {
        canEditTeamSettings: true,
        isAdmin: false,
        coachingMode: 'high_school',
        hasSeasonManager: false,
      })
    ).toBe('identity');

    expect(
      resolveVisibleDesktopSection('disciplines', {
        canEditTeamSettings: true,
        isAdmin: true,
        coachingMode: 'adult',
        hasSeasonManager: true,
      })
    ).toBe('bands');

    expect(
      resolveVisibleDesktopSection('routines', {
        canEditTeamSettings: true,
        isAdmin: true,
        coachingMode: 'adult',
        hasSeasonManager: true,
      })
    ).toBe('bands');

    expect(
      resolveVisibleDesktopSection('routines', {
        canEditTeamSettings: true,
        isAdmin: false,
        coachingMode: 'high_school',
        hasSeasonManager: true,
      })
    ).toBe('routines');
  });

  it('tracks dirty state independently per settings section', () => {
    const clean = computeDirtySettingsSections(DEFAULT_TEAM_SETTINGS, DEFAULT_TEAM_SETTINGS, {});
    expect(Object.values(clean).every((v) => v === false)).toBe(true);

    const dirtyIdentity = computeDirtySettingsSections(
      { ...DEFAULT_TEAM_SETTINGS, teamName: 'Irish Track Club' },
      DEFAULT_TEAM_SETTINGS,
      {}
    );
    expect(dirtyIdentity.identity).toBe(true);
    expect(dirtyIdentity.logistics).toBe(false);
    expect(dirtyIdentity.bands).toBe(false);

    const dirtyLogistics = computeDirtySettingsSections(
      { ...DEFAULT_TEAM_SETTINGS, weatherLabel: 'Carmel, IN' },
      DEFAULT_TEAM_SETTINGS,
      {}
    );
    expect(dirtyLogistics.logistics).toBe(true);
    expect(dirtyLogistics.identity).toBe(false);

    const dirtyReassign = computeDirtySettingsSections(
      DEFAULT_TEAM_SETTINGS,
      DEFAULT_TEAM_SETTINGS,
      { Orange: 'Green' }
    );
    expect(dirtyReassign.bands).toBe(true);

    const dirtyIntegrations = computeDirtySettingsSections(
      { ...DEFAULT_TEAM_SETTINGS, showFoundryLink: false },
      DEFAULT_TEAM_SETTINGS,
      {}
    );
    expect(dirtyIntegrations.integrations).toBe(true);
    expect(dirtyIntegrations.bands).toBe(false);

    const dirtyDomainPolicy = computeDirtySettingsSections(
      { ...DEFAULT_TEAM_SETTINGS, requireStudentEmailDomain: false },
      DEFAULT_TEAM_SETTINGS,
      {}
    );
    expect(dirtyDomainPolicy.identity).toBe(true);

    const dirtyDomainList = computeDirtySettingsSections(
      { ...DEFAULT_TEAM_SETTINGS, allowedJoinDomains: ['gocathedral.com', 'irish.edu'] },
      DEFAULT_TEAM_SETTINGS,
      {}
    );
    expect(dirtyDomainList.identity).toBe(true);
  });
});
