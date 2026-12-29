import { Decoder, Stream } from '@garmin/fitsdk';

const METERS_PER_MILE = 1609.344;
const DEFAULT_TIMEZONE = 'America/Indiana/Indianapolis';

export interface FitRunLapSplit {
  lapNumber: number;
  intensity: string;
  durationSec: number;
  distanceMeters: number;
  avgHr: number | null;
  maxHr: number | null;
  cadenceSpm: number | null;
  paceFormatted: string;
}

export interface DecodedFitRunActivity {
  sport: string;
  subSport: string;
  isRunning: boolean;
  startTimeSec: number;
  localDate: string;
  durationSec: number;
  actualMinutes: number | null;
  distanceMeters: number;
  actualMiles: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainMeters: number | null;
  calories: number | null;
  cadenceSpm: number | null;
  laps: FitRunLapSplit[];
  formattedSplitsHit: string;
}

function formatClockSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatFitPacePerMile(
  durationSec: number,
  distanceMeters: number
): string {
  if (!(durationSec > 0) || !(distanceMeters >= 50)) return '';
  const miles = distanceMeters / METERS_PER_MILE;
  const secPerMile = durationSec / miles;
  if (!Number.isFinite(secPerMile) || secPerMile < 120 || secPerMile > 1800) {
    return '';
  }
  return `${formatClockSeconds(secPerMile)}/mi`;
}

function isRunningSport(rawSport: string): boolean {
  const upper = rawSport.toUpperCase();
  return (
    upper.includes('RUN') ||
    upper.includes('TREADMILL') ||
    upper.includes('TRAIL') ||
    upper.includes('TRACK') ||
    upper.includes('JOG')
  );
}

function normalizeCadenceSpm(raw: unknown, isRunning: boolean): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  // FIT running cadence is recorded as strides/min (one foot); double to spm when < 130
  if (isRunning && num < 130) {
    return Math.round(num * 2);
  }
  return Math.round(num);
}

function toEpochSec(raw: unknown, fallbackSec: number): number {
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return Math.floor(raw.getTime() / 1000);
  }
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return fallbackSec;
}

function getLocalIsoDate(epochSec: number, timeZone: string): string {
  const dt = new Date(
    Number.isFinite(epochSec) && epochSec > 0 ? epochSec * 1000 : Date.now()
  );
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  }
}

export function formatFitLapSplitsForLog(laps: FitRunLapSplit[]): string {
  if (laps.length < 2) return '';
  const activeLaps = laps.filter((l) => l.intensity === 'active' && l.durationSec > 0);
  const nonActiveLaps = laps.filter((l) => l.intensity !== 'active');

  if (activeLaps.length >= 2 && nonActiveLaps.length >= 1) {
    return activeLaps
      .slice(0, 24)
      .map((l) =>
        l.durationSec < 600 || !l.paceFormatted
          ? formatClockSeconds(l.durationSec)
          : l.paceFormatted
      )
      .filter(Boolean)
      .join(', ');
  }

  return laps
    .slice(0, 24)
    .map((l) => l.paceFormatted || formatClockSeconds(l.durationSec))
    .filter(Boolean)
    .join(', ');
}

/**
 * Decodes a Garmin/ANT+ binary `.FIT` activity file into structured run metrics
 * and lap splits for TempoHQ workout logs.
 *
 * Returns `null` for non-FIT bytes, workout definition files (`fileId.type !== 'activity'`),
 * or files missing a `session` message.
 */
