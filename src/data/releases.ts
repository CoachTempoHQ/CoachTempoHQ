import type { ReleaseEntry } from '../types/domain';

export const RELEASES: ReleaseEntry[] = [
  {
    version: '1.1.0',
    date: '2026-12-04',
    title: 'Phase 2 — Body Map, Progress Hub, Guided Timers & Watch Export',
    highlights: [
      'Added interactive Front & Back SVG Runner Body Map in the Workout Logger plus a clickable 14-day Team Injury Heat Map in Coach Command.',
      'Launched the Progress tab with 12-week Consistency Heatmap, Weekly Mileage & Race VDOT curves, Mileage Club milestones (100–500 mi), and Career PR cards.',
      'Added inline countdown timers with completion chime on timed Alpha, CORE, and HIPS exercises.',
      'Added one-tap Watch Export from every daily schedule card to download binary Garmin .FIT workouts or copy Intervals.icu syntax at your exact VDOT paces.',
    ],
  },
  {
    version: '1.0.2',
    date: '2026-12-04',
    title: 'Cloud Sync Table Permissions & Error Clarity',
    highlights: [
      'Granted explicit Postgres table & sequence privileges to signed-in users so cloud sync completes smoothly across all schedule, VDOT, race, and log tables.',
      'Improved sync error reporting so any future PostgREST database error details are displayed clearly instead of a generic message.',
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-04',
    title: 'Google Sign-In & Profile Sync Fix',
    highlights: [
      'Fixed database schema permissions so @gocathedral.com Google Sign-In automatically opens your linked Coach or Athlete dashboard without asking for an invite code.',
      'Added clearer loading and retry screens if cloud profile sync ever fails temporarily.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-03',
    title: 'Cathedral Distance Hub PWA (Phase 1)',
    highlights: [
      'Instant-boot Progressive Web App with offline-first workout logging and automatic cloud sync.',
      'Smart VDOT engine backed by Most Recent Race, muddy-course exclusions, and an interactive Custom Split Calculator.',
      'Weekly team schedule with Cathedral group step-down math, auto-strides progression, interactive routine drawers, and live Indianapolis weather.',
      'Coach Command watchlist with one-tap injury alert acknowledgement and FERPA-safe student contact isolation.',
    ],
  },
];

export const LATEST_RELEASE: ReleaseEntry = RELEASES[0];
