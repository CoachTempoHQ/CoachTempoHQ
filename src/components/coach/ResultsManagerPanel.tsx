import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, ToggleLeft, ToggleRight } from 'lucide-react';
import type { Athlete, RaceResult, VdotEntry } from '../../types/domain';
import { parseBatchMeetResultsCsv, type BatchParseResult } from '../../engine/coachTools';

interface ResultsManagerPanelProps {
  athletes: Athlete[];
  results: RaceResult[];
  vdotTable: VdotEntry[];
  seasonId: string;
  todayIso: string;
  onSaveResults: (batch: RaceResult[]) => void;
}

export function ResultsManagerPanel({
  athletes,
  results,
  vdotTable,
  seasonId,
  todayIso,
  onSaveResults,
}: ResultsManagerPanelProps) {
  const [meetName, setMeetName] = useState('');
  const [raceDate, setRaceDate] = useState(todayIso);
  const [distance, setDistance] = useState('5K');
  const [countForVdot, setCountForVdot] = useState(true);
  const [rawCsv, setRawCsv] = useState('');
  const [preview, setPreview] = useState<BatchParseResult | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const athleteMap = useMemo(() => {
    const map = new Map<string, Athlete>();
    for (const a of athletes) map.set(a.id, a);
    return map;
  }, [athletes]);

  const handlePreview = (e: React.FormEvent) => {
    e.preventDefault();
    const res = parseBatchMeetResultsCsv(rawCsv, athletes, vdotTable, {
      seasonId,
      raceDate,
      meetName,
      distance,
      countForVdot,
    });
    setPreview(res);
  };

  const handleImport = () => {
    if (!preview || preview.matched.length === 0) return;
    onSaveResults(preview.matched);
    setRawCsv('');
    setPreview(null);
  };

  const handleToggleCountForVdot = (r: RaceResult) => {
    onSaveResults([{ ...r, countForVdot: !r.countForVdot }]);
  };

  const visibleResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return results
      .filter((r) => {
        if (!q) return true;
        const athName = athleteMap.get(r.athleteId)?.displayName ?? '';
        return (
          athName.toLowerCase().includes(q) ||
          r.meetName.toLowerCase().includes(q) ||
          r.distance.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.raceDate.localeCompare(a.raceDate))
      .slice(0, 40);
  }, [results, athleteMap, searchTerm]);

  return (
    <div className="space-y-4">
      <form
        onSubmit={handlePreview}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[var(--brand-accent)]" />
          <h3 className="text-sm font-bold uppercase tracking-wide">
            Batch Meet Results Importer (CSV / Paste)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            type="text"
            required
            value={meetName}
            onChange={(e) => setMeetName(e.target.value)}
            placeholder="Meet Name (e.g. City Meet)"
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
          />
          <input
            type="date"
            required
            value={raceDate}
            onChange={(e) => setRaceDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
          />
          <select
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-semibold"
          >
            {['5K', '3200m', '1600m', '1 Mile', '800m'].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={countForVdot}
            onChange={(e) => setCountForVdot(e.target.checked)}
          />
          Count toward Active VDOT (uncheck for slow/muddy courses)
        </label>

        <textarea
          rows={4}
          value={rawCsv}
          onChange={(e) => setRawCsv(e.target.value)}
          placeholder={'Paste rows as Name, Time[, Place]:\nAddy Example, 19:42.5, 1\nLiam Runner\t16:28.0\t2'}
          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-mono"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={!rawCsv.trim()}
            className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
          >
            Preview Matches
          </button>

          {preview && preview.matched.length > 0 && (
            <button
              type="button"
              onClick={handleImport}
              className="px-4 py-2 rounded-xl bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-extrabold"
            >
              Import {preview.matched.length} Matched Result
              {preview.matched.length === 1 ? '' : 's'}
            </button>
          )}
        </div>

        {preview && (
          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)] text-xs">
            <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--emerald)]">
              <CheckCircle2 className="w-4 h-4" />
              Matched {preview.matched.length} athlete{preview.matched.length === 1 ? '' : 's'}
            </p>
            {preview.unmatched.length > 0 && (
              <div className="rounded-xl bg-[var(--rose-soft)] p-3 space-y-1">
                <p className="font-bold text-[var(--rose)] inline-flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {preview.unmatched.length} unmatched row(s):
                </p>
                {preview.unmatched.map((u, idx) => (
                  <p key={idx} className="text-[11px] text-[var(--text-secondary)]">
                    <code>{u.line}</code> — {u.reason}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            Recent Race Marks (Toggle Muddy/Course VDOT)
          </h3>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search athlete or meet..."
            className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
          />
        </div>

        <div className="space-y-1.5">
          {visibleResults.map((r) => {
            const ath = athleteMap.get(r.athleteId);
            return (
              <div
                key={r.id}
                className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold truncate">
                    {ath?.displayName ?? r.athleteId} —{' '}
                    <span className="tabular-nums">{r.formattedTime}</span> ({r.distance})
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {r.raceDate} • {r.meetName} • VDOT {r.calculatedVdot}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleCountForVdot(r)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold shrink-0 border ${
                    r.countForVdot
                      ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/30'
                      : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  {r.countForVdot ? (
                    <ToggleRight className="w-4 h-4" />
                  ) : (
                    <ToggleLeft className="w-4 h-4" />
                  )}
                  {r.countForVdot ? 'Active VDOT' : 'Excluded'}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
