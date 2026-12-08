import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCheck,
  ClipboardCheck,
  Copy,
  Flag,
  KeyRound,
  Megaphone,
  MessageSquare,
  Search,
  ShieldAlert,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  AnnouncementRead,
  Athlete,
  Coach,
  CoachingMode,
  DisciplineId,
  EventRsvp,
  MeetEventDefaults,
  PlanTemplate,
  ProgramMemberProfile,
  RaceResult,
  Routine,
  Season,
  TeamAnnouncement,
  TeamEvent,
  TeamInviteCode,
  TenantWorkoutType,
  TrainingBand,
  VdotEntry,
  Workout,
  WorkoutLog,
} from '../types/domain';
import { getDisciplineMeta } from '../lib/disciplines';
import { aggregateTeamBodyPartSoreness } from '../engine/progress';
import { generateWeeklyTeamDigest } from '../engine/coachTools';
import { getBandDisplayName, getBandPillProps } from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import { RunnerBodyMapSvg } from '../components/RunnerBodyMapSvg';
import { AccountabilityMatrix } from '../components/coach/AccountabilityMatrix';
import { TracksideSplitSheet } from '../components/coach/TracksideSplitSheet';
import { WeeklyWorkoutPlanner } from '../components/coach/WeeklyWorkoutPlanner';
import { MonthlyPlanCalendar } from '../components/coach/MonthlyPlanCalendar';
import { AdultWeeklyPlanner } from '../components/coach/AdultWeeklyPlanner';
import { ResultsManagerPanel } from '../components/coach/ResultsManagerPanel';
import { RosterManagerPanel } from '../components/coach/RosterManagerPanel';
import { AnnouncementsManagerPanel } from '../components/coach/AnnouncementsManagerPanel';
import { MeetRegistrationSheet } from '../components/coach/MeetRegistrationSheet';
import { EventsView } from './EventsView';

export type CoachSubtab = 'home' | 'plan' | 'team' | 'compete';

interface CoachViewProps {
  season: Season | null;
  seasons: Season[];
  athletes: Athlete[];
  allAthletes?: Athlete[];
  coaches?: Coach[];
  currentCoach?: Coach | null;
  memberProfiles?: ProgramMemberProfile[];
  currentUserId?: string | null;
  workouts: Workout[];
  allWorkouts: Workout[];
  routines: Routine[];
  results: RaceResult[];
  workoutLogs: WorkoutLog[];
  events: TeamEvent[];
  vdotTable: VdotEntry[];
  planTemplates: PlanTemplate[];
  inviteCodes: TeamInviteCode[];
  activeSeasonId: string | null;
  todayIso: string;
  trainingBands?: TrainingBand[];
  allTrainingBands?: TrainingBand[];
  enabledDisciplines?: DisciplineId[];
  enabledEvents?: string[];
  meetEventDefaults?: MeetEventDefaults;
  workoutTypes?: TenantWorkoutType[];
  scopedDisciplines?: DisciplineId[];
  coachScopeControl?: {
    assignedDisciplines: DisciplineId[];
    showAll: boolean;
    isLocked: boolean;
    onToggleShowAll: (showAll: boolean) => void;
  };
  coachingMode?: CoachingMode;
  teamName?: string;
  coachDisplayName?: string;
  announcements?: TeamAnnouncement[];
  announcementReads?: AnnouncementRead[];
  practiceLocations?: string[];
  practiceTimes?: string[];
  isAdmin?: boolean;
  currentAthlete?: Athlete;
  eventRsvps?: EventRsvp[];
  activeSubtab?: CoachSubtab;
  onChangeSubtab?: (next: CoachSubtab) => void;
  initialSubtab?: CoachSubtab;
  initialPlannerWeek?: number | null;
  initialPlannerDate?: string | null;
  initialHomeView?: 'feed' | 'announcements';
  navNonce?: number;
  onAcknowledgeInjuries: (logIds: string[]) => void;
  onSaveCoachFeedback?: (logId: string, feedback: string) => void;
  onSaveTemplate: (tpl: PlanTemplate) => void;
  onSaveWeekBatch: (workouts: Workout[], label?: string) => void;
  onSaveResults: (batch: RaceResult[]) => void;
  onSaveRsvp?: (rsvp: EventRsvp) => void;
  onSaveRsvpsBatch?: (rsvps: EventRsvp[], message?: string) => void;
  onOpenNewEvent?: () => void;
  onEditEvent?: (evt: TeamEvent) => void;
  onUpdateAthlete: (athlete: Athlete) => void;
  onAddAthlete?: (athlete: Athlete) => void;
  onSaveCoach?: (coach: Coach) => void;
  onPromoteAthleteToCoach?: (
    athlete: Athlete,
    roleTitle: string,
    email: string
  ) => Promise<void> | void;
  onDemoteCoachToAthlete?: (coach: Coach) => Promise<void> | void;
  onSaveInviteCode: (invite: TeamInviteCode) => void;
  onSaveAnnouncement?: (announcement: TeamAnnouncement) => void;
  onDeleteAnnouncement?: (announcementId: string) => void;
}

