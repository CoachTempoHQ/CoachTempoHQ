import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  Flag,
  KeyRound,
  LayoutDashboard,
  Megaphone,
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
  RosterJoinRequest,
  Routine,
  Season,
  TeamAnnouncement,
  TeamEvent,
  TeamInviteCode,
  TeamLevel,
  TenantWorkoutType,
  TrainingBand,
  VdotEntry,
  VolumeUnit,
  Workout,
  WorkoutLog,
} from '../types/domain';
import { getDisciplineMeta } from '../lib/disciplines';
import { generateWeeklyTeamDigest } from '../engine/coachTools';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import { AccountabilityMatrix } from '../components/coach/AccountabilityMatrix';
import { TracksideSplitSheet } from '../components/coach/TracksideSplitSheet';
import { WeeklyWorkoutPlanner } from '../components/coach/WeeklyWorkoutPlanner';
import { MonthlyPlanCalendar } from '../components/coach/MonthlyPlanCalendar';
import { AdultWeeklyPlanner } from '../components/coach/AdultWeeklyPlanner';
import { ResultsManagerPanel } from '../components/coach/ResultsManagerPanel';
import { RosterManagerPanel } from '../components/coach/RosterManagerPanel';
import { AnnouncementsManagerPanel } from '../components/coach/AnnouncementsManagerPanel';
import { MeetRegistrationSheet } from '../components/coach/MeetRegistrationSheet';
import { CoachHomeDashboard } from '../components/coach/CoachHomeDashboard';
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
  defaultVolumeUnit?: VolumeUnit;
  scopedDisciplines?: DisciplineId[];
  coachScopeControl?: {
    assignedDisciplines: DisciplineId[];
    showAll: boolean;
    isLocked: boolean;
    onToggleShowAll: (showAll: boolean) => void;
  };
  coachingMode?: CoachingMode;
  teamLevel?: TeamLevel;
  teamName?: string;
  coachDisplayName?: string;
  announcements?: TeamAnnouncement[];
  announcementReads?: AnnouncementRead[];
  practiceLocations?: string[];
  practiceTimes?: string[];
  isAdmin?: boolean;
  athleteLimit?: number | null;
  isBillingReadOnly?: boolean;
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
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events', initialChoice?: string) => void;
  onUpdateAthlete: (athlete: Athlete) => void;
  onAddAthlete?: (athlete: Athlete) => void;
  onImportAthletes?: (payload: { created: Athlete[]; updated: Athlete[] }) => void;
  onDeleteAthlete?: (athlete: Athlete) => void;
  onSaveCoach?: (coach: Coach) => void;
  onPromoteAthleteToCoach?: (
    athlete: Athlete,
    roleTitle: string,
    email: string
  ) => Promise<void> | void;
  onDemoteCoachToAthlete?: (coach: Coach) => Promise<void> | void;
  onSaveInviteCode: (invite: TeamInviteCode) => void;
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
  defaultVolumeUnit = 'min',
  scopedDisciplines,
  coachScopeControl,
  coachingMode = 'high_school',
  teamLevel = 'high_school',
  teamName,
  coachDisplayName = 'Coach',
  announcements = [],
  announcementReads = [],
  practiceLocations,
  practiceTimes,
  isAdmin = false,
  athleteLimit = null,
  isBillingReadOnly = false,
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
  onOpenCalendarSubscribe,
  onUpdateAthlete,
  onAddAthlete,
  onImportAthletes,
  onDeleteAthlete,
  onSaveCoach,
  onPromoteAthleteToCoach,
  onDemoteCoachToAthlete,
  onSaveInviteCode,
  joinRequests = [],
  onApproveJoinRequest,
  onRejectJoinRequest,
  onSaveAnnouncement,
  onDeleteAnnouncement,
}: CoachViewProps) {
  const isAdultMode = coachingMode === 'adult';
  const [subtab, setSubtab] = useState<CoachSubtab>(activeSubtab ?? initialSubtab ?? 'home');
  const [homeSection, setHomeSection] = useState<'feed' | 'announcements'>(initialHomeView ?? 'feed');
  const [planSection, setPlanSection] = useState<'planner' | 'monthly' | 'splits'>('planner');
  const [monthlyJump, setMonthlyJump] = useState<{
    weekNum: number;
    openDate?: string;
    athleteId?: string;
    nonce: number;
  } | null>(null);
  const [teamSection, setTeamSection] = useState<'roster' | 'accountability'>('roster');
  const [competeSection, setCompeteSection] = useState<'registration' | 'meets' | 'results'>(() =>
    coachingMode === 'high_school' && onSaveRsvp ? 'registration' : 'results'
  );
  const [selectedRegistrationMeetId, setSelectedRegistrationMeetId] = useState<string | null>(null);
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

  const unackedInjuries = useMemo(
    () =>
      workoutLogs
        .filter((l) => l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt)
        .sort((a, b) => b.logDate.localeCompare(a.logDate)),
    [workoutLogs]
  );

  const pendingJoinRequests = useMemo(
    () => joinRequests.filter((r) => r.status === 'pending'),
    [joinRequests]
  );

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
    {
      id: 'team',
      label: 'Team',
      badge: pendingJoinRequests.length > 0 ? pendingJoinRequests.length : undefined,
      icon: Users,
    },
    { id: 'compete', label: 'Compete', icon: Trophy },
  ];

  const sectionToggleClass =
    'print-hide inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1';

  const renderSectionToggle = <T extends string>(
    value: T,
    onChange: (next: T) => void,
    items: { id: T; label: string; icon: typeof ShieldAlert; badge?: number }[],
    className = 'lg:hidden'
  ) => (
    <div className={`${sectionToggleClass} ${className}`.trim()}>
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

  const showHomeToggle = Boolean(onSaveAnnouncement && onDeleteAnnouncement);
  const homeToggleItems: { id: 'feed' | 'announcements'; label: string; icon: typeof ShieldAlert; badge?: number }[] = [
    {
      id: 'feed',
      label: 'Overview',
      icon: LayoutDashboard,
      badge: unackedInjuries.length > 0 ? unackedInjuries.length : undefined,
    },
    {
      id: 'announcements',
      label: 'Announcements',
      icon: Megaphone,
      badge: pinnedAnnouncementsCount > 0 ? pinnedAnnouncementsCount : undefined,
    },
  ];
  const planToggleItems: { id: 'planner' | 'monthly' | 'splits'; label: string; icon: typeof ShieldAlert }[] = [
    { id: 'planner', label: 'Weekly', icon: CalendarRange },
    { id: 'monthly', label: 'Monthly', icon: CalendarDays },
    { id: 'splits', label: 'Trackside Splits', icon: BarChart3 },
  ];
  const teamToggleItems: { id: 'roster' | 'accountability'; label: string; icon: typeof ShieldAlert; badge?: number }[] = [
    {
      id: 'roster',
      label: 'Roster & Staff',
      badge: pendingJoinRequests.length > 0 ? pendingJoinRequests.length : undefined,
      icon: KeyRound,
    },
    { id: 'accountability', label: '7-Day Accountability', icon: Users },
  ];
  const showCompeteToggle = Boolean(
    onSaveRsvp && onOpenNewEvent && onEditEvent && (allAthletes?.length || athletes.length > 0 || currentAthlete)
  );
  const competeToggleItems: { id: 'registration' | 'meets' | 'results'; label: string; icon: typeof ShieldAlert }[] =
    isAdultMode
      ? [
          { id: 'meets', label: 'Goal Races', icon: Flag },
          { id: 'results', label: 'Results & Import', icon: Trophy },
        ]
      : [
          { id: 'registration', label: 'Meet Registration', icon: ClipboardCheck },
          { id: 'meets', label: 'Meets & Relays', icon: Flag },
          { id: 'results', label: 'Results & Import', icon: Trophy },
        ];

  const desktopHeaderMeta: Record<CoachSubtab, { title: string; subtitle: string }> = {
    home: {
      title: isAdultMode ? 'Coaching Hub' : 'Coaching Command',
      subtitle: isAdultMode
        ? 'Daily check-ins, pain flags, runner messages, and upcoming goal races.'
        : 'Week snapshot, soreness & injury alerts, team check-ins, and announcements.',
    },
    plan: {
      title: isAdultMode ? 'Training Plans' : 'Workout & Season Planner',
      subtitle: isAdultMode
        ? 'Build 1-on-1 weekly plans, inspect monthly load, and review workout splits.'
        : 'Program weekly band grids, inspect the monthly calendar, and pull trackside pace splits.',
    },
    team: {
      title: 'Team & Accountability',
      subtitle: isAdultMode
        ? 'Manage runner profiles, cohorts, invite links, and weekly training consistency.'
        : 'Manage your roster, Final Forms imports, join requests, staff access, and 7-day check-ins.',
    },
    compete: {
      title: isAdultMode ? 'Goal Races & Results' : 'Meets & Results',
      subtitle: isAdultMode
        ? 'Track upcoming client goal races and official finish marks.'
        : 'Coordinate meet entries, relays, race results, and live VDOT updates.',
    },
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Desktop Workspace Header */}
      <div className="hidden lg:flex items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4 print-hide">
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            {desktopHeaderMeta[subtab].title}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            {desktopHeaderMeta[subtab].subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {subtab === 'home' && showHomeToggle &&
            renderSectionToggle(homeSection, setHomeSection, homeToggleItems, '')}
          {subtab === 'plan' &&
            renderSectionToggle(planSection, setPlanSection, planToggleItems, '')}
          {subtab === 'team' &&
            renderSectionToggle(teamSection, setTeamSection, teamToggleItems, '')}
          {subtab === 'compete' && showCompeteToggle &&
            renderSectionToggle(competeSection, setCompeteSection, competeToggleItems, '')}
        </div>
      </div>

      {/* Mobile / Tablet Coach Sub-navigation + Compact Inline Discipline Scope */}
      <div className="print-hide lg:hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 flex flex-wrap items-center justify-between gap-2">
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

      {/* Pillar 1: Home (Overview Snapshot Dashboard + Announcements Manager) */}
      {subtab === 'home' && (
        <div className="space-y-4">
          {showHomeToggle && renderSectionToggle(homeSection, setHomeSection, homeToggleItems)}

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
            <CoachHomeDashboard
              season={season}
              athletes={athletes}
              workouts={isAdultMode ? allWorkouts : workouts}
              workoutLogs={workoutLogs}
              events={events}
              eventRsvps={eventRsvps}
              announcements={announcements}
              announcementReads={announcementReads}
              todayIso={todayIso}
              trainingBands={trainingBands}
              coachingMode={coachingMode}
              teamName={teamName}
              digestCopied={digestCopied}
              onCopyDigest={() => void handleCopyDigest()}
              onAcknowledgeInjuries={onAcknowledgeInjuries}
              onSaveCoachFeedback={onSaveCoachFeedback}
              onOpenWeekInPlanner={(weekNum, openDate, athleteId) => {
                setMonthlyJump({ weekNum, openDate, athleteId, nonce: Date.now() });
                setPlanSection('planner');
                handleSelectSubtab('plan');
              }}
              onOpenMeetRegistration={
                onSaveRsvp
                  ? (meetId) => {
                      if (meetId) setSelectedRegistrationMeetId(meetId);
                      setCompeteSection('registration');
                      handleSelectSubtab('compete');
                    }
                  : undefined
              }
              onOpenGoalRaces={() => {
                setCompeteSection('meets');
                handleSelectSubtab('compete');
              }}
              onOpenAnnouncements={
                onSaveAnnouncement && onDeleteAnnouncement
                  ? () => setHomeSection('announcements')
                  : undefined
              }
              onOpenAccountability={() => {
                setTeamSection('accountability');
                handleSelectSubtab('team');
              }}
              onOpenRoster={() => {
                setTeamSection('roster');
                handleSelectSubtab('team');
              }}
              joinRequests={pendingJoinRequests}
              onApproveJoinRequest={onApproveJoinRequest}
              onRejectJoinRequest={onRejectJoinRequest}
              onOpenNewEvent={onOpenNewEvent}
              onOpenCalendarSubscribe={onOpenCalendarSubscribe}
            />
          )}
        </div>
      )}

      {/* Pillar 2: Plan (Weekly Planner + Monthly Calendar + Trackside Splits) */}
      {subtab === 'plan' && (
        <div className="space-y-4">
          {renderSectionToggle(planSection, setPlanSection, planToggleItems)}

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
                workoutTypes={workoutTypes}
                defaultVolumeUnit={defaultVolumeUnit}
                initialWeekNum={effectivePlannerWeek}
                initialAthleteId={monthlyJump?.athleteId ?? null}
                navNonce={effectivePlannerNonce}
                onSaveWeekBatch={onSaveWeekBatch}
                onSaveTemplate={onSaveTemplate}
                onUpdateAthlete={onUpdateAthlete}
                onOpenCalendarSubscribe={onOpenCalendarSubscribe}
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
                defaultVolumeUnit={defaultVolumeUnit}
                enabledEvents={enabledEvents}
                scopedDisciplines={scopedDisciplines}
                practiceLocations={practiceLocations}
                practiceTimes={practiceTimes}
                initialWeekNum={effectivePlannerWeek}
                initialOpenDate={effectivePlannerDate}
                navNonce={effectivePlannerNonce}
                onSaveWeekBatch={onSaveWeekBatch}
                onSaveTemplate={onSaveTemplate}
                onOpenCalendarSubscribe={onOpenCalendarSubscribe}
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
              onOpenCalendarSubscribe={onOpenCalendarSubscribe}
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
          {renderSectionToggle(teamSection, setTeamSection, teamToggleItems)}

          {teamSection === 'roster' ? (
            <RosterManagerPanel
              athletes={athletes}
              coaches={coaches}
              memberProfiles={memberProfiles}
              currentUserId={currentUserId}
              results={results}
              vdotTable={vdotTable}
              inviteCodes={inviteCodes}
              activeSeasonId={activeSeasonId}
              trainingBands={allTrainingBands ?? trainingBands}
              enabledDisciplines={enabledDisciplines}
              coachingMode={coachingMode}
              teamLevel={teamLevel}
              teamName={teamName}
              isAdmin={isAdmin}
              athleteLimit={athleteLimit}
              isBillingReadOnly={isBillingReadOnly}
              onUpdateAthlete={onUpdateAthlete}
              onAddAthlete={onAddAthlete}
              onImportAthletes={onImportAthletes}
              onDeleteAthlete={onDeleteAthlete}
              onSaveCoach={onSaveCoach}
              onPromoteAthleteToCoach={onPromoteAthleteToCoach}
              onDemoteCoachToAthlete={onDemoteCoachToAthlete}
              onSaveInviteCode={onSaveInviteCode}
              joinRequests={pendingJoinRequests}
              onApproveJoinRequest={onApproveJoinRequest}
              onRejectJoinRequest={onRejectJoinRequest}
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

      {/* Pillar 4: Compete (Meet Registration + Meets & Relays / Goal Races + Results & Import) */}
      {subtab === 'compete' && (
        <div className="space-y-4">
          {showCompeteToggle &&
            renderSectionToggle(competeSection, setCompeteSection, competeToggleItems)}

          {!isAdultMode && competeSection === 'registration' && onSaveRsvp ? (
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
              onOpenCalendarSubscribe={
                onOpenCalendarSubscribe
                  ? (initialOnly = 'events') => onOpenCalendarSubscribe(initialOnly)
                  : undefined
              }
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
              teamLevel={teamLevel}
              enabledEvents={enabledEvents}
              onSaveResults={onSaveResults}
            />
          )}
        </div>
      )}
    </div>
  );
}
