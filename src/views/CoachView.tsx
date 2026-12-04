import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarPlus,
  Check,
  CheckCheck,
  Copy,
  Edit3,
  KeyRound,
  Layers,
  Search,
  ShieldAlert,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  Athlete,
  PlanTemplate,
  RaceResult,
  Season,
  TeamEvent,
  TeamInviteCode,
  VdotEntry,
  Workout,
  WorkoutLog,
} from '../types/domain';
import { TRAINING_GROUPS } from '../engine/schedule';
import { aggregateTeamBodyPartSoreness } from '../engine/progress';
import { generateWeeklyTeamDigest } from '../engine/coachTools';
import { RunnerBodyMapSvg } from '../components/RunnerBodyMapSvg';
import { AccountabilityMatrix } from '../components/coach/AccountabilityMatrix';
import { TracksideSplitSheet } from '../components/coach/TracksideSplitSheet';
import { PlanTemplatesPanel } from '../components/coach/PlanTemplatesPanel';
import { ResultsManagerPanel } from '../components/coach/ResultsManagerPanel';
import { RosterManagerPanel } from '../components/coach/RosterManagerPanel';

type CoachSubtab = 'watchlist' | 'accountability' | 'templates' | 'results' | 'roster';

interface CoachViewProps {
  season: Season | null;
  athletes: Athlete[];
  workouts: Workout[];
  results: RaceResult[];
  workoutLogs: WorkoutLog[];
  events: TeamEvent[];
  vdotTable: VdotEntry[];
  planTemplates: PlanTemplate[];
  inviteCodes: TeamInviteCode[];
  activeSeasonId: string | null;
  todayIso: string;
  onAcknowledgeInjuries: (logIds: string[]) => void;
  onOpenNewWorkout: () => void;
  onEditWorkout: (workout: Workout) => void;
  onSaveTemplate: (tpl: PlanTemplate) => void;
  onApplyWorkouts: (workouts: Workout[]) => void;
  onSaveResults: (batch: RaceResult[]) => void;
  onUpdateAthlete: (athlete: Athlete) => void;
  onSaveInviteCode: (invite: TeamInviteCode) => void;
}

