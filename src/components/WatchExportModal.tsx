import { useMemo, useState } from 'react';
import { Check, Copy, Download, Dumbbell, ExternalLink, Trash2, Watch, X } from 'lucide-react';
import type { AnyTrainingGroup, TrainingBand, VdotEntry, Workout } from '../types/domain';
import { PLATFORM_NAME } from '../lib/platform';
import { mintFoundryConnectUrl } from '../lib/foundryClient';
import {
  computeGarminWorkoutSyncHash,
  buildGarminWorkoutPayloadForTempoWorkout,
  pushTempoWorkoutToGarmin,
  unscheduleGarminWorkout,
  type GarminStatus,
} from '../lib/garminClient';
import { isIosNative } from '../lib/nativePlatform';
import {
  buildWatchStepsForCathedralWorkout,
  compileCathedralWorkoutToIntervalsDsl,
  encodeCathedralWorkoutToFitBytes,
  resolveLeafStepPaceLabel,
} from '../engine/watchExport';

interface WatchExportModalProps {
  workout: Workout | null;
  selectedGroup: AnyTrainingGroup;
  vdotEntry: VdotEntry;
  trainingBands?: TrainingBand[];
  teamName?: string;
  canConnectFoundry?: boolean;
  isCloudSignedIn?: boolean;
  garminStatus?: GarminStatus;
  onGarminStatusChange?: (next: GarminStatus) => void;
  onOpenGarminSettings?: () => void;
  onClose: () => void;
}

