import { useState } from 'react';
import { Calendar, CheckCircle2, Edit3, Plus } from 'lucide-react';
import type { CoachingMode, Season, SeasonSport, TeamLevel } from '../../types/domain';
import {
  buildSeasonFromMilestones,
  validateSeasonMilestoneDates,
} from '../../engine/schedule';

interface SeasonManagerPanelProps {
  seasons: Season[];
  coachingMode: CoachingMode;
  teamLevel?: TeamLevel;
  onSaveSeason: (season: Season) => void;
}

function addDaysIsoLocal(iso: string, days: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function SeasonManagerPanel({
  seasons,
  coachingMode,
  teamLevel = 'high_school',
  onSaveSeason,
}: SeasonManagerPanelProps) {
  const isAdult = coachingMode === 'adult';
  const isHighSchool = teamLevel === 'high_school';
  const todayDefault = new Date().toISOString().slice(0, 10);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSeasonId, setEditingSeasonId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [sport, setSport] = useState<SeasonSport>('XC');
  const [makeActive, setMakeActive] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Adult training block start/end dates
  const [startDate, setStartDate] = useState(todayDefault);
  const [endDate, setEndDate] = useState(() => addDaysIsoLocal(todayDefault, 120));

  // High school season milestone dates
  const [preseasonStart, setPreseasonStart] = useState(todayDefault);
  const [callOutMeetingDate, setCallOutMeetingDate] = useState('');
  const [inSeasonStart, setInSeasonStart] = useState(() => addDaysIsoLocal(todayDefault, 21));
  const [postseasonStart, setPostseasonStart] = useState(() => addDaysIsoLocal(todayDefault, 91));
  const [boysStateMeetDate, setBoysStateMeetDate] = useState(() =>
    addDaysIsoLocal(todayDefault, 105)
  );
  const [girlsStateMeetDate, setGirlsStateMeetDate] = useState(() =>
    addDaysIsoLocal(todayDefault, 105)
  );
  const [banquetDate, setBanquetDate] = useState('');

  const resetCreateForm = () => {
    setEditingSeasonId(null);
    setName('');
    setSport('XC');
    setMakeActive(true);
    setValidationError(null);
    setStartDate(todayDefault);
    setEndDate(addDaysIsoLocal(todayDefault, 120));
    setPreseasonStart(todayDefault);
    setCallOutMeetingDate('');
    setInSeasonStart(addDaysIsoLocal(todayDefault, 21));
    setPostseasonStart(addDaysIsoLocal(todayDefault, 91));
    setBoysStateMeetDate(addDaysIsoLocal(todayDefault, 105));
    setGirlsStateMeetDate(addDaysIsoLocal(todayDefault, 105));
    setBanquetDate('');
  };

  const openNewForm = () => {
    if (formOpen && !editingSeasonId) {
      setFormOpen(false);
      return;
    }
    resetCreateForm();
    setFormOpen(true);
  };

  const openEditForm = (s: Season) => {
    setEditingSeasonId(s.id);
    setName(s.name);
    setSport(s.sport);
    setMakeActive(s.isActive);
    setValidationError(null);
    setStartDate(s.startDate);
    setEndDate(s.endDate);
    setPreseasonStart(s.preseasonStart || s.startDate);
    setCallOutMeetingDate(s.callOutMeetingDate ?? '');
    setInSeasonStart(s.inSeasonStart || s.startDate);
    setPostseasonStart(s.postseasonStart || s.finishDate || s.endDate);
    setBoysStateMeetDate(s.boysStateMeetDate || s.stateMeetDate || '');
    setGirlsStateMeetDate(s.girlsStateMeetDate || s.stateMeetDate || '');
    setBanquetDate(s.banquetDate ?? '');
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    const existingSeason = editingSeasonId
      ? seasons.find((s) => s.id === editingSeasonId)
      : undefined;

    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const id =
      existingSeason?.id ??
      `SEA-${slug || Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    if (isAdult) {
      if (!startDate || !endDate) return;
      if (endDate < startDate) {
        setValidationError('End Date must be on or after Start Date.');
        return;
      }
      onSaveSeason({
        id,
        ...(existingSeason?.programId ? { programId: existingSeason.programId } : {}),
        name: cleanName,
        sport,
        startDate,
        endDate,
        stateMeetDate: null,
        preseasonStart: startDate,
        inSeasonStart: null,
        compStartDate: null,
        postseasonStart: null,
        finishDate: endDate,
        isActive: makeActive,
      });
      setFormOpen(false);
      resetCreateForm();
      return;
    }

    if (!preseasonStart || !inSeasonStart || !postseasonStart) {
      setValidationError(
        'Preseason Conditioning Start, First Day of Official Season, and Start of Postseason are required.'
      );
      return;
    }
    if (!boysStateMeetDate && !girlsStateMeetDate) {
      setValidationError('Please enter a State Championship Date for Boys, Girls, or both.');
      return;
    }

    const milestoneInput = {
      preseasonStart,
      callOutMeetingDate: callOutMeetingDate || null,
      inSeasonStart,
      compStartDate: existingSeason?.compStartDate ?? null,
      postseasonStart,
      boysStateMeetDate: boysStateMeetDate || null,
      girlsStateMeetDate: girlsStateMeetDate || null,
      banquetDate: banquetDate || null,
    };

    const error = validateSeasonMilestoneDates(milestoneInput);
    if (error) {
      setValidationError(error);
      return;
    }

    const built = buildSeasonFromMilestones({
      id,
      ...(existingSeason?.programId ? { programId: existingSeason.programId } : {}),
      name: cleanName,
      sport,
      isActive: makeActive,
      ...milestoneInput,
    });

    onSaveSeason(built);
    setFormOpen(false);
    resetCreateForm();
  };

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-[var(--brand-accent)]" />
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide">
              {isAdult ? 'Training Blocks & Seasons' : 'Seasons & Key Milestone Dates'}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {isHighSchool
                ? 'Create or edit seasons, preseason conditioning dates, postseason starts, and Boys/Girls State dates.'
                : 'Create or edit seasons, preseason conditioning dates, postseason starts, and Championship dates.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
          {isAdult ? 'New Training Block' : 'New Season'}
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--bg-input)] p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              {editingSeasonId
                ? isAdult
                  ? 'Edit Training Block'
                  : 'Edit Season Milestones'
                : isAdult
                  ? 'New Training Block'
                  : 'Create New Season'}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isAdult ? 'e.g. Fall Marathon Block' : 'e.g. 2027 XC'}
              className="sm:col-span-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            {!isAdult && (
              <select
                value={sport}
                onChange={(e) => setSport(e.target.value as SeasonSport)}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
              >
                <option value="XC">Cross Country</option>
                <option value="Track">Track</option>
              </select>
            )}
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={makeActive}
                onChange={(e) => setMakeActive(e.target.checked)}
              />
              Set Active
            </label>
          </div>

          {isAdult ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Preseason Conditioning Start Date
                </label>
                <input
                  type="date"
                  required
                  value={preseasonStart}
                  onChange={(e) => {
                    setPreseasonStart(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  {isHighSchool ? 'Call Out Meeting Date (Optional)' : 'Team / Preseason Meeting (Optional)'}
                </label>
                <input
                  type="date"
                  value={callOutMeetingDate}
                  onChange={(e) => {
                    setCallOutMeetingDate(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  First Day of Official Season
                </label>
                <input
                  type="date"
                  required
                  value={inSeasonStart}
                  onChange={(e) => {
                    setInSeasonStart(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Start of Postseason
                </label>
                <input
                  type="date"
                  required
                  value={postseasonStart}
                  onChange={(e) => {
                    setPostseasonStart(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    {isHighSchool ? 'Boys State Championship' : "Men's / Primary Championship"}
                  </label>
                  {boysStateMeetDate && boysStateMeetDate !== girlsStateMeetDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setGirlsStateMeetDate(boysStateMeetDate);
                        setValidationError(null);
                      }}
                      className="text-[10px] font-bold text-[var(--brand-accent)] hover:underline"
                    >
                      Same for Girls
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={boysStateMeetDate}
                  onChange={(e) => {
                    setBoysStateMeetDate(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  {isHighSchool ? 'Girls State Championship' : "Women's / Secondary Championship"}
                </label>
                <input
                  type="date"
                  value={girlsStateMeetDate}
                  onChange={(e) => {
                    setGirlsStateMeetDate(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  End of Year Banquet (Optional)
                </label>
                <input
                  type="date"
                  value={banquetDate}
                  onChange={(e) => {
                    setBanquetDate(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>
            </div>
          )}

          {validationError && (
            <p className="text-xs font-semibold text-[var(--rose)] bg-[var(--rose-soft)] px-3 py-2 rounded-lg">
              {validationError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetCreateForm();
              }}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              {editingSeasonId ? 'Save Season Changes' : 'Create Season'}
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        {seasons.map((s) => {
          const boysState = s.boysStateMeetDate || s.stateMeetDate;
          const girlsState = s.girlsStateMeetDate || s.stateMeetDate;
          const stateLabel =
            boysState && girlsState
              ? boysState === girlsState
                ? `State: ${boysState}`
                : `State: Boys ${boysState} / Girls ${girlsState}`
              : boysState
                ? `Boys State: ${boysState}`
                : girlsState
                  ? `Girls State: ${girlsState}`
                  : '';

          return (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
            >
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-sm">{s.name}</span>
                  {!isAdult && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[10px] font-bold uppercase">
                      {s.sport}
                    </span>
                  )}
                  {s.isActive && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[10px] font-bold">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </span>
                  )}
                </div>

                {isAdult ? (
                  <p className="text-[var(--text-muted)] tabular-nums">
                    {s.startDate} → {s.endDate}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>Preseason: {s.preseasonStart || s.startDate}</span>
                    {s.callOutMeetingDate && <span>• Call Out: {s.callOutMeetingDate}</span>}
                    {s.inSeasonStart && <span>• Official: {s.inSeasonStart}</span>}
                    {s.postseasonStart && <span>• Postseason: {s.postseasonStart}</span>}
                    {stateLabel && <span>• {stateLabel}</span>}
                    {s.banquetDate && <span>• Banquet: {s.banquetDate}</span>}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditForm(s)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold hover:border-[var(--brand-accent)]"
                >
                  <Edit3 className="w-3 h-3 text-[var(--brand-accent)]" />
                  Edit
                </button>
                {!s.isActive && (
                  <button
                    type="button"
                    onClick={() => onSaveSeason({ ...s, isActive: true })}
                    className="px-3 py-1.5 rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-xs font-bold hover:opacity-90"
                  >
                    Set Active
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
