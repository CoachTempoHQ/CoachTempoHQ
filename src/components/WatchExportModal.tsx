import { useMemo, useState } from 'react';
import { Check, Copy, Download, Watch, X } from 'lucide-react';
import type { AnyTrainingGroup, TrainingBand, VdotEntry, Workout } from '../types/domain';
import { PLATFORM_NAME } from '../lib/platform';
import {
  buildWatchStepsForCathedralWorkout,
  compileCathedralWorkoutToIntervalsDsl,
  encodeCathedralWorkoutToFitBytes,
} from '../engine/watchExport';

interface WatchExportModalProps {
  workout: Workout | null;
  selectedGroup: AnyTrainingGroup;
  vdotEntry: VdotEntry;
  trainingBands?: TrainingBand[];
  teamName?: string;
  onClose: () => void;
}

export function WatchExportModal({
  workout,
  selectedGroup,
  vdotEntry,
  trainingBands,
  teamName = PLATFORM_NAME,
  onClose,
}: WatchExportModalProps) {
  const [copied, setCopied] = useState(false);

  const steps = useMemo(
    () =>
      workout
        ? buildWatchStepsForCathedralWorkout(workout, selectedGroup, vdotEntry, trainingBands)
        : [],
    [workout, selectedGroup, vdotEntry, trainingBands]
  );

  const intervalsDsl = useMemo(
    () =>
      workout
        ? compileCathedralWorkoutToIntervalsDsl(workout, selectedGroup, vdotEntry, trainingBands)
        : '',
    [workout, selectedGroup, vdotEntry, trainingBands]
  );

  if (!workout) return null;

  const handleDownloadFit = () => {
    const bytes = encodeCathedralWorkoutToFitBytes(
      workout,
      selectedGroup,
      vdotEntry,
      trainingBands
    );
    if (!bytes) return;
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const teamSlug =
      teamName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 24) || 'training';
    const groupSlug =
      selectedGroup === 'Individual'
        ? 'workout'
        : selectedGroup.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `${workout.workoutDate}-${teamSlug}-${groupSlug}.fit`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyDsl = async () => {
    try {
      await navigator.clipboard.writeText(intervalsDsl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard permissions
    }
  };

  const formatStepDur = (type: string, val: number) => {
    if (type === 'distance') return `${Math.round(val)}m`;
    if (type === 'time') {
      const m = Math.floor(val / 60);
      const s = Math.round(val % 60);
      return m > 0 ? (s > 0 ? `${m}m ${s}s` : `${m} min`) : `${s}s`;
    }
    return 'Lap press';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div className="flex items-center gap-2">
            <Watch className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
                Send to Watch • VDOT {vdotEntry.vdot}
              </span>
              <h3 className="text-base font-bold">
                {workout.workoutDate} ({selectedGroup})
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close watch export modal"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
              Structured Garmin / Watch Steps
            </h4>
            {steps.map((node, i) =>
              node.kind === 'repeat' ? (
                <div
                  key={i}
                  className="rounded-xl border border-[var(--brand-accent)]/45 bg-[var(--gold-soft)] p-3 space-y-1.5"
                >
                  <p className="text-xs font-bold uppercase text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    {node.title} × {node.repeatCount}
                  </p>
                  {node.steps.map((ch, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between text-xs bg-[var(--bg-card)] px-2.5 py-1.5 rounded-lg"
                    >
                      <span className="font-semibold">
                        {ch.label} ({formatStepDur(ch.durationType, ch.durationValue)})
                      </span>
                      <span className="tabular-nums text-[var(--text-secondary)]">
                        {ch.paceZoneLabel}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={i}
                  className="flex items-center justify-between text-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5"
                >
                  <span className="font-semibold">
                    {node.label} ({formatStepDur(node.durationType, node.durationValue)})
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {node.paceZoneLabel}
                  </span>
                </div>
              )
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Intervals.icu / Apple Watch Workout Syntax
              </h4>
              <button
                type="button"
                onClick={handleCopyDsl}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#B8922E] hover:underline"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied!' : 'Copy DSL'}
              </button>
            </div>
            <pre className="text-[11px] leading-relaxed p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] overflow-x-auto whitespace-pre-wrap font-mono">
              {intervalsDsl}
            </pre>
          </div>
        </div>

        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={handleDownloadFit}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold hover:opacity-95"
          >
            <Download className="w-4 h-4 text-[var(--brand-accent)]" />
            Download Garmin .FIT
          </button>
          <button
            type="button"
            onClick={handleCopyDsl}
            className="py-2.5 px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-semibold"
          >
            {copied ? 'Copied Intervals Syntax' : 'Copy Intervals Syntax'}
          </button>
        </div>
      </div>
    </div>
  );
}
