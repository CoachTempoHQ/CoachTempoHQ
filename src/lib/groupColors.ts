import type { CSSProperties } from 'react';
import type { TrainingBand } from '../types/domain';
import {
  DEFAULT_TRAINING_BANDS,
  getContrastTextColor,
  normalizeHexColor,
} from './teamSettings';

export function resolveBand(
  groupIdOrName: string,
  bands: TrainingBand[] = DEFAULT_TRAINING_BANDS
): TrainingBand | null {
  const byId = bands.find((b) => b.id === groupIdOrName);
  if (byId) return byId;
  const lower = groupIdOrName.toLowerCase();
  return (
    bands.find(
      (b) => b.id.toLowerCase() === lower || b.name.toLowerCase() === lower
    ) ?? null
  );
}

export function getBandDisplayName(
  groupIdOrName: string,
  bands: TrainingBand[] = DEFAULT_TRAINING_BANDS
): string {
  return resolveBand(groupIdOrName, bands)?.name ?? groupIdOrName;
}

export function getBandColor(
  groupIdOrName: string,
  bands: TrainingBand[] = DEFAULT_TRAINING_BANDS
): string {
  const band = resolveBand(groupIdOrName, bands);
  if (band) return normalizeHexColor(band.color, '#64748B');
  if (groupIdOrName === 'Varsity') return '#4F46E5';
  if (groupIdOrName === 'JV' || groupIdOrName === 'Alt') return '#64748B';
  return '#64748B';
}

export function getBandPillProps(
  groupIdOrName: string,
  bands: TrainingBand[] = DEFAULT_TRAINING_BANDS
): { className: string; style: CSSProperties } {
  const color = getBandColor(groupIdOrName, bands);
  return {
    className: 'band-pill',
    style: { '--band-color': color } as CSSProperties,
  };
}

export function getBandToggleProps(
  groupIdOrName: string,
  active: boolean,
  bands: TrainingBand[] = DEFAULT_TRAINING_BANDS
): { className: string; style: CSSProperties } {
  const color = getBandColor(groupIdOrName, bands);
  if (!active) {
    return {
      className: 'band-pill opacity-80 hover:opacity-100',
      style: { '--band-color': color } as CSSProperties,
    };
  }
  return {
    className: 'band-toggle-active shadow-xs',
    style: {
      '--band-color': color,
      '--band-contrast': getContrastTextColor(color),
    } as CSSProperties,
  };
}

export function getBandAccentBorderProps(
  groupIdOrName: string,
  bands: TrainingBand[] = DEFAULT_TRAINING_BANDS
): { className: string; style: CSSProperties } {
  const color = getBandColor(groupIdOrName, bands);
  return {
    className: 'band-accent-border',
    style: { '--band-color': color } as CSSProperties,
  };
}
