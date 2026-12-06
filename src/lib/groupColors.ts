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

export function getGroupPillClasses(group: string): string {
  switch (group) {
    case 'Blue':
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/35';
    case 'Red':
      return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35';
    case 'Gold':
      return 'bg-[#C8A951]/25 text-[#8A6914] dark:text-[#E5C86E] border-[#C8A951]/50';
    case 'Green':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35';
    case 'Orange':
      return 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35';
    case 'Varsity':
      return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35';
    case 'JV':
    case 'Alt':
    default:
      return 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/35';
  }
}

export function getGroupToggleClasses(group: string, active: boolean): string {
  if (!active) {
    return `${getGroupPillClasses(group)} opacity-80 hover:opacity-100`;
  }

  switch (group) {
    case 'Blue':
      return 'bg-blue-600 text-white border-blue-600 shadow-xs';
    case 'Red':
      return 'bg-red-600 text-white border-red-600 shadow-xs';
    case 'Gold':
      return 'bg-[#C8A951] text-[#0B1D3A] border-[#C8A951] shadow-xs';
    case 'Green':
      return 'bg-emerald-600 text-white border-emerald-600 shadow-xs';
    case 'Orange':
      return 'bg-orange-500 text-white border-orange-500 shadow-xs';
    case 'Varsity':
      return 'bg-indigo-600 text-white border-indigo-600 shadow-xs';
    case 'JV':
    case 'Alt':
    default:
      return 'bg-slate-600 text-white border-slate-600 shadow-xs';
  }
}

export function getGroupAccentBorder(group: string): string {
  switch (group) {
    case 'Blue':
      return 'border-l-4 border-l-blue-600';
    case 'Red':
      return 'border-l-4 border-l-red-500';
    case 'Gold':
      return 'border-l-4 border-l-[#C8A951]';
    case 'Green':
      return 'border-l-4 border-l-emerald-500';
    case 'Orange':
      return 'border-l-4 border-l-orange-500';
    case 'Varsity':
      return 'border-l-4 border-l-indigo-500';
    case 'JV':
      return 'border-l-4 border-l-slate-400';
    case 'Alt':
    default:
      return 'border-l-4 border-l-slate-300';
  }
}
