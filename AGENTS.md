# Cathedral Distance Hub Engineering Conventions

## Tech Stack & Architecture
- **Frontend**: Vite + React 19 + TypeScript + Tailwind CSS v4 + `vite-plugin-pwa` (`registerType: 'prompt'`).
- **Backend / Sync**: Offline-first `localStorage` cache backed by a dedicated **Cathedral Work Supabase organization (`bgross@gocathedral.com`)**. Never point this repository at personal Supabase projects.
- **Verification**: Always run `npm test` (`vitest run`) and `npm run build` (`tsc -b && vite build`) before opening a PR. Never push directly to `main`; always open a feature branch + PR.

## FERPA & Student Privacy Rules
- **NEVER commit student PII** (names, `@gocathedral.com` emails, parent emails, phone numbers, individual race marks, or training logs) to Git.
- Local exports and generated SQL migration bundles MUST remain inside `.local-migration/` (gitignored).
- Committed demo seeds (`src/data/demoSeed.ts`) MUST use 100% fictional athletes.

## Mandatory Rule: Release Notes ("What's New") Summary on Every Update
Every user-facing feature, UX improvement, or bug fix PR **MUST** prepend a new entry to `RELEASES` in `src/data/releases.ts` before merging:
1. Bump `version` cleanly (e.g. `'1.0.0'` -> `'1.0.1'` for fixes, `'1.1.0'` for features).
2. Set `date` to the local `YYYY-MM-DD` release date (`America/Indiana/Indianapolis`).
3. Write a concise `title` and **2–6 user-facing bullet strings** in `highlights` explaining what improved in plain language.
4. Keep `RELEASES` ordered **newest first** so `LATEST_RELEASE` automatically drives the post-refresh **"What's New"** pop-up modal.
