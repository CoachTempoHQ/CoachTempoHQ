import { useState } from 'react';
import { Calendar, CheckCircle2, Plus } from 'lucide-react';
import type { CoachingMode, Season, SeasonSport } from '../../types/domain';

interface SeasonManagerPanelProps {
  seasons: Season[];
  coachingMode: CoachingMode;
  onSaveSeason: (season: Season) => void;
}

export function SeasonManagerPanel({
  seasons,
  coachingMode,
  onSaveSeason,
}: SeasonManagerPanelProps) {
  const isAdult = coachingMode === 'adult';
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState('');
  const [sport, setSport] = useState<SeasonSport>('XC');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 120);
    return d.toISOString().slice(0, 10);
  });
  const [stateMeetDate, setStateMeetDate] = useState('');
  const [makeActive, setMakeActive] = useState(true);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || !startDate || !endDate) return;
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const id = `SEA-${slug || Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    onSaveSeason({
      id,
      name: cleanName,
      sport,
      startDate,
      endDate,
      stateMeetDate: !isAdult && stateMeetDate ? stateMeetDate : null,
      preseasonStart: startDate,
      inSeasonStart: null,
      compStartDate: null,
      postseasonStart: null,
      finishDate: endDate,
      isActive: makeActive,
    });

    setName('');
    setStateMeetDate('');
    setShowNew(false);
  };

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-[var(--brand-accent)]" />
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide">
              {isAdult ? 'Training Blocks & Seasons' : 'Seasons & State Meet Dates'}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Create new training seasons or switch which season is currently active.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
          {isAdult ? 'New Training Block' : 'New Season'}
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--bg-input)] p-3.5 space-y-3"
        >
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Start Date
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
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
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
              />
            </div>
            {!isAdult && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  State Meet Date (Optional)
                </label>
                <input
                  type="date"
                  value={stateMeetDate}
                  onChange={(e) => setStateMeetDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              Create Season
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        {seasons.map((s) => (
          <div
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
          >
            <div>
              <div className="flex items-center gap-2">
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
              <p className="text-[var(--text-muted)] tabular-nums mt-0.5">
                {s.startDate} → {s.endDate}
                {!isAdult && s.stateMeetDate ? ` • State: ${s.stateMeetDate}` : ''}
              </p>
            </div>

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
        ))}
      </div>
    </section>
  );
}
