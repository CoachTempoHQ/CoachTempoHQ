import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  PauseCircle,
  PlayCircle,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import type { BillingPlanTier, CoachingMode, ProgramSubscription } from '../../types/domain';
import {
  BILLING_PLANS,
  computePlanPricing,
  formatBillingStatus,
  getPlanByTier,
  IHSAA_PROMO_CODE,
  isRosterAtLimit,
  openStripeBillingPortal,
  pauseProgramSubscription,
  resumeProgramSubscription,
  startCoachCheckout,
  type PaidBillingInterval,
} from '../../lib/billing';
import { isIosNative } from '../../lib/nativePlatform';

interface BillingSettingsPanelProps {
  programId: string;
  programName: string;
  coachingMode: CoachingMode;
  coachName: string;
  activeAthleteCount: number;
  subscription: ProgramSubscription | null;
  isBillingReadOnly: boolean;
  canManageBilling: boolean;
  onBillingUpdated?: () => Promise<void> | void;
  onNotice?: (message: string) => void;
}

function formatDateShort(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/Indiana/Indianapolis',
  });
}

export function BillingSettingsPanel({
  programId,
  programName,
  coachingMode,
  coachName,
  activeAthleteCount,
  subscription,
  isBillingReadOnly,
  canManageBilling,
  onBillingUpdated,
  onNotice,
}: BillingSettingsPanelProps) {
  const hideExternalBilling = isIosNative();
  const [selectedTier, setSelectedTier] = useState<BillingPlanTier>(
    subscription?.planTier ?? (coachingMode === 'adult' ? 'adult_starter' : 'hs_standard')
  );
  const [interval, setInterval] = useState<PaidBillingInterval>(
    subscription?.billingInterval && subscription.billingInterval !== 'comped'
      ? subscription.billingInterval
      : 'annual'
  );
  const [promoCode, setPromoCode] = useState(subscription?.promoCodeUsed ?? '');
  const [showPlanPicker, setShowPlanPicker] = useState(
    !subscription || subscription.status === 'expired'
  );
  const [confirmPause, setConfirmPause] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visiblePlans = BILLING_PLANS.filter((p) => p.mode === coachingMode);
  const currentPlanSpec = subscription ? getPlanByTier(subscription.planTier) : null;
  const statusInfo = subscription
    ? formatBillingStatus(subscription.status)
    : { label: 'Trial / Unbilled', tone: 'slate' as const };
  const atRosterCap = isRosterAtLimit(activeAthleteCount, subscription);

  const returnBaseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://coachtempohq.github.io/CoachTempoHQ/';

  const handleCheckout = async () => {
    setErrorMsg(null);
    setBusyAction('checkout');
    try {
      const res = await startCoachCheckout({
        planTier: selectedTier,
        billingInterval: interval,
        successUrl: returnBaseUrl,
        cancelUrl: returnBaseUrl,
        promoCode: promoCode.trim() || undefined,
        programId,
        programName,
        coachingMode,
        coachName,
      });
      window.location.href = res.url;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Stripe checkout.');
      setBusyAction(null);
    }
  };

  const handleOpenPortal = async () => {
    setErrorMsg(null);
    setBusyAction('portal');
    try {
      const res = await openStripeBillingPortal(programId, returnBaseUrl);
      window.location.href = res.url;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open Stripe billing portal.');
      setBusyAction(null);
    }
  };

  const handlePauseToggle = async (mode: 'pause' | 'resume') => {
    setErrorMsg(null);
    setBusyAction(mode);
    try {
      if (mode === 'pause') {
        await pauseProgramSubscription(programId);
        onNotice?.('Off-season billing paused. Workspace is now in Read-Only mode.');
      } else {
        await resumeProgramSubscription(programId);
        onNotice?.('Subscription resumed! Full coaching plan editing is unlocked.');
      }
      setConfirmPause(false);
      await onBillingUpdated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update subscription status.');
    } finally {
      setBusyAction(null);
    }
  };

  const trialEndLabel = formatDateShort(subscription?.trialEndsAt);
  const periodEndLabel = formatDateShort(subscription?.currentPeriodEnd);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CreditCard className="w-5 h-5 text-[var(--brand-accent)] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide">
                {hideExternalBilling
                  ? 'Program Plan & Roster Usage'
                  : 'Head Coach Subscription & Off-Season Pause'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {hideExternalBilling
                  ? 'Active program plan and athlete roster capacity.'
                  : 'Athletes and assistant coaches join free ($0). Only the Head Coach plan bills the program.'}
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
              statusInfo.tone === 'emerald'
                ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/30'
                : statusInfo.tone === 'amber'
                  ? 'bg-[var(--amber-soft)] text-[var(--amber)] border-[var(--amber)]/35'
                  : statusInfo.tone === 'rose'
                    ? 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {isBillingReadOnly ? <Lock className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
            {statusInfo.label}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Current Plan
            </div>
            <div className="text-sm font-extrabold mt-0.5">
              {currentPlanSpec ? currentPlanSpec.name : 'No Paid Plan Linked'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {subscription?.status === 'comped'
                ? 'Grandfathered Partner Workspace'
                : subscription?.billingInterval === 'seasonal'
                  ? hideExternalBilling
                    ? 'Seasonal (6 mo)'
                    : 'Seasonal (6 mo • 10% off)'
                  : subscription?.billingInterval === 'annual'
                    ? hideExternalBilling
                      ? 'Annual'
                      : 'Annual (20% off)'
                    : subscription
                      ? 'Monthly Billing'
                      : hideExternalBilling
                        ? 'No active plan linked'
                        : 'Select a plan below to start a 14-day trial'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
              <Users className="w-3 h-3" /> Active Roster Usage
            </div>
            <div
              className={`text-sm font-extrabold mt-0.5 ${
                atRosterCap ? 'text-[var(--rose)]' : ''
              }`}
            >
              {activeAthleteCount}{' '}
              {subscription?.athleteLimit != null
                ? `/ ${subscription.athleteLimit} active`
                : 'active (Unlimited)'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {atRosterCap
                ? hideExternalBilling
                  ? 'Roster limit reached'
                  : 'Roster limit reached — upgrade to add more athletes'
                : 'Assistant coaches & archived athletes excluded'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {hideExternalBilling ? 'Plan Cycle' : 'Billing Cycle'}
            </div>
            <div className="text-sm font-extrabold mt-0.5">
              {subscription?.status === 'comped'
                ? hideExternalBilling
                  ? 'Always Active'
                  : 'Always Active ($0)'
                : subscription?.status === 'trialing' && trialEndLabel
                  ? `Trial ends ${trialEndLabel}`
                  : periodEndLabel
                    ? `Renews ${periodEndLabel}`
                    : 'Not scheduled'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {subscription?.promoCodeUsed && !hideExternalBilling
                ? `Promo applied: ${subscription.promoCodeUsed}`
                : subscription?.cancelAtPeriodEnd
                  ? 'Cancels at period end'
                  : 'Pause anytime between XC & Track'}
            </div>
          </div>
        </div>

        {isBillingReadOnly && (
          <div className="rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-soft)] p-3.5 text-xs space-y-1.5">
            <div className="font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
              <Lock className="w-4 h-4 text-[var(--amber)] shrink-0" />
              Read-Only + No-Look-Ahead Lock Active
            </div>
            <p className="text-[var(--text-secondary)]">
              Historical race results, workout logs, and workouts through today remain readable.
              Future training plan dates are hidden and roster/workout edits are paused until
              billing is resumed.
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-[var(--rose)]/40 bg-[var(--rose-soft)] p-3 text-xs text-[var(--rose)] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {hideExternalBilling && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-secondary)]">
            Program subscriptions and billing are managed outside the iOS app.
          </div>
        )}

        {!hideExternalBilling && canManageBilling && subscription?.status !== 'comped' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {subscription?.status === 'paused' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handlePauseToggle('resume')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-extrabold disabled:opacity-60"
              >
                <PlayCircle className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                {busyAction === 'resume' ? 'Resuming...' : 'Resume Season Billing'}
              </button>
            )}

            {subscription &&
              (subscription.status === 'active' || subscription.status === 'trialing') &&
              !confirmPause && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmPause(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold disabled:opacity-60"
                >
                  <PauseCircle className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Pause Off-Season Billing
                </button>
              )}

            {confirmPause && (
              <div className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">
                  Pause Stripe billing now? Athletes &amp; staff keep past logs read-only, while
                  future plan days lock until resumed.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmPause(false)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handlePauseToggle('pause')}
                    className="px-3 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                  >
                    {busyAction === 'pause' ? 'Pausing...' : 'Confirm Off-Season Pause'}
                  </button>
                </div>
              </div>
            )}

            {subscription?.stripeCustomerId && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleOpenPortal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold disabled:opacity-60"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {busyAction === 'portal' ? 'Opening Portal...' : 'Stripe Billing Portal & Receipts'}
              </button>
            )}

            {subscription && subscription.status !== 'expired' && (
              <button
                type="button"
                onClick={() => setShowPlanPicker((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold hover:border-[var(--brand-accent)]"
              >
                {showPlanPicker ? 'Hide Plan Options' : 'Change Plan / Upgrade Tier'}
              </button>
            )}
          </div>
        )}
      </section>

      {!hideExternalBilling && canManageBilling && subscription?.status !== 'comped' && showPlanPicker && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[var(--brand-accent)]" />
                Choose Head Coach Plan
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Seasonal (10% off) &amp; Annual (20% off) include a 14-day free trial for
                reimbursement approvals.
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1">
              {(
                [
                  { id: 'annual', label: 'Annual (20% off)' },
                  { id: 'seasonal', label: 'Seasonal 6m (10% off)' },
                  { id: 'monthly', label: 'Monthly' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setInterval(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                    interval === opt.id
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visiblePlans.map((plan) => {
              const pricing = computePlanPricing(plan.tier, interval, promoCode);
              const isSelected = selectedTier === plan.tier;
              return (
                <button
                  key={plan.tier}
                  type="button"
                  onClick={() => setSelectedTier(plan.tier)}
                  className={`text-left p-4 rounded-xl border-2 transition space-y-1.5 ${
                    isSelected
                      ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold">{plan.name}</span>
                    <span className="text-xs font-bold text-[var(--text-secondary)]">
                      {plan.limitLabel}
                    </span>
                  </div>
                  <div className="text-lg font-black text-[var(--text-primary)]">
                    {pricing.formattedPrice}
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {interval === 'monthly'
                        ? '/mo'
                        : interval === 'seasonal'
                          ? ' / 6 mo'
                          : ' / yr'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {pricing.trialDays > 0
                      ? `${pricing.trialDays}-day free trial, then ${pricing.effectiveMonthlyFormatted}/mo effective`
                      : plan.tagline}
                  </p>
                </button>
              );
            })}
          </div>

          {coachingMode === 'high_school' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Tag className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder={`Promo code (e.g. ${IHSAA_PROMO_CODE})`}
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold uppercase"
                />
              </div>
              {promoCode.trim().toUpperCase() === IHSAA_PROMO_CODE && (
                <span className="text-xs font-bold text-[var(--emerald)]">
                  IHSAA-2027 discount applied!
                </span>
              )}
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCheckout()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-extrabold disabled:opacity-60"
            >
              <CreditCard className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {busyAction === 'checkout'
                ? 'Redirecting to Stripe...'
                : interval === 'monthly'
                  ? 'Continue to Stripe Checkout'
                  : 'Start 14-Day Free Trial in Stripe'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
