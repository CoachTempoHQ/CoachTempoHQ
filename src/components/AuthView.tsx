import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  DisciplineId,
  DomainJoinEligibility,
  InviteSignInHint,
  RosterJoinRequest,
  TeamSettings,
  UserProfile,
} from '../types/domain';
import {
  computePlanPricing,
  getPlansForMode,
  IHSAA_PROMO_CODE,
  startCoachCheckout,
  type PaidBillingInterval,
} from '../lib/billing';
import { ALL_DISCIPLINES } from '../lib/disciplines';
import { buildInviteUrl } from '../lib/invites';
import {
  doesEmailMatchDomains,
  formatDomainListDisplay,
  getGradYearOptions,
  guessNameFromEmailOrDisplay,
  isCathedralEmail,
  parseAllowedDomainsInput,
  validateJoinRequestInput,
} from '../lib/joinRequests';
import { PLATFORM_NAME, PLATFORM_TAGLINE } from '../lib/platform';
import {
  getGoogleOAuthRedirectUrl,
  getOAuthRedirectUrl,
  isIosNative,
  isNativePlatform,
  openExternalAuthUrl,
} from '../lib/nativePlatform';
import { getSupabaseClient } from '../lib/supabase';
import { isSupabaseConfigured } from '../lib/supabaseConfig';
import {
  checkDomainJoinEligibilityInCloud,
  fetchInviteSignInHintInCloud,
  submitRosterJoinRequestInCloud,
} from '../lib/sync';
import { getBandDisplayName, getBandPillProps } from '../lib/groupColors';
import { DEFAULT_TEAM_SETTINGS } from '../lib/teamSettings';
import { LegalDocModal, type LegalDocKind } from './LegalDocModal';
import { TeamLogo } from './TeamLogo';

interface InvitePreview {
  valid: boolean;
  targetRole: 'athlete' | 'parent' | 'coach' | 'program_owner';
  programId: string | null;
  teamName: string | null;
  teamSubtitle: string | null;
  coachingMode: CoachingMode;
  rosterPrivate?: boolean;
  autoLinkAthleteId?: string | null;
  requireStudentEmailDomain?: boolean;
  allowedJoinDomains?: string[];
  domainMismatch?: boolean;
  userEmail?: string;
  athletes: Array<{
    id: string;
    displayName: string;
    trainingGroup: string;
    gradYear?: number | null;
  }>;
}

interface AuthViewProps {
  mode: 'sign_in' | 'claim_profile' | 'demo_only';
  athletes: Athlete[];
  userProfile: UserProfile | null;
  teamSettings?: TeamSettings;
  demoProgramId?: string;
  demoWorkspaces?: Array<{ programId: string; label: string; badge: string }>;
  initialInviteCode?: string | null;
  initialStartCoach?: boolean;
  onClearInviteCode?: () => void;
  onSwitchDemoProgram?: (programId: string) => void;
  onEnterLiveDemo?: (
    programId: 'cathedral' | 'demo-adult-coach',
    role?: 'coach' | 'athlete'
  ) => void;
  onClaimSuccess: () => Promise<void>;
  onSelectDemoMode: (role: 'athlete' | 'coach', athleteId: string, programId?: string) => void;
  onSignOut?: () => Promise<void>;
  onDeleteAccount?: () => Promise<void>;
}

function isMissingPreviewRpc(err: unknown): boolean {
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : '';
  return (
    msg.includes('preview_invite_code') ||
    msg.includes('PGRST202') ||
    msg.includes('Could not find the function')
  );
}

function extractAuthError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; details?: unknown; hint?: unknown };
    const msg = typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : '';
    const details =
      typeof obj.details === 'string' && obj.details.trim() ? obj.details.trim() : '';
    if (msg && details && !msg.includes(details)) return `${msg} (${details})`;
    if (msg) return msg;
  }
  return fallback;
}