export function CoachView({
  season,
  seasons,
  athletes,
  allAthletes,
  coaches = [],
  currentCoach = null,
  memberProfiles = [],
  currentUserId = null,
  workouts,
  allWorkouts,
  routines,
  results,
  workoutLogs,
  events,
  vdotTable,
  planTemplates,
  inviteCodes,
  activeSeasonId,
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  allTrainingBands,
  enabledDisciplines = ['distance'],
  enabledEvents,
  meetEventDefaults,
  workoutTypes,
  scopedDisciplines,
  coachScopeControl,
  coachingMode = 'high_school',
  teamName,
  coachDisplayName = 'Coach',
  announcements = [],
  announcementReads = [],
  practiceLocations,
  practiceTimes,
  isAdmin = false,
  currentAthlete,
  eventRsvps = [],
  activeSubtab,
  onChangeSubtab,
  initialSubtab,
  initialPlannerWeek,
  initialPlannerDate,
  initialHomeView,
  navNonce,
  onAcknowledgeInjuries,
  onSaveCoachFeedback,
  onSaveTemplate,
  onSaveWeekBatch,
  onSaveResults,
  onSaveRsvp,
  onSaveRsvpsBatch,
  onOpenNewEvent,
  onEditEvent,
  onUpdateAthlete,
  onAddAthlete,
  onSaveCoach,
  onPromoteAthleteToCoach,
  onDemoteCoachToAthlete,
  onSaveInviteCode,
  onSaveAnnouncement,
  onDeleteAnnouncement,
}: CoachViewProps) {
  const [editingFeedbackId, setEditingFeedbackId] = useState<string | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const isAdultMode = coachingMode === 'adult';
  const formatInjuryLabel = (flag: string) =>
    isAdultMode && flag === 'Pain - Need Trainer' ? 'Pain / Injured' : flag;
  const formatCompletionLabel = (status: string) =>
    isAdultMode && status === 'OYO Completed' ? 'Completed' : status;
  const [subtab, setSubtab] = useState<CoachSubtab>(activeSubtab ?? initialSubtab ?? 'home');
  const [homeSection, setHomeSection] = useState<'feed' | 'announcements'>(initialHomeView ?? 'feed');
  const [planSection, setPlanSection] = useState<'planner' | 'monthly' | 'splits'>('planner');
  const [monthlyJump, setMonthlyJump] = useState<{
    weekNum: number;
    openDate?: string;
    nonce: number;
  } | null>(null);
  const [teamSection, setTeamSection] = useState<'roster' | 'accountability'>('roster');
  const [competeSection, setCompeteSection] = useState<'registration' | 'meets' | 'results'>(() =>
    coachingMode === 'high_school' && onSaveRsvp ? 'registration' : 'results'
  );
  const [selectedRegistrationMeetId, setSelectedRegistrationMeetId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [injuryOnlyFilter, setInjuryOnlyFilter] = useState(false);
  const [showBodyMap, setShowBodyMap] = useState(false);
  const [bodyPartFilter, setBodyPartFilter] = useState<string | null>(null);
  const [digestCopied, setDigestCopied] = useState(false);

  useEffect(() => {
    if (activeSubtab) {
      setSubtab(activeSubtab);
    }
  }, [activeSubtab]);

  useEffect(() => {
    if (navNonce == null) return;
    if (initialSubtab) {
      setSubtab(initialSubtab);
      onChangeSubtab?.(initialSubtab);
    }
    if (initialHomeView) {
      setHomeSection(initialHomeView);
    }
    if (initialPlannerWeek != null || initialPlannerDate) {
      setMonthlyJump(null);
      setPlanSection('planner');
    }
  }, [initialSubtab, initialHomeView, initialPlannerWeek, initialPlannerDate, navNonce, onChangeSubtab]);

  const effectivePlannerWeek = monthlyJump ? monthlyJump.weekNum : initialPlannerWeek;
  const effectivePlannerDate = monthlyJump ? (monthlyJump.openDate ?? null) : initialPlannerDate;
  const effectivePlannerNonce = monthlyJump ? monthlyJump.nonce : navNonce;

  const handleSelectSubtab = (next: CoachSubtab) => {
    setSubtab(next);
    onChangeSubtab?.(next);
  };

  const athleteMap = useMemo(() => {
    const map = new Map<string, Athlete>();
    for (const a of athletes) map.set(a.id, a);
    return map;
  }, [athletes]);

  const unackedInjuries = useMemo(
    () =>
      workoutLogs
        .filter((l) => l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt)
        .sort((a, b) => b.logDate.localeCompare(a.logDate)),
    [workoutLogs]
  );

  const teamSorenessCounts = useMemo(
    () => aggregateTeamBodyPartSoreness(workoutLogs, todayIso, 14),
    [workoutLogs, todayIso]
  );

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return workoutLogs
      .filter((log) => {
        const ath = athleteMap.get(log.athleteId);
        if (groupFilter !== 'ALL' && log.trainingGroup !== groupFilter) return false;
        if (genderFilter !== 'ALL' && ath?.gender !== genderFilter) return false;
        if (injuryOnlyFilter && log.injuryFlag === 'None') return false;
        if (
          bodyPartFilter &&
          !log.injuryBodyParts.some((p) => p.toLowerCase() === bodyPartFilter.toLowerCase())
        ) {
          return false;
        }
        if (q) {
          const haystack = `${ath?.displayName ?? ''} ${log.notes} ${log.injuryBodyParts.join(' ')}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.logDate.localeCompare(a.logDate));
  }, [workoutLogs, athleteMap, groupFilter, genderFilter, injuryOnlyFilter, bodyPartFilter, searchTerm]);

  const handleCopyDigest = async () => {
    const digest = generateWeeklyTeamDigest(
      athletes,
      workouts,
      workoutLogs,
      events,
      todayIso,
      season,
      {
        teamName,
        coachingMode,
        trainingBands,
      }
    );
    try {
      await navigator.clipboard.writeText(digest);
      setDigestCopied(true);
      setTimeout(() => setDigestCopied(false), 2000);
    } catch {
      window.prompt('Copy Weekly Team Digest:', digest);
    }
  };

  const pinnedAnnouncementsCount = useMemo(
    () => announcements.filter((a) => a.isPinned).length,
    [announcements]
  );

  const tabs: { id: CoachSubtab; label: string; badge?: number; icon: typeof ShieldAlert }[] = [
    {
      id: 'home',
      label: 'Home',
      badge: unackedInjuries.length > 0 ? unackedInjuries.length : undefined,
      icon: ShieldAlert,
    },
    { id: 'plan', label: 'Plan', icon: CalendarRange },
    { id: 'team', label: 'Team', icon: Users },
    { id: 'compete', label: 'Compete', icon: Trophy },
  ];

  const renderSectionToggle = <T extends string>(
    value: T,
    onChange: (next: T) => void,
    items: { id: T; label: string; icon: typeof ShieldAlert; badge?: number }[]
  ) => (
    <div className="print-hide inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1">
      {items.map((item) => {
        const Icon = item.icon;
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              active
                ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] border border-[var(--brand-accent)]/40'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] border border-transparent'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
            {item.badge != null && (
              <span className="px-1.5 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums">
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const showDisciplineScope =
    !isAdultMode &&
    Boolean(coachScopeControl) &&
    (enabledDisciplines.length > 1 || enabledDisciplines.some((d) => d !== 'distance'));

  return (
    <div className="space-y-4">
      {/* Coach Sub-navigation + Compact Inline Discipline Scope */}
      <div className="print-hide rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = subtab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectSubtab(t.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                  active
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--brand-accent)]' : ''}`} />
                <span>{t.label}</span>
                {t.badge != null && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {showDisciplineScope && coachScopeControl && (
          <div className="flex items-center gap-1.5 shrink-0 pl-1 border-l border-[var(--border-subtle)]">
            {coachScopeControl.isLocked ? (
              <span
                title="Locked to assigned discipline(s)"
                className="px-2.5 py-1 rounded-lg bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[11px] font-bold text-[var(--text-primary)]"
              >
                {coachScopeControl.assignedDisciplines
                  .map((d) => getDisciplineMeta(d).shortLabel)
                  .join(' + ')}
              </span>
            ) : (
              <select
                aria-label="Coach discipline scope"
                value={coachScopeControl.showAll ? 'all' : 'mine'}
                onChange={(e) => coachScopeControl.onToggleShowAll(e.target.value === 'all')}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] text-[11px] font-bold text-[var(--text-primary)]"
              >
                <option value="mine">
                  My Scope:{' '}
                  {coachScopeControl.assignedDisciplines
                    .map((d) => getDisciplineMeta(d).shortLabel)
                    .join(' + ')}
                </option>
                <option value="all">All Team ({enabledDisciplines.length} groups)</option>
              </select>
            )}
          </div>
        )}
      </div>

      {/* Pillar 1: Home (Watchlist & Logs + Pinned Announcements) */}
      {subtab === 'home' && (
        <div className="space-y-4">
          {onSaveAnnouncement && onDeleteAnnouncement && renderSectionToggle(homeSection, setHomeSection, [
            {
              id: 'feed',
              label: 'Watchlist & Logs',
              icon: ShieldAlert,
              badge: unackedInjuries.length > 0 ? unackedInjuries.length : undefined,
            },
            {
              id: 'announcements',
              label: 'Announcements',
              icon: Megaphone,
              badge: pinnedAnnouncementsCount > 0 ? pinnedAnnouncementsCount : undefined,
            },
          ])}

          {homeSection === 'announcements' && onSaveAnnouncement && onDeleteAnnouncement ? (
            <AnnouncementsManagerPanel
              announcements={announcements}
              announcementReads={announcementReads}
              trainingBands={trainingBands}
              coachingMode={coachingMode}
              defaultAuthorName={coachDisplayName}
              onSaveAnnouncement={onSaveAnnouncement}
              onDeleteAnnouncement={onDeleteAnnouncement}
            />
          ) : (
            <div className="space-y-4">
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-[var(--rose)]" />
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  Active Injury &amp; Soreness Watchlist
                </h2>
                <span className="px-2 py-0.5 rounded-full text-xs font-bold tabular-nums bg-[var(--rose-soft)] text-[var(--rose)]">
                  {unackedInjuries.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyDigest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                >
                  {digestCopied ? (
                    <Check className="w-3.5 h-3.5 text-[var(--emerald)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  )}
                  {digestCopied ? 'Digest Copied!' : 'Copy Weekly Digest'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowBodyMap((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                >
                  <Activity className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {showBodyMap ? 'Hide Heat Map' : 'Team Heat Map'}
                </button>

                {unackedInjuries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onAcknowledgeInjuries(unackedInjuries.map((l) => l.id))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Acknowledge &amp; Clear All
                  </button>
                )}
              </div>
            </div>

            {showBodyMap && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    14-Day &amp; Unacknowledged Team Soreness Zones
                  </span>
                  {bodyPartFilter && (
                    <button
                      type="button"
                      onClick={() => setBodyPartFilter(null)}
                      className="text-xs font-semibold text-[#B8922E] underline"
                    >
                      Filter: {bodyPartFilter} (clear)
                    </button>
                  )}
                </div>
                <RunnerBodyMapSvg
                  mode="heatmap"
                  countsByPart={teamSorenessCounts}
                  selectedParts={bodyPartFilter ? [bodyPartFilter] : []}
                  onTogglePart={(part) =>
                    setBodyPartFilter((prev) => (prev === part ? null : part))
                  }
                  compact
                />
              </div>
            )}

            {unackedInjuries.length === 0 ? (
              <p className="text-xs text-[var(--emerald)] bg-[var(--emerald-soft)] px-3 py-2.5 rounded-xl font-medium">
                All clear — zero unacknowledged soreness or injury alerts.
              </p>
            ) : (
              <div className="space-y-2">
                {unackedInjuries.map((item) => {
                  const ath = athleteMap.get(item.athleteId);
                  const pill = getBandPillProps(item.trainingGroup, trainingBands);
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl border border-[var(--rose)]/30 bg-[var(--rose-soft)] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-[var(--text-primary)]">
                            {ath?.displayName ?? item.athleteId}
                          </span>
                          <span
                            style={pill.style}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                          >
                            {getBandDisplayName(item.trainingGroup, trainingBands)}
                          </span>
                          <span className="text-xs font-normal text-[var(--text-secondary)]">
                            • {item.logDate}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[var(--rose)]">
                          {formatInjuryLabel(item.injuryFlag)}
                          {item.injuryBodyParts.length > 0
                            ? ` — ${item.injuryBodyParts.join(', ')}`
                            : ''}
                        </p>
                        {item.notes && (
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                            {item.notes}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onAcknowledgeInjuries([item.id])}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold hover:border-[var(--brand-accent)]"
                      >
                        Acknowledge
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Filters Bar */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isAdultMode ? 'Filter runner, note, or body part...' : 'Filter athlete, note, or body part...'}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">{isAdultMode ? 'All Cohorts' : 'All Groups'}</option>
              {trainingBands.map((band) => (
                <option key={band.id} value={band.id}>
                  {band.name}
                </option>
              ))}
            </select>

            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'ALL' | 'F' | 'M')}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Gender</option>
              <option value="F">{isAdultMode ? 'Women' : 'Girls'}</option>
              <option value="M">{isAdultMode ? 'Men' : 'Boys'}</option>
            </select>

            <button
              type="button"
              onClick={() => setInjuryOnlyFilter((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border ${
                injuryOnlyFilter
                  ? 'bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]'
                  : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              Flags Only
            </button>
          </div>

          {/* Recent Athlete Logs */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--brand-accent)]" />
                {isAdultMode ? 'Recent Runner Logs' : 'Recent Athlete Logs'} ({filteredLogs.length})
              </h2>
            </div>

            {filteredLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {isAdultMode ? 'No matching runner logs found.' : 'No matching athlete logs found.'}
              </p>
            ) : (
              <div className="space-y-2">
                {filteredLogs.slice(0, 40).map((log) => {
                  const ath = athleteMap.get(log.athleteId);
                  const pill = getBandPillProps(log.trainingGroup, trainingBands);
                  const isEditingFeedback = editingFeedbackId === log.id;
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold">
                              {ath?.displayName ?? log.athleteId}
                            </span>
                            <span
                              style={pill.style}
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                            >
                              {getBandDisplayName(log.trainingGroup, trainingBands)}
                            </span>
                            <span className="text-xs text-[var(--text-muted)] tabular-nums">
                              {log.logDate}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                            {formatCompletionLabel(log.completionStatus)}
                            {log.actualMiles != null ? ` • ${log.actualMiles} mi` : ''}
                            {log.actualMinutes != null ? ` • ${log.actualMinutes} min` : ''}
                            {log.rpe != null ? ` • RPE ${log.rpe}/10` : ''}
                          </p>
                          {log.notes && (
                            <p className="text-xs text-[var(--text-muted)] italic mt-0.5">
                              {log.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {log.injuryFlag !== 'None' && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-[var(--rose-soft)] text-[var(--rose)]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {formatInjuryLabel(log.injuryFlag)}
                            </span>
                          )}
                          {onSaveCoachFeedback && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingFeedback) {
                                  setEditingFeedbackId(null);
                                } else {
                                  setEditingFeedbackId(log.id);
                                  setFeedbackDraft(log.coachFeedback ?? '');
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold hover:border-[var(--brand-accent)]"
                            >
                              <MessageSquare className="w-3 h-3 text-[var(--brand-accent)]" />
                              {log.coachFeedback ? 'Edit Note' : 'Add Note'}
                            </button>
                          )}
                        </div>
                      </div>

                      {log.coachFeedback && !isEditingFeedback && (
                        <div className="rounded-lg bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 px-2.5 py-1.5 text-xs">
                          <span className="font-bold uppercase tracking-wide text-[10px] text-[var(--brand-accent)] mr-1.5">
                            Coach Note:
                          </span>
                          {log.coachFeedback}
                        </div>
                      )}

                      {isEditingFeedback && onSaveCoachFeedback && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <input
                            type="text"
                            value={feedbackDraft}
                            onChange={(e) => setFeedbackDraft(e.target.value)}
                            placeholder="Write quick encouragement or pacing feedback..."
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onSaveCoachFeedback(log.id, feedbackDraft.trim());
                              setEditingFeedbackId(null);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                          >
                            Save Note
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
            </div>
          )}
        </div>
      )}

      {/* Pillar 2: Plan (Weekly Planner + Monthly Calendar + Trackside Splits) */}
      {subtab === 'plan' && (
        <div className="space-y-4">
          {renderSectionToggle(planSection, setPlanSection, [
            { id: 'planner', label: 'Weekly', icon: CalendarRange },
            { id: 'monthly', label: 'Monthly', icon: CalendarDays },
            { id: 'splits', label: 'Trackside Splits', icon: BarChart3 },
          ])}

          {planSection === 'planner' ? (
            isAdultMode ? (
              <AdultWeeklyPlanner
                season={season}
                allWorkouts={allWorkouts}
                routines={routines}
                vdotTable={vdotTable}
                athletes={athletes}
                results={results}
                events={events}
                planTemplates={planTemplates}
                todayIso={todayIso}
                trainingBands={trainingBands}
                initialWeekNum={effectivePlannerWeek}
                navNonce={effectivePlannerNonce}
                onSaveWeekBatch={onSaveWeekBatch}
                onSaveTemplate={onSaveTemplate}
              />
            ) : (
              <WeeklyWorkoutPlanner
                season={season}
                seasons={seasons}
                allWorkouts={allWorkouts}
                seasonWorkouts={workouts}
                routines={routines}
                vdotTable={vdotTable}
                athletes={athletes}
                results={results}
                planTemplates={planTemplates}
                todayIso={todayIso}
                trainingBands={trainingBands}
                workoutTypes={workoutTypes}
                enabledEvents={enabledEvents}
                scopedDisciplines={scopedDisciplines}
                practiceLocations={practiceLocations}
                practiceTimes={practiceTimes}
                initialWeekNum={effectivePlannerWeek}
                initialOpenDate={effectivePlannerDate}
                navNonce={effectivePlannerNonce}
                onSaveWeekBatch={onSaveWeekBatch}
                onSaveTemplate={onSaveTemplate}
              />
            )
          ) : planSection === 'monthly' ? (
            <MonthlyPlanCalendar
              season={season}
              workouts={isAdultMode ? allWorkouts : workouts}
              events={events}
              athletes={athletes}
              results={results}
              vdotTable={vdotTable}
              todayIso={todayIso}
              trainingBands={trainingBands}
              coachingMode={coachingMode}
              onOpenWeekInPlanner={(weekNum, openDate) => {
                setMonthlyJump({ weekNum, openDate, nonce: Date.now() });
                setPlanSection('planner');
              }}
            />
          ) : (
            <TracksideSplitSheet
              athletes={athletes}
              results={results}
              activeSeasonId={activeSeasonId}
              vdotTable={vdotTable}
              trainingBands={trainingBands}
              coachingMode={coachingMode}
              scopedDisciplines={scopedDisciplines}
            />
          )}
        </div>
      )}

      {/* Pillar 3: Team (Roster & Staff + 7-Day Accountability) */}
      {subtab === 'team' && (
        <div className="space-y-4">
          {renderSectionToggle(teamSection, setTeamSection, [
            { id: 'roster', label: 'Roster & Staff', icon: KeyRound },
            { id: 'accountability', label: '7-Day Accountability', icon: Users },
          ])}

          {teamSection === 'roster' ? (
            <RosterManagerPanel
              athletes={athletes}
              coaches={coaches}
              memberProfiles={memberProfiles}
              currentUserId={currentUserId}
              results={results}
              inviteCodes={inviteCodes}
              activeSeasonId={activeSeasonId}
              trainingBands={allTrainingBands ?? trainingBands}
              enabledDisciplines={enabledDisciplines}
              coachingMode={coachingMode}
              teamName={teamName}
              isAdmin={isAdmin}
              onUpdateAthlete={onUpdateAthlete}
              onAddAthlete={onAddAthlete}
              onSaveCoach={onSaveCoach}
              onPromoteAthleteToCoach={onPromoteAthleteToCoach}
              onDemoteCoachToAthlete={onDemoteCoachToAthlete}
              onSaveInviteCode={onSaveInviteCode}
            />
          ) : (
            <AccountabilityMatrix
              athletes={athletes}
              workoutLogs={workoutLogs}
              todayIso={todayIso}
              trainingBands={trainingBands}
              coachingMode={coachingMode}
            />
          )}
        </div>
      )}

      {/* Pillar 4: Compete (Meet Registration + Meets & Relays + Results & Import) */}
      {subtab === 'compete' && (
        <div className="space-y-4">
          {onSaveRsvp && onOpenNewEvent && onEditEvent && (allAthletes?.length || athletes.length > 0 || currentAthlete) &&
            renderSectionToggle(competeSection, setCompeteSection, [
              { id: 'registration', label: 'Meet Registration', icon: ClipboardCheck },
              { id: 'meets', label: 'Meets & Relays', icon: Flag },
              { id: 'results', label: 'Results & Import', icon: Trophy },
            ])}

          {competeSection === 'registration' && onSaveRsvp ? (
            <MeetRegistrationSheet
              events={events}
              eventRsvps={eventRsvps}
              athletes={athletes}
              allAthletes={allAthletes}
              todayIso={todayIso}
              currentCoach={currentCoach}
              isAdmin={isAdmin}
              enabledDisciplines={enabledDisciplines}
              enabledEvents={enabledEvents}
              meetEventDefaults={meetEventDefaults}
              trainingBands={allTrainingBands ?? trainingBands}
              coachingMode={coachingMode}
              teamName={teamName}
              initialMeetId={selectedRegistrationMeetId}
              onSaveRsvp={onSaveRsvp}
              onSaveRsvpsBatch={onSaveRsvpsBatch}
              onOpenNewEvent={onOpenNewEvent}
              onEditEvent={onEditEvent}
            />
          ) : competeSection === 'meets' && onSaveRsvp && onOpenNewEvent && onEditEvent && (currentAthlete ?? allAthletes?.[0] ?? athletes[0]) ? (
            <EventsView
              athlete={(currentAthlete ?? allAthletes?.[0] ?? athletes[0])!}
              athletes={allAthletes && allAthletes.length > 0 ? allAthletes : athletes}
              events={events}
              eventRsvps={eventRsvps}
              isCoach={true}
              todayIso={todayIso}
              coachingMode={coachingMode}
              trainingBands={allTrainingBands ?? trainingBands}
              teamName={teamName}
              onSaveRsvp={onSaveRsvp}
              onOpenNewEvent={onOpenNewEvent}
              onEditEvent={onEditEvent}
              onOpenRegistration={(meetId) => {
                setSelectedRegistrationMeetId(meetId);
                setCompeteSection('registration');
              }}
            />
          ) : (
            <ResultsManagerPanel
              athletes={athletes}
              results={results}
              vdotTable={vdotTable}
              seasonId={activeSeasonId ?? season?.id ?? 'season-2027-track'}
              todayIso={todayIso}
              coachingMode={coachingMode}
              enabledEvents={enabledEvents}
              onSaveResults={onSaveResults}
            />
          )}
        </div>
      )}
    </div>
  );
}
