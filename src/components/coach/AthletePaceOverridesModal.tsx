import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Gauge, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type {
  Athlete,
  AthletePaceOverrides,
  CoachingMode,
  VdotEntry,
} from '../../types/domain';
import {
  PACE_OVERRIDE_MAX_SEC,
  PACE_OVERRIDE_MIN_SEC,
  PACE_OVERRIDE_NUMERIC_KEYS,
  countActivePaceOverrides,
  deriveRoadRaceTimesAndPaces,
  formatSeconds,
  getVdotEntry,
  parseTimeToSeconds,
  sanitizeAthletePaceOverrides,
  type PaceOverrideNumericKey,
} from '../../engine/vdot';

interface AthletePaceOverridesModalProps {
  athlete: Athlete;
  activeVdot: number;
  vdotSourceLabel: string;
  vdotTable: VdotEntry[];
  coachingMode?: CoachingMode;
  onSave: (nextOverrides: AthletePaceOverrides | null) => void;
  onClose: () => void;
}

interface PaceFieldDef {
  key: PaceOverrideNumericKey;
  label: string;
  hint?: string;
  defaultSec: number;
  show1kPreview?: boolean;
}

function buildInitialDrafts(
  overrides: AthletePaceOverrides | null | undefined
): Record<PaceOverrideNumericKey, string> {
  const clean = sanitizeAthletePaceOverrides(overrides);
  const out = {} as Record<PaceOverrideNumericKey, string>;
  for (const key of PACE_OVERRIDE_NUMERIC_KEYS) {
    const val = clean?.[key];
    out[key] = val != null ? formatSeconds(val) : '';
  }
  return out;
}

function formatDeltaBadge(overrideSec: number, defaultSec: number): {
  text: string;
  tone: 'faster' | 'slower' | 'same';
} {
  const diff = overrideSec - defaultSec;
  if (Math.abs(diff) < 1) {
    return { text: 'Matches VDOT', tone: 'same' };
  }
  const abs = Math.round(Math.abs(diff));
  if (diff < 0) {
    return { text: `-${abs}s/mi faster`, tone: 'faster' };
  }
  return { text: `+${abs}s/mi slower`, tone: 'slower' };
}

