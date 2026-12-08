import { useEffect, useState } from 'react';
import { CalendarPlus, Users, X } from 'lucide-react';
import type { Athlete, CoachingMode, TeamEvent } from '../types/domain';
import { INDOOR_TRACK_EVENTS, OUTDOOR_TRACK_EVENTS, XC_MEET_EVENTS } from '../engine/meets';
import { ADULT_RACE_DISTANCES } from '../engine/cellFormatter';

interface EventModalProps {
  open: boolean;
  seasonId: string;
  initialEvent: TeamEvent | null;
  athletes: Athlete[];
  defaultDate: string;
  coachingMode?: CoachingMode;
  enabledEvents?: string[];
  currentAthleteId?: string | null;
  isCoach?: boolean;
  onClose: () => void;
  onSave: (event: TeamEvent) => void;
}

const RELAY_SLOTS = [
  'Girls 4x100m',
  'Boys 4x100m',
  'Girls 4x400m',
  'Boys 4x400m',
  'Girls 4x800m',
  'Boys 4x800m',
  'Girls DMR',
  'Boys DMR',
];

export function EventModal({
  open,
  seasonId,
  initialEvent,
  athletes,
  defaultDate,
  coachingMode = 'high_school',
  enabledEvents,
  currentAthleteId,
  isCoach = true,
  onClose,
  onSave,
}: EventModalProps) {
  const isAdult = coachingMode === 'adult';
  const [draft, setDraft] = useState<TeamEvent | null>(null);
  const [activeRelaySlot, setActiveRelaySlot] = useState<string>('Girls 4x800m');

  useEffect(() => {
    if (!open) return;
    if (initialEvent) {
      setDraft({ ...initialEvent });
    } else {
      setDraft({
        id: `EVT-${defaultDate}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        seasonId,
        athleteId: isAdult ? (isCoach ? athletes[0]?.id ?? null : currentAthleteId ?? null) : null,
        eventDate: defaultDate,
        eventType: 'Meet',
        title: '',
        raceDistance: isAdult ? 'Half Marathon' : '',
        goalTime: '',
        location: '',
        busTime: '',
        raceSchedule: '',
        isIndoor: false,
        eventsOffered: isAdult
          ? []
          : enabledEvents && enabledEvents.length > 0
            ? [...enabledEvents]
            : ['3200m', '1600m', '800m', '4x800m'],
        relayRosters: {},
        notes: '',
      });
    }
    setActiveRelaySlot('Girls 4x800m');
  }, [open, initialEvent, seasonId, defaultDate, isAdult, isCoach, athletes, currentAthleteId]);

  if (!open || !draft) return null;

  const toggleOffered = (evtName: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.eventsOffered.includes(evtName)
        ? prev.eventsOffered.filter((e) => e !== evtName)
        : [...prev.eventsOffered, evtName];
      return { ...prev, eventsOffered: next };
    });
  };

  const toggleRelayAthlete = (athleteId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const cur = prev.relayRosters[activeRelaySlot] ?? [];
      const next = cur.includes(athleteId)
        ? cur.filter((id) => id !== athleteId)
        : [...cur, athleteId];
      return {
        ...prev,
        relayRosters: { ...prev.relayRosters, [activeRelaySlot]: next },
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
  };

  const eventSuggestions = Array.from(
    new Set([
      ...(enabledEvents && enabledEvents.length > 0 ? enabledEvents : []),
      ...(draft.isIndoor ? INDOOR_TRACK_EVENTS : OUTDOOR_TRACK_EVENTS),
      ...XC_MEET_EVENTS,
    ])
  );
  const currentRelayList = draft.relayRosters[activeRelaySlot] ?? [];
  const activeAthletes = athletes
    .filter((a) => a.isActive)
    .sort((a, b) => a.lastName.localeCompare(b.lastName));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
                {isAdult ? 'Goal Race Editor' : 'Meet & Team Event Editor'}
              </span>
              <h3 className="text-base font-bold">
                {initialEvent
                  ? initialEvent.title
                  : isAdult
                    ? 'Add Goal Race'
                    : 'Create New Meet or Event'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event modal"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isAdult ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {isCoach && (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Runner
                    </label>
                    <select
                      value={draft.athleteId ?? ''}
                      onChange={(e) => setDraft({ ...draft, athleteId: e.target.value || null })}
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                    >
                      <option value="">All Runners (Shared Race)</option>
                      {activeAthletes.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Race Date
                  </label>
                  <input
                    type="date"
                    required
                    value={draft.eventDate}
                    onChange={(e) => setDraft({ ...draft, eventDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Race Name
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="e.g. Carmel Marathon"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Distance
                  </label>
                  <select
                    value={draft.raceDistance || 'Half Marathon'}
                    onChange={(e) => setDraft({ ...draft, raceDistance: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  >
                    {ADULT_RACE_DISTANCES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Goal Finish Time (optional)
                  </label>
                  <input
                    type="text"
                    value={draft.goalTime ?? ''}
                    onChange={(e) => setDraft({ ...draft, goalTime: e.target.value })}
                    placeholder="e.g. 3:12:00 or 1:28:30"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    City / Location
                  </label>
                  <input
                    type="text"
                    value={draft.location}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    placeholder="e.g. Indianapolis, IN"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Event Type
              </label>
              <select
                value={draft.eventType}
                onChange={(e) =>
                  setDraft({ ...draft, eventType: e.target.value as 'Meet' | 'Team Event' })
                }
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              >
                <option value="Meet">Meet</option>
                <option value="Team Event">Team Event</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Date
              </label>
              <input
                type="date"
                required
                value={draft.eventDate}
                onChange={(e) => setDraft({ ...draft, eventDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <div className="col-span-2 sm:col-span-1 flex items-end">
              <label className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isIndoor}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      isIndoor: e.target.checked,
                      eventsOffered: e.target.checked
                        ? [...INDOOR_TRACK_EVENTS]
                        : [...OUTDOOR_TRACK_EVENTS],
                    })
                  }
                />
                Indoor Track
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Title
              </label>
              <input
                type="text"
                required
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="e.g. Hoosier State Relays Qualifier"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Location
              </label>
              <input
                type="text"
                value={draft.location}
                onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                placeholder="e.g. Fall Creek Fieldhouse"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Bus Times
              </label>
              <input
                type="text"
                value={draft.busTime}
                onChange={(e) => setDraft({ ...draft, busTime: e.target.value })}
                placeholder="Varsity: 7:30a • JV: 8:30a"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Race / Event Schedule
              </label>
              <input
                type="text"
                value={draft.raceSchedule}
                onChange={(e) => setDraft({ ...draft, raceSchedule: e.target.value })}
                placeholder="Girls: 9:30a • Boys: 10:15a"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
          </div>

          {draft.eventType === 'Meet' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Events Offered for Registration
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {eventSuggestions.map((evt) => {
                    const active = draft.eventsOffered.includes(evt);
                    return (
                      <button
                        key={evt}
                        type="button"
                        onClick={() => toggleOffered(evt)}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                          active
                            ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                            : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {evt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text-secondary)] mr-1">
                    <Users className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Relay Builder:
                  </span>
                  {RELAY_SLOTS.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setActiveRelaySlot(slot)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                        activeRelaySlot === slot
                          ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)] border-[var(--brand-accent)]'
                          : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {slot} ({(draft.relayRosters[slot] ?? []).length})
                    </button>
                  ))}
                </div>

                <div className="max-h-36 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {activeAthletes.map((a) => {
                    const picked = currentRelayList.includes(a.id);
                    const legIdx = currentRelayList.indexOf(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => toggleRelayAthlete(a.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs text-left border truncate ${
                          picked
                            ? 'bg-[var(--gold-soft)] border-[var(--brand-accent)] font-bold'
                            : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {picked ? `#${legIdx + 1} ` : ''}
                        {a.displayName}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              {isAdult ? 'Race Strategy & Notes' : 'Details & Parent Notes'}
            </label>
            <textarea
              rows={2}
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
            />
          </div>
        </div>

        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-[2] py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold hover:opacity-95"
          >
            Save {isAdult ? 'Goal Race' : 'Event'}
          </button>
        </div>
      </form>
    </div>
  );
}
