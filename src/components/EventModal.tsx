import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bus,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Clock,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  EventAdditionalInfo,
  EventTimelineItem,
  EventTransportPolicy,
  MeetEventDefaults,
  MeetType,
  SeasonSport,
  TeamEvent,
} from '../types/domain';
import {
  MEET_EVENT_CATALOG,
  TEAM_EVENT_CATEGORIES,
  TRANSPORT_POLICY_OPTIONS,
  getDefaultEventsForMeetType,
  getEventTimelineTemplate,
  getMeetTypeLabel,
  resolveEventMeetType,
  resolveTransportPolicy,
  sanitizeEventAdditionalInfo,
  sanitizeEventTimeline,
} from '../engine/meets';
import { ADULT_RACE_DISTANCES } from '../engine/cellFormatter';

interface EventModalProps {
  open: boolean;
  seasonId: string;
  initialEvent: TeamEvent | null;
  athletes: Athlete[];
  defaultDate: string;
  coachingMode?: CoachingMode;
  enabledEvents?: string[];
  meetEventDefaults?: MeetEventDefaults;
  activeSeasonSport?: SeasonSport;
  currentAthleteId?: string | null;
  isCoach?: boolean;
  onClose: () => void;
  onSave: (event: TeamEvent) => void;
}

const PARENT_FRIENDLY_CATEGORIES = new Set([
  'Call-Out Meeting',
  'Banquet',
  'Parent Meeting',
  'Fundraiser',
]);