export function WatchExportModal({
  workout,
  selectedGroup,
  vdotEntry,
  trainingBands,
  teamName = PLATFORM_NAME,
  canConnectFoundry = false,
  isCloudSignedIn = false,
  garminStatus,
  onGarminStatusChange,
  onOpenGarminSettings,
  onClose,
}: WatchExportModalProps) {
  const [copied, setCopied] = useState(false);
  const [foundryBusy, setFoundryBusy] = useState(false);
  const [foundryError, setFoundryError] = useState<string | null>(null);
  const [garminBusy, setGarminBusy] = useState(false);
  const [garminError, setGarminError] = useState<string | null>(null);
  const [garminPushedDate, setGarminPushedDate] = useState<string | null>(null);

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

  const existingPush = useMemo(() => {
    if (!workout || !garminStatus?.pushedWorkouts) return null;
    const groupKey = String(selectedGroup);
    return (
      garminStatus.pushedWorkouts.find(
        (p) => p.workoutId === workout.id && p.trainingGroup === groupKey
      ) ?? null
    );
  }, [workout, selectedGroup, garminStatus?.pushedWorkouts]);

  if (!workout) return null;

  const isScheduledOnGarmin = Boolean(
    garminPushedDate === workout.workoutDate ||
      existingPush?.garminWorkoutId ||
      existingPush?.garminScheduleId
  );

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

  const formatStepDur = (
    type: string,
    val?: number,
    unit: 'mi' | 'km' | 'm' = 'm'
  ) => {
    if (type === 'distance') {
      const safe = val ?? 0;
      if (unit === 'mi' || unit === 'km') return `${safe} ${unit}`;
      return `${Math.round(safe)}m`;
    }
    if (type === 'time') {
      const safe = val ?? 60;
      const m = Math.floor(safe / 60);
      const s = Math.round(safe % 60);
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
                    Repeat × {node.repeatCount}
                  </p>
                  {node.steps.map((ch, idx) => (
                    <div
                      key={ch.id || idx}
                      className="flex items-center justify-between gap-2 text-xs bg-[var(--bg-card)] px-2.5 py-1.5 rounded-lg"
                    >
                      <span className="font-semibold truncate">
                        {ch.label || ch.intensity} ({formatStepDur(ch.durationType, ch.durationValue, ch.durationUnit)})
                      </span>
                      <span className="tabular-nums text-[var(--text-secondary)] shrink-0">
                        {resolveLeafStepPaceLabel(ch)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={node.id || i}
                  className="flex items-center justify-between gap-2 text-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5"
                >
                  <span className="font-semibold truncate">
                    {node.label || node.intensity} ({formatStepDur(node.durationType, node.durationValue, node.durationUnit)})
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)] shrink-0">
                    {resolveLeafStepPaceLabel(node)}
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

          {isCloudSignedIn && garminStatus?.connected && (
            <div className="rounded-xl border border-[var(--emerald)]/35 bg-[var(--emerald-soft)]/50 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Watch className="w-4 h-4 text-[var(--emerald)] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold">Garmin Connect Wireless Sync</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {isScheduledOnGarmin
                      ? `Scheduled on Garmin Connect for ${workout.workoutDate}`
                      : `Schedule this structured VDOT workout on ${workout.workoutDate}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={garminBusy || steps.length === 0}
                  onClick={async () => {
                    setGarminBusy(true);
                    setGarminError(null);
                    try {
                      const groupKey = String(selectedGroup);
                      const res = await pushTempoWorkoutToGarmin({
                        workout,
                        selectedGroup,
                        vdotEntry,
                        trainingBands,
                        teamName,
                        existingGarminScheduleId: existingPush?.garminScheduleId ?? null,
                        existingGarminWorkoutId: existingPush?.garminWorkoutId ?? null,
                      });
                      setGarminPushedDate(workout.workoutDate);
                      if (onGarminStatusChange && res.garminWorkoutId) {
                        const workoutPayload = buildGarminWorkoutPayloadForTempoWorkout({
                          workout,
                          selectedGroup,
                          vdotEntry,
                          trainingBands,
                          teamName,
                        });
                        const nextHash =
                          res.garminSyncedHash ??
                          computeGarminWorkoutSyncHash(
                            workout.workoutDate,
                            groupKey,
                            workoutPayload
                          );
                        const others = garminStatus.pushedWorkouts.filter(
                          (p) =>
                            !(p.workoutId === workout.id && p.trainingGroup === groupKey)
                        );
                        onGarminStatusChange({
                          ...garminStatus,
                          pushedWorkouts: [
                            ...others,
                            {
                              workoutId: workout.id,
                              trainingGroup: groupKey,
                              scheduledDate: workout.workoutDate,
                              garminWorkoutId: res.garminWorkoutId,
                              garminScheduleId: res.garminScheduleId,
                              garminSyncedHash: nextHash,
                              updatedAt: new Date().toISOString(),
                            },
                          ],
                        });
                      }
                    } catch (err) {
                      setGarminError(
                        err instanceof Error
                          ? err.message
                          : 'Unable to push workout to Garmin Connect.'
                      );
                    } finally {
                      setGarminBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold shrink-0 disabled:opacity-50"
                >
                  {isScheduledOnGarmin ? (
                    <Check className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  ) : (
                    <Watch className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  )}
                  {garminBusy
                    ? 'Syncing...'
                    : isScheduledOnGarmin
                      ? 'Re-push to Garmin'
                      : 'Push to Garmin Calendar'}
                </button>
                {existingPush && (
                  <button
                    type="button"
                    disabled={garminBusy}
                    onClick={async () => {
                      setGarminBusy(true);
                      setGarminError(null);
                      try {
                        await unscheduleGarminWorkout({
                          workoutId: existingPush.workoutId,
                          trainingGroup: existingPush.trainingGroup,
                          garminScheduleId: existingPush.garminScheduleId,
                          garminWorkoutId: existingPush.garminWorkoutId,
                        });
                        setGarminPushedDate(null);
                        onGarminStatusChange?.({
                          ...garminStatus,
                          pushedWorkouts: garminStatus.pushedWorkouts.filter(
                            (p) =>
                              !(
                                p.workoutId === existingPush.workoutId &&
                                p.trainingGroup === existingPush.trainingGroup
                              )
                          ),
                        });
                      } catch (err) {
                        setGarminError(
                          err instanceof Error
                            ? err.message
                            : 'Unable to remove workout from Garmin Connect.'
                        );
                      } finally {
                        setGarminBusy(false);
                      }
                    }}
                    aria-label="Remove from Garmin"
                    title="Remove from Garmin Calendar"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold hover:border-[var(--rose)] hover:text-[var(--rose)] disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>
              {garminError && (
                <p className="w-full text-[11px] text-[var(--rose)]">{garminError}</p>
              )}
            </div>
          )}

          {isCloudSignedIn &&
            garminStatus?.configured &&
            !garminStatus.connected &&
            onOpenGarminSettings && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Watch className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold">Garmin Connect Direct Sync</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Link Garmin once for automatic rolling 4-day &amp; 1-tap wireless sync
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenGarminSettings}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-bold shrink-0 hover:border-[var(--brand-accent)]"
                >
                  Connect Garmin in Settings
                </button>
              </div>
            )}

          {canConnectFoundry && !isIosNative() && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Dumbbell className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold">Foundry Lift Calendar Sync</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Auto-sync 4 weeks of runs + 50% off Foundry
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={foundryBusy}
                onClick={async () => {
                  setFoundryBusy(true);
                  setFoundryError(null);
                  const popup = window.open('about:blank', '_blank');
                  try {
                    const { connectUrl } = await mintFoundryConnectUrl();
                    if (popup && !popup.closed) {
                      popup.location.href = connectUrl;
                    } else {
                      window.location.assign(connectUrl);
                    }
                  } catch (err) {
                    if (popup && !popup.closed) popup.close();
                    setFoundryError(
                      err instanceof Error ? err.message : 'Unable to launch Foundry.'
                    );
                  } finally {
                    setFoundryBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold shrink-0 disabled:opacity-50"
              >
                {foundryBusy ? 'Connecting...' : 'Sync to Foundry'}
                <ExternalLink className="w-3 h-3" />
              </button>
              {foundryError && (
                <p className="w-full text-[11px] text-[var(--rose)]">{foundryError}</p>
              )}
            </div>
          )}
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
