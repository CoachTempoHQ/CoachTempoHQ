import { useState } from 'react';
import { Award, KeyRound, Lock, LogIn, ShieldCheck, UserCheck, Users } from 'lucide-react';
import type { Athlete, UserProfile } from '../types/domain';
import { getSupabaseClient } from '../lib/supabase';
import { isSupabaseConfigured } from '../lib/supabaseConfig';
import { getGroupPillClasses } from '../lib/groupColors';

interface AuthViewProps {
  mode: 'sign_in' | 'claim_profile' | 'demo_only';
  athletes: Athlete[];
  userProfile: UserProfile | null;
  onClaimSuccess: () => Promise<void>;
  onSelectDemoMode: (role: 'athlete' | 'coach', athleteId: string) => void;
  onSignOut?: () => Promise<void>;
}

export function AuthView({
  mode,
  athletes,
  userProfile,
  onClaimSuccess,
  onSelectDemoMode,
  onSignOut,
}: AuthViewProps) {
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [selectedAthleteId, setSelectedAthleteId] = useState(athletes[0]?.id ?? '');
  const [athleteSearch, setAthleteSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    setBusy(true);
    setErrorMsg(null);
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin + window.location.pathname : undefined,
        queryParams: {
          hd: 'gocathedral.com',
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      setErrorMsg(error.message);
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabaseClient();
    if (!sb) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (isSignUp) {
        const { error } = await sb.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        setStatusMsg('Account created! Check your email to confirm, or sign in if confirmation is disabled.');
      } else {
        const { error } = await sb.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabaseClient();
    if (!sb) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { error } = await sb.rpc('claim_athlete_profile', {
        p_invite_code: inviteCode.trim(),
        p_athlete_id: selectedAthleteId || null,
      });
      if (error) throw error;
      await onClaimSuccess();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to link roster profile');
    } finally {
      setBusy(false);
    }
  };

  const filteredAthletes = athletes.filter((a) =>
    a.displayName.toLowerCase().includes(athleteSearch.toLowerCase().trim())
  );

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xl overflow-hidden">
        <div className="bg-[#0B1D3A] text-white px-6 py-6 border-b-4 border-[#C8A951]">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-[#C8A951]/20 border border-[#C8A951] flex items-center justify-center">
              <Award className="w-6 h-6 text-[#C8A951]" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Cathedral Distance Hub</h1>
              <p className="text-xs text-slate-300">Irish Cross Country &amp; Distance Track</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {mode === 'demo_only' || !isSupabaseConfigured ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--gold-soft)] border border-[#C8A951]/40 p-3.5 text-sm">
                <p className="font-semibold text-[var(--text-primary)]">
                  Local Demo Preview Mode
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Supabase environment keys are not configured yet in <code>.env.local</code>.
                  Explore the app with 100% fictional athletes and sample workouts—no student PII loaded.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Preview As Demo Athlete
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {athletes.slice(0, 3).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectDemoMode('athlete', a.id)}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] text-left transition"
                    >
                      <span className="flex items-center gap-2 font-medium text-sm">
                        <UserCheck className="w-4 h-4 text-[#0B1D3A] dark:text-[#C8A951]" />
                        {a.displayName}
                      </span>
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full border ${getGroupPillClasses(
                          a.trainingGroup
                        )}`}
                      >
                        {a.trainingGroup} Group
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectDemoMode('coach', athletes[0]?.id ?? 'ATH-DEMO-01')}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0B1D3A] text-white font-semibold text-sm hover:opacity-95 transition"
              >
                <ShieldCheck className="w-4 h-4 text-[#C8A951]" />
                Enter Coach Command (Demo)
              </button>
            </div>
          ) : mode === 'claim_profile' ? (
            <form onSubmit={handleClaimProfile} className="space-y-4">
              <div className="rounded-xl bg-[var(--blue-soft)] p-3.5 text-sm">
                <p className="font-semibold flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[var(--blue)]" />
                  Finish Linking Your Cathedral Profile
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Signed in as <strong>{userProfile?.email}</strong>. Enter your team invite code
                  and pick your name from the roster so we load your paces and log sheet.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Team Invite Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 absolute left-3 top-3 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="e.g. IRISH-XC-2027"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm focus:outline-none focus:ring-2 focus:ring-[#C8A951]"
                  />
                </div>
              </div>

              {athletes.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Select Your Roster Name
                  </label>
                  <input
                    type="text"
                    value={athleteSearch}
                    onChange={(e) => setAthleteSearch(e.target.value)}
                    placeholder="Search first or last name..."
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                  <select
                    value={selectedAthleteId}
                    onChange={(e) => setSelectedAthleteId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  >
                    <option value="">-- Choose Athlete (leave blank for Coach code) --</option>
                    {filteredAthletes.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} ({a.trainingGroup}
                        {a.gradYear ? ` • '${String(a.gradYear).slice(-2)}` : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {errorMsg && (
                <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2.5 rounded-lg">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0B1D3A] text-white font-semibold text-sm disabled:opacity-60"
              >
                {busy ? 'Linking...' : 'Link Roster Profile'}
              </button>

              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full py-2 text-xs text-[var(--text-muted)] hover:underline"
                >
                  Sign out and switch Google account
                </button>
              )}
            </form>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleLogin}
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl bg-[#0B1D3A] text-white font-semibold text-sm hover:opacity-95 disabled:opacity-60 transition shadow-sm"
              >
                <LogIn className="w-4 h-4 text-[#C8A951]" />
                Continue with Cathedral Google (@gocathedral.com)
              </button>

              <div className="relative flex py-1 items-center">
                <div className="flex-grow border-t border-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => setShowEmailForm((v) => !v)}
                  className="flex-shrink mx-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showEmailForm ? 'Hide email sign-in' : 'Coaches / non-Cathedral email sign-in'}
                </button>
                <div className="flex-grow border-t border-[var(--border-subtle)]" />
              </div>

              {showEmailForm && (
                <form onSubmit={handleEmailSubmit} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="coach@example.com"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 px-4 rounded-xl border border-[#0B1D3A] text-[var(--text-primary)] font-semibold text-sm hover:bg-[var(--bg-surface)]"
                  >
                    {busy ? 'Please wait...' : isSignUp ? 'Create Email Account' : 'Sign In with Email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSignUp((v) => !v)}
                    className="w-full text-xs text-[var(--text-muted)] hover:underline"
                  >
                    {isSignUp ? 'Already have an account? Sign in' : 'Need an account? Sign up'}
                  </button>
                </form>
              )}

              {errorMsg && (
                <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2.5 rounded-lg">
                  {errorMsg}
                </p>
              )}
              {statusMsg && (
                <p className="text-xs text-[var(--emerald)] bg-[var(--emerald-soft)] p-2.5 rounded-lg">
                  {statusMsg}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
