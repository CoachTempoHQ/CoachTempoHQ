import { ExternalLink, ShieldCheck, X } from 'lucide-react';
import { openExternalAuthUrl } from '../lib/nativePlatform';

export type LegalDocKind = 'privacy' | 'terms' | 'support';

interface LegalDocModalProps {
  doc: LegalDocKind;
  onClose: () => void;
}

const TITLES: Record<LegalDocKind, string> = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
  support: 'Help & Support',
};

const FULL_PAGE_URLS: Record<LegalDocKind, string> = {
  privacy: 'https://tempohq.run/privacy',
  terms: 'https://tempohq.run/terms',
  support: 'https://tempohq.run/support',
};

export function LegalDocModal({ doc, onClose }: LegalDocModalProps) {
  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[doc]}
        className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--brand-accent)]" />
            <h2 className="text-base font-bold text-[var(--text-primary)]">{TITLES[doc]}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 rounded-full bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-secondary)] hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-sm leading-relaxed text-[var(--text-secondary)]">
          {doc === 'privacy' && (
            <>
              <p className="text-xs text-[var(--text-muted)]">
                Effective Date: December 29, 2026 &middot; Operated by Bebop Solutions LLC
              </p>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Account &amp; Roster Information
                </h3>
                <p>
                  When you sign in with Apple, Google, or email/password via Supabase Auth, TempoHQ
                  stores your email, display name, and invited team roster fields (such as grade,
                  event group, training group, VDOT, and daily workout logs) strictly to operate
                  your coaching workspace.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Student Privacy &amp; Per-Program Isolation
                </h3>
                <p>
                  All program data is isolated in Supabase PostgreSQL using Row-Level Security
                  (RLS) scoped by <code>program_id</code>. Athletes can see only their own private
                  workout logs and injury flags&mdash;never another athlete&apos;s private records
                  or email address. TempoHQ contains zero ads and never sells or rents user or
                  student data.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Google Sign-In &amp; Zero-Ads Commitment
                </h3>
                <p>
                  TempoHQ requests only basic identity scopes (<code>openid</code>,{' '}
                  <code>email</code>, and <code>profile</code>) for Google sign-in. We never access
                  Gmail, Google Drive, Google Calendar events, or Google Contacts.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Optional Garmin Connect Watch Sync &amp; AI Transparency
                </h3>
                <p>
                  If you explicitly link Garmin Connect, TempoHQ pushes scheduled VDOT-paced
                  workouts (or opt-in rolling 4-day auto-sync) and ingests completed run summaries
                  and optional <code>.FIT</code> files into your log. Garmin data is never sold,
                  shared for ads, sent to external LLM services, or used to train AI models. You can
                  disconnect anytime in Settings.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Self-Service Account Deletion
                </h3>
                <p>
                  You can permanently delete your account, profile associations, personal tokens,
                  and messages anytime inside{' '}
                  <strong>Settings &rarr; Account &rarr; Delete Account</strong> (or by emailing{' '}
                  <a
                    href="mailto:support@tempohq.run"
                    className="font-semibold text-[var(--brand-primary)] underline dark:text-[var(--brand-accent)]"
                  >
                    support@tempohq.run
                  </a>
                  ).
                </p>
              </section>
            </>
          )}

          {doc === 'terms' && (
            <>
              <p className="text-xs text-[var(--text-muted)]">
                Effective Date: December 29, 2026 &middot; Operated by Bebop Solutions LLC
              </p>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  13+ Age Eligibility
                </h3>
                <p>
                  You must be at least <strong>13 years old</strong> to create a TempoHQ account.
                  TempoHQ is not directed to children under 13. High school athletes under 18
                  participate through coach- or parent-authorized team workspaces.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Non-Medical Coaching &amp; Training Disclaimer
                </h3>
                <p>
                  Training schedules, pace tables, VDOT calculations, and injury check-in flags are
                  coaching organization tools only&mdash;not medical, diagnostic, or healthcare
                  advice. Follow your coach&apos;s in-person guidance and consult a licensed
                  athletic trainer or physician for pain, illness, or injury.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Acceptable Use &amp; Safe Messaging
                </h3>
                <p>
                  Use only invite codes authorized for your team, provide accurate roster info, and
                  never impersonate another athlete or coach. Team messaging enforces
                  coach-moderated, parent-visible channels; abusive messages can be reported or
                  blocked directly in-app.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">Governing Law</h3>
                <p>
                  TempoHQ is operated by Bebop Solutions LLC. These Terms are governed by the laws
                  of the State of Indiana, USA. Questions? Contact{' '}
                  <a
                    href="mailto:support@tempohq.run"
                    className="font-semibold text-[var(--brand-primary)] underline dark:text-[var(--brand-accent)]"
                  >
                    support@tempohq.run
                  </a>
                  .
                </p>
              </section>
            </>
          )}

          {doc === 'support' && (
            <>
              <p className="text-xs text-[var(--text-muted)]">
                Bebop Solutions LLC &middot; Distance Running Coaching Platform
              </p>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">Contact Support</h3>
                <p>
                  Need help with your team workspace, invite code, calendar feed, or mobile app?
                  Email{' '}
                  <a
                    href="mailto:support@tempohq.run"
                    className="font-semibold text-[var(--brand-primary)] underline dark:text-[var(--brand-accent)]"
                  >
                    support@tempohq.run
                  </a>{' '}
                  and we will respond promptly.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Joining a Team &amp; Offline Caching
                </h3>
                <p>
                  Ask your coach for your team invite link or code (or sign in with your verified
                  school email to request to join). Recent schedules, VDOT paces, and workout logs
                  stay cached offline at meets and sync automatically when back online.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Calendar Feeds &amp; Garmin Connect Sync
                </h3>
                <p>
                  Tap <em>Subscribe</em> on Schedule or Meets to add live Apple/Google Calendar
                  feeds. Optionally link Garmin Connect in Settings to enable structured VDOT-paced
                  workout push and rolling 4-day auto-sync.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Self-Service Account Deletion
                </h3>
                <p>
                  <strong>In-App &amp; Web:</strong> Sign in on the TempoHQ app or at{' '}
                  <span className="font-mono text-xs">https://app.tempohq.run</span>, open{' '}
                  <strong>Settings &rarr; Account &rarr; Delete Account</strong>, type{' '}
                  <strong>DELETE</strong>, and confirm. Any active web subscription owned by your
                  account is canceled automatically.
                </p>
                <p>
                  <strong>Without Signing In:</strong> Email{' '}
                  <a
                    href="mailto:support@tempohq.run"
                    className="font-semibold text-[var(--brand-primary)] underline dark:text-[var(--brand-accent)]"
                  >
                    support@tempohq.run
                  </a>{' '}
                  from your registered address with subject &ldquo;Account Deletion Request&rdquo;
                  for permanent deletion within 7 business days.
                </p>
              </section>
            </>
          )}

          <p className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
            &copy; 2026 Bebop Solutions LLC. All rights reserved.
          </p>
        </div>

        <div className="px-5 py-3 border-t border-[var(--border-subtle)] shrink-0 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openExternalAuthUrl(FULL_PAGE_URLS[doc])}
            className="flex-1 h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            View Full Page on tempohq.run
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 h-10 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-bold hover:opacity-95"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
