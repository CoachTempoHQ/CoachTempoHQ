import { useMemo, useState } from 'react';
import {
  Archive,
  Bus,
  Calendar,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  ExternalLink,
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
  getTransportPolicyLabel,
  partitionEventsByArchive,
  resolveEventMeetType,
  resolveTransportPolicy,
  sanitizeExternalUrl,
} from '../engine/meets';
import { canParentRsvpForEvent } from '../lib/parentAccess';
import { getBandDisplayName, getBandPillProps } from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';

interface EventsViewProps {
  athlete: Athlete;
  athletes: Athlete[];
  events: TeamEvent[];
  eventRsvps: EventRsvp[];
  isCoach: boolean;
  isParent?: boolean;
  todayIso?: string;
  coachingMode?: CoachingMode;
  trainingBands?: TrainingBand[];
  teamName?: string;
  showDesktopHeader?: boolean;
  onSaveRsvp: (rsvp: EventRsvp) => void;
  onOpenNewEvent: () => void;
  onEditEvent: (evt: TeamEvent) => void;
  onOpenRegistration?: (meetId: string) => void;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events') => void;
}

export function EventsView({
  athlete,
  athletes,
  events,
  eventRsvps,
  isCoach,
  isParent = false,
  todayIso = new Date().toISOString().slice(0, 10),
  coachingMode = 'high_school',
  trainingBands = DEFAULT_TRAINING_BANDS,
  teamName,
  showDesktopHeader = false,
  onSaveRsvp,
  onOpenNewEvent,
  onEditEvent,
  onOpenRegistration,
  onOpenCalendarSubscribe,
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
    <div className="space-y-4 lg:space-y-5">
      {showDesktopHeader && (
        <div className="hidden lg:flex items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="min-w-0">
            <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
              {isAdult ? 'Goal Races' : 'Meets & Team Events'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              {isAdult
                ? `${sortedEvents.length} scheduled target ${sortedEvents.length === 1 ? 'race' : 'races'} with goal times and countdowns.`
                : `${sortedEvents.length} scheduled team meets, meetings, banquets, travel itineraries, and calendar exports.`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenCalendarSubscribe && (
              <button
                type="button"
                onClick={() => onOpenCalendarSubscribe('events')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Subscribe
              </button>
            )}
            {(isCoach || isAdult) && (
              <button
                type="button"
                onClick={onOpenNewEvent}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shrink-0"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                {isAdult ? 'Add Goal Race' : 'New Meet / Event'}
              </button>
            )}
          </div>
        </div>
      )}

      <div
        className={`${
          showDesktopHeader ? 'lg:hidden ' : ''
        }flex flex-wrap items-center justify-between gap-2`}
      >
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            {isAdult
              ? `Goal Races (${sortedEvents.length})`
              : `Meets & Team Events (${sortedEvents.length})`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenCalendarSubscribe && (
            <button
              type="button"
              onClick={() => onOpenCalendarSubscribe('events')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-bold"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Subscribe
            </button>
          )}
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
          <div
            className={
              expandedGridId
                ? 'space-y-4'
                : 'grid grid-cols-1 xl:grid-cols-2 gap-4 items-start'
            }
          >
          {upcomingEvents.map((evt) => {
            const myRsvp = myRsvpMap.get(evt.id);
            const rsvpsForEvt = eventRsvps.filter((r) => r.eventId === evt.id);
            const attendingRsvps = rsvpsForEvt.filter((r) => r.rsvpStatus === 'Attending');
            const attendingCount = attendingRsvps.length;
            const totalGuests = attendingRsvps.reduce((sum, r) => sum + (r.guestCount ?? 0), 0);
            const showGrid = expandedGridId === evt.id;
            const targetRunner = evt.athleteId ? athleteMap.get(evt.athleteId) : null;
            const runnerPill = targetRunner
              ? getBandPillProps(targetRunner.trainingGroup, trainingBands)
              : null;
            const diffDays = Math.ceil(
              (new Date(`${evt.eventDate}T12:00:00Z`).getTime() - Date.now()) / 86400000
            );
            const weeksUntil = diffDays >= 0 ? Math.max(0, Math.ceil(diffDays / 7)) : null;
            const timeWindow =
              evt.startTime && evt.endTime
                ? `${evt.startTime} – ${evt.endTime}`
                : evt.startTime || '';
            const transportPolicy = resolveTransportPolicy(evt.transportPolicy, evt.eventType);
            const showTransportSelect =
              transportPolicy === 'team_bus' ||
              transportPolicy === 'bus_optional' ||
              transportPolicy === 'carpool';
            const timelineItems = evt.timeline ?? [];
            const info = evt.additionalInfo ?? {};
            const safeLink = sanitizeExternalUrl(info.externalUrl);
            const infoBadges = [
              info.attire ? { label: 'Attire', value: info.attire } : null,
              info.mealInfo ? { label: 'Meal', value: info.mealInfo } : null,
              info.costInfo ? { label: 'Cost', value: info.costInfo } : null,
              info.parkingInfo ? { label: 'Parking', value: info.parkingInfo } : null,
              info.whatToBring ? { label: 'Bring', value: info.whatToBring } : null,
              info.contactInfo ? { label: 'Contact', value: info.contactInfo } : null,
            ].filter((item): item is { label: string; value: string } => item !== null);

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
                            : evt.eventCategory || evt.eventType}
                      </span>
                      {!isAdult && evt.includeParents && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                          <Users className="w-3 h-3" /> Parents Invited
                        </span>
                      )}
                      {!isAdult && evt.rsvpDeadline && evt.rsvpEnabled !== false && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-secondary)] tabular-nums">
                          RSVP by {evt.rsvpDeadline}
                        </span>
                      )}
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
                      {!isAdult && timeWindow && (
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Clock className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> {timeWindow}
                        </span>
                      )}
                      {evt.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> {evt.location}
                        </span>
                      )}
                      {!isAdult && transportPolicy !== 'none' && (
                        <span className="inline-flex items-center gap-1">
                          <Bus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          <span className="font-semibold">{getTransportPolicyLabel(transportPolicy)}</span>
                          {evt.busTime ? ` (${evt.busTime})` : ''}
                        </span>
                      )}
                      {!isAdult && transportPolicy === 'none' && evt.busTime && (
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
                    {!isAdult && evt.transportDetails && (
                      <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        Travel: {evt.transportDetails}
                      </p>
                    )}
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

                {/* Event Timeline / Itinerary */}
                {!isAdult && timelineItems.length > 0 && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 p-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <Clock className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Schedule &amp; Timeline
                    </p>
                    <ol className="space-y-1.5 text-xs">
                      {timelineItems.map((step) => (
                        <li key={step.id} className="flex items-start gap-2.5">
                          <span className="min-w-[4.5rem] font-bold tabular-nums text-[var(--brand-accent)] shrink-0">
                            {step.time || '•'}
                          </span>
                          <div className="min-w-0">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {step.title}
                            </span>
                            {step.notes && (
                              <span className="text-[var(--text-muted)]"> — {step.notes}</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* Additional Event Logistics */}
                {!isAdult && (infoBadges.length > 0 || safeLink) && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {infoBadges.map((item) => (
                      <div
                        key={item.label}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]/60"
                      >
                        <span className="font-bold text-[var(--text-secondary)]">{item.label}: </span>
                        <span className="text-[var(--text-primary)]">{item.value}</span>
                      </div>
                    ))}
                    {safeLink && (
                      <a
                        href={safeLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-xs font-bold hover:opacity-90"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        {info.externalUrlLabel || 'Event Info / Sign-Up'}
                      </a>
                    )}
                  </div>
                )}

                {/* Athlete / Parent RSVP & Event Registration (HS/Team only) */}
                {!isAdult && evt.rsvpEnabled !== false && (
                  isParent && !canParentRsvpForEvent(evt) ? (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[var(--text-secondary)]">
                        {athlete.displayName}&apos;s Status:{' '}
                        <span className="text-[var(--text-primary)]">
                          {myRsvp?.rsvpStatus ?? 'Pending'}
                        </span>
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Student-only event RSVP (Parent view-only)
                      </span>
                    </div>
                  ) : (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                      {isParent
                        ? `Parent / Family RSVP (${athlete.displayName}: ${myRsvp?.rsvpStatus ?? 'Pending'})`
                        : `Your RSVP & Entry (${myRsvp?.rsvpStatus ?? 'Pending'})`}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(isParent
                        ? ['Attending', 'Not Attending']
                        : ['Attending', 'Not Attending', 'Injury Reserve']
                      ).map((st) => (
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

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {showTransportSelect && (
                      <select
                        value={
                          myRsvp?.transportMode ??
                          (transportPolicy === 'carpool' ? 'Carpool' : 'Bus Both Ways')
                        }
                        onChange={(e) => updateMyRsvp(evt, { transportMode: e.target.value })}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] font-medium"
                      >
                        {transportPolicy === 'carpool' ? (
                          <>
                            <option value="Need Ride">Need Ride</option>
                            <option value="Can Drive / Carpool">Can Drive / Carpool</option>
                            <option value="Self-Transport">Self-Transport</option>
                          </>
                        ) : (
                          <>
                            <option value="Bus Both Ways">Bus Both Ways</option>
                            {transportPolicy === 'bus_optional' && (
                              <option value="Riding Home w/ Parents">Riding Home w/ Parents</option>
                            )}
                            {transportPolicy === 'bus_optional' && (
                              <option value="Self-Transport">Self-Transport</option>
                            )}
                          </>
                        )}
                      </select>
                    )}

                    {!isParent && evt.eventType === 'Meet' && evt.eventsOffered.length > 0 && (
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

                    {(evt.eventType === 'Team Event' || evt.includeParents) && (
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Family / Guests:
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={12}
                          value={myRsvp?.guestCount ?? 0}
                          onChange={(e) =>
                            updateMyRsvp(evt, {
                              guestCount: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                </div>
                  )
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
                      {showGrid ? 'Hide' : 'Show'} Registration Grid ({attendingCount} Attending
                      {totalGuests > 0 ? ` + ${totalGuests} Guests` : ''} / {rsvpsForEvt.length}{' '}
                      Responses)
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
          </div>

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
