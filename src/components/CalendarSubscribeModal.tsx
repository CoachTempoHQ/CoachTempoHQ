import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  DisciplineId,
  TeamEvent,
  TrainingBand,
  Workout,
} from '../types/domain';
import { getBandDisplayName } from '../lib/groupColors';
import {
  DISCIPLINE_DISPLAY_ORDER,
  getBandDiscipline,
  getDisciplineMeta,
} from '../lib/disciplines';
import { TrainingBandOptions } from './TrainingBandOptions';
import {
  buildLogicalCalendarTitle,
  generateScheduleIcs,
} from '../engine/calendarFeed';
import {
  buildFeedUrlsForToken,
  getOrCreateCalendarFeedLink,
  type CalendarFeedLink,
  type CalendarFeedScope,
} from '../lib/calendarSync';

interface CalendarSubscribeModalProps {
  open: boolean;
  teamName: string;
  teamShortName?: string | null;
  seasonName?: string;
  seasonSport?: string | null;
  coachingMode: CoachingMode;
  trainingBands: TrainingBand[];
  athlete: Athlete;
  athletes?: Athlete[];
  workouts: Workout[];
  events: TeamEvent[];
  activeWeekNum?: number | null;
  isCoach: boolean;
  isParent: boolean;
  isCloudSession: boolean;
  initialOnly?: 'all' | 'events';
  initialChoice?: string | null;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export function CalendarSubscribeModal({
  open,
  teamName,
  teamShortName,
  seasonName,
  seasonSport,
  coachingMode,
  trainingBands,
  athlete,
  athletes = [],
  workouts,
  events,
  activeWeekNum = null,
  isCoach,
  isParent,
  isCloudSession,
  initialOnly = 'all',
  initialChoice = null,
  onNotify,
  onClose,
}: CalendarSubscribeModalProps) {
  const isAdult = coachingMode === 'adult';
  const activeAdultRunners = useMemo(() => {
    const active = athletes
      .filter((a) => a.isActive)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    return active.length > 0 ? active : [athlete];
  }, [athletes, athlete]);
  const isCoachAdultPicker = isCoach && isAdult && activeAdultRunners.length > 0;
  const defaultAdultRunner = activeAdultRunners.some((a) => a.id === athlete.id)
    ? athlete
    : activeAdultRunners[0];

  const summaryDisciplines = useMemo(() => {
    if (!isCoach || isAdult) return [];
    const ordered: DisciplineId[] = [
      'distance',
      ...DISCIPLINE_DISPLAY_ORDER.filter((d) => d !== 'distance'),
    ];
    const groups = ordered
      .map((discId) => ({
        id: discId,
        label: getDisciplineMeta(discId).label,
        bands: trainingBands.filter((b) => getBandDiscipline(b) === discId),
      }))
      .filter((entry) => entry.bands.length > 0);
    const hasMultipleDisciplines = groups.length >= 2;
    return groups.filter((entry) => hasMultipleDisciplines || entry.bands.length >= 2);
  }, [isCoach, isAdult, trainingBands]);

  const computeDefaultChoice = useCallback(() => {
    if (initialChoice) {
      if (initialChoice === 'coach' && isCoach && !isAdult) return 'coach';
      if (initialChoice.startsWith('coach-discipline:') && isCoach && !isAdult) {
        const discId = initialChoice.slice('coach-discipline:'.length);
        if (summaryDisciplines.some((d) => d.id === discId)) return initialChoice;
      }
      if (initialChoice.startsWith('group:') && !isParent && !isAdult) {
        const grp = initialChoice.slice('group:'.length);
        if (trainingBands.some((b) => b.id === grp)) return initialChoice;
      }
      if (initialChoice.startsWith('athlete:') && isCoachAdultPicker) {
        const athId = initialChoice.slice('athlete:'.length);
        if (activeAdultRunners.some((a) => a.id === athId)) return initialChoice;
      }
    }
    return isCoach && !isAdult
      ? 'coach'
      : isCoachAdultPicker
        ? `athlete:${defaultAdultRunner.id}`
        : 'athlete';
  }, [
    initialChoice,
    isCoach,
    isAdult,
    isParent,
    isCoachAdultPicker,
    summaryDisciplines,
    trainingBands,
    activeAdultRunners,
    defaultAdultRunner.id,
  ]);

  const [selectedChoice, setSelectedChoice] = useState<string>(computeDefaultChoice);
  const [feedOnly, setFeedOnly] = useState<'all' | 'events'>(initialOnly);
  const [feedLink, setFeedLink] = useState<CalendarFeedLink | null>(null);
  const [loading, setLoading] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedChoice(computeDefaultChoice());
    setFeedOnly(initialOnly);
    setCopied(false);
    setErrorMsg(null);
  }, [open, initialOnly, athlete.id, computeDefaultChoice]);

  const targetAthlete = useMemo(() => {
    if (selectedChoice.startsWith('athlete:')) {
      const chosenId = selectedChoice.slice('athlete:'.length);
      return activeAdultRunners.find((a) => a.id === chosenId) ?? athlete;
    }
    return athlete;
  }, [selectedChoice, activeAdultRunners, athlete]);

  const resolvedTarget = useMemo<{
    scope: CalendarFeedScope;
    athleteId: string | null;
    trainingGroup: string | null;
  }>(() => {
    if (selectedChoice === 'coach' && isCoach && !isAdult) {
      return { scope: 'coach', athleteId: null, trainingGroup: null };
    }
    if (selectedChoice.startsWith('coach-discipline:') && isCoach && !isAdult) {
      const discId = selectedChoice.slice('coach-discipline:'.length);
      return { scope: 'coach', athleteId: null, trainingGroup: `discipline:${discId}` };
    }
    if (selectedChoice.startsWith('group:') && !isParent && !isAdult) {
      const grp = selectedChoice.slice('group:'.length);
      return { scope: 'group', athleteId: null, trainingGroup: grp };
    }
    return {
      scope: 'athlete',
      athleteId: targetAthlete.id,
      trainingGroup: targetAthlete.trainingGroup,
    };
  }, [selectedChoice, isCoach, isAdult, isParent, targetAthlete.id, targetAthlete.trainingGroup]);

  const loadToken = useCallback(
    async (rotate = false) => {
      if (!open || !isCloudSession) return;
      if (rotate) {
        setRotating(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);
      try {
        const res = await getOrCreateCalendarFeedLink({
          scope: resolvedTarget.scope,
          athleteId: resolvedTarget.athleteId,
          trainingGroup: resolvedTarget.trainingGroup,
          only: feedOnly,
          rotate,
        });
        setFeedLink(res);
        if (rotate) {
          onNotify('Private calendar feed link refreshed.');
        }
      } catch (err) {
        setFeedLink(null);
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to prepare calendar subscription link.'
        );
      } finally {
        setLoading(false);
        setRotating(false);
      }
    },
    [
      open,
      isCloudSession,
      resolvedTarget.scope,
      resolvedTarget.athleteId,
      resolvedTarget.trainingGroup,
      feedOnly,
      onNotify,
    ]
  );

  useEffect(() => {
    if (!open || !isCloudSession) {
      setFeedLink(null);
      return;
    }
    void loadToken(false);
  }, [open, isCloudSession, resolvedTarget.scope, resolvedTarget.athleteId, resolvedTarget.trainingGroup]);

  const resolvedGroupLabel = getBandDisplayName(
    resolvedTarget.trainingGroup ?? targetAthlete.trainingGroup,
    trainingBands
  );
  const resolvedDisciplineFilter =
    resolvedTarget.scope === 'coach' && resolvedTarget.trainingGroup?.startsWith('discipline:')
      ? (resolvedTarget.trainingGroup.slice('discipline:'.length) as DisciplineId)
      : null;

  const calMeta = useMemo(
    () =>
      buildLogicalCalendarTitle({
        teamName,
        teamShortName,
        scope: resolvedTarget.scope,
        disciplineFilter: resolvedDisciplineFilter,
        groupName: resolvedGroupLabel,
        athleteName: targetAthlete.displayName,
        seasonName: seasonName ?? null,
        seasonSport: seasonSport ?? null,
        includeWorkouts: feedOnly !== 'events',
        coachingMode,
      }),
    [
      teamName,
      teamShortName,
      resolvedTarget.scope,
      resolvedDisciplineFilter,
      resolvedGroupLabel,
      targetAthlete.displayName,
      seasonName,
      seasonSport,
      feedOnly,
      coachingMode,
    ]
  );

  const activeUrls = useMemo(() => {
    if (!feedLink?.token) return null;
    return buildFeedUrlsForToken(feedLink.token, feedOnly, calMeta.fileSlug);
  }, [feedLink?.token, feedOnly, calMeta.fileSlug]);

  if (!open) return null;

  const groupLabel = resolvedGroupLabel;

  const handleCopyUrl = async () => {
    if (!activeUrls?.httpsUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(activeUrls.httpsUrl);
      setCopied(true);
      onNotify('Subscription feed URL copied!');
      setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify('Unable to copy link — select and copy it manually.');
    }
  };

  const handleDownloadIcs = (targetWeek: number | null) => {
    const ics = generateScheduleIcs({
      teamName,
      teamShortName,
      seasonName,
      seasonSport,
      scope: resolvedTarget.scope,
      groupId: resolvedTarget.trainingGroup ?? targetAthlete.trainingGroup,
      disciplineFilter: resolvedDisciplineFilter,
      athlete: resolvedTarget.scope === 'athlete' ? targetAthlete : null,
      workouts,
      events,
      trainingBands,
      coachingMode,
      includeWorkouts: feedOnly !== 'events',
      includeEvents: true,
      weekNum: targetWeek,
    });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      targetWeek != null
        ? `${calMeta.fileSlug}-week-${targetWeek}.ics`
        : `${calMeta.fileSlug}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(
      targetWeek != null
        ? `Downloaded Week ${targetWeek} .ics calendar file!`
        : 'Downloaded full-season .ics calendar file!'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cal-subscribe-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <CalendarPlus className="w-4 h-4 text-[var(--brand-accent)]" />
            </div>
            <div className="min-w-0">
              <h3 id="cal-subscribe-title" className="text-base font-extrabold leading-tight">
                Apple &amp; Google Calendar Sync
              </h3>
              <p className="text-xs text-white/80 mt-0.5">
                Subscribe once so practices, workouts, and meets automatically update on your phone.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calendar subscription dialog"
            className="p-1.5 rounded-lg hover:bg-white/15 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Controls: Scope + Content Filter */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-3">
            {!isParent && !isAdult ? (
              <div>
                <label
                  htmlFor="cal-scope-select"
                  className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1"
                >
                  Calendar View / Training Group
                </label>
                <select
                  id="cal-scope-select"
                  value={selectedChoice}
                  onChange={(e) => setSelectedChoice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-bold text-[var(--text-primary)]"
                >
                  {isCoach && (
                    <optgroup label="Coach Summary Calendars">
                      {summaryDisciplines.map((disc) => (
                        <option key={disc.id} value={`coach-discipline:${disc.id}`}>
                          All {disc.label} Groups ({disc.bands.map((b) => b.name).join(', ')})
                        </option>
                      ))}
                      <option value="coach">Coach Master Calendar (All Team Groups)</option>
                    </optgroup>
                  )}
                  {!isCoach && (
                    <option value="athlete">
                      My Dynamic Schedule ({targetAthlete.displayName} — {groupLabel})
                    </option>
                  )}
                  <TrainingBandOptions
                    trainingBands={trainingBands.map((b) => ({
                      ...b,
                      id: `group:${b.id}`,
                    }))}
                    labelSuffix=" Group"
                  />
                </select>
              </div>
            ) : isCoachAdultPicker ? (
              <div>
                <label
                  htmlFor="cal-runner-select"
                  className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1"
                >
                  Runner Schedule Feed
                </label>
                <select
                  id="cal-runner-select"
                  value={selectedChoice}
                  onChange={(e) => setSelectedChoice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-bold text-[var(--text-primary)]"
                >
                  {activeAdultRunners.map((runner) => (
                    <option key={runner.id} value={`athlete:${runner.id}`}>
                      {runner.displayName} ({getBandDisplayName(runner.trainingGroup, trainingBands)})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">Subscribed Feed:</span>
                <span className="font-bold text-[var(--text-primary)]">
                  {targetAthlete.displayName}
                  {!isAdult ? ` (${groupLabel})` : ''}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Include
              </span>
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5">
                <button
                  type="button"
                  onClick={() => setFeedOnly('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    feedOnly === 'all'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Practices + Meets &amp; Events
                </button>
                <button
                  type="button"
                  onClick={() => setFeedOnly('events')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    feedOnly === 'events'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Meets &amp; Events Only
                </button>
              </div>
            </div>
          </div>

          {/* Live Subscription Card */}
          <div className="rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)]/45 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
                    Live Auto-Updating Subscription
                  </h4>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Subscribe once — changes made by coaches update automatically in your calendar.
                  </p>
                </div>
              </div>
              {isCloudSession && activeUrls && (
                <button
                  type="button"
                  disabled={rotating}
                  onClick={() => void loadToken(true)}
                  title="Revoke previous private URL and generate a new one"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-[11px] font-semibold shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${rotating ? 'animate-spin' : ''}`} />
                  Reset Link
                </button>
              )}
            </div>

            {!isCloudSession ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                Live cloud calendar subscriptions require signing in with a synced TempoHQ account.
                In demo mode, use the instant <strong>.ics file downloads</strong> below to test
                importing into Apple or Google Calendar.
              </div>
            ) : loading ? (
              <div className="py-3 text-center text-xs font-semibold text-[var(--text-muted)]">
                Preparing your private calendar feed...
              </div>
            ) : errorMsg ? (
              <div className="rounded-lg border border-[var(--rose)]/40 bg-[var(--rose-soft)] px-3 py-2 text-xs text-[var(--rose)] font-medium">
                {errorMsg}
              </div>
            ) : activeUrls ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Calendar Name
                  </span>
                  <span className="text-xs font-extrabold text-[var(--text-primary)]">
                    {calMeta.calTitle}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href={activeUrls.webcalUrl}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold hover:opacity-95 transition shadow-xs"
                  >
                    <CalendarPlus className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                    <span>Subscribe in Apple Calendar</span>
                  </a>

                  <a
                    href={activeUrls.googleCalendarUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)] transition shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span>Subscribe in Google Calendar</span>
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="Private iCalendar subscription URL"
                    value={activeUrls.httpsUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-mono text-[var(--text-secondary)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--emerald)]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        Copy URL
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[11px] text-[var(--text-muted)] flex items-start gap-1.5 leading-snug">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--emerald)] shrink-0 mt-0.5" />
                  <span>
                    iPhone/Mac opens Calendar automatically via <code className="font-mono">webcal://</code>.
                    On Google Calendar, tap &ldquo;Subscribe in Google Calendar&rdquo; (or paste the copied URL under{' '}
                    <em>Other calendars &rarr; From URL</em>). Google Calendar may show the link for a moment until its initial sync finishes (refreshing displays <strong>{calMeta.calTitle}</strong>; unsubscribe any old feed URL first before re-adding).
                  </span>
                </p>
              </>
            ) : null}
          </div>

          {/* Instant File Downloads */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                One-Time Calendar File Download (.ics)
              </h4>
              <p className="text-[11px] text-[var(--text-muted)]">
                Prefer a snapshot import instead of live sync? Download a universal RFC 5545 file.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownloadIcs(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Full Season (.ics)
              </button>
              {activeWeekNum != null && (
                <button
                  type="button"
                  onClick={() => handleDownloadIcs(activeWeekNum)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Week {activeWeekNum} (.ics)
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
