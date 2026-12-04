# Cathedral Distance Hub (`cathedral-distance-hub`)

Next-Gen Progressive Web App for **Cathedral High School Cross Country & Track Distance** (`bgross@gocathedral.com`), built on a local-first PWA architecture with Supabase Postgres + Row Level Security.

## Stack
- **Frontend**: React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 + `vite-plugin-pwa`
- **Backend**: Dedicated Cathedral Work Supabase project (`bgross@gocathedral.com`, completely separate from personal projects)
- **Sync**: Offline-first `localStorage` cache with deduplicated cloud sync queue

## Local Development
1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (leave blank to launch in local **Demo Preview Mode** with fictional roster data).
2. Install & run:
   ```bash
   npm install
   npm run dev
   ```
3. Run tests & production build check:
   ```bash
   npm test
   npm run build
   ```

## Database Setup & Google Sheets Migration
1. Apply SQL migrations in `supabase/migrations/` in numeric order (`000001` -> `000002` -> `000003`) to your Cathedral Supabase project.
2. Export & normalize existing Google Sheets data (FERPA-protected locally inside gitignored `.local-migration/`):
   ```bash
   npm run migrate:export -- --fetch
   ```
3. Review `.local-migration/import_cathedral_data.sql` and run it in Supabase SQL Editor or `psql`.
