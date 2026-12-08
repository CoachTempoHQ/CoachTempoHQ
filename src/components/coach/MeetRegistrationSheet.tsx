import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  Copy,
  Download,
  Flag,
  Lock,
  Plus,
  Search,
  Settings2,
  Unlock,
} from 'lucide-react';
import type {
  Athlete,
  Coach,
  CoachingMode,
  DisciplineId,
  EventRsvp,
  MeetEventDefaults,
  TeamEvent,
  TrainingBand,
} from '../../types/domain';
import {
  canCoachEditEvent,
  copyMeetRegistrations,
  generateMeetRegistrationMatrixCsv,
  getCoachEditableDisciplines,
  getEventDisciplines,
  getMeetTypeLabel,
  isAthletePrimaryEvent,
  isHeadOrFullAccessCoach,
  partitionEventsByArchive,
  resolveEventMeetType,
  resolveMeetRegistrationEvents,
} from '../../engine/meets';
import {
  ALL_DISCIPLINES,
  getAthleteDisciplines,
  getDisciplineMeta,
} from '../../lib/disciplines';
import { getBandDisplayName, getBandPillProps } from '../../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';

interface MeetRegistrationSheetProps {
  events: TeamEvent[];
  eventRsvps: EventRsvp[];
  athletes: Athlete[];
  allAthletes?: Athlete[];
  todayIso: string;
  currentCoach?: Coach | null;
  isAdmin?: boolean;
  enabledDisciplines?: DisciplineId[];
  enabledEvents?: string[];
  meetEventDefaults?: MeetEventDefaults;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  teamName?: string;
  initialMeetId?: string | null;
  onSaveRsvp: (rsvp: EventRsvp) => void;
  onSaveRsvpsBatch?: (rsvps: EventRsvp[], message?: string) => void;
  onOpenNewEvent?: () => void;
  onEditEvent?: (evt: TeamEvent) => void;
}

