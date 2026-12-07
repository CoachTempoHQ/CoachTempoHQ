import { describe, expect, it } from 'vitest';
import type { Athlete } from '../types/domain';
import { sortAthletesForViewAs } from './CoachViewAsBar';

function makeAthlete(
  id: string,
  firstName: string,
  lastName: string,
  isActive = true
): Athlete {
  return {
    id,
    firstName,
    lastName,
    displayName: `${firstName} ${lastName}`,
    aliases: [],
    gradYear: 2027,
    gender: 'M',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: 55,
    isActive,
  };
}

describe('CoachViewAsBar sorting', () => {
  it('prefers active athletes sorted alphabetically by lastName then firstName', () => {
    const roster = [
      makeAthlete('1', 'Xavier', 'Akers', true),
      makeAthlete('2', 'Maya', 'Collins', true),
      makeAthlete('3', 'Alex', 'Akers', true),
      makeAthlete('4', 'Inactive', 'Aaron', false),
    ];

    expect(sortAthletesForViewAs(roster).map((a) => a.id)).toEqual(['3', '1', '2']);
  });

  it('falls back to inactive athletes if no active athletes exist', () => {
    const roster = [
      makeAthlete('2', 'Zoe', 'Zimmerman', false),
      makeAthlete('1', 'Amy', 'Adams', false),
    ];

    expect(sortAthletesForViewAs(roster).map((a) => a.id)).toEqual(['1', '2']);
  });
});