function makeTimelineRow(): EventTimelineItem {
  return {
    id: `tl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    time: '',
    title: '',
    notes: '',
  };
}

export function EventModal({
  open,
  seasonId,
  initialEvent,
  athletes,
  defaultDate,
  coachingMode = 'high_school',
  meetEventDefaults,
  activeSeasonSport = 'Track',
  currentAthleteId,
  isCoach = true,
  onClose,
  onSave,
}: EventModalProps) {
  const isAdult = coachingMode === 'adult';
  const [draft, setDraft] = useState<TeamEvent | null>(null);
  const [customEventInput, setCustomEventInput] = useState('');
  const [showAdditionalInfo, setShowAdditionalInfo] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialEvent) {
      const resolvedType = resolveEventMeetType(initialEvent);
      const cleanInfo = sanitizeEventAdditionalInfo(initialEvent.additionalInfo);
      setDraft({
        ...initialEvent,
        meetType: resolvedType,
        isIndoor: resolvedType === 'indoor_track',
        startTime: initialEvent.startTime ?? '',
        endTime: initialEvent.endTime ?? '',
        includeParents: Boolean(initialEvent.includeParents),
        rsvpEnabled: initialEvent.rsvpEnabled !== false,
        rsvpDeadline: initialEvent.rsvpDeadline ?? null,
        transportPolicy: resolveTransportPolicy(
          initialEvent.transportPolicy,
          initialEvent.eventType
        ),
        transportDetails: initialEvent.transportDetails ?? '',
        timeline: sanitizeEventTimeline(initialEvent.timeline),
        additionalInfo: cleanInfo,
        relayRosters: initialEvent.relayRosters ?? {},
      });
      setShowAdditionalInfo(Object.keys(cleanInfo).length > 0);
    } else {
      const defaultMeetType: MeetType = activeSeasonSport === 'XC' ? 'xc' : 'outdoor_track';
      setDraft({
        id: `EVT-${defaultDate}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        seasonId,
        athleteId: isAdult ? (isCoach ? athletes[0]?.id ?? null : currentAthleteId ?? null) : null,
        eventDate: defaultDate,
        eventType: 'Meet',
        meetType: defaultMeetType,
        eventCategory: undefined,
        title: '',
        startTime: '',
        endTime: '',
        includeParents: false,
        rsvpEnabled: true,
        rsvpDeadline: null,
        transportPolicy: isAdult ? 'none' : 'bus_optional',
        transportDetails: '',
        timeline: [],
        additionalInfo: {},
        raceDistance: isAdult ? 'Half Marathon' : '',
        goalTime: '',
        location: '',
        busTime: '',
        raceSchedule: '',
        isIndoor: false,
        eventsOffered: isAdult ? [] : getDefaultEventsForMeetType(defaultMeetType, meetEventDefaults),
        relayRosters: {},
        notes: '',
      });
      setShowAdditionalInfo(false);
    }
    setCustomEventInput('');
  }, [
    open,
    initialEvent,
    seasonId,
    defaultDate,
    isAdult,
    isCoach,
    athletes,
    currentAthleteId,
    activeSeasonSport,
    meetEventDefaults,
  ]);

  if (!open || !draft) return null;

  const currentMeetType: MeetType = resolveEventMeetType(draft);
  const currentPolicy: EventTransportPolicy = resolveTransportPolicy(
    draft.transportPolicy,
    draft.eventType
  );
  const timeline = draft.timeline ?? [];
  const info: EventAdditionalInfo = draft.additionalInfo ?? {};

  const handleSelectEventType = (nextEventType: 'Meet' | 'Team Event') => {
    setDraft((prev) => {
      if (!prev || prev.eventType === nextEventType) return prev;
      if (nextEventType === 'Team Event') {
        const nextCategory = prev.eventCategory || 'Team Meeting';
        return {
          ...prev,
          eventType: 'Team Event',
          eventCategory: nextCategory,
          includeParents:
            prev.includeParents || PARENT_FRIENDLY_CATEGORIES.has(nextCategory),
          transportPolicy:
            prev.transportPolicy && prev.transportPolicy !== 'bus_optional'
              ? prev.transportPolicy
              : 'self_transport',
        };
      }
      return {
        ...prev,
        eventType: 'Meet',
        eventCategory: undefined,
        transportPolicy:
          prev.transportPolicy === 'self_transport' || !prev.transportPolicy
            ? 'bus_optional'
            : prev.transportPolicy,
      };
    });
  };

  const handleSelectTeamCategory = (cat: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const shouldSuggestParents = !initialEvent && PARENT_FRIENDLY_CATEGORIES.has(cat);
      return {
        ...prev,
        eventCategory: cat,
        ...(shouldSuggestParents ? { includeParents: true } : {}),
      };
    });
  };

  const handleSelectMeetType = (nextType: MeetType) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        meetType: nextType,
        isIndoor: nextType === 'indoor_track',
        eventsOffered: getDefaultEventsForMeetType(nextType, meetEventDefaults),
      };
    });
  };

  const toggleOffered = (evtName: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.eventsOffered.includes(evtName)
        ? prev.eventsOffered.filter((e) => e !== evtName)
        : [...prev.eventsOffered, evtName];
      return { ...prev, eventsOffered: next };
    });
  };

  const handleAddCustomEvent = () => {
    const clean = customEventInput.trim();
    if (!clean) return;
    setDraft((prev) => {
      if (!prev) return prev;
      if (prev.eventsOffered.includes(clean)) return prev;
      return { ...prev, eventsOffered: [...prev.eventsOffered, clean] };
    });
    setCustomEventInput('');
  };

  const updateTimelineItem = (
    idx: number,
    patch: Partial<EventTimelineItem>
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const cur = prev.timeline ?? [];
      return {
        ...prev,
        timeline: cur.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
      };
    });
  };

  const moveTimelineItem = (idx: number, delta: -1 | 1) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const cur = [...(prev.timeline ?? [])];
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= cur.length) return prev;
      const [moved] = cur.splice(idx, 1);
      cur.splice(nextIdx, 0, moved);
      return { ...prev, timeline: cur };
    });
  };

  const removeTimelineItem = (idx: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        timeline: (prev.timeline ?? []).filter((_, i) => i !== idx),
      };
    });
  };

  const updateAdditionalInfo = (patch: Partial<EventAdditionalInfo>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        additionalInfo: { ...(prev.additionalInfo ?? {}), ...patch },
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTimeline = sanitizeEventTimeline(draft.timeline);
    const cleanedInfo = sanitizeEventAdditionalInfo(draft.additionalInfo);
    const basePayload: TeamEvent = {
      ...draft,
      timeline: cleanedTimeline,
      additionalInfo: cleanedInfo,
      rsvpDeadline: draft.rsvpDeadline || null,
      relayRosters: draft.relayRosters ?? {},
    };
    if (!isAdult && draft.eventType === 'Meet') {
      onSave({
        ...basePayload,
        meetType: currentMeetType,
        isIndoor: currentMeetType === 'indoor_track',
      });
      return;
    }
    onSave(basePayload);
  };

  const defaultForType = getDefaultEventsForMeetType(currentMeetType, meetEventDefaults);
  const eventSuggestions = Array.from(
    new Set([
      ...defaultForType,
      ...MEET_EVENT_CATALOG[currentMeetType],
      ...draft.eventsOffered,
    ])
  );
  const activeAthletes = athletes
    .filter((a) => a.isActive)
    .sort((a, b) => a.lastName.localeCompare(b.lastName));
  const showBusTimeInput =
    draft.eventType === 'Meet' ||
    currentPolicy === 'team_bus' ||
    currentPolicy === 'bus_optional';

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
                {isAdult ? 'Goal Race Editor' : 'Meet & Team Event Creator'}
              </span>
              <h3 className="text-base font-bold">
                {initialEvent
                  ? initialEvent.title
                  : isAdult
                    ? 'Add Goal Race'
                    : 'Create Meet, Meeting, or Banquet'}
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
              {/* Event Type Toggle & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Event Type
                  </label>
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1">
                    {(
                      [
                        { id: 'Meet', label: 'Meet' },
                        { id: 'Team Event', label: 'Team Event / Meeting' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectEventType(opt.id)}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-bold transition ${
                          draft.eventType === opt.id
                            ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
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
              </div>

              {/* Team Event Category Chips */}
              {draft.eventType === 'Team Event' && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Event Category
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {TEAM_EVENT_CATEGORIES.map((cat) => {
                      const active = (draft.eventCategory || 'Team Meeting') === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => handleSelectTeamCategory(cat)}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                            active
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                              : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Meet Format */}
              {draft.eventType === 'Meet' && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Meet Format / Type
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1">
                    {(
                      [
                        { id: 'outdoor_track', label: 'Outdoor Track' },
                        { id: 'indoor_track', label: 'Indoor Track' },
                        { id: 'xc', label: 'XC Meet' },
                      ] as const
                    ).map((opt) => {
                      const active = currentMeetType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectMeetType(opt.id)}
                          className={`py-2 px-2.5 rounded-lg text-xs font-bold transition ${
                            active
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] shadow-xs'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Title & Location */}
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
                    placeholder={
                      draft.eventType === 'Team Event'
                        ? 'e.g. 2027 XC Call-Out Meeting or Team Banquet'
                        : 'e.g. Hoosier State Relays Qualifier'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Location / Venue
                  </label>
                  <input
                    type="text"
                    value={draft.location}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    placeholder={
                      draft.eventType === 'Team Event'
                        ? 'e.g. Student Life Center / Cafeteria'
                        : 'e.g. Fall Creek Fieldhouse'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
              </div>

              {/* Start / End Time & Schedule */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Start Time
                  </label>
                  <input
                    type="text"
                    value={draft.startTime ?? ''}
                    onChange={(e) => setDraft({ ...draft, startTime: e.target.value })}
                    placeholder="e.g. 6:00 PM"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    End Time
                  </label>
                  <input
                    type="text"
                    value={draft.endTime ?? ''}
                    onChange={(e) => setDraft({ ...draft, endTime: e.target.value })}
                    placeholder="e.g. 7:30 PM"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    {draft.eventType === 'Meet' ? 'Race Schedule Summary' : 'Short Time Note'}
                  </label>
                  <input
                    type="text"
                    value={draft.raceSchedule}
                    onChange={(e) => setDraft({ ...draft, raceSchedule: e.target.value })}
                    placeholder={
                      draft.eventType === 'Meet'
                        ? 'Girls: 9:30a • Boys: 10:15a'
                        : 'Doors open 5:45p'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
                  />
                </div>
              </div>

              {/* Audience & RSVP Settings */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  <Users className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Audience &amp; RSVPs
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  <label className="flex items-start gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.includeParents)}
                      onChange={(e) =>
                        setDraft({ ...draft, includeParents: e.target.checked })
                      }
                      className="mt-0.5 rounded"
                    />
                    <span>
                      <strong className="font-bold text-[var(--text-primary)]">
                        Include Parents / Families
                      </strong>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        Allows parent view-only accounts to see &amp; RSVP
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.rsvpEnabled !== false}
                      onChange={(e) =>
                        setDraft({ ...draft, rsvpEnabled: e.target.checked })
                      }
                      className="mt-0.5 rounded"
                    />
                    <span>
                      <strong className="font-bold text-[var(--text-primary)]">
                        Collect RSVPs
                      </strong>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        Enable attendance &amp; guest counts
                      </span>
                    </span>
                  </label>

                  {draft.rsvpEnabled !== false && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        RSVP Deadline (optional)
                      </label>
                      <input
                        type="date"
                        value={draft.rsvpDeadline ?? ''}
                        onChange={(e) =>
                          setDraft({ ...draft, rsvpDeadline: e.target.value || null })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Transportation */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  <Bus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Transportation
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Transportation Policy
                    </label>
                    <select
                      value={currentPolicy}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          transportPolicy: e.target.value as EventTransportPolicy,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                    >
                      {TRANSPORT_POLICY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {showBusTimeInput ? (
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Bus Departure / Return Times
                      </label>
                      <input
                        type="text"
                        value={draft.busTime}
                        onChange={(e) => setDraft({ ...draft, busTime: e.target.value })}
                        placeholder="Varsity: 7:30a • Return: ~3:30p"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Drop-Off / Travel Details
                      </label>
                      <input
                        type="text"
                        value={draft.transportDetails ?? ''}
                        onChange={(e) =>
                          setDraft({ ...draft, transportDetails: e.target.value })
                        }
                        placeholder="e.g. Drop off at Softball Field / Park in South Lot"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                  )}
                </div>

                {showBusTimeInput && (
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Transportation / Dismissal Notes (optional)
                    </label>
                    <input
                      type="text"
                      value={draft.transportDetails ?? ''}
                      onChange={(e) =>
                        setDraft({ ...draft, transportDetails: e.target.value })
                      }
                      placeholder="e.g. Bus departs from Door #8; parent sign-out required to ride home"
                      className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Meet Events Offered */}
              {draft.eventType === 'Meet' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      Events Offered for This Meet ({draft.eventsOffered.length})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                eventsOffered: getDefaultEventsForMeetType(
                                  currentMeetType,
                                  meetEventDefaults
                                ),
                              }
                            : prev
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset to {getMeetTypeLabel(currentMeetType)}{' '}
                      Defaults
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {eventSuggestions.map((evt) => {
                      const active = draft.eventsOffered.includes(evt);
                      return (
                        <button
                          key={evt}
                          type="button"
                          onClick={() => toggleOffered(evt)}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                            active
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                              : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                          }`}
                        >
                          {evt}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={customEventInput}
                      onChange={(e) => setCustomEventInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomEvent();
                        }
                      }}
                      placeholder={
                        currentMeetType === 'xc'
                          ? 'Add custom division (e.g. Open 5K)...'
                          : 'Add custom event (e.g. Freshman 1600m, SMR)...'
                      }
                      className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomEvent}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Add
                    </button>
                  </div>
                </div>
              )}

              {/* Event Timeline / Itinerary Builder */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    <Clock className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Event Timeline / Itinerary ({timeline.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                timeline: getEventTimelineTemplate(
                                  draft.eventType === 'Meet'
                                    ? 'meet'
                                    : draft.eventCategory === 'Banquet'
                                      ? 'banquet'
                                      : 'callout'
                                ),
                              }
                            : prev
                        )
                      }
                      className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold hover:border-[var(--brand-accent)]"
                    >
                      Load Sample{' '}
                      {draft.eventType === 'Meet'
                        ? 'Meet'
                        : draft.eventCategory === 'Banquet'
                          ? 'Banquet'
                          : 'Call-Out'}{' '}
                      Agenda
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) =>
                          prev
                            ? { ...prev, timeline: [...(prev.timeline ?? []), makeTimelineRow()] }
                            : prev
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold"
                    >
                      <Plus className="w-3 h-3 text-[var(--brand-accent)]" /> Add Step
                    </button>
                  </div>
                </div>

                {timeline.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Build a chronological schedule for athletes and parents (e.g. Check-in, Dinner, Awards, or Bus Departure → Race Times).
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {timeline.map((row, idx) => (
                      <div key={row.id} className="grid grid-cols-12 gap-1.5 items-center">
                        <input
                          type="text"
                          value={row.time}
                          onChange={(e) => updateTimelineItem(idx, { time: e.target.value })}
                          placeholder="6:00 PM"
                          className="col-span-3 sm:col-span-2 px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs tabular-nums"
                        />
                        <input
                          type="text"
                          value={row.title}
                          onChange={(e) => updateTimelineItem(idx, { title: e.target.value })}
                          placeholder="Agenda step (e.g. Dinner)"
                          className="col-span-5 sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                        />
                        <input
                          type="text"
                          value={row.notes ?? ''}
                          onChange={(e) => updateTimelineItem(idx, { notes: e.target.value })}
                          placeholder="Details (optional)"
                          className="col-span-4 sm:col-span-3 px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                        />
                        <div className="col-span-12 sm:col-span-2 flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveTimelineItem(idx, -1)}
                            aria-label="Move step up"
                            className="p-1 rounded hover:bg-[var(--bg-card)] text-[var(--text-muted)] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === timeline.length - 1}
                            onClick={() => moveTimelineItem(idx, 1)}
                            aria-label="Move step down"
                            className="p-1 rounded hover:bg-[var(--bg-card)] text-[var(--text-muted)] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeTimelineItem(idx)}
                            aria-label="Remove timeline step"
                            className="p-1 rounded hover:bg-[var(--rose-soft)] text-[var(--rose)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Additional Logistics (Attire, Meal, Cost, Parking, Bring, Link) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdditionalInfo((v) => !v)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-[var(--bg-card)]/40 transition"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    {showAdditionalInfo ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    )}
                    Logistics &amp; Additional Info (Attire, Meals, Cost, Parking, Links)
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {Object.keys(sanitizeEventAdditionalInfo(info)).length > 0
                      ? `${Object.keys(sanitizeEventAdditionalInfo(info)).length} set`
                      : 'Optional'}
                  </span>
                </button>

                {showAdditionalInfo && (
                  <div className="p-3.5 pt-1 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Attire / Uniform
                      </label>
                      <input
                        type="text"
                        value={info.attire ?? ''}
                        onChange={(e) => updateAdditionalInfo({ attire: e.target.value })}
                        placeholder="e.g. Semi-formal or Team Singlet"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Meal / Refreshments
                      </label>
                      <input
                        type="text"
                        value={info.mealInfo ?? ''}
                        onChange={(e) => updateAdditionalInfo({ mealInfo: e.target.value })}
                        placeholder="e.g. Pasta dinner provided; bring dessert by grade"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Cost / Admission / Fee
                      </label>
                      <input
                        type="text"
                        value={info.costInfo ?? ''}
                        onChange={(e) => updateAdditionalInfo({ costInfo: e.target.value })}
                        placeholder="e.g. Athletes free • Guests $15 / Spectator $7"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Parking / Entrance
                      </label>
                      <input
                        type="text"
                        value={info.parkingInfo ?? ''}
                        onChange={(e) => updateAdditionalInfo({ parkingInfo: e.target.value })}
                        placeholder="e.g. Park in West Lot, enter Door #5"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        What to Bring
                      </label>
                      <input
                        type="text"
                        value={info.whatToBring ?? ''}
                        onChange={(e) => updateAdditionalInfo({ whatToBring: e.target.value })}
                        placeholder="e.g. Spikes, water bottle, warm layers"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Contact / Coordinator
                      </label>
                      <input
                        type="text"
                        value={info.contactInfo ?? ''}
                        onChange={(e) => updateAdditionalInfo({ contactInfo: e.target.value })}
                        placeholder="e.g. Coach Gross or Team Parent Lead"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        External Info / Sign-Up URL (https://)
                      </label>
                      <input
                        type="url"
                        value={info.externalUrl ?? ''}
                        onChange={(e) => updateAdditionalInfo({ externalUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Link Button Label
                      </label>
                      <input
                        type="text"
                        value={info.externalUrlLabel ?? ''}
                        onChange={(e) =>
                          updateAdditionalInfo({ externalUrlLabel: e.target.value })
                        }
                        placeholder="e.g. Heat Sheets / SignUpGenius"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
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