export function decodeGarminRunFit(
  fitBytes: Uint8Array,
  options?: { timeZone?: string }
): DecodedFitRunActivity | null {
  if (!fitBytes || fitBytes.length < 14) return null;

  let messages: {
    fileIdMesgs?: Array<Record<string, unknown>>;
    sessionMesgs?: Array<Record<string, unknown>>;
    lapMesgs?: Array<Record<string, unknown>>;
  };

  try {
    const stream = Stream.fromByteArray(fitBytes);
    if (!Decoder.isFIT(stream)) return null;
    const decoded = new Decoder(stream).read() as {
      messages?: typeof messages;
    };
    messages = decoded.messages ?? {};
  } catch {
    return null;
  }

  const fileType = String(messages.fileIdMesgs?.[0]?.type ?? '').toLowerCase();
  if (fileType && fileType !== 'activity' && fileType !== '4') {
    return null;
  }

  const session = messages.sessionMesgs?.[0];
  if (!session) return null;

  const sport = String(session.sport ?? 'running').toUpperCase();
  const subSport = String(session.subSport ?? '').toUpperCase();
  const isRunning = isRunningSport(sport);

  const nowSec = Math.floor(Date.now() / 1000);
  const startTimeSec = toEpochSec(session.startTime ?? session.timestamp, nowSec);
  const localDate = getLocalIsoDate(
    startTimeSec,
    options?.timeZone ?? DEFAULT_TIMEZONE
  );

  const rawDuration = Number(
    session.totalTimerTime ?? session.totalElapsedTime ?? 0
  );
  const durationSec =
    rawDuration > 0 && Number.isFinite(rawDuration) ? Math.round(rawDuration) : 0;
  const actualMinutes =
    durationSec > 0 ? Math.round((durationSec / 60) * 10) / 10 : null;

  const rawDistance = Number(session.totalDistance ?? 0);
  const distanceMeters =
    rawDistance > 0 && Number.isFinite(rawDistance)
      ? Math.round(rawDistance * 100) / 100
      : 0;
  const actualMiles =
    distanceMeters > 0
      ? Math.round((distanceMeters / METERS_PER_MILE) * 100) / 100
      : null;

  const avgHr =
    session.avgHeartRate != null && Number(session.avgHeartRate) > 0
      ? Math.round(Number(session.avgHeartRate))
      : null;
  const maxHr =
    session.maxHeartRate != null && Number(session.maxHeartRate) > 0
      ? Math.round(Number(session.maxHeartRate))
      : null;
  const elevationGainMeters =
    session.totalAscent != null && Number(session.totalAscent) >= 0
      ? Math.round(Number(session.totalAscent) * 10) / 10
      : null;
  const calories =
    session.totalCalories != null && Number(session.totalCalories) > 0
      ? Math.round(Number(session.totalCalories))
      : null;
  const cadenceSpm = normalizeCadenceSpm(
    session.avgRunningCadence ?? session.avgCadence,
    isRunning
  );

  const lapMesgs = Array.isArray(messages.lapMesgs) ? messages.lapMesgs : [];
  const laps: FitRunLapSplit[] = lapMesgs.map((lap, idx) => {
    const lapDur = Number(lap.totalTimerTime ?? lap.totalElapsedTime ?? 0);
    const lapDist = Number(lap.totalDistance ?? 0);
    const cleanDur =
      lapDur > 0 && Number.isFinite(lapDur) ? Math.round(lapDur * 10) / 10 : 0;
    const cleanDist =
      lapDist > 0 && Number.isFinite(lapDist)
        ? Math.round(lapDist * 100) / 100
        : 0;
    return {
      lapNumber: idx + 1,
      intensity: String(lap.intensity ?? 'active').toLowerCase(),
      durationSec: cleanDur,
      distanceMeters: cleanDist,
      avgHr:
        lap.avgHeartRate != null && Number(lap.avgHeartRate) > 0
          ? Math.round(Number(lap.avgHeartRate))
          : null,
      maxHr:
        lap.maxHeartRate != null && Number(lap.maxHeartRate) > 0
          ? Math.round(Number(lap.maxHeartRate))
          : null,
      cadenceSpm: normalizeCadenceSpm(
        lap.avgRunningCadence ?? lap.avgCadence,
        isRunning
      ),
      paceFormatted: formatFitPacePerMile(cleanDur, cleanDist),
    };
  });

  return {
    sport,
    subSport,
    isRunning,
    startTimeSec,
    localDate,
    durationSec,
    actualMinutes,
    distanceMeters,
    actualMiles,
    avgHr,
    maxHr,
    elevationGainMeters,
    calories,
    cadenceSpm,
    laps,
    formattedSplitsHit: formatFitLapSplitsForLog(laps),
  };
}