export function CoachView({
  season,
  athletes,
  workouts,
  results,
  workoutLogs,
  events,
  vdotTable,
  planTemplates,
  inviteCodes,
  activeSeasonId,
  todayIso,
  onAcknowledgeInjuries,
  onOpenNewWorkout,
  onEditWorkout,
  onSaveTemplate,
  onApplyWorkouts,
  onSaveResults,
  onUpdateAthlete,
  onSaveInviteCode,
}: CoachViewProps) {
  const [subtab, setSubtab] = useState<CoachSubtab>('watchlist');
  const [searchTerm, setSearchTerm] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [injuryOnlyFilter, setInjuryOnlyFilter] = useState(false);
  const [showBodyMap, setShowBodyMap] = useState(false);
  const [bodyPartFilter, setBodyPartFilter] = useState<string | null>(null);
  const [digestCopied, setDigestCopied] = useState(false);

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

  const recentWorkouts = useMemo(
    () => [...workouts].sort((a, b) => b.workoutDate.localeCompare(a.workoutDate)).slice(0, 14),
    [workouts]
  );

  const handleCopyDigest = async () => {
    const digest = generateWeeklyTeamDigest(
      athletes,
      workouts,
      workoutLogs,
      events,
      todayIso,
      season
    );
    try {
      await navigator.clipboard.writeText(digest);
      setDigestCopied(true);
      setTimeout(() => setDigestCopied(false), 2000);
    } catch {
      window.prompt('Copy Weekly Team Digest:', digest);
    }
  };

  const tabs: { id: CoachSubtab; label: string; badge?: number; icon: typeof ShieldAlert }[] = [
    {
      id: 'watchlist',
      label: 'Watchlist & Logs',
      badge: unackedInjuries.length > 0 ? unackedInjuries.length : undefined,
      icon: ShieldAlert,
    },
    { id: 'accountability', label: 'Accountability & Splits', icon: BarChart3 },
    { id: 'templates', label: 'Templates & Builder', icon: Layers },
    { id: 'results', label: 'Results', icon: Trophy },
    { id: 'roster', label: 'Roster & Invites', icon: KeyRound },
  ];

  return (
    <div className="space-y-4">
      {/* Coach Sub-navigation */}
      <div className="print-hide rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = subtab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubtab(t.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                active
                  ? 'bg-[#0B1D3A] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#C8A951]' : ''}`} />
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

      {/* Subtab 1: Watchlist & Logs */}
      {subtab === 'watchlist' && (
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] text-xs font-semibold"
                >
                  {digestCopied ? (
                    <Check className="w-3.5 h-3.5 text-[var(--emerald)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#C8A951]" />
                  )}
                  {digestCopied ? 'Digest Copied!' : 'Copy Weekly Digest'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowBodyMap((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] text-xs font-semibold"
                >
                  <Activity className="w-3.5 h-3.5 text-[#C8A951]" />
                  {showBodyMap ? 'Hide Heat Map' : 'Team Heat Map'}
                </button>

                {unackedInjuries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onAcknowledgeInjuries(unackedInjuries.map((l) => l.id))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1D3A] text-white text-xs font-bold"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-[#C8A951]" />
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
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl border border-[var(--rose)]/30 bg-[var(--rose-soft)] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                          {ath?.displayName ?? item.athleteId}{' '}
                          <span className="text-xs font-normal text-[var(--text-secondary)]">
                            ({item.trainingGroup} • {item.logDate})
                          </span>
                        </p>
                        <p className="text-xs font-semibold text-[var(--rose)]">
                          {item.injuryFlag}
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
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold hover:border-[#C8A951]"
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
                placeholder="Filter athlete, note, or body part..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Groups</option>
              {TRAINING_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'ALL' | 'F' | 'M')}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Gender</option>
              <option value="F">Girls</option>
              <option value="M">Boys</option>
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
                <Users className="w-4 h-4 text-[#C8A951]" />
                Recent Athlete Logs ({filteredLogs.length})
              </h2>
            </div>

            {filteredLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No matching athlete logs found.</p>
            ) : (
              <div className="space-y-2">
                {filteredLogs.slice(0, 40).map((log) => {
                  const ath = athleteMap.get(log.athleteId);
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold">
                            {ath?.displayName ?? log.athleteId}
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)]">
                            {log.trainingGroup}
                          </span>
                          <span className="text-xs text-[var(--text-muted)] tabular-nums">
                            {log.logDate}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                          {log.completionStatus}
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

                      {log.injuryFlag !== 'None' && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-[var(--rose-soft)] text-[var(--rose)]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {log.injuryFlag}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Subtab 2: Accountability & Trackside Splits */}
      {subtab === 'accountability' && (
        <div className="space-y-4">
          <div className="print-hide">
            <AccountabilityMatrix
              athletes={athletes}
              workoutLogs={workoutLogs}
              todayIso={todayIso}
            />
          </div>
          <TracksideSplitSheet
            athletes={athletes}
            results={results}
            activeSeasonId={activeSeasonId}
            vdotTable={vdotTable}
          />
        </div>
      )}

      {/* Subtab 3: Plan Templates & Workout Builder */}
      {subtab === 'templates' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  Canonical Workout Builder
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Create or edit daily training cards with step-block pacing synced to Garmin &amp;
                  Intervals.icu.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenNewWorkout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1D3A] text-white text-xs font-bold"
              >
                <CalendarPlus className="w-4 h-4 text-[#C8A951]" />
                + New Workout
              </button>
            </div>

            {recentWorkouts.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {recentWorkouts.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onEditWorkout(w)}
                    className="text-left p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold tabular-nums">
                        {w.workoutDate} • Wk {w.weekNum} • {w.workoutCategory}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        {w.groupPrescriptions.Blue?.title || w.coachNotes || w.workoutCategory}
                      </p>
                    </div>
                    <Edit3 className="w-3.5 h-3.5 text-[#C8A951] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <PlanTemplatesPanel
            season={season}
            workouts={workouts}
            planTemplates={planTemplates}
            todayIso={todayIso}
            onSaveTemplate={onSaveTemplate}
            onApplyWorkouts={onApplyWorkouts}
          />
        </div>
      )}

      {/* Subtab 4: Results & Batch CSV Importer */}
      {subtab === 'results' && (
        <ResultsManagerPanel
          athletes={athletes}
          results={results}
          vdotTable={vdotTable}
          seasonId={activeSeasonId ?? season?.id ?? 'season-2027-track'}
          todayIso={todayIso}
          onSaveResults={onSaveResults}
        />
      )}

      {/* Subtab 5: Roster & Team Invite Codes */}
      {subtab === 'roster' && (
        <RosterManagerPanel
          athletes={athletes}
          results={results}
          inviteCodes={inviteCodes}
          activeSeasonId={activeSeasonId}
          onUpdateAthlete={onUpdateAthlete}
          onSaveInviteCode={onSaveInviteCode}
        />
      )}
    </div>
  );
}