export function MeetRegistrationSheet({
  events,
  eventRsvps,
  athletes,
  allAthletes,
  todayIso,
  currentCoach = null,
  isAdmin = false,
  enabledDisciplines = ['distance'],
  enabledEvents = [],
  meetEventDefaults,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  initialMeetId = null,
  onSaveRsvp,
  onSaveRsvpsBatch,
  onOpenNewEvent,
  onEditEvent,
}: MeetRegistrationSheetProps) {
  const isAdultMode = coachingMode === 'adult';
  const rosterAthletes = useMemo(() => {
    const source = allAthletes && allAthletes.length > 0 ? allAthletes : athletes;
    return source
      .filter((a) => a.isActive)
      .slice()
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  }, [allAthletes, athletes]);

  const meetEvents = useMemo(
    () => events.filter((e) => e.eventType === 'Meet'),
    [events]
  );

  const { upcoming, archived } = useMemo(
    () => partitionEventsByArchive(meetEvents, todayIso),
    [meetEvents, todayIso]
  );

  const [bucket, setBucket] = useState<'upcoming' | 'archived'>(() =>
    upcoming.length > 0 ? 'upcoming' : archived.length > 0 ? 'archived' : 'upcoming'
  );
  const [selectedMeetId, setSelectedMeetId] = useState<string>(() => {
    if (initialMeetId && meetEvents.some((e) => e.id === initialMeetId)) {
      return initialMeetId;
    }
    return upcoming[0]?.id ?? archived[0]?.id ?? '';
  });

  useEffect(() => {
    if (!initialMeetId) return;
    const match = meetEvents.find((e) => e.id === initialMeetId);
    if (!match) return;
    setBucket(match.eventDate < todayIso ? 'archived' : 'upcoming');
    setSelectedMeetId(match.id);
  }, [initialMeetId, meetEvents, todayIso]);

  const activeBucketEvents = bucket === 'upcoming' ? upcoming : archived;

  useEffect(() => {
    if (activeBucketEvents.length === 0) {
      if (bucket === 'upcoming' && archived.length > 0 && !selectedMeetId) {
        setBucket('archived');
        setSelectedMeetId(archived[0].id);
      }
      return;
    }
    if (!activeBucketEvents.some((e) => e.id === selectedMeetId)) {
      setSelectedMeetId(activeBucketEvents[0].id);
    }
  }, [activeBucketEvents, archived, bucket, selectedMeetId]);

  const selectedMeet = useMemo(
    () => meetEvents.find((e) => e.id === selectedMeetId) ?? activeBucketEvents[0] ?? null,
    [meetEvents, selectedMeetId, activeBucketEvents]
  );

  const isArchivedMeet = Boolean(selectedMeet && selectedMeet.eventDate < todayIso);
  const [unlockArchivedEdits, setUnlockArchivedEdits] = useState(false);

  useEffect(() => {
    setUnlockArchivedEdits(false);
  }, [selectedMeet?.id]);

  const headOrFullAccess = useMemo(
    () => isHeadOrFullAccessCoach(currentCoach, enabledDisciplines, isAdmin),
    [currentCoach, enabledDisciplines, isAdmin]
  );

  const editableDisciplines = useMemo(
    () => getCoachEditableDisciplines(currentCoach, enabledDisciplines, isAdmin),
    [currentCoach, enabledDisciplines, isAdmin]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [disciplineFilter, setDisciplineFilter] = useState<'ALL' | 'MY' | DisciplineId>(() =>
    headOrFullAccess || editableDisciplines.length === 0 ? 'ALL' : 'MY'
  );
  const [enteredOnly, setEnteredOnly] = useState(false);
  const [includeAllProgramEvents, setIncludeAllProgramEvents] = useState(false);
  const [copySourceId, setCopySourceId] = useState('');
  const [copiedTable, setCopiedTable] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const meetRsvps = useMemo(() => {
    if (!selectedMeet) return [];
    return eventRsvps.filter((r) => r.eventId === selectedMeet.id);
  }, [eventRsvps, selectedMeet]);

  const rsvpByAthleteId = useMemo(() => {
    const map = new Map<string, EventRsvp>();
    for (const r of meetRsvps) {
      map.set(r.athleteId, r);
    }
    return map;
  }, [meetRsvps]);

  const selectedMeetType = selectedMeet ? resolveEventMeetType(selectedMeet) : 'outdoor_track';

  const eventColumns = useMemo(
    () =>
      resolveMeetRegistrationEvents(
        selectedMeet,
        enabledEvents,
        meetRsvps,
        includeAllProgramEvents,
        meetEventDefaults
      ),
    [selectedMeet, enabledEvents, meetRsvps, includeAllProgramEvents, meetEventDefaults]
  );

  const visibleAthletes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rosterAthletes.filter((athlete) => {
      if (genderFilter !== 'ALL' && athlete.gender !== genderFilter) return false;
      if (q) {
        const bandName = getBandDisplayName(athlete.trainingGroup, trainingBands).toLowerCase();
        const matchesQuery =
          athlete.displayName.toLowerCase().includes(q) || bandName.includes(q);
        if (!matchesQuery) return false;
      }
      if (disciplineFilter !== 'ALL') {
        const athleteDiscs = getAthleteDisciplines(athlete, trainingBands);
        if (disciplineFilter === 'MY') {
          if (editableDisciplines.length > 0 && !athleteDiscs.some((d) => editableDisciplines.includes(d))) {
            return false;
          }
        } else if (!athleteDiscs.includes(disciplineFilter)) {
          return false;
        }
      }
      if (enteredOnly) {
        const rsvp = rsvpByAthleteId.get(athlete.id);
        if (!rsvp || rsvp.registeredEvents.length === 0) return false;
      }
      return true;
    });
  }, [
    rosterAthletes,
    genderFilter,
    searchQuery,
    trainingBands,
    disciplineFilter,
    editableDisciplines,
    enteredOnly,
    rsvpByAthleteId,
  ]);

  const columnCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of eventColumns) counts.set(ev, 0);
    for (const athlete of visibleAthletes) {
      const registered = rsvpByAthleteId.get(athlete.id)?.registeredEvents ?? [];
      for (const ev of registered) {
        if (counts.has(ev)) {
          counts.set(ev, (counts.get(ev) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [eventColumns, visibleAthletes, rsvpByAthleteId]);

  const grandTotalEntries = useMemo(() => {
    let total = 0;
    columnCounts.forEach((v) => {
      total += v;
    });
    return total;
  }, [columnCounts]);

  const copyCandidates = useMemo(() => {
    if (!selectedMeet) return [];
    const entryCountsByMeet = new Map<string, number>();
    for (const r of eventRsvps) {
      if (r.registeredEvents.length > 0) {
        entryCountsByMeet.set(r.eventId, (entryCountsByMeet.get(r.eventId) ?? 0) + 1);
      }
    }
    return meetEvents
      .filter((e) => e.id !== selectedMeet.id)
      .slice()
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate))
      .map((evt) => ({
        evt,
        registeredAthletes: entryCountsByMeet.get(evt.id) ?? 0,
      }));
  }, [meetEvents, selectedMeet, eventRsvps]);

  const handleToggleCell = (athlete: Athlete, eventName: string) => {
    if (!selectedMeet) return;
    if (isArchivedMeet && !unlockArchivedEdits) return;
    if (!canCoachEditEvent(eventName, currentCoach, enabledDisciplines, isAdmin)) return;

    const existing = rsvpByAthleteId.get(athlete.id);
    const prevEvents = existing?.registeredEvents ?? [];
    const exists = prevEvents.includes(eventName);
    const nextEvents = exists
      ? prevEvents.filter((ev) => ev !== eventName)
      : [...prevEvents, eventName];

    const nextRsvp: EventRsvp = {
      id: existing?.id ?? `rsvp-${selectedMeet.id}-${athlete.id}`,
      eventId: selectedMeet.id,
      athleteId: athlete.id,
      rsvpStatus:
        nextEvents.length > 0
          ? !existing?.rsvpStatus ||
            existing.rsvpStatus === 'Pending' ||
            existing.rsvpStatus === 'Not Attending'
            ? 'Attending'
            : existing.rsvpStatus
          : existing?.rsvpStatus ?? 'Pending',
      transportMode: existing?.transportMode ?? 'Team Bus',
      registeredEvents: nextEvents,
      guestCount: existing?.guestCount ?? 0,
      notes: existing?.notes ?? '',
      updatedAt: new Date().toISOString(),
    };

    onSaveRsvp(nextRsvp);
  };

  const handleCopyFromMeet = (sourceEventId: string) => {
    if (!selectedMeet || !sourceEventId) return;
    if (isArchivedMeet && !unlockArchivedEdits) return;

    const result = copyMeetRegistrations({
      sourceEventId,
      targetEventId: selectedMeet.id,
      rsvps: eventRsvps,
      athletes: rosterAthletes,
      coach: currentCoach,
      enabledDisciplines,
      isAdmin,
      targetEventNames: includeAllProgramEvents ? undefined : eventColumns,
    });

    if (result.updatedRsvps.length === 0) {
      setStatusMessage(
        result.skippedLockedEventsCount > 0
          ? 'No editable discipline entries found to copy from that meet.'
          : 'Target meet already matches those registrations.'
      );
      setCopySourceId('');
      return;
    }

    const msg =
      result.skippedLockedEventsCount > 0
        ? `Copied ${result.copiedEntriesCount} entries for ${result.copiedAthletesCount} athletes (${result.skippedLockedEventsCount} locked events in other disciplines skipped).`
        : `Copied ${result.copiedEntriesCount} entries for ${result.copiedAthletesCount} athletes.`;

    if (onSaveRsvpsBatch) {
      onSaveRsvpsBatch(result.updatedRsvps, msg);
    } else {
      result.updatedRsvps.forEach((r) => onSaveRsvp(r));
    }
    setStatusMessage(msg);
    setCopySourceId('');
  };

  const handleCopyTable = async () => {
    if (!selectedMeet) return;
    const tsv = generateMeetRegistrationMatrixCsv({
      athletes: visibleAthletes,
      eventNames: eventColumns,
      rsvps: meetRsvps,
      bands: trainingBands,
      delimiter: '\t',
    });
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedTable(true);
      setStatusMessage(`Copied ${visibleAthletes.length} athlete rows to clipboard for Sheets / Excel.`);
      setTimeout(() => setCopiedTable(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = tsv;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopiedTable(true);
      setStatusMessage(`Copied ${visibleAthletes.length} athlete rows to clipboard.`);
      setTimeout(() => setCopiedTable(false), 2000);
    }
  };

  const handleExportCsv = () => {
    if (!selectedMeet) return;
    const csv = generateMeetRegistrationMatrixCsv({
      athletes: visibleAthletes,
      eventNames: eventColumns,
      rsvps: meetRsvps,
      bands: trainingBands,
      delimiter: ',',
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = selectedMeet.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    link.download = `${selectedMeet.eventDate}-${slug || 'meet'}-registration.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (meetEvents.length === 0) {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-center space-y-3">
        <Flag className="w-6 h-6 mx-auto text-[var(--brand-accent)]" />
        <p className="text-sm font-bold text-[var(--text-primary)]">No meets scheduled yet</p>
        <p className="text-xs text-[var(--text-muted)]">
          Add an upcoming meet to start building your event registration spreadsheet.
        </p>
        {onOpenNewEvent && (
          <button
            type="button"
            onClick={onOpenNewEvent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5" /> Add Meet
          </button>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header & Meet Selector Bar */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
              <button
                type="button"
                onClick={() => setBucket('upcoming')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                  bucket === 'upcoming'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Upcoming ({upcoming.length})
              </button>
              <button
                type="button"
                onClick={() => setBucket('archived')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                  bucket === 'archived'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Archive className="w-3 h-3" />
                Archived ({archived.length})
              </button>
            </div>

            <select
              aria-label="Select Meet"
              value={selectedMeet?.id ?? ''}
              onChange={(e) => setSelectedMeetId(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] max-w-xs sm:max-w-sm"
            >
              {activeBucketEvents.length === 0 && (
                <option value="">
                  No {bucket === 'upcoming' ? 'upcoming' : 'archived'} meets
                </option>
              )}
              {activeBucketEvents.map((evt) => {
                const enteredCount = eventRsvps.filter(
                  (r) => r.eventId === evt.id && r.registeredEvents.length > 0
                ).length;
                return (
                  <option key={evt.id} value={evt.id}>
                    {evt.eventDate} · {evt.title} ({enteredCount} entered)
                  </option>
                );
              })}
            </select>

            {selectedMeet && onEditEvent && (
              <button
                type="button"
                onClick={() => onEditEvent(selectedMeet)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="Change meet type or add/remove events for this meet"
              >
                <Settings2 className="w-3.5 h-3.5" /> Meet Events
              </button>
            )}

            {onOpenNewEvent && (
              <button
                type="button"
                onClick={onOpenNewEvent}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Plus className="w-3.5 h-3.5" /> New Meet
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {copyCandidates.length > 0 && selectedMeet && (
              <select
                aria-label="Copy registrations from another meet"
                value={copySourceId}
                disabled={isArchivedMeet && !unlockArchivedEdits}
                onChange={(e) => {
                  const val = e.target.value;
                  setCopySourceId(val);
                  if (val) handleCopyFromMeet(val);
                }}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold text-[var(--text-primary)] disabled:opacity-50"
              >
                <option value="">Copy from Meet...</option>
                {copyCandidates.map(({ evt, registeredAthletes }) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.eventDate < todayIso ? '[Archived] ' : ''}
                    {evt.eventDate} · {evt.title} ({registeredAthletes})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleCopyTable}
              disabled={!selectedMeet}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] hover:border-[var(--brand-accent)] disabled:opacity-50"
              title="Copy registration matrix as spreadsheet table (TSV) for Google Sheets or Excel"
            >
              {copiedTable ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> Copy Table
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!selectedMeet}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
              title="Download meet registration matrix as .csv"
            >
              <Download className="w-3.5 h-3.5" /> Export .CSV
            </button>
          </div>
        </div>

        {/* Scope & Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold border ${
                headOrFullAccess
                  ? 'bg-[var(--gold-soft)] text-[var(--text-primary)] border-[var(--brand-accent)]/40'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              {!headOrFullAccess && <Lock className="w-3 h-3" />}
              {headOrFullAccess
                ? isAdmin
                  ? 'Admin / Head Coach · All Events Editable'
                  : 'Head Coach · All Events Editable'
                : `Can Assign: ${editableDisciplines
                    .map((d) => getDisciplineMeta(d).shortLabel)
                    .join(', ') || 'None'}`}
            </span>

            {selectedMeet && (
              <span className="text-[var(--text-muted)]">
                {selectedMeet.location} · {getMeetTypeLabel(selectedMeetType)} ·{' '}
                <strong className="text-[var(--text-primary)]">{visibleAthletes.length}</strong> athletes shown ·{' '}
                <strong className="text-[var(--text-primary)]">{grandTotalEntries}</strong> entries
              </span>
            )}
          </div>

          {isArchivedMeet && selectedMeet && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold">
                <Archive className="w-3 h-3" />
                Archived Meet ({unlockArchivedEdits ? 'Unlocked' : 'Read-Only'})
              </span>
              <button
                type="button"
                onClick={() => setUnlockArchivedEdits((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] font-semibold text-[var(--text-primary)]"
              >
                {unlockArchivedEdits ? (
                  <>
                    <Lock className="w-3 h-3" /> Lock Edits
                  </>
                ) : (
                  <>
                    <Unlock className="w-3 h-3" /> Unlock Edits
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {statusMessage && (
          <p className="text-xs font-semibold text-[var(--brand-accent)]">{statusMessage}</p>
        )}

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-subtle)]">
          <div className="relative flex-1 min-w-[170px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter athletes or groups..."
              className="w-full pl-8 pr-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
            {(['ALL', 'F', 'M'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenderFilter(g)}
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${
                  genderFilter === g
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {g === 'ALL'
                  ? 'All'
                  : g === 'F'
                    ? isAdultMode
                      ? 'Women'
                      : 'Girls'
                    : isAdultMode
                      ? 'Men'
                      : 'Boys'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setDisciplineFilter('ALL')}
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                disciplineFilter === 'ALL'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              All Roster
            </button>
            {!headOrFullAccess && editableDisciplines.length > 0 && (
              <button
                type="button"
                onClick={() => setDisciplineFilter('MY')}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  disciplineFilter === 'MY'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                My Discipline
              </button>
            )}
            {ALL_DISCIPLINES.filter((d) => enabledDisciplines.includes(d.id)).map((meta) => (
              <button
                key={meta.id}
                type="button"
                onClick={() => setDisciplineFilter(meta.id)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  disciplineFilter === meta.id
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {meta.shortLabel}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)] cursor-pointer select-none ml-auto">
            <input
              type="checkbox"
              checked={enteredOnly}
              onChange={(e) => setEnteredOnly(e.target.checked)}
              className="accent-[var(--brand-primary)]"
            />
            Entered Only
          </label>

          {enabledEvents.length > 0 && selectedMeetType !== 'xc' && (
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeAllProgramEvents}
                onChange={(e) => setIncludeAllProgramEvents(e.target.checked)}
                className="accent-[var(--brand-primary)]"
              />
              All Program Events
            </label>
          )}
        </div>
      </section>

      {/* Registration Spreadsheet Matrix */}
      {selectedMeet && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
          {eventColumns.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              No events configured for this meet yet. Click <strong>Meet Events</strong> or enable{' '}
              <strong>All Program Events</strong> above.
            </div>
          ) : (
            <div className="overflow-auto max-h-[68vh]">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 z-20 bg-[var(--bg-card)] shadow-[0_1px_0_var(--border-subtle)]">
                  <tr>
                    <th className="sticky left-0 z-30 bg-[var(--bg-card)] text-left py-2.5 px-3 min-w-[205px] border-r border-[var(--border-subtle)] font-bold uppercase tracking-wide text-[11px] text-[var(--text-muted)]">
                      Athlete
                    </th>
                    {eventColumns.map((evName) => {
                      const coachAllowed = canCoachEditEvent(
                        evName,
                        currentCoach,
                        enabledDisciplines,
                        isAdmin
                      );
                      const evDisciplines = getEventDisciplines(evName);
                      const evLabel =
                        evDisciplines.length > 0
                          ? evDisciplines.map((d) => getDisciplineMeta(d).shortLabel).join('/')
                          : 'General';
                      const count = columnCounts.get(evName) ?? 0;

                      return (
                        <th
                          key={evName}
                          className={`py-2 px-2 text-center min-w-[76px] border-r border-[var(--border-subtle)] align-bottom ${
                            coachAllowed ? '' : 'bg-[var(--bg-input)]/70'
                          }`}
                          title={`${evName} (${evLabel})${coachAllowed ? '' : ' — locked to assigned coach'}`}
                        >
                          <div className="flex flex-col items-center gap-0.5">
                            <span className="inline-flex items-center gap-1 font-bold text-[var(--text-primary)] whitespace-nowrap">
                              {!coachAllowed && (
                                <Lock className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                              )}
                              {evName}
                            </span>
                            <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                              {evLabel} · {count}
                            </span>
                          </div>
                        </th>
                      );
                    })}
                    <th className="py-2.5 px-2.5 text-center min-w-[60px] font-bold uppercase tracking-wide text-[11px] text-[var(--text-muted)]">
                      Total
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {visibleAthletes.length === 0 ? (
                    <tr>
                      <td
                        colSpan={eventColumns.length + 2}
                        className="py-8 text-center text-xs text-[var(--text-muted)]"
                      >
                        No athletes match the current filter.
                      </td>
                    </tr>
                  ) : (
                    visibleAthletes.map((athlete) => {
                      const pill = getBandPillProps(athlete.trainingGroup, trainingBands);
                      const rsvp = rsvpByAthleteId.get(athlete.id);
                      const registeredSet = new Set(rsvp?.registeredEvents ?? []);
                      const athleteDisciplines = getAthleteDisciplines(athlete, trainingBands);
                      const athleteCount = registeredSet.size;
                      const overFourEvents = !isAdultMode && athleteCount > 4;

                      return (
                        <tr
                          key={athlete.id}
                          className="hover:bg-[var(--bg-input)]/35 transition-colors"
                        >
                          <td className="sticky left-0 z-10 bg-[var(--bg-card)] py-1.5 px-3 border-r border-[var(--border-subtle)]">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-[var(--text-primary)] truncate">
                                  {athlete.displayName}
                                </div>
                                <div className="flex items-center gap-1 mt-0.5">
                                  <span
                                    className="inline-block px-1.5 py-0 rounded-full text-[10px] font-bold"
                                    style={pill.style}
                                  >
                                    {getBandDisplayName(athlete.trainingGroup, trainingBands)}
                                  </span>
                                  <span className="text-[10px] text-[var(--text-muted)]">
                                    {athlete.gender} ·{' '}
                                    {athleteDisciplines
                                      .map((d) => getDisciplineMeta(d).shortLabel)
                                      .join('/')}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          {eventColumns.map((evName) => {
                            const isChecked = registeredSet.has(evName);
                            const isPrimary = isAthletePrimaryEvent(athlete, evName, trainingBands);
                            const coachAllowed = canCoachEditEvent(
                              evName,
                              currentCoach,
                              enabledDisciplines,
                              isAdmin
                            );
                            const canToggle = coachAllowed && (!isArchivedMeet || unlockArchivedEdits);

                            return (
                              <td
                                key={evName}
                                className={`p-0 text-center border-r border-[var(--border-subtle)] ${
                                  isPrimary
                                    ? 'bg-[var(--gold-soft)]/55'
                                    : !coachAllowed
                                      ? 'bg-[var(--bg-input)]/40'
                                      : ''
                                }`}
                                title={
                                  isPrimary
                                    ? `${athlete.displayName} primary area (${evName})${
                                        coachAllowed ? '' : ' — locked to assigned coach'
                                      }`
                                    : `${athlete.displayName} · ${evName}${
                                        coachAllowed ? '' : ' — locked to assigned coach'
                                      }`
                                }
                              >
                                <label
                                  className={`flex items-center justify-center w-full h-10 ${
                                    canToggle ? 'cursor-pointer' : 'cursor-not-allowed'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    aria-label={`${athlete.displayName} - ${evName}`}
                                    checked={isChecked}
                                    disabled={!canToggle}
                                    onChange={() => handleToggleCell(athlete, evName)}
                                    className="w-4 h-4 rounded accent-[var(--brand-primary)] disabled:opacity-45 disabled:cursor-not-allowed"
                                  />
                                </label>
                              </td>
                            );
                          })}

                          <td className="py-1.5 px-2 text-center font-bold tabular-nums">
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] ${
                                overFourEvents
                                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                                  : athleteCount > 0
                                    ? 'text-[var(--text-primary)]'
                                    : 'text-[var(--text-muted)]'
                              }`}
                              title={
                                overFourEvents
                                  ? 'Entered in more than 4 events (check IHSAA 4-event limit)'
                                  : undefined
                              }
                            >
                              {overFourEvents && <AlertTriangle className="w-3 h-3" />}
                              {athleteCount}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>

                <tfoot className="sticky bottom-0 z-20 bg-[var(--bg-card)] shadow-[0_-1px_0_var(--border-subtle)]">
                  <tr>
                    <td className="sticky left-0 z-30 bg-[var(--bg-card)] py-2 px-3 border-r border-[var(--border-subtle)] font-bold uppercase tracking-wide text-[11px] text-[var(--text-secondary)]">
                      TOTAL ({visibleAthletes.length})
                    </td>
                    {eventColumns.map((evName) => (
                      <td
                        key={evName}
                        className="py-2 px-2 text-center border-r border-[var(--border-subtle)] font-bold tabular-nums text-[var(--text-primary)]"
                      >
                        {columnCounts.get(evName) ?? 0}
                      </td>
                    ))}
                    <td className="py-2 px-2 text-center font-extrabold tabular-nums text-[var(--brand-accent)]">
                      {grandTotalEntries}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Matrix Legend */}
          <div className="px-3 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-input)]/45 flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 h-3.5 rounded border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)]/55" />
              Athlete&apos;s primary discipline area (coaches can still assign any unlocked event)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3 h-3" />
              Event managed by another discipline coach
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