export function AuthView({
  mode,
  athletes,
  userProfile,
  teamSettings = DEFAULT_TEAM_SETTINGS,
  demoProgramId = 'cathedral',
  demoWorkspaces,
  initialInviteCode = null,
  initialStartCoach = false,
  onClearInviteCode,
  onSwitchDemoProgram,
  onEnterLiveDemo,
  onClaimSuccess,
  onSelectDemoMode,
  onSignOut,
  onDeleteAccount,
}: AuthViewProps) {
  const hideExternalBilling = isIosNative();
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [confirmAgeAndTerms, setConfirmAgeAndTerms] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(() => initialInviteCode ?? '');
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);
  const [previewLegacyMode, setPreviewLegacyMode] = useState(false);
  const [selectedAthleteId, setSelectedAthleteId] = useState(athletes[0]?.id ?? '');
  const [athleteSearch, setAthleteSearch] = useState('');
  const [programName, setProgramName] = useState('');
  const [newCoachingMode, setNewCoachingMode] = useState<CoachingMode>('high_school');
  const [coachName, setCoachName] = useState(userProfile?.displayName ?? '');
  const [studentDomainInput, setStudentDomainInput] = useState('');
  const parsedStudentDomains = useMemo(
    () => parseAllowedDomainsInput(studentDomainInput),
    [studentDomainInput]
  );
  const [inviteSignInHint, setInviteSignInHint] = useState<InviteSignInHint | null>(null);
  const [parentName, setParentName] = useState(userProfile?.displayName ?? '');
  const [showCoachCheckout, setShowCoachCheckout] = useState(initialStartCoach);
  const [billingMode, setBillingMode] = useState<CoachingMode>('high_school');
  const [billingTier, setBillingTier] = useState<'hs_standard' | 'hs_program' | 'adult_starter' | 'adult_pro'>('hs_standard');
  const [billingInterval, setBillingInterval] = useState<PaidBillingInterval>('annual');
  const [billingPromo, setBillingPromo] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const autoVerifiedCodeRef = useRef<string | null>(null);

  // Domain auto-eligibility ("Request to Join" for @gocathedral.com unrostered athletes)
  const gradYearOptions = useMemo(() => getGradYearOptions(), []);
  const guessedNames = useMemo(
    () => guessNameFromEmailOrDisplay(userProfile?.displayName, userProfile?.email),
    [userProfile?.displayName, userProfile?.email]
  );
  const [domainEligibility, setDomainEligibility] = useState<
    (DomainJoinEligibility & { rpcMissing?: boolean }) | null
  >(null);
  const [domainCheckError, setDomainCheckError] = useState<string | null>(null);
  const [joinRequestTeamContext, setJoinRequestTeamContext] = useState<{
    teamName: string;
    inviteCode?: string | null;
    enabledDisciplines?: DisciplineId[];
  } | null>(null);
  const [joinRequestState, setJoinRequestState] = useState<RosterJoinRequest | null>(null);
  const [showJoinForm, setShowJoinForm] = useState(false);
  const [reqFirstName, setReqFirstName] = useState(() => guessedNames.firstName);
  const [reqLastName, setReqLastName] = useState(() => guessedNames.lastName);
  const [reqGradYear, setReqGradYear] = useState<number>(() => gradYearOptions[1] ?? gradYearOptions[0] ?? 2028);
  const [reqGender, setReqGender] = useState<'F' | 'M' | 'X'>('F');
  const [reqDisciplines, setReqDisciplines] = useState<DisciplineId[]>(['distance']);
  const [reqNotes, setReqNotes] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqStatusMsg, setReqStatusMsg] = useState<string | null>(null);
  const prefilledNamesRef = useRef(Boolean(guessedNames.firstName || guessedNames.lastName));

  useEffect(() => {
    if (joinRequestState || prefilledNamesRef.current) return;
    if (!guessedNames.firstName && !guessedNames.lastName) return;
    prefilledNamesRef.current = true;
    setReqFirstName((curr) => curr || guessedNames.firstName);
    setReqLastName((curr) => curr || guessedNames.lastName);
  }, [joinRequestState, guessedNames.firstName, guessedNames.lastName]);

  useEffect(() => {
    if (mode !== 'sign_in' || !initialInviteCode || !isSupabaseConfigured) {
      setInviteSignInHint(null);
      return;
    }
    let cancelled = false;
    void fetchInviteSignInHintInCloud(initialInviteCode).then((hint) => {
      if (!cancelled) setInviteSignInHint(hint);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, initialInviteCode]);

  useEffect(() => {
    if (mode !== 'claim_profile' || !isSupabaseConfigured) return;
    let cancelled = false;
    setDomainCheckError(null);
    void checkDomainJoinEligibilityInCloud()
      .then((res) => {
        if (cancelled) return;
        setDomainEligibility(res);
        if (res.existingRequest) {
          setJoinRequestState(res.existingRequest);
          setReqFirstName(res.existingRequest.firstName);
          setReqLastName(res.existingRequest.lastName);
          if (res.existingRequest.gradYear) setReqGradYear(res.existingRequest.gradYear);
          setReqGender(res.existingRequest.gender);
          if (res.existingRequest.disciplines.length > 0) {
            setReqDisciplines(res.existingRequest.disciplines);
          }
          setReqNotes(res.existingRequest.notes ?? '');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setDomainCheckError(
          extractAuthError(err, 'Unable to check Request to Join eligibility right now.')
        );
      });
    return () => {
      cancelled = true;
    };
  }, [mode, userProfile?.email]);

  const handleSubmitJoinRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqError(null);
    setReqStatusMsg(null);
    const check = validateJoinRequestInput({
      firstName: reqFirstName,
      lastName: reqLastName,
      gradYear: reqGradYear,
      gender: reqGender,
      disciplines: reqDisciplines,
    });
    if (!check.valid) {
      setReqError(check.error ?? 'Please complete all required fields.');
      return;
    }

    setReqBusy(true);
    try {
      const saved = await submitRosterJoinRequestInCloud({
        firstName: reqFirstName,
        lastName: reqLastName,
        gradYear: reqGradYear,
        gender: reqGender,
        disciplines: reqDisciplines,
        notes: reqNotes,
        inviteCode: joinRequestTeamContext?.inviteCode || inviteCode.trim() || null,
      });
      setJoinRequestState(saved);
      setShowJoinForm(false);
      setReqStatusMsg('Request sent to coaches!');
    } catch (err) {
      setReqError(extractAuthError(err, 'Unable to submit Request to Join'));
    } finally {
      setReqBusy(false);
    }
  };

  const handleCheckApprovalStatus = async () => {
    setCheckingApproval(true);
    setReqError(null);
    setReqStatusMsg(null);
    try {
      await onClaimSuccess();
      const res = await checkDomainJoinEligibilityInCloud();
      setDomainEligibility(res);
      if (res.existingRequest) {
        setJoinRequestState(res.existingRequest);
        if (res.existingRequest.status === 'pending') {
          setReqStatusMsg('Still awaiting coach approval — check back in a moment.');
        }
      }
    } catch (err) {
      setReqError(extractAuthError(err, 'Unable to check approval status right now.'));
    } finally {
      setCheckingApproval(false);
    }
  };

  const handleGoogleLogin = async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    setBusy(true);
    setErrorMsg(null);
    const native = isNativePlatform();
    const { data, error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: getGoogleOAuthRedirectUrl(native),
        skipBrowserRedirect: native,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      setErrorMsg(error.message);
      setBusy(false);
      return;
    }
    if (native && data?.url) {
      await openExternalAuthUrl(data.url);
      setBusy(false);
    }
  };

  const handleAppleLogin = async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    setBusy(true);
    setErrorMsg(null);
    const native = isNativePlatform();
    const { data, error } = await sb.auth.signInWithOAuth({
      provider: 'apple',
      options: {
        redirectTo: getOAuthRedirectUrl(native),
        skipBrowserRedirect: native,
      },
    });
    if (error) {
      setErrorMsg(error.message);
      setBusy(false);
      return;
    }
    if (native && data?.url) {
      await openExternalAuthUrl(data.url);
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabaseClient();
    if (!sb) return;
    if (
      inviteSignInHint?.valid &&
      inviteSignInHint.requireStudentEmailDomain &&
      inviteSignInHint.allowedJoinDomains &&
      inviteSignInHint.allowedJoinDomains.length > 0 &&
      !doesEmailMatchDomains(email, inviteSignInHint.allowedJoinDomains)
    ) {
      setErrorMsg(
        `${inviteSignInHint.teamName || 'This program'} requires students to sign in with an ${formatDomainListDisplay(inviteSignInHint.allowedJoinDomains)} email address (or ask your coach for a personal invite link).`
      );
      return;
    }
    if (isSignUp && !confirmAgeAndTerms) {
      setErrorMsg(
        'Please confirm that you are at least 13 years old and agree to the Terms of Service and Privacy Policy.'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (isSignUp) {
        const emailRedirectTo = initialInviteCode
          ? buildInviteUrl(initialInviteCode)
          : typeof window !== 'undefined'
            ? window.location.origin + window.location.pathname
            : undefined;
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: emailRedirectTo ? { emailRedirectTo } : undefined,
        });
        if (error) throw error;
        setStatusMsg(
          data.session
            ? 'Account created! Signing you in...'
            : 'Account created! Check your email to confirm, or sign in if confirmation is disabled.'
        );
      } else {
        const { error } = await sb.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      }
    } catch (err) {
      setErrorMsg(extractAuthError(err, 'Sign-in failed'));
    } finally {
      setBusy(false);
    }
  };

  const verifyInviteCode = useCallback(async (rawCode: string) => {
    const sb = getSupabaseClient();
    const cleaned = rawCode.trim();
    if (!sb || !cleaned) return;
    setBusy(true);
    setErrorMsg(null);
    setPreviewLegacyMode(false);
    try {
      const { data, error } = await sb.rpc('preview_invite_code', {
        p_invite_code: cleaned,
      });
      if (error) {
        if (isMissingPreviewRpc(error)) {
          setPreviewLegacyMode(true);
          return;
        }
        throw error;
      }
      const preview = data as InvitePreview;
      setInvitePreview(preview);
      if (preview.athletes?.length > 0) {
        setSelectedAthleteId(preview.athletes[0].id);
      } else {
        setSelectedAthleteId('');
      }
    } catch (err) {
      setErrorMsg(extractAuthError(err, 'Unable to verify invite code'));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== 'claim_profile' || !initialInviteCode) return;
    if (autoVerifiedCodeRef.current === initialInviteCode) return;
    autoVerifiedCodeRef.current = initialInviteCode;
    setInviteCode(initialInviteCode);
    void verifyInviteCode(initialInviteCode);
  }, [mode, initialInviteCode, verifyInviteCode]);

  const handleCheckInviteCode = async (e: React.FormEvent) => {
    e.preventDefault();
    await verifyInviteCode(inviteCode);
  };

  const handleClaimProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabaseClient();
    if (!sb) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (invitePreview?.targetRole === 'program_owner') {
        if (
          newCoachingMode === 'high_school' &&
          studentDomainInput.trim() &&
          parsedStudentDomains.invalidTokens.length > 0
        ) {
          setErrorMsg(
            `Please enter a full student email domain like gocathedral.com (check: ${parsedStudentDomains.invalidTokens.join(', ')}), or leave blank.`
          );
          setBusy(false);
          return;
        }
        const { error } = await sb.rpc('claim_athlete_profile', {
          p_invite_code: inviteCode.trim(),
          p_athlete_id: null,
          p_program_name: programName.trim() || 'My Distance Coaching',
          p_coaching_mode: newCoachingMode,
          p_coach_name: coachName.trim() || userProfile?.displayName || 'Coach',
        });
        if (error) throw error;
        if (newCoachingMode !== 'adult' && parsedStudentDomains.domains.length > 0) {
          const { error: domErr } = await sb.rpc('set_program_student_email_domain', {
            p_allowed_join_domains: parsedStudentDomains.domains,
            p_require_student_email_domain: true,
          });
          if (domErr) throw domErr;
        }
      } else if (invitePreview?.targetRole === 'parent') {
        const { error } = await sb.rpc('claim_athlete_profile', {
          p_invite_code: inviteCode.trim(),
          p_athlete_id: invitePreview.autoLinkAthleteId || null,
          p_coach_name: parentName.trim() || userProfile?.displayName || null,
        });
        if (error) throw error;
      } else {
        const targetAthleteId = invitePreview?.autoLinkAthleteId || effectiveSelectedAthleteId;
        const { error } = await sb.rpc('claim_athlete_profile', {
          p_invite_code: inviteCode.trim(),
          p_athlete_id: targetAthleteId || null,
        });
        if (error) throw error;
      }
      await onClaimSuccess();
    } catch (err) {
      setErrorMsg(extractAuthError(err, 'Unable to link account'));
    } finally {
      setBusy(false);
    }
  };

  const previewAthletes = invitePreview ? invitePreview.athletes : athletes;
  const filteredAthletes = previewAthletes.filter((a) =>
    a.displayName.toLowerCase().includes(athleteSearch.toLowerCase().trim())
  );
  const effectiveSelectedAthleteId = filteredAthletes.some((a) => a.id === selectedAthleteId)
    ? selectedAthleteId
    : '';
  const canRequestToJoinViaInviteCode = Boolean(
    invitePreview?.valid &&
      invitePreview.targetRole === 'athlete' &&
      !invitePreview.autoLinkAthleteId &&
      !invitePreview.domainMismatch &&
      invitePreview.coachingMode !== 'adult'
  );
  const canRequestToJoinFromInvite =
    canRequestToJoinViaInviteCode ||
    Boolean(
      invitePreview?.targetRole === 'athlete' &&
        !invitePreview.autoLinkAthleteId &&
        !invitePreview.domainMismatch &&
        domainEligibility?.eligible &&
        (!domainEligibility.programId ||
          !invitePreview.programId ||
          domainEligibility.programId === invitePreview.programId)
    );
  const canShowJoinRequestCard = Boolean(
    domainEligibility?.eligible || joinRequestTeamContext || joinRequestState
  );
  const activeJoinTeamName =
    joinRequestTeamContext?.teamName || domainEligibility?.teamName || 'your team';
  const activeEnabledDisciplines =
    joinRequestTeamContext?.enabledDisciplines ?? domainEligibility?.enabledDisciplines;
  const isAdultDemo = teamSettings.coachingMode === 'adult';
  const showInvitedTeamHeader =
    mode === 'claim_profile' &&
    Boolean(invitePreview?.teamName) &&
    invitePreview?.targetRole !== 'program_owner';
  const showDemoTeamHeader = mode === 'demo_only' || !isSupabaseConfigured;
  const headerTitle = showDemoTeamHeader
    ? teamSettings.teamName
    : showInvitedTeamHeader
      ? (invitePreview?.teamName ?? PLATFORM_NAME)
      : PLATFORM_NAME;
  const headerSubtitle = showDemoTeamHeader
    ? teamSettings.teamSubtitle
    : showInvitedTeamHeader
      ? invitePreview?.teamSubtitle || `Powered by ${PLATFORM_NAME}`
      : PLATFORM_TAGLINE;

  const renderInteractiveDemosCard = (caption: string, helperText?: string) =>
    onEnterLiveDemo ? (
      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            Explore Interactive Demos
          </span>
          <span className="text-[10px] font-medium text-[var(--text-muted)]">{caption}</span>
        </div>
        {helperText && (
          <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{helperText}</p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onEnterLiveDemo('cathedral', 'coach')}
            className="text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] px-3 py-2.5 transition"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-[var(--text-primary)]">
                High School Team
              </span>
              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--text-primary)]">
                Team Mode
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Northridge Track &amp; XC &bull; Groups, VDOT &amp; Meets
            </p>
          </button>
          <button
            type="button"
            onClick={() => onEnterLiveDemo('demo-adult-coach', 'coach')}
            className="text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] px-3 py-2.5 transition"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-[var(--text-primary)]">
                Adult Coaching
              </span>
              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--text-primary)]">
                1-on-1
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Summit Endurance &bull; Marathon, Custom Paces &amp; Goals
            </p>
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xl overflow-hidden">
        <div className="bg-[var(--brand-primary)] text-[var(--brand-on-primary)] px-6 py-6 border-b-4 border-[var(--brand-accent)]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {showDemoTeamHeader ? (
                <TeamLogo settings={teamSettings} size="md" />
              ) : (
                <svg
                  viewBox="0 0 64 64"
                  fill="none"
                  aria-hidden="true"
                  className="h-11 w-11 rounded-xl shrink-0 shadow-sm"
                >
                  <defs>
                    <radialGradient
                      id="auth-thq-bg"
                      cx="44"
                      cy="16"
                      r="56"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop offset="0" stopColor="#163668" />
                      <stop offset="1" stopColor="#08162E" />
                    </radialGradient>
                  </defs>
                  <rect width="64" height="64" rx="14" fill="url(#auth-thq-bg)" />
                  <rect
                    x="3.5"
                    y="3.5"
                    width="57"
                    height="57"
                    rx="11"
                    stroke="#C8A951"
                    strokeOpacity="0.55"
                    strokeWidth="1.8"
                  />
                  <path
                    d="M10 53.5Q34 52.5 54 42.5"
                    stroke="#C8A951"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M14 57.5Q37 56.5 54.5 48"
                    stroke="#E8D59B"
                    strokeOpacity="0.75"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <path
                    d="M11 26.5H20.5"
                    stroke="#C8A951"
                    strokeOpacity="0.8"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M13.5 32H19.5"
                    stroke="#C8A951"
                    strokeOpacity="0.6"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <circle cx="41" cy="15.5" r="4.3" fill="#F8FAFC" />
                  <path
                    d="M37 23L31.5 34.5"
                    stroke="#F8FAFC"
                    strokeWidth="5.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M37 23.5L43.5 27.5L49.5 23.5"
                    stroke="#F8FAFC"
                    strokeWidth="3.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M35.5 24L27.5 25L23.5 30.5"
                    stroke="#F8FAFC"
                    strokeWidth="3.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M32 34.5L42.5 36L40.5 45"
                    stroke="#F8FAFC"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M31.5 34.5L25.5 42L17.5 45"
                    stroke="#F8FAFC"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              <div className="min-w-0">
                <h1 className="text-lg font-bold tracking-tight truncate">{headerTitle}</h1>
                <p className="text-xs opacity-80 truncate">{headerSubtitle}</p>
              </div>
            </div>
            {showDemoTeamHeader && (
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/15 text-[var(--brand-on-primary)] shrink-0">
                {PLATFORM_NAME} Demo
              </span>
            )}
          </div>
        </div>

        <div className="p-6 space-y-5">
          {mode === 'demo_only' || !isSupabaseConfigured ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 p-3.5 text-sm">
                <p className="font-semibold text-[var(--text-primary)]">
                  Local Demo Preview Mode
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Supabase environment keys are not configured yet in <code>.env.local</code>.
                  Explore the app with 100% fictional athletes and sample workouts—no student PII loaded.
                </p>
              </div>

              {demoWorkspaces && demoWorkspaces.length > 1 && onSwitchDemoProgram && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Isolated Demo Program Workspace
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {demoWorkspaces.map((ws) => {
                      const active = ws.programId === demoProgramId;
                      return (
                        <button
                          key={ws.programId}
                          type="button"
                          onClick={() => onSwitchDemoProgram(ws.programId)}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            active
                              ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]/60'
                          }`}
                        >
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {ws.label}
                          </p>
                          <p className="text-[10px] font-semibold text-[var(--text-secondary)]">
                            {ws.badge}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  {isAdultDemo ? 'Preview As Demo Runner' : 'Preview As Demo Athlete'}
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {athletes.slice(0, 3).map((a) => {
                    const pill = getBandPillProps(a.trainingGroup, teamSettings.trainingBands);
                    return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectDemoMode('athlete', a.id, demoProgramId)}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-left transition"
                    >
                      <span className="flex items-center gap-2 font-medium text-sm">
                        <UserCheck className="w-4 h-4 text-[var(--brand-primary)] dark:text-[var(--brand-accent)]" />
                        {a.displayName}
                      </span>
                      <span
                        style={pill.style}
                        className={`text-xs font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                      >
                        {getBandDisplayName(a.trainingGroup, teamSettings.trainingBands)}
                        {isAdultDemo ? '' : ' Group'}
                      </span>
                    </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onSelectDemoMode('coach', athletes[0]?.id ?? 'ATH-DEMO-01', demoProgramId)
                }
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-semibold text-sm hover:opacity-95 transition"
              >
                <ShieldCheck className="w-4 h-4 text-[var(--brand-accent)]" />
                Enter Coach Command ({teamSettings.teamName})
              </button>
            </div>
          ) : mode === 'claim_profile' ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--blue-soft)] p-3.5 text-sm">
                <p className="font-semibold flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[var(--blue)]" />
                  Finish Setting Up Your Account
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Signed in as <strong>{userProfile?.email}</strong>. Enter an Athlete Invite Code
                  to join a coach’s roster, or a Coach Setup Code to create your own fenced program.
                </p>
              </div>

              {!invitePreview && !previewLegacyMode ? (
                <div className="space-y-4">
                  {(domainEligibility?.rpcMissing || domainCheckError) &&
                    isCathedralEmail(userProfile?.email) &&
                    !canShowJoinRequestCard && (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-secondary)]">
                        {domainCheckError ? (
                          <>
                            Signed in with your <strong>@gocathedral.com</strong> email, but
                            Request to Join couldn&apos;t load yet ({domainCheckError}). Ask your
                            coach to run the latest Supabase SQL migration or use a team invite
                            code below.
                          </>
                        ) : (
                          <>
                            Signed in with your <strong>@gocathedral.com</strong> email. Your coach
                            can link your account using a team invite code below, or once the
                            join-request database update is applied.
                          </>
                        )}
                      </div>
                    )}

                  {domainEligibility?.multipleProgramsForDomain && !joinRequestState && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-secondary)]">
                      Multiple schools share the <strong>@{domainEligibility.domain}</strong> email
                      domain. Enter your team&apos;s invite code below to pick or join your roster.
                    </div>
                  )}

                  {canShowJoinRequestCard && (
                    <div className="rounded-2xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)]/55 p-4 space-y-3">
                      {joinRequestState?.status === 'pending' && !showJoinForm ? (
                        <>
                          <div className="flex items-start gap-2.5">
                            <Clock className="w-5 h-5 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                            <div className="min-w-0 space-y-1">
                              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                                Request Sent — Pending Coach Approval
                              </h3>
                              <p className="text-xs text-[var(--text-secondary)]">
                                Coaches for <strong>{activeJoinTeamName}</strong> have been
                                alerted to add you to the roster. Once approved, tap below or reload
                                to enter.
                              </p>
                            </div>
                          </div>

                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2.5 text-xs space-y-1">
                            <p className="font-bold text-[var(--text-primary)]">
                              {joinRequestState.firstName} {joinRequestState.lastName}
                              {joinRequestState.gradYear ? ` • Class of ${joinRequestState.gradYear}` : ''}
                              {joinRequestState.gender !== 'X'
                                ? ` • ${joinRequestState.gender === 'F' ? 'Girls' : 'Boys'}`
                                : ''}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              Groups:{' '}
                              {joinRequestState.disciplines
                                .map((d) => ALL_DISCIPLINES.find((m) => m.id === d)?.label ?? d)
                                .join(', ')}
                            </p>
                            {joinRequestState.notes && (
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Note: {joinRequestState.notes}
                              </p>
                            )}
                          </div>

                          {reqStatusMsg && (
                            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--emerald)]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {reqStatusMsg}
                            </p>
                          )}

                          {reqError && (
                            <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2 rounded-lg">
                              {reqError}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={reqBusy || checkingApproval}
                              onClick={() => void handleCheckApprovalStatus()}
                              className="flex-1 py-2 px-3 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold hover:opacity-95 disabled:opacity-60 transition"
                            >
                              {checkingApproval ? 'Checking...' : 'Check Approval Status'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowJoinForm(true)}
                              className="py-2 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)]"
                            >
                              Edit Details
                            </button>
                          </div>
                        </>
                      ) : !showJoinForm ? (
                        <div className="space-y-3">
                          {joinRequestState?.status === 'rejected' && (
                            <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2.5 rounded-lg">
                              Your previous join request was declined. Double-check your details and
                              submit again or ask your coach directly.
                            </p>
                          )}
                          <div className="space-y-1">
                            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                              <UserPlus className="w-4 h-4 text-[var(--brand-accent)]" />
                              Not on the {activeJoinTeamName} roster yet?
                            </h3>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {domainEligibility?.eligible ? (
                                <>
                                  Your verified school email (<strong>{userProfile?.email}</strong>)
                                  is eligible to join. Submit your info and a coach will add you.
                                </>
                              ) : (
                                <>
                                  Enter your details below and coaches for{' '}
                                  <strong>{activeJoinTeamName}</strong> will add you to the roster.
                                </>
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowJoinForm(true)}
                            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-bold shadow-xs hover:opacity-95 transition"
                          >
                            <UserPlus className="w-4 h-4 text-[var(--brand-accent)]" />
                            Request to Join
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitJoinRequest} className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-bold text-[var(--text-primary)]">
                              Request to Join {activeJoinTeamName}
                            </h3>
                            <button
                              type="button"
                              onClick={() => setShowJoinForm(false)}
                              className="text-xs font-semibold text-[var(--text-muted)] hover:underline"
                            >
                              Cancel
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                First Name *
                              </span>
                              <input
                                type="text"
                                required
                                value={reqFirstName}
                                onChange={(e) => setReqFirstName(e.target.value)}
                                placeholder="First name"
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                Last Name *
                              </span>
                              <input
                                type="text"
                                required
                                value={reqLastName}
                                onChange={(e) => setReqLastName(e.target.value)}
                                placeholder="Last name"
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                Graduation Year *
                              </span>
                              <select
                                value={reqGradYear}
                                onChange={(e) => setReqGradYear(Number(e.target.value))}
                                aria-label="Graduation Year"
                                className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                              >
                                {gradYearOptions.map((yr) => (
                                  <option key={yr} value={yr}>
                                    Class of {yr}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="space-y-1">
                              <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                                Roster Division *
                              </span>
                              <div className="grid grid-cols-3 gap-1">
                                {(
                                  [
                                    { id: 'F', label: 'Girls' },
                                    { id: 'M', label: 'Boys' },
                                    { id: 'X', label: 'Other' },
                                  ] as const
                                ).map((g) => (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => setReqGender(g.id)}
                                    className={`py-2 rounded-xl border text-[11px] font-bold transition ${
                                      reqGender === g.id
                                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                    }`}
                                  >
                                    {g.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                              Event Group(s) *
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {ALL_DISCIPLINES.filter(
                                (d) =>
                                  !activeEnabledDisciplines?.length ||
                                  activeEnabledDisciplines.includes(d.id)
                              ).map((disc) => {
                                const selected = reqDisciplines.includes(disc.id);
                                return (
                                  <button
                                    key={disc.id}
                                    type="button"
                                    onClick={() =>
                                      setReqDisciplines((prev) =>
                                        prev.includes(disc.id)
                                          ? prev.length > 1
                                            ? prev.filter((x) => x !== disc.id)
                                            : prev
                                          : [...prev, disc.id]
                                      )
                                    }
                                    className={`px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${
                                      selected
                                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                    }`}
                                  >
                                    {disc.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                              Notes for Coaches (optional — prior PRs, new vs. returning)
                            </span>
                            <input
                              type="text"
                              value={reqNotes}
                              onChange={(e) => setReqNotes(e.target.value)}
                              maxLength={250}
                              placeholder="e.g. Ran 5:18 mile last track season / new to XC"
                              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                            />
                          </label>

                          {reqError && (
                            <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2 rounded-lg">
                              {reqError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={reqBusy}
                            className="w-full py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-bold disabled:opacity-60"
                          >
                            {reqBusy ? 'Sending Request...' : 'Submit Request to Join'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {domainEligibility?.multipleProgramsForDomain && !joinRequestState && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-secondary)]">
                      Multiple schools share the <strong>@{domainEligibility.domain}</strong> email
                      domain. Enter your team&apos;s invite code below to pick or join your roster.
                    </div>
                  )}

                  {canShowJoinRequestCard && (
                    <div className="relative flex items-center py-0.5">
                      <div className="flex-grow border-t border-[var(--border-subtle)]" />
                      <span className="px-2.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        or use an invite code
                      </span>
                      <div className="flex-grow border-t border-[var(--border-subtle)]" />
                    </div>
                  )}

                  <form onSubmit={handleCheckInviteCode} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Invite or Coach Setup Code
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 absolute left-3 top-3 text-[var(--text-muted)]" />
                        <input
                          type="text"
                          required
                          value={inviteCode}
                          onChange={(e) => setInviteCode(e.target.value)}
                          placeholder="e.g. IRISH-XC-2027 or COACH-SETUP-01"
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
                        />
                      </div>
                    </div>

                    {errorMsg && (
                      <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2.5 rounded-lg">
                        {errorMsg}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={busy || !inviteCode.trim()}
                      className="w-full py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-semibold text-sm disabled:opacity-60"
                    >
                      {busy ? 'Checking code...' : 'Continue with Code'}
                    </button>
                  </form>

                  {hideExternalBilling ? (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 text-xs text-[var(--text-secondary)]">
                      New coaching programs are set up outside the iOS app. Already have a team or
                      coach invite code? Enter it above to join.
                    </div>
                  ) : (
                    <>
                      <div className="relative flex items-center py-1">
                        <div className="flex-grow border-t border-[var(--border-subtle)]" />
                        <span className="px-2.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                          or launch a new program
                        </span>
                        <div className="flex-grow border-t border-[var(--border-subtle)]" />
                      </div>

                      <div className="rounded-xl border border-[var(--brand-accent)]/45 bg-[var(--bg-input)] p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
                              <Sparkles className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                              New Head Coach Account
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              14-day free trial on Seasonal &amp; Annual plans. Athletes &amp; staff
                              join free.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowCoachCheckout((v) => !v);
                              setCheckoutError(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold shrink-0"
                          >
                            {showCoachCheckout ? 'Hide' : 'Start Free Trial'}
                          </button>
                        </div>

                        {showCoachCheckout && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setCheckoutError(null);
                              if (!programName.trim()) {
                                setCheckoutError('Please enter your team or coaching program name.');
                                return;
                              }
                              if (
                                billingMode === 'high_school' &&
                                studentDomainInput.trim() &&
                                parsedStudentDomains.invalidTokens.length > 0
                              ) {
                                setCheckoutError(
                                  `Please enter a full domain like gocathedral.com (check: ${parsedStudentDomains.invalidTokens.join(', ')}), or leave blank.`
                                );
                                return;
                              }
                              setCheckoutBusy(true);
                              try {
                                const originPath = `${window.location.origin}${window.location.pathname}`;
                                const res = await startCoachCheckout({
                                  planTier: billingTier,
                                  billingInterval,
                                  successUrl: originPath,
                                  cancelUrl: `${originPath}?start=coach`,
                                  promoCode: billingPromo.trim() || undefined,
                                  programName: programName.trim(),
                                  coachingMode: billingMode,
                                  coachName: coachName.trim() || userProfile?.displayName || 'Head Coach',
                                  ...(billingMode === 'high_school' &&
                                  parsedStudentDomains.domains.length > 0
                                    ? {
                                        allowedJoinDomains: parsedStudentDomains.domains,
                                        requireStudentEmailDomain: true,
                                      }
                                    : {}),
                                });
                                window.location.href = res.url;
                              } catch (err) {
                                setCheckoutError(
                                  extractAuthError(err, 'Unable to launch Stripe checkout.')
                                );
                                setCheckoutBusy(false);
                              }
                            }}
                            className="space-y-3 pt-2 border-t border-[var(--border-subtle)]"
                          >
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                                Team or Coaching Program Name
                              </label>
                              <input
                                type="text"
                                required
                                value={programName}
                                onChange={(e) => setProgramName(e.target.value)}
                                placeholder="e.g. Northview HS XC or Summit Distance"
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                                Head Coach Name
                              </label>
                              <input
                                type="text"
                                required
                                value={coachName}
                                onChange={(e) => setCoachName(e.target.value)}
                                placeholder="Coach Name"
                                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setBillingMode('high_school');
                                  setBillingTier('hs_standard');
                                }}
                                className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold transition ${
                                  billingMode === 'high_school'
                                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                }`}
                              >
                                Team Mode (HS / College / Club)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBillingMode('adult');
                                  setBillingTier('adult_starter');
                                }}
                                className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold transition ${
                                  billingMode === 'adult'
                                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                }`}
                              >
                                Adult / Private Coach
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-1">
                              {(
                                [
                                  { id: 'annual', label: 'Annual (20% off)' },
                                  { id: 'seasonal', label: 'Seasonal 6m (10%)' },
                                  { id: 'monthly', label: 'Monthly' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setBillingInterval(opt.id)}
                                  className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold transition ${
                                    billingInterval === opt.id
                                      ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)] border-[var(--brand-accent)]'
                                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              {getPlansForMode(billingMode).map((plan) => {
                                const pricing = computePlanPricing(
                                  plan.tier,
                                  billingInterval,
                                  billingPromo
                                );
                                const selected = billingTier === plan.tier;
                                return (
                                  <button
                                    key={plan.tier}
                                    type="button"
                                    onClick={() => setBillingTier(plan.tier)}
                                    className={`text-left p-2.5 rounded-xl border-2 transition ${
                                      selected
                                        ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-card)]'
                                    }`}
                                  >
                                    <div className="text-[11px] font-extrabold">{plan.name}</div>
                                    <div className="text-[10px] text-[var(--text-muted)]">
                                      {plan.limitLabel}
                                    </div>
                                    <div className="text-sm font-black mt-1">
                                      {pricing.formattedPrice}
                                      <span className="text-[10px] font-normal text-[var(--text-muted)]">
                                        {billingInterval === 'monthly'
                                          ? '/mo'
                                          : billingInterval === 'seasonal'
                                            ? '/6mo'
                                            : '/yr'}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>

                            {billingMode === 'high_school' && (
                              <div className="space-y-1.5">
                                <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                                  Standard Student Email Domain (optional)
                                </label>
                                <input
                                  type="text"
                                  value={studentDomainInput}
                                  onChange={(e) => setStudentDomainInput(e.target.value)}
                                  placeholder="e.g. @gocathedral.com"
                                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                                />
                                {parsedStudentDomains.domains.length > 0 && (
                                  <p className="text-[10px] text-[var(--emerald)] font-semibold">
                                    Students will need an {formatDomainListDisplay(parsedStudentDomains.domains)} email (parents &amp; 1-to-1 invites exempt).
                                  </p>
                                )}
                                {parsedStudentDomains.invalidTokens.length > 0 && (
                                  <p className="text-[10px] text-[var(--amber)] font-medium">
                                    Include the full domain ending, like gocathedral.com.
                                  </p>
                                )}
                                {parsedStudentDomains.consumerWarnings.length > 0 && (
                                  <p className="text-[10px] text-[var(--amber)] font-medium">
                                    Heads up: public consumer domains are usually best left blank here.
                                  </p>
                                )}
                              </div>
                            )}

                            {billingMode === 'high_school' && (
                              <div className="relative">
                                <Tag className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
                                <input
                                  type="text"
                                  value={billingPromo}
                                  onChange={(e) => setBillingPromo(e.target.value)}
                                  placeholder={`Optional promo code (${IHSAA_PROMO_CODE})`}
                                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs uppercase"
                                />
                              </div>
                            )}

                            {checkoutError && (
                              <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2 rounded-lg">
                                {checkoutError}
                              </p>
                            )}

                            <button
                              type="submit"
                              disabled={checkoutBusy}
                              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-bold text-xs disabled:opacity-60"
                            >
                              <CreditCard className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                              {checkoutBusy
                                ? 'Opening Stripe Checkout...'
                                : billingInterval === 'monthly'
                                  ? 'Continue to Stripe Checkout'
                                  : 'Start 14-Day Free Trial in Stripe'}
                            </button>
                          </form>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleClaimProfile} className="space-y-4">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs">
                      <span>
                        Code: <strong className="font-mono">{inviteCode.trim().toUpperCase()}</strong>
                        {invitePreview?.teamName ? ` • ${invitePreview.teamName}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setInvitePreview(null);
                          setPreviewLegacyMode(false);
                          setErrorMsg(null);
                          onClearInviteCode?.();
                        }}
                        className="font-semibold text-[var(--brand-accent)] hover:underline"
                      >
                        Change code
                      </button>
                    </div>

                    {canRequestToJoinFromInvite && joinRequestState?.status === 'pending' && (
                      <div className="rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)]/55 p-3 text-xs space-y-2">
                        <p className="font-semibold text-[var(--text-primary)]">
                          Pending request found for {joinRequestState.firstName}{' '}
                          {joinRequestState.lastName}.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setInvitePreview(null);
                            setPreviewLegacyMode(false);
                            setShowJoinForm(false);
                            setErrorMsg(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-bold"
                        >
                          <Clock className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          View Request Status
                        </button>
                      </div>
                    )}

                  {invitePreview?.targetRole === 'program_owner' ? (
                    <div className="space-y-3 rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] p-3.5">
                      <p className="text-xs font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
                        <Building2 className="w-4 h-4 text-[var(--brand-accent)]" />
                        Create Your {PLATFORM_NAME} Coaching Workspace
                      </p>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                          Team / Coaching Business Name
                        </label>
                        <input
                          type="text"
                          required
                          value={programName}
                          onChange={(e) => setProgramName(e.target.value)}
                          placeholder="e.g. Summit Endurance Coaching or Northview HS XC"
                          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                          Your Display Name
                        </label>
                        <input
                          type="text"
                          required
                          value={coachName}
                          onChange={(e) => setCoachName(e.target.value)}
                          placeholder="Coach Name"
                          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                          Coaching Mode
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setNewCoachingMode('high_school')}
                            className={`px-3 py-2 rounded-xl border text-xs font-bold transition ${
                              newCoachingMode === 'high_school'
                                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                            }`}
                          >
                            Team Mode (HS / College / Club)
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewCoachingMode('adult')}
                            className={`px-3 py-2 rounded-xl border text-xs font-bold transition ${
                              newCoachingMode === 'adult'
                                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                            }`}
                          >
                            Adult / Private 1-on-1
                          </button>
                        </div>
                      </div>
                      {newCoachingMode !== 'adult' && (
                        <div className="space-y-1">
                          <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                            Standard Student Email Domain (optional)
                          </label>
                          <input
                            type="text"
                            value={studentDomainInput}
                            onChange={(e) => setStudentDomainInput(e.target.value)}
                            placeholder="e.g. @gocathedral.com"
                            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm"
                          />
                          {parsedStudentDomains.domains.length > 0 && (
                            <p className="text-[11px] text-[var(--emerald)] font-semibold">
                              Students will need an {formatDomainListDisplay(parsedStudentDomains.domains)} email (parents &amp; 1-to-1 invites exempt).
                            </p>
                          )}
                          {parsedStudentDomains.invalidTokens.length > 0 && (
                            <p className="text-[11px] text-[var(--amber)] font-medium">
                              Include the full domain ending, like gocathedral.com.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ) : invitePreview?.domainMismatch ? (
                    <div className="rounded-xl border border-[var(--amber)]/50 bg-[var(--amber-soft)] p-3.5 text-xs space-y-2 text-[var(--text-primary)]">
                      <p className="font-bold">School Email Required</p>
                      <p>
                        <strong>{invitePreview.teamName || 'This program'}</strong> requires student
                        accounts to use an{' '}
                        <strong>
                          {formatDomainListDisplay(invitePreview.allowedJoinDomains ?? [])}
                        </strong>{' '}
                        email. You&apos;re currently signed in as{' '}
                        <strong>{userProfile?.email}</strong>.
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Sign out and sign in with your school email, or ask your coach to send you a
                        personal 1-to-1 invite link if you don&apos;t have one yet.
                      </p>
                      {onSignOut && (
                        <button
                          type="button"
                          onClick={onSignOut}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                        >
                          Sign Out &amp; Switch to School Email
                        </button>
                      )}
                    </div>
                  ) : invitePreview?.targetRole === 'coach' ? (
                    <div className="rounded-xl bg-[var(--emerald-soft)] p-3 text-xs text-[var(--text-primary)]">
                      Staff invite verified for <strong>{invitePreview.teamName}</strong>. Click
                      below to join as a coach in this workspace.
                    </div>
                  ) : invitePreview?.targetRole === 'parent' ? (
                    <div className="space-y-3 rounded-xl border border-[var(--emerald)]/35 bg-[var(--emerald-soft)] p-3.5 text-xs text-[var(--text-primary)]">
                      <p>
                        <strong>Parent / Guardian View-Only Invite</strong> for{' '}
                        <strong>
                          {previewAthletes.find((a) => a.id === invitePreview.autoLinkAthleteId)
                            ?.displayName ?? 'your student-athlete'}
                        </strong>{' '}
                        in <strong>{invitePreview.teamName}</strong>.
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        You will see your student&apos;s schedule, training paces, meets, messages,
                        and logs in view-only mode, and can RSVP to events marked to include parents.
                      </p>
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                          Your Name (Parent / Guardian)
                        </label>
                        <input
                          type="text"
                          value={parentName}
                          onChange={(e) => setParentName(e.target.value)}
                          placeholder="e.g. Jordan Smith"
                          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm"
                        />
                      </div>
                    </div>
                  ) : invitePreview?.autoLinkAthleteId ? (
                    <div className="rounded-xl bg-[var(--emerald-soft)] p-3 text-xs text-[var(--text-primary)]">
                      Personal invite verified for{' '}
                      <strong>
                        {previewAthletes.find((a) => a.id === invitePreview.autoLinkAthleteId)
                          ?.displayName ?? 'your runner profile'}
                      </strong>{' '}
                      in <strong>{invitePreview.teamName}</strong>. Click below to finish setup.
                    </div>
                  ) : invitePreview?.rosterPrivate && previewAthletes.length === 0 ? (
                    <div className="rounded-xl bg-[var(--amber-soft)] p-3 text-xs text-[var(--text-primary)]">
                      <strong>{invitePreview.teamName}</strong> keeps client rosters private.
                      Ask your coach for your personal 1-to-1 invite code, or sign in with the email
                      address your coach added to your profile.
                    </div>
                  ) : (
                    previewAthletes.length > 0 && (
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                          {invitePreview?.coachingMode === 'adult'
                            ? 'Select Your Runner Profile'
                            : 'Select Your Roster Name'}
                        </label>
                        <input
                          type="text"
                          value={athleteSearch}
                          onChange={(e) => setAthleteSearch(e.target.value)}
                          placeholder="Search first or last name..."
                          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                        />
                        {filteredAthletes.length === 0 && athleteSearch.trim() && (
                          <p className="text-xs text-[var(--amber)] bg-[var(--amber-soft)] px-3 py-2 rounded-lg font-medium">
                            No roster match for “{athleteSearch.trim()}” — tap Request to Join
                            below and your coaches will add you.
                          </p>
                        )}
                        <select
                          value={effectiveSelectedAthleteId}
                          onChange={(e) => setSelectedAthleteId(e.target.value)}
                          required={!previewLegacyMode}
                          className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                        >
                          <option value="">
                            {previewLegacyMode
                              ? '-- Choose Athlete (leave blank for Coach code) --'
                              : '-- Choose your name --'}
                          </option>
                          {filteredAthletes.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.displayName} ({getBandDisplayName(a.trainingGroup, teamSettings.trainingBands)}
                              {a.gradYear ? ` • '${String(a.gradYear).slice(-2)}` : ''})
                            </option>
                          ))}
                        </select>
                      </div>
                    )
                  )}

                  {errorMsg && (
                    <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2.5 rounded-lg">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={
                      busy ||
                      Boolean(invitePreview?.domainMismatch) ||
                      (!previewLegacyMode &&
                        invitePreview?.targetRole === 'athlete' &&
                        !invitePreview.autoLinkAthleteId &&
                        !effectiveSelectedAthleteId)
                    }
                    className="w-full py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-semibold text-sm disabled:opacity-60"
                  >
                    {busy
                      ? 'Saving...'
                      : invitePreview?.targetRole === 'program_owner'
                        ? 'Create Program Workspace'
                        : invitePreview?.targetRole === 'parent'
                          ? 'Join as Parent / Guardian (View-Only)'
                          : 'Finish Setup'}
                  </button>
                </form>

                  {canRequestToJoinFromInvite && (
                    <div className="rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)]/55 p-3.5 space-y-2">
                      <p className="text-xs font-bold text-[var(--text-primary)]">
                        Don&apos;t see your name on the roster?
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {domainEligibility?.eligible ? (
                          <>
                            Your verified{' '}
                            <strong>@{domainEligibility.domain || 'school'}</strong> email lets you
                            request to join without needing to find your name above.
                          </>
                        ) : (
                          <>
                            Use your verified school email or team invite code to request coach
                            approval and get added to the roster.
                          </>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const typed = athleteSearch.trim();
                          if (typed && !reqFirstName.trim()) {
                            const parts = typed.split(/\s+/);
                            if (parts[0]) setReqFirstName(parts[0]);
                            if (parts.length > 1) setReqLastName(parts.slice(1).join(' '));
                          }
                          setJoinRequestTeamContext({
                            teamName:
                              invitePreview?.teamName || domainEligibility?.teamName || 'Cathedral',
                            inviteCode: inviteCode.trim() || null,
                            enabledDisciplines: domainEligibility?.enabledDisciplines,
                          });
                          setInvitePreview(null);
                          setPreviewLegacyMode(false);
                          setErrorMsg(null);
                          setShowJoinForm(true);
                        }}
                        className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--brand-primary)] bg-[var(--bg-card)] text-xs font-bold text-[var(--text-primary)] hover:border-[var(--brand-accent)] transition"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        <span>
                          Request to Join {invitePreview?.teamName || domainEligibility?.teamName}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {renderInteractiveDemosCard(
                'No trial required',
                'Explore both full interactive demo workspaces right away — no invite code, credit card, or 14-day trial required.'
              )}

              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full py-2 text-xs text-[var(--text-muted)] hover:underline"
                >
                  Sign out and switch account
                </button>
              )}

              {onDeleteAccount && (
                <div className="pt-1 space-y-2">
                  {!showDeleteConfirm ? (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-[var(--rose)] hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete my account
                    </button>
                  ) : (
                    <div className="rounded-xl border border-[var(--rose)]/45 bg-[var(--rose-soft)]/50 p-3 text-xs space-y-2">
                      <p className="font-bold text-[var(--rose)]">
                        Permanently delete {userProfile?.email}?
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Removes your login account and any pending join requests. This cannot be
                        undone.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={async () => {
                            setDeleteBusy(true);
                            setErrorMsg(null);
                            try {
                              await onDeleteAccount();
                            } catch (err) {
                              setErrorMsg(
                                extractAuthError(err, 'Unable to delete account right now.')
                              );
                              setDeleteBusy(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[var(--rose)] text-white text-xs font-bold disabled:opacity-50"
                        >
                          {deleteBusy ? 'Deleting...' : 'Confirm Delete Account'}
                        </button>
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={() => setShowDeleteConfirm(false)}
                          className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {initialInviteCode && (
                <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 p-3 text-xs space-y-1 text-[var(--text-primary)]">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 shrink-0 text-[var(--brand-accent)]" />
                    <span>
                      Invite code <strong className="font-mono">{initialInviteCode}</strong> ready
                      &mdash; sign in below to join automatically.
                    </span>
                  </div>
                  {inviteSignInHint?.valid &&
                    inviteSignInHint.requireStudentEmailDomain &&
                    inviteSignInHint.allowedJoinDomains &&
                    inviteSignInHint.allowedJoinDomains.length > 0 && (
                      <p className="text-[11px] font-semibold text-[var(--text-secondary)] pl-6">
                        {inviteSignInHint.teamName || 'This program'} requires students to sign in
                        with an{' '}
                        <strong className="text-[var(--text-primary)]">
                          {formatDomainListDisplay(inviteSignInHint.allowedJoinDomains)}
                        </strong>{' '}
                        email address.
                      </p>
                    )}
                </div>
              )}

              {!initialInviteCode && initialStartCoach && !hideExternalBilling && (
                <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 p-3 text-xs flex items-center gap-2 text-[var(--text-primary)]">
                  <Sparkles className="w-4 h-4 shrink-0 text-[var(--brand-accent)]" />
                  <span>
                    Sign in with Apple, Google, or email below to choose your Head Coach plan and
                    start your <strong>14-day free trial</strong>.
                  </span>
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAppleLogin}
                  className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl bg-black text-white dark:bg-white dark:text-black font-semibold text-sm hover:opacity-90 disabled:opacity-60 transition shadow-sm"
                >
                  <svg
                    className="w-4 h-4 fill-current shrink-0"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
                  </svg>
                  Continue with Apple
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleLogin}
                  className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-semibold text-sm hover:opacity-95 disabled:opacity-60 transition shadow-sm"
                >
                  <LogIn className="w-4 h-4 text-[var(--brand-accent)]" />
                  Continue with Google
                </button>
                <p className="text-[11px] text-center text-[var(--text-muted)]">
                  By continuing, you confirm you are 13+ and agree to our{' '}
                  <button
                    type="button"
                    onClick={() => setLegalDoc('terms')}
                    className="underline hover:text-[var(--text-primary)]"
                  >
                    Terms
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    onClick={() => setLegalDoc('privacy')}
                    className="underline hover:text-[var(--text-primary)]"
                  >
                    Privacy Policy
                  </button>
                  .
                </p>
              </div>

              <div className="relative flex py-1 items-center">
                <div className="flex-grow border-t border-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => setShowEmailForm((v) => !v)}
                  className="flex-shrink mx-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showEmailForm ? 'Hide email sign-in' : 'Sign in or create account with email'}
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
                  {isSignUp && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5 text-[11px] leading-snug text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmAgeAndTerms}
                        onChange={(e) => setConfirmAgeAndTerms(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
                      />
                      <span>
                        I confirm that I am at least <strong>13 years old</strong> and agree to the{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setLegalDoc('terms');
                          }}
                          className="font-semibold underline text-[var(--text-primary)]"
                        >
                          Terms of Service
                        </button>{' '}
                        and{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setLegalDoc('privacy');
                          }}
                          className="font-semibold underline text-[var(--text-primary)]"
                        >
                          Privacy Policy
                        </button>
                        .
                      </span>
                    </label>
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 px-4 rounded-xl border border-[var(--brand-primary)] text-[var(--text-primary)] font-semibold text-sm hover:bg-[var(--bg-surface)]"
                  >
                    {busy ? 'Please wait...' : isSignUp ? 'Create Email Account' : 'Sign In with Email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp((v) => !v);
                      setConfirmAgeAndTerms(false);
                      setErrorMsg(null);
                    }}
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

              {renderInteractiveDemosCard('No sign-up needed')}
            </div>
          )}
        </div>
        <div className="px-6 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 text-center text-[11px] font-medium text-[var(--text-muted)] flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>Powered by {PLATFORM_NAME}</span>
          <span>&bull;</span>
          <button
            type="button"
            onClick={() => setLegalDoc('privacy')}
            className="hover:text-[var(--text-primary)] underline"
          >
            Privacy Policy
          </button>
          <span>&bull;</span>
          <button
            type="button"
            onClick={() => setLegalDoc('terms')}
            className="hover:text-[var(--text-primary)] underline"
          >
            Terms of Service
          </button>
          <span>&bull;</span>
          <button
            type="button"
            onClick={() => setLegalDoc('support')}
            className="hover:text-[var(--text-primary)] underline"
          >
            Support
          </button>
        </div>
      </div>
      {legalDoc && <LegalDocModal doc={legalDoc} onClose={() => setLegalDoc(null)} />}
    </div>
  );
}
