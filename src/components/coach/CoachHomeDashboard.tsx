import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  Flag,
  Megaphone,
  MessageSquare,
  Search,
  Send,
  ShieldAlert,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AnnouncementRead,
  Athlete,
  CoachingMode,
  DisciplineId,
  EventRsvp,
  RosterJoinRequest,
  Season,
  TeamAnnouncement,
  TeamEvent,
  TrainingBand,
  Workout,
  WorkoutCategory,
  WorkoutLog,
} from '../../types/domain';
import { ALL_DISCIPLINES } from '../../lib/disciplines';
import { pickDefaultBandForJoinRequest } from '../../lib/joinRequests';
import {
  buildAdultCoachingSnapshot,
  buildCoachAlertsSummary,
  buildCoachWeekSnapshot,
  groupWorkoutLogsByDate,
  groupWorkoutLogsByRunner,
  resolveLogWorkoutSummary,
} from '../../engine/coachTools';
import { getMeetTypeLabel, resolveEventMeetType } from '../../engine/meets';
import { aggregateTeamBodyPartSoreness } from '../../engine/progress';
import {
  computeAnnouncementReceiptStats,
  isAnnouncementExpired,
} from '../../lib/announcements';
import { getBandDisplayName, getBandPillProps } from '../../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';
import { RunnerBodyMapSvg } from '../RunnerBodyMapSvg';

interface CoachHomeDashboardProps {
  season: Season | null;
  athletes: Athlete[];
  workouts: Workout[];
  workoutLogs: WorkoutLog[];
  events: TeamEvent[];
  eventRsvps?: EventRsvp[];
  announcements?: TeamAnnouncement[];
  announcementReads?: AnnouncementRead[];
  todayIso: string;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  teamName?: string;
  digestCopied?: boolean;
  onCopyDigest: () => void;
  onAcknowledgeInjuries: (logIds: string[]) => void;
  onSaveCoachFeedback?: (logId: string, feedback: string) => void;
  onOpenWeekInPlanner: (weekNum: number, openDate?: string, athleteId?: string) => void;
  onOpenMeetRegistration?: (meetId?: string) => void;
  onOpenGoalRaces?: () => void;
  onOpenAnnouncements?: () => void;
  onOpenAccountability?: () => void;
  onOpenNewEvent?: () => void;
  onOpenRoster?: () => void;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events') => void;
  joinRequests?: RosterJoinRequest[];
  onApproveJoinRequest?: (
    req: RosterJoinRequest,
    opts: {
      trainingGroup: string;
      disciplines?: DisciplineId[];
      manualVdot?: number | null;
      linkExistingAthleteId?: string | null;
    }
  ) => Promise<void> | void;
  onRejectJoinRequest?: (req: RosterJoinRequest) => Promise<void> | void;
}

function formatReadableDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function getCategoryPillClass(category: WorkoutCategory | null): string {
  if (!category) {
    return 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)]';
  }
  if (category === 'Race / Meet') {
    return 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] border-[var(--brand-accent)]/50';
  }
  if (
    category === 'Tempo' ||
    category === 'Progression' ||
    category === 'PPM' ||
    category === 'Fartlek' ||
    category === 'Intervals' ||
    category === 'Speed Endurance' ||
    category === 'Lactate Tolerance' ||
    category === 'Max Velocity / Flys' ||
    category === 'Block Starts / Accel' ||
    category === 'Hurdle Rhythm'
  ) {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35';
  }
  if (category === 'Off' || category === 'Recovery / XT') {
    return 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/30';
  }
  return 'bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)]';
}

