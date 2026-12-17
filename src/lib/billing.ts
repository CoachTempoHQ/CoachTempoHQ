import type {
  BillingInterval,
  BillingPlanTier,
  BillingStatus,
  CoachingMode,
  ProgramSubscription,
} from '../types/domain';
import { getSupabaseClient } from './supabase';

export const IHSAA_PROMO_CODE = 'IHSAA-2027';
export const TRIAL_DAYS_SEASONAL_ANNUAL = 14;

export interface BillingPlanSpec {
  tier: BillingPlanTier;
  mode: CoachingMode;
  name: string;
  tagline: string;
  athleteLimit: number | null;
  limitLabel: string;
  monthlyCents: number;
  seasonalCents: number;
  annualCents: number;
  ihsaaMonthlyCents?: number;
  ihsaaSeasonalCents?: number;
  ihsaaAnnualCents?: number;
}

export const BILLING_PLANS: readonly BillingPlanSpec[] = [
  {
    tier: 'hs_standard',
    mode: 'high_school',
    name: 'Team Standard',
    tagline: 'HS, College & Club XC/Track programs up to 40 active athletes',
    athleteLimit: 40,
    limitLabel: 'Up to 40 active athletes',
    monthlyCents: 2000,
    seasonalCents: 10800,
    annualCents: 19200,
    ihsaaMonthlyCents: 1500,
    ihsaaSeasonalCents: 8100,
    ihsaaAnnualCents: 14400,
  },
  {
    tier: 'hs_program',
    mode: 'high_school',
    name: 'Team Program',
    tagline: 'Full multi-discipline HS, College & Club programs with unlimited athletes',
    athleteLimit: null,
    limitLabel: '41+ Unlimited athletes',
    monthlyCents: 3000,
    seasonalCents: 16200,
    annualCents: 28800,
    ihsaaMonthlyCents: 2500,
    ihsaaSeasonalCents: 13500,
    ihsaaAnnualCents: 24000,
  },
  {
    tier: 'adult_starter',
    mode: 'adult',
    name: 'Adult Starter',
    tagline: 'Private & club coaches with up to 15 active runners',
    athleteLimit: 15,
    limitLabel: 'Up to 15 active runners',
    monthlyCents: 1500,
    seasonalCents: 8100,
    annualCents: 14400,
  },
  {
    tier: 'adult_pro',
    mode: 'adult',
    name: 'Adult Pro',
    tagline: 'Growing private rosters with 16+ unlimited runners',
    athleteLimit: null,
    limitLabel: '16+ Unlimited runners',
    monthlyCents: 2500,
    seasonalCents: 13500,
    annualCents: 24000,
  },
] as const;

export type PaidBillingInterval = Exclude<BillingInterval, 'comped'>;

export interface ComputedPlanPricing {
  tier: BillingPlanTier;
  interval: PaidBillingInterval;
  baseCents: number;
  cents: number;
  formattedPrice: string;
  effectiveMonthlyFormatted: string;
  intervalLabel: string;
  savingsLabel: string | null;
  trialDays: number;
  promoValid: boolean;
  discountApplied: boolean;
}

export function getPlanByTier(tier: BillingPlanTier): BillingPlanSpec {
  return BILLING_PLANS.find((p) => p.tier === tier) ?? BILLING_PLANS[0];
}

export function getPlansForMode(mode: CoachingMode): BillingPlanSpec[] {
  return BILLING_PLANS.filter((p) => p.mode === mode);
}

