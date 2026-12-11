import { describe, expect, it } from 'vitest';
import type { ProgramSubscription } from '../types/domain';
import {
  canViewWorkoutDate,
  computePlanPricing,
  formatBillingStatus,
  IHSAA_PROMO_CODE,
  isIhsaaPromoApplicable,
  isProgramReadOnly,
  isRosterAtLimit,
} from './billing';

function makeSub(overrides: Partial<ProgramSubscription> = {}): ProgramSubscription {
  return {
    programId: 'PRG-TEST',
    ownerUserId: 'usr-1',
    stripeCustomerId: 'cus_test',
    stripeSubscriptionId: 'sub_test',
    stripePriceId: 'price_test',
    planTier: 'hs_standard',
    billingInterval: 'annual',
    status: 'active',
    athleteLimit: 40,
    promoCodeUsed: null,
    trialEndsAt: null,
    currentPeriodEnd: null,
    pausedAt: null,
    cancelAtPeriodEnd: false,
    updatedAt: '2026-12-11T12:00:00Z',
    ...overrides,
  };
}

describe('billing pricing & rules', () => {
  it('computes standard High School & Adult pricing with 10% seasonal and 20% annual discounts', () => {
    expect(computePlanPricing('hs_standard', 'monthly').cents).toBe(2000);
    expect(computePlanPricing('hs_standard', 'seasonal').cents).toBe(10800);
    expect(computePlanPricing('hs_standard', 'annual').cents).toBe(19200);

    expect(computePlanPricing('hs_program', 'monthly').cents).toBe(3000);
    expect(computePlanPricing('hs_program', 'seasonal').cents).toBe(16200);
    expect(computePlanPricing('hs_program', 'annual').cents).toBe(28800);

    expect(computePlanPricing('adult_starter', 'monthly').cents).toBe(1500);
    expect(computePlanPricing('adult_starter', 'seasonal').cents).toBe(8100);
    expect(computePlanPricing('adult_starter', 'annual').cents).toBe(14400);

    expect(computePlanPricing('adult_pro', 'monthly').cents).toBe(2500);
    expect(computePlanPricing('adult_pro', 'seasonal').cents).toBe(13500);
    expect(computePlanPricing('adult_pro', 'annual').cents).toBe(24000);
  });

  it('applies IHSAA-2027 promo only on High School tiers with 14-day trials on seasonal & annual', () => {
    const hsStdMo = computePlanPricing('hs_standard', 'monthly', 'ihsaa-2027');
    expect(hsStdMo.discountApplied).toBe(true);
    expect(hsStdMo.cents).toBe(1500);
    expect(hsStdMo.trialDays).toBe(0);

    const hsStdSeasonal = computePlanPricing('hs_standard', 'seasonal', IHSAA_PROMO_CODE);
    expect(hsStdSeasonal.discountApplied).toBe(true);
    expect(hsStdSeasonal.cents).toBe(8100);
    expect(hsStdSeasonal.trialDays).toBe(14);

    const hsProgAnnual = computePlanPricing('hs_program', 'annual', IHSAA_PROMO_CODE);
    expect(hsProgAnnual.discountApplied).toBe(true);
    expect(hsProgAnnual.cents).toBe(24000);
    expect(hsProgAnnual.trialDays).toBe(14);

    expect(isIhsaaPromoApplicable('adult_starter', IHSAA_PROMO_CODE)).toBe(false);
    expect(computePlanPricing('adult_pro', 'monthly', IHSAA_PROMO_CODE).discountApplied).toBe(false);
  });

  it('locks future workouts while allowing past/today workouts when paused or expired', () => {
    const pausedSub = makeSub({ status: 'paused' });
    const expiredSub = makeSub({ status: 'expired' });
    const activeSub = makeSub({ status: 'active' });
    const trialSub = makeSub({ status: 'trialing' });

    expect(isProgramReadOnly(pausedSub)).toBe(true);
    expect(isProgramReadOnly(expiredSub)).toBe(true);
    expect(isProgramReadOnly(activeSub)).toBe(false);
    expect(isProgramReadOnly(trialSub)).toBe(false);
    expect(isProgramReadOnly(null)).toBe(false);

    expect(canViewWorkoutDate('2026-12-10', '2026-12-11', pausedSub)).toBe(true);
    expect(canViewWorkoutDate('2026-12-11', '2026-12-11', pausedSub)).toBe(true);
    expect(canViewWorkoutDate('2026-12-12', '2026-12-11', pausedSub)).toBe(false);
    expect(canViewWorkoutDate('2026-12-18', '2026-12-11', expiredSub)).toBe(false);
    expect(canViewWorkoutDate('2026-12-18', '2026-12-11', activeSub)).toBe(true);
  });

  it('enforces active athlete limits except on unlimited or comped plans', () => {
    const capped = makeSub({ planTier: 'hs_standard', athleteLimit: 40 });
    expect(isRosterAtLimit(39, capped)).toBe(false);
    expect(isRosterAtLimit(40, capped)).toBe(true);

    const unlimited = makeSub({ planTier: 'hs_program', athleteLimit: null });
    expect(isRosterAtLimit(200, unlimited)).toBe(false);

    const comped = makeSub({ planTier: 'hs_standard', athleteLimit: 40, status: 'comped' });
    expect(isRosterAtLimit(100, comped)).toBe(false);
  });

  it('formats status labels cleanly', () => {
    expect(formatBillingStatus('paused').label).toContain('Read-Only');
    expect(formatBillingStatus('trialing').label).toContain('14-Day');
  });
});