export function CoachHomeDashboard({
  season,
  athletes,
  workouts,
  workoutLogs,
  events,
  eventRsvps = [],
  announcements = [],
  announcementReads = [],
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  teamName,
  digestCopied = false,
  onCopyDigest,
  onAcknowledgeInjuries,
  onSaveCoachFeedback,
  onOpenWeekInPlanner,
  onOpenMeetRegistration,
  onOpenGoalRaces,
  onOpenAnnouncements,
  onOpenAccountability,
  onOpenNewEvent,
  onOpenRoster,
  onOpenCalendarSubscribe,
  joinRequests = [],
  onApproveJoinRequest,
  onRejectJoinRequest,
}: CoachHomeDashboardProps) {
  const [joinBandDrafts, setJoinBandDrafts] = useState<Record<string, string>>({});
  const [joinBusyId, setJoinBusyId] = useState<string | null>(null);
  const isAdultMode = coachingMode === 'adult';
  const formatInjuryLabel = (flag: string) =>
    isAdultMode && flag === 'Pain - Need Trainer' ? 'Pain / Injured' : flag;
  const formatCompletionLabel = (status: string) =>
    isAdultMode && status === 'OYO Completed' ? 'Completed' : status;

  const alertsSectionRef = useRef<HTMLDivElement | null>(null);

  const athleteMap = useMemo(() => {
    const map = new Map<string, Athlete>();
    for (const a of athletes) map.set(a.id, a);
    return map;
  }, [athletes]);

  const weekSnapshot = useMemo(
    () =>
      buildCoachWeekSnapshot({
        workouts,
        events,
        eventRsvps,
        workoutLogs,
        athletes,
        todayIso,
        season,
        trainingBands,
        coachingMode,
      }),
    [workouts, events, eventRsvps, workoutLogs, athletes, todayIso, season, trainingBands, coachingMode]
  );

  const adultSnapshot = useMemo(
    () =>
      isAdultMode
        ? buildAdultCoachingSnapshot({
            workouts,
            events,
            workoutLogs,
            athletes,
            todayIso,
            season,
          })
        : null,
    [isAdultMode, workouts, events, workoutLogs, athletes, todayIso, season]
  );

  const alerts = useMemo(
    () =>
      buildCoachAlertsSummary({
        workoutLogs,
        athletes,
        todayIso,
      }),
    [workoutLogs, athletes, todayIso]
  );

  const teamSorenessCounts = useMemo(
    () => aggregateTeamBodyPartSoreness(workoutLogs, todayIso, 14),
    [workoutLogs, todayIso]
  );

  const publishedAnnouncements = useMemo(() => {
    return announcements
      .filter((a) => !isAnnouncementExpired(a))
      .slice()
      .sort((a, b) => {
        if (a.priority !== b.priority) {
          return a.priority === 'urgent' ? -1 : 1;
        }
        if (a.isPinned !== b.isPinned) {
          return a.isPinned ? -1 : 1;
        }
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [announcements]);

  const [alertTab, setAlertTab] = useState<'injuries' | 'messages'>(() =>
    alerts.unackedInjuries.length > 0
      ? 'injuries'
      : alerts.unrepliedMessages.length > 0
        ? 'messages'
        : 'injuries'
  );
  const [showBodyMap, setShowBodyMap] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Bottom Recent Athlete Logs filters & grouped expansion state
  const [searchTerm, setSearchTerm] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [injuryOnlyFilter, setInjuryOnlyFilter] = useState(false);
  const [bodyPartFilter, setBodyPartFilter] = useState<string | null>(null);
  const [logGroupMode, setLogGroupMode] = useState<'runner' | 'date'>(() =>
    isAdultMode ? 'runner' : 'date'
  );
  const [showAdultAnnouncements, setShowAdultAnnouncements] = useState(false);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [expandedRunners, setExpandedRunners] = useState<Record<string, boolean>>({});
  const [visibleDatesLimit, setVisibleDatesLimit] = useState(10);
  const [visibleRunnersLimit, setVisibleRunnersLimit] = useState(10);
  const [editingFeedbackId, setEditingFeedbackId] = useState<string | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState('');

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

  const dateGroups = useMemo(
    () => groupWorkoutLogsByDate(filteredLogs, workouts, athletes, trainingBands),
    [filteredLogs, workouts, athletes, trainingBands]
  );

  const runnerGroups = useMemo(
    () => groupWorkoutLogsByRunner(filteredLogs, athletes),
    [filteredLogs, athletes]
  );

  const visibleDateGroups = useMemo(
    () => dateGroups.slice(0, visibleDatesLimit),
    [dateGroups, visibleDatesLimit]
  );

  const visibleRunnerGroups = useMemo(
    () => runnerGroups.slice(0, visibleRunnersLimit),
    [runnerGroups, visibleRunnersLimit]
  );

  const effectiveLogGroupMode: 'runner' | 'date' = isAdultMode ? logGroupMode : 'date';

  const hasActiveNarrowFilter =
    Boolean(searchTerm.trim()) || injuryOnlyFilter || Boolean(bodyPartFilter);

  const isDateExpanded = (logDate: string) =>
    expandedDates[logDate] ?? hasActiveNarrowFilter;

  const isRunnerExpanded = (athleteId: string) =>
    expandedRunners[athleteId] ?? hasActiveNarrowFilter;

  const toggleDateExpanded = (logDate: string) => {
    setExpandedDates((prev) => ({
      ...prev,
      [logDate]: !(prev[logDate] ?? hasActiveNarrowFilter),
    }));
  };

  const toggleRunnerExpanded = (athleteId: string) => {
    setExpandedRunners((prev) => ({
      ...prev,
      [athleteId]: !(prev[athleteId] ?? hasActiveNarrowFilter),
    }));
  };

  const allVisibleExpanded =
    effectiveLogGroupMode === 'runner'
      ? visibleRunnerGroups.length > 0 &&
        visibleRunnerGroups.every((g) => isRunnerExpanded(g.athleteId))
      : visibleDateGroups.length > 0 &&
        visibleDateGroups.every((g) => isDateExpanded(g.logDate));

  const toggleExpandAllDates = () => {
    const target = !allVisibleExpanded;
    if (effectiveLogGroupMode === 'runner') {
      setExpandedRunners((prev) => {
        const next = { ...prev };
        for (const g of visibleRunnerGroups) {
          next[g.athleteId] = target;
        }
        return next;
      });
      return;
    }
    setExpandedDates((prev) => {
      const next = { ...prev };
      for (const g of visibleDateGroups) {
        next[g.logDate] = target;
      }
      return next;
    });
  };

  const focusAlertsTab = (tab: 'injuries' | 'messages') => {
    setAlertTab(tab);
    alertsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const participationPct =
    weekSnapshot.activeAthletesCount > 0
      ? Math.round(
          (weekSnapshot.loggedThisWeekAthletesCount / weekSnapshot.activeAthletesCount) * 100
        )
      : 0;

  return (
    <div className="space-y-4">
      {/* 1. Command Header & At-a-Glance KPI Snapshot */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
                {teamName || (isAdultMode ? 'Coaching Hub' : 'Coaching Command')}
              </h2>
              {isAdultMode ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-primary)] text-[var(--brand-on-primary)]">
                  {weekSnapshot.activeAthletesCount} Active Runners
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-primary)] text-[var(--brand-on-primary)]">
                  Week {weekSnapshot.weekNum} · {weekSnapshot.phase}
                </span>
              )}
              {weekSnapshot.weeksToState != null && !isAdultMode && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                  {weekSnapshot.weeksToState} wks to State
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isAdultMode
                ? `1-on-1 Roster · Week of ${formatReadableDate(weekSnapshot.mondayIso)}`
                : `${season?.name ?? 'Current Season'} · Week of ${formatReadableDate(weekSnapshot.mondayIso)}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onCopyDigest}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
            >
              {digestCopied ? (
                <Check className="w-3.5 h-3.5 text-[var(--emerald)]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              )}
              {digestCopied ? 'Digest Copied!' : 'Copy Digest'}
            </button>

            <button
              type="button"
              onClick={() => onOpenWeekInPlanner(weekSnapshot.weekNum, todayIso)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
            >
              <CalendarRange className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Open Planner
            </button>

            {onOpenCalendarSubscribe && (
              <button
                type="button"
                onClick={() => onOpenCalendarSubscribe('all')}
                title="Subscribe in Apple Calendar or Google Calendar"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Subscribe Calendar
              </button>
            )}

            {onOpenAnnouncements && (
              <button
                type="button"
                onClick={onOpenAnnouncements}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
              >
                <Megaphone className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Post Announcement
              </button>
            )}
          </div>
        </div>

        {joinRequests && joinRequests.length > 0 && (
          <section className="rounded-2xl border border-[var(--brand-primary)]/40 bg-[var(--gold-soft)]/50 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[var(--brand-primary)] dark:text-[var(--brand-accent)]" />
                <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                  Pending Roster Join Requests ({joinRequests.length})
                </h2>
              </div>
              {onOpenRoster && (
                <button
                  type="button"
                  onClick={onOpenRoster}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)] hover:underline"
                >
                  Review in Roster
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="space-y-2">
              {joinRequests.map((req) => {
                const selectedBand =
                  joinBandDrafts[req.id] ??
                  pickDefaultBandForJoinRequest(req.disciplines, trainingBands);
                const disciplineLabels = req.disciplines
                  .map((id) => ALL_DISCIPLINES.find((d) => d.id === id)?.shortLabel ?? id)
                  .join(', ');
                const isBusy = joinBusyId === req.id;
                return (
                  <div
                    key={req.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)]">
                          {req.firstName} {req.lastName}
                        </span>
                        {req.gradYear && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[10px] font-bold text-[var(--text-secondary)]">
                            &apos;{String(req.gradYear).slice(-2)}
                          </span>
                        )}
                        {req.gender && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[10px] font-bold text-[var(--text-secondary)]">
                            {req.gender}
                          </span>
                        )}
                        {disciplineLabels && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                            {disciplineLabels}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-muted)] truncate">{req.email}</p>
                      {req.notes && (
                        <p className="text-xs text-[var(--text-secondary)] italic">“{req.notes}”</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        aria-label={`Training group for ${req.firstName} ${req.lastName}`}
                        value={selectedBand}
                        disabled={isBusy}
                        onChange={(e) =>
                          setJoinBandDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {trainingBands.map((band) => (
                          <option key={band.id} value={band.id}>
                            {band.name}
                          </option>
                        ))}
                      </select>
                      {onApproveJoinRequest && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setJoinBusyId(req.id);
                            Promise.resolve(
                              onApproveJoinRequest(req, {
                                trainingGroup: selectedBand,
                                disciplines: req.disciplines,
                              })
                            )
                              .catch(() => undefined)
                              .finally(() =>
                                setJoinBusyId((curr) => (curr === req.id ? null : curr))
                              );
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Adding...' : 'Approve & Add'}</span>
                        </button>
                      )}
                      {onRejectJoinRequest && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setJoinBusyId(req.id);
                            Promise.resolve(onRejectJoinRequest(req))
                              .catch(() => undefined)
                              .finally(() =>
                                setJoinBusyId((curr) => (curr === req.id ? null : curr))
                              );
                          }}
                          title="Decline request"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] disabled:opacity-60 text-xs font-semibold text-[var(--text-secondary)] transition"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Decline</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 4 At-a-Glance KPI Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* KPI 1: Weekly Participation / Client Check-Ins */}
          <button
            type="button"
            onClick={() => onOpenAccountability?.()}
            className="text-left p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 hover:border-[var(--brand-accent)] transition space-y-1"
          >
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              <span>{isAdultMode ? 'Client Check-Ins' : 'Week Check-Ins'}</span>
              <Users className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {weekSnapshot.loggedThisWeekAthletesCount}/{weekSnapshot.activeAthletesCount}
              </span>
              {isAdultMode && adultSnapshot && adultSnapshot.quietClients.length > 0 ? (
                <span className="text-xs font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                  {adultSnapshot.quietClients.length} quiet 3+d
                </span>
              ) : (
                <span className="text-xs font-bold text-[var(--brand-accent)] tabular-nums">
                  {participationPct}% active
                </span>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              <strong>{weekSnapshot.loggedTodayCount}</strong> logged today
              {!isAdultMode ? ` · ${weekSnapshot.plannedDaysCount}/7 days planned` : ` · ${participationPct}% this week`}
            </p>
          </button>

          {/* KPI 2 (Adult): Next Week Plans | KPI 2 (HS): Injury Alerts */}
          {isAdultMode && adultSnapshot ? (
            <button
              type="button"
              onClick={() =>
                onOpenWeekInPlanner(
                  adultSnapshot.nextWeekNum,
                  adultSnapshot.nextMondayIso,
                  adultSnapshot.needsProgrammingClients[0]?.athlete.id
                )
              }
              className={`text-left p-3.5 rounded-xl border transition space-y-1 ${
                adultSnapshot.needsProgrammingClients.length > 0
                  ? 'border-amber-500/50 bg-amber-500/10 hover:border-amber-500'
                  : 'border-[var(--emerald)]/35 bg-[var(--emerald-soft)]/60 hover:border-[var(--emerald)]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                <span>Next Week Plans</span>
                <CalendarRange
                  className={`w-3.5 h-3.5 ${
                    adultSnapshot.needsProgrammingClients.length > 0
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-[var(--emerald)]'
                  }`}
                />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`text-xl font-extrabold tabular-nums ${
                    adultSnapshot.needsProgrammingClients.length > 0
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-[var(--emerald)]'
                  }`}
                >
                  {adultSnapshot.needsProgrammingClients.length > 0
                    ? `${adultSnapshot.needsProgrammingClients.length} Need Plan`
                    : 'All Planned'}
                </span>
                <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                  Wk of {adultSnapshot.nextMondayIso.slice(5)}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">
                {adultSnapshot.needsProgrammingClients.length > 0
                  ? `Next up: ${adultSnapshot.needsProgrammingClients
                      .slice(0, 2)
                      .map((c) => c.athlete.firstName)
                      .join(', ')}`
                  : 'Every active runner has next week scheduled'}
              </p>
            </button>
          ) : null}

          {/* KPI: Injury & Soreness Alerts (Shown as Tile 3 in Adult, Tile 2 in HS) */}
          <button
            type="button"
            onClick={() => focusAlertsTab('injuries')}
            className={`text-left p-3.5 rounded-xl border transition space-y-1 ${
              alerts.unackedInjuries.length > 0
                ? 'border-[var(--rose)]/45 bg-[var(--rose-soft)]/70 hover:border-[var(--rose)]'
                : 'border-[var(--emerald)]/35 bg-[var(--emerald-soft)]/60 hover:border-[var(--emerald)]'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              <span>{isAdultMode ? 'Pain / Injury Alerts' : 'Injury Alerts'}</span>
              <ShieldAlert
                className={`w-3.5 h-3.5 ${
                  alerts.unackedInjuries.length > 0 ? 'text-[var(--rose)]' : 'text-[var(--emerald)]'
                }`}
              />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className={`text-xl font-extrabold tabular-nums ${
                  alerts.unackedInjuries.length > 0 ? 'text-[var(--rose)]' : 'text-[var(--emerald)]'
                }`}
              >
                {alerts.unackedInjuries.length > 0 ? alerts.unackedInjuries.length : 'All Clear'}
              </span>
              {alerts.mileageSpikeAthletes.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-300">
                  <TrendingUp className="w-3 h-3" /> {alerts.mileageSpikeAthletes.length} spike
                </span>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {alerts.unackedInjuries.length > 0
                ? isAdultMode
                  ? 'Unacknowledged flags needing coach review'
                  : 'Unacknowledged flags needing trainer/coach review'
                : 'Zero unacknowledged soreness or pain flags'}
            </p>
          </button>

          {/* KPI 3/4: Athlete Messages / Runner Notes */}
          <button
            type="button"
            onClick={() => focusAlertsTab('messages')}
            className={`text-left p-3.5 rounded-xl border transition space-y-1 ${
              alerts.unrepliedMessages.length > 0
                ? 'border-[var(--brand-accent)]/55 bg-[var(--gold-soft)]/50 hover:border-[var(--brand-accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-input)]/70 hover:border-[var(--brand-accent)]'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              <span>{isAdultMode ? 'Runner Notes' : 'Athlete Messages'}</span>
              <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {alerts.unrepliedMessages.length}
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                awaiting reply
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {alerts.recentMessagesCount} total log notes in last 7 days
            </p>
          </button>

          {/* KPI 4 (HS Only): Next Meet */}
          {!isAdultMode && (
            <button
              type="button"
              onClick={() => {
                if (weekSnapshot.nextMeet && onOpenMeetRegistration) {
                  onOpenMeetRegistration(weekSnapshot.nextMeet.id);
                } else {
                  onOpenNewEvent?.();
                }
              }}
              className="text-left p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 hover:border-[var(--brand-accent)] transition space-y-1"
            >
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                <span>Next Meet</span>
                <Flag className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              </div>
              {weekSnapshot.nextMeet ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                      {weekSnapshot.nextMeet.title}
                    </span>
                    <span className="shrink-0 text-xs font-extrabold text-[var(--brand-accent)] tabular-nums">
                      {weekSnapshot.daysUntilNextMeet === 0
                        ? 'Today'
                        : `In ${weekSnapshot.daysUntilNextMeet}d`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] truncate">
                    {weekSnapshot.nextMeet.eventDate} ·{' '}
                    {getMeetTypeLabel(resolveEventMeetType(weekSnapshot.nextMeet))} ·{' '}
                    <strong>{weekSnapshot.nextMeetEnteredCount}</strong> entered
                  </p>
                </>
              ) : (
                <>
                  <span className="block text-sm font-bold text-[var(--text-secondary)]">
                    None Scheduled
                  </span>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Click to add upcoming meet
                  </p>
                </>
              )}
            </button>
          )}
        </div>
      </section>

      {/* 2. Snapshot of the Week (Adult: Multi-Runner Schedule + Client Pulse | HS: Team Week Strip) */}
      {isAdultMode && adultSnapshot ? (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[var(--brand-accent)]" />
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                This Week Across Your Roster
              </h3>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {adultSnapshot.mondayIso} to {adultSnapshot.sundayIso}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenWeekInPlanner(adultSnapshot.weekNum, todayIso)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-accent)] hover:underline"
            >
              Open 1-on-1 Planner <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {adultSnapshot.days.map((day) => (
              <button
                key={day.date}
                type="button"
                onClick={() => onOpenWeekInPlanner(adultSnapshot.weekNum, day.date)}
                className={`text-left p-2.5 rounded-xl border transition flex flex-col justify-between min-h-[96px] ${
                  day.isToday
                    ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]/45 ring-1 ring-[var(--brand-accent)]/30'
                    : day.isPast
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-input)]/45 opacity-85 hover:opacity-100 hover:border-[var(--brand-accent)]/60'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-input)]/80 hover:border-[var(--brand-accent)]'
                }`}
              >
                <div className="space-y-1.5 w-full">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">
                      {day.dayLabel}{' '}
                      <span className="font-semibold text-[var(--text-muted)] tabular-nums">
                        {day.shortDate}
                      </span>
                    </span>
                    {day.isToday && (
                      <span className="px-1.5 py-0 rounded-full text-[9px] font-extrabold uppercase bg-[var(--brand-primary)] text-[var(--brand-accent)]">
                        Today
                      </span>
                    )}
                  </div>

                  {day.goalRaces.length > 0 && (
                    <div className="px-1.5 py-0.5 rounded-md bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[10px] font-bold truncate">
                      {day.goalRaces[0].title}
                    </div>
                  )}

                  <p className="text-xs font-bold text-[var(--text-primary)] tabular-nums">
                    {day.scheduledRunnersCount} scheduled
                  </p>
                  {day.keyWorkoutsCount > 0 && (
                    <span className="inline-block px-1.5 py-0 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold tabular-nums">
                      {day.keyWorkoutsCount} key session{day.keyWorkoutsCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                <div className="pt-1.5 mt-1 border-t border-[var(--border-subtle)]/70 flex items-center justify-between text-[10px] text-[var(--text-muted)] w-full tabular-nums">
                  <span>{day.loggedCount} logged</span>
                  {day.injuryAlertCount > 0 && (
                    <span
                      className="w-2 h-2 rounded-full bg-[var(--rose)]"
                      title={`${day.injuryAlertCount} pain alert(s)`}
                    />
                  )}
                </div>
              </button>
            ))}
          </div>

          {/* Client Roster Pulse */}
          {adultSnapshot.clients.length > 0 && (
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                <span>Client Roster Pulse ({adultSnapshot.clients.length})</span>
                <span>Current Week Volume &amp; Attention Queue</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[260px] lg:max-h-[360px] overflow-y-auto pr-0.5">
                {adultSnapshot.clients.map((row) => {
                  const pill = getBandPillProps(row.athlete.trainingGroup, trainingBands);
                  return (
                    <div
                      key={row.athlete.id}
                      className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {row.athlete.displayName}
                          </span>
                          <span
                            style={pill.style}
                            className={`text-[10px] font-bold px-1.5 py-0 rounded-full border ${pill.className}`}
                          >
                            {getBandDisplayName(row.athlete.trainingGroup, trainingBands)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                          <span>
                            {row.loggedThisWeekCount}/{row.plannedThisWeekCount} runs ·{' '}
                            <strong>{row.thisWeekMiles} mi</strong>
                          </span>
                          {row.hasUnackedInjury && (
                            <span className="px-1.5 py-0 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] font-bold text-[10px]">
                              Pain Flag
                            </span>
                          )}
                          {row.needsProgramming && (
                            <span className="px-1.5 py-0 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                              Needs Next Wk Plan
                            </span>
                          )}
                          {row.isQuiet && (
                            <span className="px-1.5 py-0 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] font-semibold text-[10px]">
                              {row.daysSinceLastLog == null
                                ? 'No logs yet'
                                : `Quiet ${row.daysSinceLastLog}d`}
                            </span>
                          )}
                          {row.nextGoalRace && row.weeksToGoalRace != null && (
                            <span className="text-[10px] text-[var(--brand-accent)] font-semibold truncate">
                              {row.nextGoalRace.title} ({row.weeksToGoalRace}w)
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onOpenWeekInPlanner(
                            row.needsProgramming ? adultSnapshot.nextWeekNum : adultSnapshot.weekNum,
                            undefined,
                            row.athlete.id
                          )
                        }
                        className="shrink-0 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-[11px] font-bold text-[var(--text-primary)]"
                      >
                        Plan
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[var(--brand-accent)]" />
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Snapshot of the Week
              </h3>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {weekSnapshot.mondayIso} to {weekSnapshot.sundayIso}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenWeekInPlanner(weekSnapshot.weekNum, todayIso)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-accent)] hover:underline"
            >
              Edit Full Week <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {weekSnapshot.days.map((day) => (
              <button
                key={day.date}
                type="button"
                onClick={() => onOpenWeekInPlanner(weekSnapshot.weekNum, day.date)}
                className={`text-left p-2.5 rounded-xl border transition flex flex-col justify-between min-h-[118px] ${
                  day.isToday
                    ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]/45 ring-1 ring-[var(--brand-accent)]/30'
                    : day.isPast
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-input)]/45 opacity-85 hover:opacity-100 hover:border-[var(--brand-accent)]/60'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-input)]/80 hover:border-[var(--brand-accent)]'
                }`}
              >
                <div className="space-y-1.5 w-full">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">
                      {day.dayLabel}{' '}
                      <span className="font-semibold text-[var(--text-muted)] tabular-nums">
                        {day.shortDate}
                      </span>
                    </span>
                    {day.isToday && (
                      <span className="px-1.5 py-0 rounded-full text-[9px] font-extrabold uppercase bg-[var(--brand-primary)] text-[var(--brand-accent)]">
                        Today
                      </span>
                    )}
                  </div>

                  {day.events.length > 0 && (
                    <div className="px-1.5 py-0.5 rounded-md bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[10px] font-bold truncate">
                      {day.events[0].title}
                    </div>
                  )}

                  {day.category ? (
                    <span
                      className={`inline-block max-w-full truncate px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${getCategoryPillClass(day.category)}`}
                    >
                      {day.category}
                    </span>
                  ) : (
                    <span className="inline-block px-1.5 py-0.5 rounded-md border border-dashed border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                      Unscheduled
                    </span>
                  )}

                  {day.headline && day.headline !== String(day.category ?? '') && (
                    <p className="text-[11px] font-semibold text-[var(--text-primary)] line-clamp-2 leading-snug">
                      {day.headline}
                    </p>
                  )}
                </div>

                <div className="pt-2 mt-1 border-t border-[var(--border-subtle)]/70 flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] w-full">
                  <span className="truncate">
                    {day.workout
                      ? day.isOyo
                        ? 'OYO'
                        : day.practiceTime || day.location || 'Planned'
                      : 'Tap to plan'}
                  </span>
                  <span className="shrink-0 inline-flex items-center gap-1 tabular-nums font-semibold">
                    {day.injuryAlertCount > 0 && (
                      <span
                        className="w-2 h-2 rounded-full bg-[var(--rose)]"
                        title={`${day.injuryAlertCount} injury alert(s)`}
                      />
                    )}
                    {day.loggedCount > 0 ? `${day.loggedCount}` : ''}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 3. Two-Column Action Row: Alerts & Messages | Published Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4" ref={alertsSectionRef}>
        {/* Left: Injury Alerts & Athlete Messages */}
        <section className="lg:col-span-7 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
              <button
                type="button"
                onClick={() => setAlertTab('injuries')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition ${
                  alertTab === 'injuries'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Injury Alerts ({alerts.unackedInjuries.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertTab('messages')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition ${
                  alertTab === 'messages'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                {isAdultMode ? 'Runner Notes' : 'Messages'} ({alerts.unrepliedMessages.length})
              </button>
            </div>

            {alertTab === 'injuries' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowBodyMap((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                >
                  <Activity className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {showBodyMap ? 'Hide Heat Map' : 'Heat Map'}
                </button>
                {alerts.unackedInjuries.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onAcknowledgeInjuries(alerts.unackedInjuries.map((l) => l.id))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Acknowledge All
                  </button>
                )}
              </div>
            )}
          </div>

          {alertTab === 'injuries' ? (
            <div className="space-y-2.5">
              {showBodyMap && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      14-Day &amp; Open Team Soreness Zones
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

              {alerts.mileageSpikeAthletes.length > 0 && (
                <div className="p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-700 dark:text-amber-300 font-semibold">
                    <TrendingUp className="w-3.5 h-3.5 inline mr-1" />
                    <strong>{alerts.mileageSpikeAthletes.length}</strong>{' '}
                    {isAdultMode ? 'runner(s)' : 'athlete(s)'} jumped &gt;20% weekly mileage:{' '}
                    {alerts.mileageSpikeAthletes
                      .slice(0, 3)
                      .map((r) => `${r.athlete.displayName} (+${r.jumpPct}%)`)
                      .join(', ')}
                  </span>
                  {onOpenAccountability && (
                    <button
                      type="button"
                      onClick={onOpenAccountability}
                      className="font-bold text-[var(--brand-accent)] hover:underline"
                    >
                      Inspect
                    </button>
                  )}
                </div>
              )}

              {alerts.unackedInjuries.length === 0 ? (
                <p className="text-xs text-[var(--emerald)] bg-[var(--emerald-soft)] px-3 py-2.5 rounded-xl font-medium">
                  All clear — zero unacknowledged soreness or injury alerts.
                </p>
              ) : (
                <div className="space-y-2 max-h-[300px] lg:max-h-[440px] overflow-y-auto pr-0.5">
                  {alerts.unackedInjuries.map((item) => {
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
                            <span className="text-xs text-[var(--text-secondary)]">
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
            </div>
          ) : (
            <div className="space-y-2 max-h-[320px] lg:max-h-[440px] overflow-y-auto pr-0.5">
              {alerts.unrepliedMessages.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] bg-[var(--bg-input)] px-3 py-3 rounded-xl">
                  No unanswered {isAdultMode ? 'runner notes' : 'athlete messages'} from the last 7 days.
                </p>
              ) : (
                alerts.unrepliedMessages.map((item) => {
                  const ath = athleteMap.get(item.athleteId);
                  const pill = getBandPillProps(item.trainingGroup, trainingBands);
                  const draftVal = replyDrafts[item.id] ?? '';
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--text-primary)]">
                            {ath?.displayName ?? item.athleteId}
                          </span>
                          <span
                            style={pill.style}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                          >
                            {getBandDisplayName(item.trainingGroup, trainingBands)}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {item.logDate}
                          </span>
                        </div>
                        {item.injuryFlag !== 'None' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--rose-soft)] text-[var(--rose)]">
                            {formatInjuryLabel(item.injuryFlag)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] italic">
                        &ldquo;{item.notes}&rdquo;
                      </p>
                      {onSaveCoachFeedback && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftVal}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && draftVal.trim()) {
                                e.preventDefault();
                                onSaveCoachFeedback(item.id, draftVal.trim());
                                setReplyDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[item.id];
                                  return next;
                                });
                              }
                            }}
                            placeholder="Write quick reply / feedback..."
                            className="flex-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                          />
                          <button
                            type="button"
                            disabled={!draftVal.trim()}
                            onClick={() => {
                              if (!draftVal.trim()) return;
                              onSaveCoachFeedback(item.id, draftVal.trim());
                              setReplyDrafts((prev) => {
                                const next = { ...prev };
                                delete next[item.id];
                                return next;
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-45"
                          >
                            <Send className="w-3 h-3" /> Reply
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* Right: Upcoming Goal Races (Adult) + Still-Published Announcements */}
        <div className="lg:col-span-5 space-y-4">
          {isAdultMode && adultSnapshot && (
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-2">
                  <Flag className="w-4 h-4 text-[var(--brand-accent)]" />
                  Upcoming Goal Races ({adultSnapshot.upcomingGoalRaces.length})
                </h3>
                <div className="flex items-center gap-2">
                  {onOpenGoalRaces && (
                    <button
                      type="button"
                      onClick={onOpenGoalRaces}
                      className="text-xs font-bold text-[var(--brand-accent)] hover:underline"
                    >
                      Manage Races
                    </button>
                  )}
                  {onOpenNewEvent && (
                    <button
                      type="button"
                      onClick={onOpenNewEvent}
                      className="px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold"
                    >
                      + Add Race
                    </button>
                  )}
                </div>
              </div>

              {adultSnapshot.upcomingGoalRaces.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No upcoming client goal races scheduled yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-[250px] overflow-y-auto pr-0.5">
                  {adultSnapshot.upcomingGoalRaces.slice(0, 6).map(({ event: evt, athlete, weeksUntil }) => {
                    const pill = athlete
                      ? getBandPillProps(athlete.trainingGroup, trainingBands)
                      : null;
                    return (
                      <div
                        key={evt.id}
                        className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/75 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {evt.title}
                          </span>
                          <span className="shrink-0 text-[11px] font-extrabold text-[var(--brand-accent)] tabular-nums">
                            {weeksUntil === 0 ? 'This week' : `${weeksUntil}w out`}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                          <span className="font-semibold">
                            {athlete ? athlete.displayName : 'Shared Race'}
                          </span>
                          {athlete && pill && (
                            <span
                              style={pill.style}
                              className={`text-[10px] font-bold px-1.5 py-0 rounded-full border ${pill.className}`}
                            >
                              {getBandDisplayName(athlete.trainingGroup, trainingBands)}
                            </span>
                          )}
                          {evt.raceDistance && <span>· {evt.raceDistance}</span>}
                          {evt.goalTime && (
                            <span className="px-1.5 py-0 rounded-full bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold text-[10px] tabular-nums">
                              Goal {evt.goalTime}
                            </span>
                          )}
                          <span className="text-[var(--text-muted)] tabular-nums ml-auto">
                            {evt.eventDate}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isAdultMode && publishedAnnouncements.length === 0) {
                    setShowAdultAnnouncements((v) => !v);
                  }
                }}
                className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-2 text-left"
              >
                <Megaphone className="w-4 h-4 text-[var(--brand-accent)]" />
                Published Announcements ({publishedAnnouncements.length})
              </button>
              {onOpenAnnouncements && (
                <button
                  type="button"
                  onClick={onOpenAnnouncements}
                  className="text-xs font-bold text-[var(--brand-accent)] hover:underline"
                >
                  Manage / Post
                </button>
              )}
            </div>

            {(!isAdultMode || publishedAnnouncements.length > 0 || showAdultAnnouncements) && (
              <>
                {publishedAnnouncements.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-4 text-center space-y-2">
                    <p className="text-xs text-[var(--text-muted)]">
                      No active published announcements right now.
                    </p>
                    {onOpenAnnouncements && (
                      <button
                        type="button"
                        onClick={onOpenAnnouncements}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold hover:border-[var(--brand-accent)]"
                      >
                        <Megaphone className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        Create Announcement
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[320px] lg:max-h-[440px] overflow-y-auto pr-0.5">
                    {publishedAnnouncements.map((ann) => {
                      const stats = computeAnnouncementReceiptStats(ann.id, announcementReads);
                      const audienceLabel =
                        ann.targetGroups.length === 0
                          ? isAdultMode
                            ? 'All Runners'
                            : 'All Team'
                          : ann.targetGroups
                              .map((gid) => getBandDisplayName(gid, trainingBands))
                              .join(', ');
                      return (
                        <article
                          key={ann.id}
                          className={`p-3 rounded-xl border space-y-1 ${
                            ann.priority === 'urgent'
                              ? 'border-[var(--rose)]/45 bg-[var(--rose-soft)]/50'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-input)]/75'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {ann.priority === 'urgent' && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-[var(--rose)] text-white">
                                  Urgent
                                </span>
                              )}
                              {ann.isPinned && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                                  Pinned
                                </span>
                              )}
                              <h4 className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {ann.title}
                              </h4>
                            </div>
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums shrink-0">
                              {stats.openedCount} opened
                            </span>
                          </div>
                          {ann.body && (
                            <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                              {ann.body}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] pt-0.5">
                            <span>Audience: {audienceLabel}</span>
                            <span>
                              {ann.expiresAt ? `Expires ${ann.expiresAt.slice(0, 10)}` : 'No expiry'}
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      {/* 4. Bottom Section: Recent Athlete Logs (HS: Combined by Date | Adult: By Runner or By Date) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--brand-accent)]" />
            <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              {isAdultMode
                ? effectiveLogGroupMode === 'runner'
                  ? 'Recent Runner Logs by Client'
                  : 'Recent Runner Logs by Workout Date'
                : 'Recent Athlete Logs by Workout Date'}
            </h3>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {effectiveLogGroupMode === 'runner'
                ? `(${runnerGroups.length} runners · ${filteredLogs.length} entries)`
                : `(${dateGroups.length} dates · ${filteredLogs.length} entries)`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdultMode && (
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
                {(
                  [
                    { id: 'runner', label: 'By Runner' },
                    { id: 'date', label: 'By Date' },
                  ] as const
                ).map((modeOpt) => (
                  <button
                    key={modeOpt.id}
                    type="button"
                    onClick={() => setLogGroupMode(modeOpt.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                      effectiveLogGroupMode === modeOpt.id
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {modeOpt.label}
                  </button>
                ))}
              </div>
            )}

            {(effectiveLogGroupMode === 'runner'
              ? visibleRunnerGroups.length > 0
              : visibleDateGroups.length > 0) && (
              <button
                type="button"
                onClick={toggleExpandAllDates}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                {allVisibleExpanded ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" /> Collapse All
                  </>
                ) : (
                  <>
                    <ChevronRight className="w-3.5 h-3.5" /> Expand All
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Inline Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                isAdultMode
                  ? 'Filter runner, note, or body part...'
                  : 'Filter athlete, note, or body part...'
              }
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
            />
          </div>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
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
            className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
          >
            <option value="ALL">All Gender</option>
            <option value="F">{isAdultMode ? 'Women' : 'Girls'}</option>
            <option value="M">{isAdultMode ? 'Men' : 'Boys'}</option>
          </select>

          <button
            type="button"
            onClick={() => setInjuryOnlyFilter((v) => !v)}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border ${
              injuryOnlyFilter
                ? 'bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]'
                : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            Flags Only
          </button>

          {bodyPartFilter && (
            <button
              type="button"
              onClick={() => setBodyPartFilter(null)}
              className="px-2.5 py-1.5 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/50 text-xs font-semibold text-[var(--text-primary)]"
            >
              Zone: {bodyPartFilter} ×
            </button>
          )}
        </div>

        {/* Grouped Runner or Workout Date Cards */}
        {(() => {
          const renderLogRow = (log: WorkoutLog, opts: { showRunnerIdentity: boolean }) => {
            const ath = athleteMap.get(log.athleteId);
            const pill = getBandPillProps(log.trainingGroup, trainingBands);
            const isEditingFeedback = editingFeedbackId === log.id;
            const individualWorkout = isAdultMode
              ? resolveLogWorkoutSummary(log, workouts, trainingBands)
              : null;

            return (
              <div key={log.id} className="p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {opts.showRunnerIdentity ? (
                        <>
                          <span className="text-sm font-bold text-[var(--text-primary)]">
                            {ath?.displayName ?? log.athleteId}
                          </span>
                          <span
                            style={pill.style}
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                          >
                            {getBandDisplayName(log.trainingGroup, trainingBands)}
                          </span>
                        </>
                      ) : (
                        <span className="text-xs font-bold text-[var(--text-primary)] tabular-nums">
                          {formatReadableDate(log.logDate)}
                        </span>
                      )}
                      {individualWorkout && (
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${getCategoryPillClass(
                            individualWorkout.category
                          )}`}
                        >
                          {individualWorkout.title}
                        </span>
                      )}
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--brand-accent)]"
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
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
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
          };

          if (effectiveLogGroupMode === 'runner') {
            if (visibleRunnerGroups.length === 0) {
              return <p className="text-xs text-[var(--text-muted)] py-3">No matching runner logs found.</p>;
            }

            return (
              <div className="space-y-2.5">
                {visibleRunnerGroups.map((group) => {
                  const expanded = isRunnerExpanded(group.athleteId);
                  const bandId = group.athlete?.trainingGroup ?? group.logs[0]?.trainingGroup ?? 'Blue';
                  const pill = getBandPillProps(bandId, trainingBands);
                  return (
                    <div
                      key={group.athleteId}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/45 overflow-hidden"
                    >
                      <div className="p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-input)]/70">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold text-[var(--text-primary)]">
                              {group.athlete?.displayName ?? group.athleteId}
                            </span>
                            <span
                              style={pill.style}
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}
                            >
                              {getBandDisplayName(bandId, trainingBands)}
                            </span>
                            <span className="text-xs text-[var(--text-muted)] tabular-nums">
                              Latest: {formatReadableDate(group.latestLogDate)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                            <span>
                              <strong>{group.logCount}</strong> logs ({group.completedCount} completed
                              {group.modifiedOrXtCount > 0 ? ` · ${group.modifiedOrXtCount} mod/XT` : ''}
                              {group.missedCount > 0 ? ` · ${group.missedCount} missed/rest` : ''})
                            </span>
                            {group.totalMiles > 0 && <span>{group.totalMiles} mi total</span>}
                            {group.avgMinutes != null && <span>avg {group.avgMinutes} min</span>}
                            {group.avgRpe != null && <span>avg RPE {group.avgRpe}/10</span>}
                            {group.notesCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[var(--brand-accent)] font-semibold">
                                <MessageSquare className="w-3 h-3" /> {group.notesCount} note
                                {group.notesCount === 1 ? '' : 's'}
                              </span>
                            )}
                            {group.injuryCount > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] font-bold text-[11px]">
                                <AlertTriangle className="w-3 h-3" /> {group.injuryCount} flag
                                {group.injuryCount === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleRunnerExpanded(group.athleteId)}
                          aria-expanded={expanded}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)]"
                        >
                          {expanded ? (
                            <>
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                              Collapse
                            </>
                          ) : (
                            <>
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                              Expand Logs ({group.logs.length})
                            </>
                          )}
                        </button>
                      </div>

                      {expanded && (
                        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] bg-[var(--bg-card)]">
                          {group.logs.map((log) => renderLogRow(log, { showRunnerIdentity: false }))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {runnerGroups.length > visibleRunnersLimit && (
                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleRunnersLimit((v) => v + 10)}
                      className="px-4 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)]"
                    >
                      Show More Runners ({runnerGroups.length - visibleRunnersLimit} more)
                    </button>
                  </div>
                )}
              </div>
            );
          }

          if (visibleDateGroups.length === 0) {
            return (
              <p className="text-xs text-[var(--text-muted)] py-3">
                {isAdultMode ? 'No matching runner logs found.' : 'No matching athlete logs found.'}
              </p>
            );
          }

          return (
            <div className="space-y-2.5">
              {visibleDateGroups.map((group) => {
                const expanded = isDateExpanded(group.logDate);
                return (
                  <div
                    key={group.logDate}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/45 overflow-hidden"
                  >
                    <div className="p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-input)]/70">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                            {formatReadableDate(group.logDate)}
                          </span>
                          {group.logDate === todayIso && (
                            <span className="px-1.5 py-0 rounded-full text-[10px] font-extrabold bg-[var(--brand-primary)] text-[var(--brand-accent)]">
                              Today
                            </span>
                          )}
                          {!isAdultMode && (
                            <>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${getCategoryPillClass(
                                  group.workout?.workoutCategory ?? null
                                )}`}
                              >
                                {group.workoutLabel}
                              </span>
                              {group.workoutHeadline && group.workoutHeadline !== group.workoutLabel && (
                                <span className="text-xs font-semibold text-[var(--text-secondary)] truncate max-w-md">
                                  {group.workoutHeadline}
                                </span>
                              )}
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                          <span>
                            <strong>{group.athleteCount}</strong>{' '}
                            {isAdultMode
                              ? group.athleteCount === 1
                                ? 'runner'
                                : 'runners'
                              : group.athleteCount === 1
                                ? 'athlete'
                                : 'athletes'}{' '}
                            logged
                          </span>
                          <span>
                            {group.completedCount} completed
                            {group.modifiedOrXtCount > 0 ? ` · ${group.modifiedOrXtCount} mod/XT` : ''}
                            {group.missedCount > 0 ? ` · ${group.missedCount} missed/rest` : ''}
                          </span>
                          {group.totalMiles > 0 && (
                            <span>
                              {group.totalMiles} mi total
                              {group.avgMiles != null ? ` (avg ${group.avgMiles} mi)` : ''}
                            </span>
                          )}
                          {group.avgMinutes != null && <span>avg {group.avgMinutes} min</span>}
                          {group.avgRpe != null && <span>avg RPE {group.avgRpe}/10</span>}
                          {group.notesCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[var(--brand-accent)] font-semibold">
                              <MessageSquare className="w-3 h-3" /> {group.notesCount} note
                              {group.notesCount === 1 ? '' : 's'}
                            </span>
                          )}
                          {group.injuryCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] font-bold text-[11px]">
                              <AlertTriangle className="w-3 h-3" /> {group.injuryCount} flag
                              {group.injuryCount === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleDateExpanded(group.logDate)}
                        aria-expanded={expanded}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)]"
                      >
                        {expanded ? (
                          <>
                            <ChevronDown className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                            Collapse
                          </>
                        ) : (
                          <>
                            <ChevronRight className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                            Expand {isAdultMode ? 'Runners' : 'Athletes'} ({group.logs.length})
                          </>
                        )}
                      </button>
                    </div>

                    {expanded && (
                      <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] bg-[var(--bg-card)]">
                        {group.logs.map((log) => renderLogRow(log, { showRunnerIdentity: true }))}
                      </div>
                    )}
                  </div>
                );
              })}

              {dateGroups.length > visibleDatesLimit && (
                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleDatesLimit((v) => v + 10)}
                    className="px-4 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)]"
                  >
                    Show Older Workout Dates ({dateGroups.length - visibleDatesLimit} more)
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </section>
    </div>
  );
}
