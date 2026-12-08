import { useMemo, useState } from 'react';
import {
  Archive,
  Bus,
  Calendar,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Download,
  Edit3,
  Flag,
  MapPin,
  Table,
  Users,
} from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  EventRsvp,
  TeamEvent,
  TrainingBand,
} from '../types/domain';
import {
  generateEventIcs,
  generateMeetReportCsv,
  getMeetTypeLabel,
  partitionEventsByArchive,
  resolveEventMeetType,
} from '../engine/meets';
import { getBandDisplayName, getBandPillProps } from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';

interface EventsViewProps {
  athlete: Athlete;
  athletes: Athlete[];
  events: TeamEvent[];
  eventRsvps: EventRsvp[];
  isCoach: boolean;
  todayIso?: string;
  coachingMode?: CoachingMode;
  trainingBands?: TrainingBand[];
  teamName?: string;
  onSaveRsvp: (rsvp: EventRsvp) => void;
  onOpenNewEvent: () => void;
  onEditEvent: (evt: TeamEvent) => void;
  onOpenRegistration?: (meetId: string) => void;
}

export function EventsView({
  athlete,
  athletes,
  events,
  eventRsvps,
  isCoach,
  todayIso = new Date().toISOString().slice(0, 10),
  coachingMode = 'high_school',
  trainingBands = DEFAULT_TRAINING_BANDS,
  teamName,
  onSaveRsvp,
  onOpenNewEvent,
  onEditEvent,
  onOpenRegistration,
}: EventsViewProps) {
  const isAdult = coachingMode === 'adult';
  const [expandedGridId, setExpandedGridId] = useState<string | null>(null);
  const [runnerFilter, setRunnerFilter] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState(false);

  const athleteMap = useMemo(() => {
    const map = new Map<string, Athlete>();
    for (const a of athletes) map.set(a.id, a);
    return map;
  }, [athletes]);

  const sortedEvents = useMemo(() => {
    const list = events.filter((e) => {
      if (!isAdult) return true;
      if (isCoach) {
        return runnerFilter === 'ALL' || e.athleteId === runnerFilter;
      }
      return e.athleteId === athlete.id || !e.athleteId;
    });
    return [...list].sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  }, [events, isAdult, isCoach, runnerFilter, athlete.id]);

  const { upcoming: upcomingEvents, archived: archivedEvents } = useMemo(
    () => partitionEventsByArchive(sortedEvents, todayIso),
    [sortedEvents, todayIso]
  );

  const myRsvpMap = useMemo(() => {
    const map = new Map<string, EventRsvp>();
    for (const r of eventRsvps) {
      if (r.athleteId === athlete.id) map.set(r.eventId, r);
    }
    return map;
  }, [eventRsvps, athlete.id]);

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const updateMyRsvp = (evt: TeamEvent, patch: Partial<EventRsvp>) => {
    const existing = myRsvpMap.get(evt.id);
    onSaveRsvp({
      id: existing?.id ?? `rsvp-${evt.id}-${athlete.id}`,
      eventId: evt.id,
      athleteId: athlete.id,
      rsvpStatus: patch.rsvpStatus ?? existing?.rsvpStatus ?? 'Attending',
      transportMode: patch.transportMode ?? existing?.transportMode ?? 'Bus Both Ways',
      registeredEvents: patch.registeredEvents ?? existing?.registeredEvents ?? [],
      guestCount: patch.guestCount ?? existing?.guestCount ?? 0,
      notes: patch.notes ?? existing?.notes ?? '',
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            {isAdult
              ? `Goal Races (${sortedEvents.length})`
              : `Meets, Relays & Team Events (${sortedEvents.length})`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdult && isCoach && (
            <select
              value={runnerFilter}
              onChange={(e) => setRunnerFilter(e.target.value)}
              aria-label="Filter goal races by runner"
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Runners</option>
              {athletes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.displayName}
                </option>
              ))}
            </select>
          )}

          {(isCoach || isAdult) && (
            <button
              type="button"
              onClick={onOpenNewEvent}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {isAdult ? 'Add Goal Race' : 'New Meet / Event'}
            </button>
          )}
        </div>
      </div>

      {upcomingEvents.length === 0 && archivedEvents.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          {isAdult
            ? 'No goal races scheduled yet. Add a target race to track countdowns!'
            : 'No upcoming meets or team events scheduled yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {upcomingEvents.length === 0 && archivedEvents.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-center text-xs text-[var(--text-muted)]">
              No upcoming events scheduled. Expand Archived Events below to review past meets.
            </div>
          )}
          {upcomingEvents.map((evt) => {
            const myRsvp = myRsvpMap.get(evt.id);
            const rsvpsForEvt = eventRsvps.filter((r) => r.eventId === evt.id);
            const attendingCount = rsvpsForEvt.filter((r) => r.rsvpStatus === 'Attending').length;
            const relayEntries = Object.entries(evt.relayRosters ?? {}).filter(
              ([, ids]) => Array.isArray(ids) && ids.length > 0
            );
            const showGrid = expandedGridId === evt.id;
            const targetRunner = evt.athleteId ? athleteMap.get(evt.athleteId) : null;
            const runnerPill = targetRunner
              ? getBandPillProps(targetRunner.trainingGroup, trainingBands)
              : null;
            const diffDays = Math.ceil(
              (new Date(`${evt.eventDate}T12:00:00Z`).getTime() - Date.now()) / 86400000
            );
            const weeksUntil = diffDays >= 0 ? Math.max(0, Math.ceil(diffDays / 7)) : null;

            return (
              <article
                key={evt.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-accent)]">
                        {isAdult
                          ? evt.raceDistance || 'Goal Race'
                          : evt.eventType === 'Meet'
                            ? `${evt.eventType} • ${getMeetTypeLabel(resolveEventMeetType(evt))}`
                            : evt.eventType}
                      </span>
                      {isAdult && evt.goalTime && (
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] tabular-nums">
                          Goal: {evt.goalTime}
                        </span>
                      )}
                      {isAdult && weeksUntil != null && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] tabular-nums">
                          <Flag className="w-3 h-3" />
                          {weeksUntil} wks out
                        </span>
                      )}
                      {isAdult && targetRunner && runnerPill && (
                        <span
                          style={runnerPill.style}
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${runnerPill.className}`}
                        >
                          {targetRunner.displayName} •{' '}
                          {getBandDisplayName(targetRunner.trainingGroup, trainingBands)}
                        </span>
                      )}
                      <span className="text-xs font-bold tabular-nums text-[var(--text-muted)]">
                        {evt.eventDate}
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold mt-1">{evt.title}</h3>
                    <div className="flex flex-wrap gap-3 mt-1 text-xs text-[var(--text-secondary)]">
                      {evt.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> {evt.location}
                        </span>
                      )}
                      {!isAdult && evt.busTime && (
                        <span className="inline-flex items-center gap-1">
                          <Bus className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> {evt.busTime}
                        </span>
                      )}
                      {!isAdult && evt.raceSchedule && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> {evt.raceSchedule}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `${evt.eventDate}-${evt.id}.ics`,
                          generateEventIcs(evt, teamName),
                          'text/calendar;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--brand-accent)]"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> .ICS
                    </button>

                    {(isCoach || (isAdult && evt.athleteId === athlete.id)) && (
                      <button
                        type="button"
                        onClick={() => onEditEvent(evt)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}

                    {isCoach && !isAdult && evt.eventType === 'Meet' && onOpenRegistration && (
                      <button
                        type="button"
                        onClick={() => onOpenRegistration(evt.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-[var(--text-primary)] text-xs font-bold hover:border-[var(--brand-accent)]"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Registration Sheet
                      </button>
                    )}

                    {isCoach && !isAdult && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadFile(
                            `${evt.eventDate}-meet-report.csv`,
                            generateMeetReportCsv(evt, athletes, eventRsvps),
                            'text/csv;charset=utf-8'
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> CSV
                      </button>
                    )}
                  </div>
                </div>

                {evt.notes && <p className="text-xs text-[var(--text-secondary)]">{evt.notes}</p>}

                {/* Relay Rosters (HS only) */}
                {!isAdult && relayEntries.length > 0 && (
                  <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 p-3 space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#B8922E]" /> Relay Lineups
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {relayEntries.map(([squad, ids]) => (
                        <div key={squad} className="bg-[var(--bg-card)] px-3 py-2 rounded-lg">
                          <span className="font-bold">{squad}:</span>{' '}
                          {ids.map((id) => athleteMap.get(id)?.displayName ?? id).join(' → ')}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Athlete RSVP & Event Registration (HS only) */}
                {!isAdult && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                      Your RSVP &amp; Entry ({myRsvp?.rsvpStatus ?? 'Pending'})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {['Attending', 'Not Attending', 'Injury Reserve'].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => updateMyRsvp(evt, { rsvpStatus: st })}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            myRsvp?.rsvpStatus === st
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                              : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {evt.eventType === 'Meet' ? (
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <select
                        value={myRsvp?.transportMode ?? 'Bus Both Ways'}
                        onChange={(e) => updateMyRsvp(evt, { transportMode: e.target.value })}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] font-medium"
                      >
                        <option value="Bus Both Ways">Bus Both Ways</option>
                        <option value="Riding Home w/ Parents">Riding Home w/ Parents</option>
                        <option value="Self-Transport">Self-Transport</option>
                      </select>

                      {evt.eventsOffered.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[var(--text-muted)] font-semibold">Events:</span>
                          {evt.eventsOffered.map((evName) => {
                            const selected = (myRsvp?.registeredEvents ?? []).includes(evName);
                            return (
                              <button
                                key={evName}
                                type="button"
                                onClick={() => {
                                  const cur = myRsvp?.registeredEvents ?? [];
                                  const next = selected
                                    ? cur.filter((x) => x !== evName)
                                    : [...cur, evName];
                                  updateMyRsvp(evt, { registeredEvents: next });
                                }}
                                className={`px-2 py-0.5 rounded-full border font-semibold ${
                                  selected
                                    ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)] border-[var(--brand-accent)]'
                                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                }`}
                              >
                                {evName}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[var(--text-secondary)]">Guests:</span>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={myRsvp?.guestCount ?? 0}
                        onChange={(e) =>
                          updateMyRsvp(evt, { guestCount: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] tabular-nums"
                      />
                    </div>
                  )}
                </div>
                )}

                {/* Coach Registration Grid Toggle (HS only) */}
                {isCoach && !isAdult && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setExpandedGridId(showGrid ? null : evt.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B8922E] hover:underline"
                    >
                      <Table className="w-3.5 h-3.5" />
                      {showGrid ? 'Hide' : 'Show'} Registration Grid ({attendingCount} Attending /{' '}
                      {rsvpsForEvt.length} Responses)
                    </button>

                    {showGrid && (
                      <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[var(--bg-surface)] text-[var(--text-muted)] uppercase">
                            <tr>
                              <th className="py-2 px-3">Athlete</th>
                              <th className="py-2 px-2">RSVP</th>
                              <th className="py-2 px-2">Transport</th>
                              <th className="py-2 px-3">Events / Guests</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]">
                            {rsvpsForEvt.map((r) => (
                              <tr key={r.id}>
                                <td className="py-2 px-3 font-semibold">
                                  {athleteMap.get(r.athleteId)?.displayName ?? r.athleteId}
                                </td>
                                <td className="py-2 px-2">{r.rsvpStatus}</td>
                                <td className="py-2 px-2">{r.transportMode || '—'}</td>
                                <td className="py-2 px-3">
                                  {r.registeredEvents.length > 0
                                    ? r.registeredEvents.join(', ')
                                    : r.guestCount > 0
                                      ? `${r.guestCount} guests`
                                      : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {archivedEvents.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[var(--bg-input)]/40 transition-colors"
              >
                <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  <Archive className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Archived / Past {isAdult ? 'Races' : 'Meets'} ({archivedEvents.length})
                </span>
                {showArchived ? (
                  <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                )}
              </button>

              {showArchived && (
                <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                  {archivedEvents.map((evt) => {
                    const rsvpsForEvt = eventRsvps.filter((r) => r.eventId === evt.id);
                    const enteredCount = rsvpsForEvt.filter(
                      (r) => r.registeredEvents.length > 0
                    ).length;
                    return (
                      <div
                        key={evt.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold tabular-nums text-[var(--text-muted)]">
                              {evt.eventDate}
                            </span>
                            <span className="font-bold text-[var(--text-primary)]">{evt.title}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--bg-input)] text-[10px] font-semibold text-[var(--text-secondary)]">
                              {evt.eventType}
                            </span>
                            {enteredCount > 0 && (
                              <span className="text-[11px] font-semibold text-[var(--brand-accent)]">
                                {enteredCount} entered
                              </span>
                            )}
                          </div>
                          {evt.location && (
                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                              {evt.location}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {isCoach && !isAdult && evt.eventType === 'Meet' && onOpenRegistration && (
                            <button
                              type="button"
                              onClick={() => onOpenRegistration(evt.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] font-semibold hover:border-[var(--brand-accent)]"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> View Matrix
                            </button>
                          )}
                          {isCoach && !isAdult && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadFile(
                                  `${evt.eventDate}-meet-report.csv`,
                                  generateMeetReportCsv(evt, athletes, eventRsvps),
                                  'text/csv;charset=utf-8'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] font-semibold"
                            >
                              <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> CSV
                            </button>
                          )}
                          {isCoach && (
                            <button
                              type="button"
                              onClick={() => onEditEvent(evt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] font-semibold"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