function formatCents(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

export function normalizePromoCode(raw?: string | null): string {
  return (raw ?? '').trim().toUpperCase();
}

export function isIhsaaPromoApplicable(tier: BillingPlanTier, promoCode?: string | null): boolean {
  return tier.startsWith('hs_') && normalizePromoCode(promoCode) === IHSAA_PROMO_CODE;
}

export function computePlanPricing(
  tier: BillingPlanTier,
  interval: PaidBillingInterval,
  promoCode?: string | null
): ComputedPlanPricing {
  const plan = getPlanByTier(tier);
  const promoApplied = isIhsaaPromoApplicable(tier, promoCode);
  const cleanPromo = normalizePromoCode(promoCode);
  const promoValid = cleanPromo.length > 0 ? promoApplied : false;

  const baseCents =
    interval === 'monthly'
      ? plan.monthlyCents
      : interval === 'seasonal'
        ? plan.seasonalCents
        : plan.annualCents;

  const discountedCents = promoApplied
    ? interval === 'monthly'
      ? (plan.ihsaaMonthlyCents ?? baseCents)
      : interval === 'seasonal'
        ? (plan.ihsaaSeasonalCents ?? baseCents)
        : (plan.ihsaaAnnualCents ?? baseCents)
    : baseCents;

  const months = interval === 'monthly' ? 1 : interval === 'seasonal' ? 6 : 12;
  const effectiveMonthlyFormatted = formatCents(Math.round(discountedCents / months));

  const intervalLabel =
    interval === 'monthly'
      ? 'Monthly'
      : interval === 'seasonal'
        ? 'Seasonal (6 months)'
        : 'Annual (12 months)';

  const savingsLabel =
    interval === 'seasonal'
      ? '10% off + 14-day free trial'
      : interval === 'annual'
        ? '20% off + 14-day free trial'
        : null;

  return {
    tier,
    interval,
    baseCents,
    cents: discountedCents,
    formattedPrice: formatCents(discountedCents),
    effectiveMonthlyFormatted,
    intervalLabel,
    savingsLabel,
    trialDays: interval === 'monthly' ? 0 : TRIAL_DAYS_SEASONAL_ANNUAL,
    promoValid,
    discountApplied: discountedCents < baseCents,
  };
}

export function formatBillingStatus(status: BillingStatus): {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
} {
  switch (status) {
    case 'comped':
      return { label: 'Partner / Comped', tone: 'emerald' };
    case 'trialing':
      return { label: '14-Day Free Trial', tone: 'emerald' };
    case 'active':
      return { label: 'Active', tone: 'emerald' };
    case 'grace':
      return { label: 'Payment Past Due (Grace)', tone: 'amber' };
    case 'paused':
      return { label: 'Paused (Off-Season Read-Only)', tone: 'slate' };
    case 'expired':
      return { label: 'Expired (Read-Only)', tone: 'rose' };
  }
}

export function isProgramReadOnly(sub: ProgramSubscription | null | undefined): boolean {
  if (!sub) return false;
  return sub.status === 'paused' || sub.status === 'expired';
}

export function getTodayIndianapolisIso(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Indiana/Indianapolis',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function canViewWorkoutDate(
  workoutDateIso: string,
  todayIso: string,
  sub: ProgramSubscription | null | undefined
): boolean {
  if (!isProgramReadOnly(sub)) return true;
  const wDay = workoutDateIso.slice(0, 10);
  const tDay = todayIso.slice(0, 10);
  if (!wDay || !tDay) return true;
  return wDay <= tDay;
}

export function isRosterAtLimit(
  activeAthleteCount: number,
  sub: ProgramSubscription | null | undefined
): boolean {
  if (!sub || sub.status === 'comped' || sub.athleteLimit == null) return false;
  return activeAthleteCount >= sub.athleteLimit;
}

async function invokeStripeCheckout<T>(body: Record<string, unknown>): Promise<T> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Cloud sync is not configured.');
  }
  const { data, error } = await sb.functions.invoke('stripe-checkout', { body });
  if (error) {
    const errWithContext = error as { context?: Response; message?: string };
    if (errWithContext.context && typeof errWithContext.context.json === 'function') {
      try {
        const parsed = (await errWithContext.context.json()) as { error?: string };
        if (parsed?.error) throw new Error(parsed.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message && inner !== error) throw inner;
      }
    }
    throw new Error(errWithContext.message || 'Billing request failed.');
  }
  if (data && typeof data === 'object' && 'error' in data && (data as { error?: unknown }).error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

export interface BillingConfigResponse {
  configured: boolean;
  pricesConfigured: boolean;
  promoCode: string;
}

export async function fetchBillingConfig(): Promise<BillingConfigResponse> {
  return invokeStripeCheckout<BillingConfigResponse>({ action: 'get_config' });
}

export interface StartCoachCheckoutParams {
  planTier: BillingPlanTier;
  billingInterval: PaidBillingInterval;
  successUrl: string;
  cancelUrl: string;
  promoCode?: string;
  programId?: string;
  programName?: string;
  coachingMode?: CoachingMode;
  coachName?: string;
  allowedJoinDomains?: string[];
  requireStudentEmailDomain?: boolean;
}

export async function startCoachCheckout(
  params: StartCoachCheckoutParams
): Promise<{ url: string; sessionId: string }> {
  return invokeStripeCheckout<{ url: string; sessionId: string }>({
    action: 'create_coach_checkout',
    ...params,
  });
}

export async function verifyCoachCheckoutSession(sessionId: string): Promise<{
  ok: boolean;
  programId: string;
  billingStatus: BillingStatus;
}> {
  return invokeStripeCheckout<{
    ok: boolean;
    programId: string;
    billingStatus: BillingStatus;
  }>({
    action: 'verify_checkout_session',
    sessionId,
  });
}

export async function openStripeBillingPortal(
  programId: string,
  returnUrl: string
): Promise<{ url: string }> {
  return invokeStripeCheckout<{ url: string }>({
    action: 'create_portal',
    programId,
    returnUrl,
  });
}

export async function pauseProgramSubscription(
  programId: string
): Promise<{ ok: boolean; subscription: Record<string, unknown> }> {
  return invokeStripeCheckout<{ ok: boolean; subscription: Record<string, unknown> }>({
    action: 'pause_subscription',
    programId,
  });
}

export async function resumeProgramSubscription(
  programId: string
): Promise<{ ok: boolean; subscription: Record<string, unknown> }> {
  return invokeStripeCheckout<{ ok: boolean; subscription: Record<string, unknown> }>({
    action: 'resume_subscription',
    programId,
  });
}