export function AthletePaceOverridesModal({
  athlete,
  activeVdot,
  vdotSourceLabel,
  vdotTable,
  coachingMode = 'high_school',
  onSave,
  onClose,
}: AthletePaceOverridesModalProps) {
  const isAdult = coachingMode === 'adult';
  const baseEntry = useMemo(
    () => getVdotEntry(activeVdot, vdotTable),
    [activeVdot, vdotTable]
  );
  const baseRoad = useMemo(() => deriveRoadRaceTimesAndPaces(baseEntry), [baseEntry]);

  const [drafts, setDrafts] = useState<Record<PaceOverrideNumericKey, string>>(() =>
    buildInitialDrafts(athlete.customPaceOverrides)
  );
  const [note, setNote] = useState<string>(() => athlete.customPaceOverrides?.note ?? '');
  const [showSubTempo, setShowSubTempo] = useState<boolean>(() =>
    Boolean(
      athlete.customPaceOverrides?.tempo25Sec != null ||
        athlete.customPaceOverrides?.tempo45Sec != null
    )
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groups = useMemo(() => {
    const easyGroup: { title: string; subtitle: string; fields: PaceFieldDef[] } = {
      title: 'Easy / Aerobic Range',
      subtitle: 'Used for Easy, Recovery, Long Run, and Warmup/Cooldown steps.',
      fields: [
        {
          key: 'easyLowSec',
          label: 'Easy Fast',
          hint: 'Faster end of easy range',
          defaultSec: baseEntry.easyLowSec,
        },
        {
          key: 'easyHighSec',
          label: 'Easy Slow',
          hint: 'Slower / recovery end of easy range',
          defaultSec: baseEntry.easyHighSec,
        },
      ],
    };

    const roadGroup: { title: string; subtitle: string; fields: PaceFieldDef[] } = {
      title: 'Road Race Paces',
      subtitle: 'Specific Marathon Pace (MP) & Half Marathon Pace (HMP) prescriptions.',
      fields: [
        {
          key: 'marathonMileSec',
          label: 'Marathon Pace (MP)',
          defaultSec: baseRoad.paceMarathonMileSec,
        },
        {
          key: 'halfMarathonMileSec',
          label: 'Half Marathon Pace (HMP)',
          defaultSec: baseRoad.paceHalfMileSec,
        },
      ],
    };

    const tempoPrimaryFields: PaceFieldDef[] = [
      {
        key: 'tempo30Sec',
        label: '30-Min Cruise Tempo',
        hint: 'Primary threshold default',
        defaultSec: baseEntry.tempo30Sec,
      },
      {
        key: 'tempoLowSec',
        label: 'Tempo Low (Slow End)',
        defaultSec: baseEntry.tempoLowSec,
      },
      {
        key: 'tempoHighSec',
        label: 'Tempo High (Fast End)',
        defaultSec: baseEntry.tempoHighSec,
      },
    ];

    const tempoExtraFields: PaceFieldDef[] = [
      {
        key: 'tempo25Sec',
        label: '25-Min Cruise Tempo',
        defaultSec: baseEntry.tempo25Sec,
      },
      {
        key: 'tempo45Sec',
        label: '45-Min Cruise Tempo',
        defaultSec: baseEntry.tempo45Sec,
      },
    ];

    const speedGroup: { title: string; subtitle: string; fields: PaceFieldDef[] } = {
      title: 'Intervals & Race Speed',
      subtitle: 'Overrides also update 1K and rep splits automatically.',
      fields: [
        {
          key: 'pace5kMileSec',
          label: '5K Race Pace',
          defaultSec: baseEntry.pace5kMileSec,
          show1kPreview: true,
        },
        {
          key: 'vvo2MileSec',
          label: 'Interval / vVO2 Pace',
          defaultSec: baseEntry.vvo2MileSec,
          show1kPreview: true,
        },
        {
          key: 'pace3200mSec',
          label: '3200m Pace',
          defaultSec: baseEntry.pace3200mSec,
        },
        {
          key: 'pace1600mSec',
          label: '1600m / Mile Pace',
          defaultSec: baseEntry.pace1600mSec,
        },
        {
          key: 'pace800mSec',
          label: '800m Pace',
          defaultSec: baseEntry.pace800mSec,
        },
      ],
    };

    return {
      easyGroup,
      roadGroup,
      tempoPrimaryFields,
      tempoExtraFields,
      speedGroup,
    };
  }, [baseEntry, baseRoad]);

  const activeDraftCount = useMemo(() => {
    const temp: AthletePaceOverrides = {};
    for (const key of PACE_OVERRIDE_NUMERIC_KEYS) {
      const parsed = parseTimeToSeconds(drafts[key]);
      if (
        parsed != null &&
        parsed >= PACE_OVERRIDE_MIN_SEC &&
        parsed <= PACE_OVERRIDE_MAX_SEC
      ) {
        temp[key] = Math.round(parsed);
      }
    }
    return countActivePaceOverrides(temp);
  }, [drafts]);

  const updateDraft = (key: PaceOverrideNumericKey, value: string) => {
    setValidationError(null);
    setDrafts((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetAll = () => {
    setValidationError(null);
    setDrafts(buildInitialDrafts(null));
    setNote('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextRaw: AthletePaceOverrides = {};
    let hasNumeric = false;

    const labelLookup = new Map<PaceOverrideNumericKey, string>();
    for (const g of [
      groups.easyGroup.fields,
      groups.roadGroup.fields,
      groups.tempoPrimaryFields,
      groups.tempoExtraFields,
      groups.speedGroup.fields,
    ]) {
      for (const f of g) labelLookup.set(f.key, f.label);
    }

    for (const key of PACE_OVERRIDE_NUMERIC_KEYS) {
      const rawText = drafts[key].trim();
      if (!rawText) continue;
      const secs = parseTimeToSeconds(rawText);
      if (secs == null) {
        setValidationError(
          `${labelLookup.get(key) ?? key}: Enter pace in mm:ss format (for example, 7:15).`
        );
        return;
      }
      const rounded = Math.round(secs);
      if (rounded < PACE_OVERRIDE_MIN_SEC || rounded > PACE_OVERRIDE_MAX_SEC) {
        setValidationError(
          `${labelLookup.get(key) ?? key}: Pace must be between 3:00 and 25:00 /mi.`
        );
        return;
      }
      nextRaw[key] = rounded;
      hasNumeric = true;
    }

    if (!hasNumeric) {
      onSave(null);
      onClose();
      return;
    }

    const trimmedNote = note.trim().slice(0, 240);
    if (trimmedNote) nextRaw.note = trimmedNote;
    nextRaw.updatedAt = new Date().toISOString();

    const sanitized = sanitizeAthletePaceOverrides(nextRaw);
    onSave(sanitized);
    onClose();
  };

  const renderFieldRow = (field: PaceFieldDef) => {
    const raw = drafts[field.key];
    const trimmed = raw.trim();
    const parsed = trimmed ? parseTimeToSeconds(trimmed) : null;
    const isValidOverride =
      parsed != null &&
      parsed >= PACE_OVERRIDE_MIN_SEC &&
      parsed <= PACE_OVERRIDE_MAX_SEC;
    const delta = isValidOverride ? formatDeltaBadge(Math.round(parsed), field.defaultSec) : null;
    const isInvalidInput = Boolean(trimmed) && !isValidOverride;

    return (
      <div
        key={field.key}
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border transition ${
          isInvalidInput
            ? 'border-[var(--rose)] bg-[var(--rose-soft)]/30'
            : isValidOverride
              ? 'border-[var(--brand-accent)]/60 bg-[var(--gold-soft)]/35'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-[var(--text-primary)]">{field.label}</span>
            {delta && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                  delta.tone === 'faster'
                    ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                    : delta.tone === 'slower'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                {delta.text}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            VDOT {baseEntry.vdot}: {formatSeconds(field.defaultSec)} /mi
            {field.show1kPreview && isValidOverride
              ? ` • Custom 1K: ${formatSeconds(Math.round(parsed! / 1.609344))}`
              : field.hint
                ? ` • ${field.hint}`
                : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 focus-within:border-[var(--brand-accent)]">
            <input
              type="text"
              inputMode="numeric"
              value={raw}
              onChange={(e) => updateDraft(field.key, e.target.value)}
              placeholder={formatSeconds(field.defaultSec)}
              aria-label={`${field.label} override pace per mile`}
              className="w-14 bg-transparent text-xs font-bold text-right tabular-nums focus:outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60"
            />
            <span className="text-[10px] font-semibold text-[var(--text-muted)] ml-1">/mi</span>
          </div>
          {trimmed && (
            <button
              type="button"
              onClick={() => updateDraft(field.key, '')}
              title={`Reset ${field.label} to VDOT`}
              aria-label={`Reset ${field.label} to VDOT`}
              className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderSection = (title: string, subtitle: string, fields: PaceFieldDef[]) => (
    <section className="space-y-2">
      <div>
        <h4 className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-primary)]">
          {title}
        </h4>
        <p className="text-[11px] text-[var(--text-muted)]">{subtitle}</p>
      </div>
      <div className="space-y-1.5">{fields.map(renderFieldRow)}</div>
    </section>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="athlete-pace-overrides-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/40">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <h3
                id="athlete-pace-overrides-title"
                className="text-base font-extrabold text-[var(--text-primary)] truncate"
              >
                Custom Pace Categories — {athlete.displayName}
              </h3>
              {activeDraftCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-extrabold text-[var(--brand-primary)] dark:text-[var(--brand-accent)] tabular-nums">
                  {activeDraftCount} Override{activeDraftCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
              <span>
                Base VDOT <strong>{baseEntry.vdot}</strong> ({vdotSourceLabel}) • Leave any
                category blank to follow VDOT automatically.
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom pace overrides"
            className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {renderSection(
            groups.easyGroup.title,
            groups.easyGroup.subtitle,
            groups.easyGroup.fields
          )}

          {isAdult &&
            renderSection(
              groups.roadGroup.title,
              groups.roadGroup.subtitle,
              groups.roadGroup.fields
            )}

          <section className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-primary)]">
                  Threshold / Tempo Paces
                </h4>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Override Tempo ranges or individual Cruise Tempo durations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSubTempo((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)]"
              >
                {showSubTempo ? (
                  <>
                    <ChevronUp className="w-3 h-3" />
                    Hide 25m / 45m
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    More Tempo Sub-Zones (25m / 45m)
                  </>
                )}
              </button>
            </div>
            <div className="space-y-1.5">
              {groups.tempoPrimaryFields.map(renderFieldRow)}
              {showSubTempo && groups.tempoExtraFields.map(renderFieldRow)}
            </div>
          </section>

          {renderSection(
            groups.speedGroup.title,
            groups.speedGroup.subtitle,
            groups.speedGroup.fields
          )}

          {!isAdult &&
            renderSection(
              groups.roadGroup.title,
              groups.roadGroup.subtitle,
              groups.roadGroup.fields
            )}

          {/* Optional Coach Note */}
          <section className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
            <label
              htmlFor="pace-override-coach-note"
              className="block text-xs font-extrabold uppercase tracking-wide text-[var(--text-primary)]"
            >
              Coach Note (Optional)
            </label>
            <input
              id="pace-override-coach-note"
              type="text"
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Returning from shin splints — hold easy effort slower through Nov"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-accent)]"
            />
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 space-y-2.5">
          {validationError && (
            <p className="text-xs font-semibold text-[var(--rose)]" role="alert">
              {validationError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleResetAll}
              disabled={activeDraftCount === 0 && !note.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)] disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All to VDOT
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shadow-xs hover:opacity-95"
              >
                Save Pace Overrides
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
