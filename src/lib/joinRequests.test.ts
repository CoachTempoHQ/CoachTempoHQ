import { describe, expect, it } from 'vitest';
import {
  getGradYearOptions,
  guessNameFromEmailOrDisplay,
  isCathedralEmail,
  pickDefaultBandForJoinRequest,
  validateJoinRequestInput,
} from './joinRequests';
import type { TrainingBand } from '../types/domain';

describe('joinRequests helpers', () => {
  it('recognizes @gocathedral.com emails case-insensitively and rejects external domains', () => {
    expect(isCathedralEmail('Athlete27@GoCathedral.com ')).toBe(true);
    expect(isCathedralEmail('runner@gmail.com')).toBe(false);
    expect(isCathedralEmail('')).toBe(false);
    expect(isCathedralEmail(null)).toBe(false);
  });

  it('guesses names cleanly from display name or dotted school email', () => {
    expect(guessNameFromEmailOrDisplay('Maya Lin', 'mlin@gocathedral.com')).toEqual({
      firstName: 'Maya',
      lastName: 'Lin',
    });
    expect(guessNameFromEmailOrDisplay('john.smith28', 'john.smith28@gocathedral.com')).toEqual({
      firstName: 'John',
      lastName: 'Smith',
    });
    expect(guessNameFromEmailOrDisplay('asmith', 'asmith@gocathedral.com')).toEqual({
      firstName: '',
      lastName: '',
    });
  });

  it('returns 6 rolling graduation years aligned to the school calendar', () => {
    expect(getGradYearOptions(new Date('2026-12-10T12:00:00Z'))).toEqual([
      2027, 2028, 2029, 2030, 2031, 2032,
    ]);
    expect(getGradYearOptions(new Date('2027-03-10T12:00:00Z'))).toEqual([
      2027, 2028, 2029, 2030, 2031, 2032,
    ]);
  });

  it('picks sensible default training bands by requested discipline', () => {
    const bands: TrainingBand[] = [
      { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance' },
      { id: 'Orange', name: 'Orange', color: '#F97316', discipline: 'distance' },
      { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints' },
      { id: 'Hurdles', name: 'Hurdles', color: '#7C3AED', discipline: 'hurdles' },
    ];
    expect(pickDefaultBandForJoinRequest(['distance'], bands)).toBe('Orange');
    expect(pickDefaultBandForJoinRequest(['sprints'], bands)).toBe('ShortSprints');
    expect(pickDefaultBandForJoinRequest(['hurdles'], bands)).toBe('Hurdles');
  });

  it('validates required join request demographics', () => {
    expect(
      validateJoinRequestInput({
        firstName: '',
        lastName: 'Doe',
        gradYear: 2029,
        gender: 'F',
        disciplines: ['distance'],
      }).valid
    ).toBe(false);

    expect(
      validateJoinRequestInput({
        firstName: 'Claire',
        lastName: 'Doe',
        gradYear: 2029,
        gender: 'F',
        disciplines: ['distance'],
      }).valid
    ).toBe(true);
  });
});
