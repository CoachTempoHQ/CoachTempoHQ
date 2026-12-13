import { describe, expect, it } from 'vitest';
import { canParentRsvpForEvent } from './parentAccess';

describe('canParentRsvpForEvent', () => {
  it('returns false when event is null or undefined', () => {
    expect(canParentRsvpForEvent(null)).toBe(false);
    expect(canParentRsvpForEvent(undefined)).toBe(false);
  });

  it('allows parent RSVP only when includeParents is true and rsvpEnabled is not false', () => {
    expect(canParentRsvpForEvent({ includeParents: true, rsvpEnabled: true })).toBe(true);
    expect(canParentRsvpForEvent({ includeParents: true, rsvpEnabled: undefined })).toBe(true);
  });

  it('blocks parent RSVP when includeParents is false or rsvpEnabled is false', () => {
    expect(canParentRsvpForEvent({ includeParents: false, rsvpEnabled: true })).toBe(false);
    expect(canParentRsvpForEvent({ includeParents: true, rsvpEnabled: false })).toBe(false);
    expect(canParentRsvpForEvent({ includeParents: false, rsvpEnabled: false })).toBe(false);
  });
});
