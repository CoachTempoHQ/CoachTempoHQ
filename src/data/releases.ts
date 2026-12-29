import type { ReleaseEntry } from '../types/domain';

export const RELEASES: ReleaseEntry[] = [
  {
    version: '1.45.0',
    date: '2026-12-29',
    title: 'Pre-Launch Security Hardening, iOS Polish & Store Readiness',
    highlights: [
      'Fixed iOS Safari/WKWebView auto-zoom and horizontal edge clipping when tapping form fields on phones.',
      'Added an in-app Privacy Policy, Terms of Service, and Help & Support viewer on the Sign-In screen and in Settings so mobile app users never leave the app.',
      'Added a 13+ age and Terms/Privacy confirmation step during email sign-up and updated Terms & Support pages with Bebop Solutions LLC and self-service Account Deletion instructions.',
      'Hardened account deletion to automatically cancel any active TempoHQ web subscription owned by a deleted Head Coach account, and tightened Stripe webhook idempotency, race-safe workspace creation, and comped-plan protection.',
      'Locked down calendar feed tokens and Foundry link hashes to server-only access, added missing database foreign-key indexes, enabled HSTS/CSP security headers on app.tempohq.run and tempohq.run, and added the Google Play Android release pipeline.',
    ],
  },
  {
    version: '1.44.0',
    date: '2026-12-29',
    title: 'Rolling 4-Day Garmin Auto-Sync & .FIT Activity Importer',
    highlights: [
      'Added rolling 4-day Garmin Connect auto-sync with nightly 4:00 AM ET roll-forward, canonical content-hash diffing, and automatic unscheduling for removed, skipped, or rescheduled workouts.',
      'Hardened Garmin Connect sync with Foundry-proven fixes: scheduleId fallback extraction, 429 rate-limit circuit breaker and backoff, /workout/{id} and /workout/schedule/{id} delete fallbacks, and service-role-only OAuth token lockdown.',
      'Added inbound Garmin .FIT activity file decoding and auto-matching to athlete training logs (extracting moving time, exact distance, cadence, calories, heart rate, and structured lap splits without overwriting athlete check-in notes).',
      'Added a local Import .FIT button and synced Garmin lap-split picker in the Workout Log modal, synced status badges in Schedule and Log views, and updated the TempoHQ Privacy Policy.',
    ],
  },
  {
    version: '1.43.0',
    date: '2026-12-28',
    title: 'TempoHQ App Domain (app.tempohq.run) & Garmin Connect Watch Sync',
    highlights: [
      'Launched https://app.tempohq.run on Cloudflare Workers alongside dedicated support@tempohq.run support routing.',
      'Added optional Garmin Connect OAuth 2.0 PKCE linking in Settings and one-tap Push to Garmin Calendar in the Send to Watch modal (Partner Training API v2).',
      'Added Supabase RLS schema and Edge Functions for Garmin workout scheduling, completed run activity webhook ingestion, and automatic deregistration on disconnect or account deletion.',
      'Updated the TempoHQ Privacy Policy with Garmin Connect data processing, hosting provider, revocation, and AI transparency disclosures.',
    ],
  },
  {
    version: '1.42.2',
    date: '2026-12-21',
    title: 'Post-Signup Interactive Demo Access',
    highlights: [
      'Added direct access to both Interactive Demo workspaces (High School Team & Adult Coaching) on the post-signup onboarding screen so newly registered users can explore the full app without starting a 14-day trial.',
      'Kept Sign Out and Delete Account accessible in Settings even while previewing an Interactive Demo while signed in.',
      'Updated email sign-up confirmation feedback to show an immediate signing-in status whenever email confirmation is disabled.',
    ],
  },
  {
    version: '1.42.1',
    date: '2026-12-21',
    title: 'One-Tap Sign Out Across Desktop & Mobile',
    highlights: [
      'Added dedicated Sign Out buttons to both the Coach and Athlete/Parent desktop sidebars and the mobile top header.',
      'Surfaced Sign Out directly in the top bar of Settings so coaches, athletes, and parents can sign out immediately from any Settings tab without scrolling.',
      'Hardened sign-out to clear local cache and session state reliably even when offline or exiting preview/demo modes.',
    ],
  },
  {
    version: '1.42.0',
    date: '2026-12-18',
    title: 'Sign in with Apple, Account Deletion & iOS App Review Readiness',
    highlights: [
      'Added Sign in with Apple alongside Google sign-in for seamless authentication across iOS and web.',
      'Added self-service permanent Account Deletion directly inside Settings (and during account setup) so athletes, parents, and coaches can delete their TempoHQ account and profile associations at any time.',
      'Added one-tap user blocking alongside message reporting and moderation confirmation banners in Team & Group Messaging.',
      'Aligned native iOS views with App Store guidelines by removing external billing and promotional links on iOS devices.',
    ],
  },
  {
    version: '1.41.0',
    date: '2026-12-17',
    title: 'Program Student Email Domain Restrictions',
    highlights: [
      'Added an optional Standard Student Email Domain setting during new Team Program setup (via Stripe Checkout or Coach Setup Codes) and in Settings → Team Identity & Brand Colors.',
      'When enabled for a Team Program, students joining through team invite links or Request to Join must sign in with an approved school email domain (while Parents, Coaches, existing accounts, and coach-issued 1-to-1 personal athlete invites remain exempt).',
      'Added pre-sign-in domain hints on invite links, instant mismatch guidance with one-click account switching, and unique-school Request to Join domain routing with multi-school district domain support.',
    ],
  },
  {
    version: '1.40.2',
    date: '2026-12-17',
    title: 'Mobile Mileage Chart Layout Fix',
    highlights: [
      'Fixed horizontal overflow on the 12-Week Mileage Volume chart on narrow phone viewports by constraining flex columns, displaying compact rounded totals, and showing every other x-axis week label on mobile.',
      'Added card overflow protection and extra horizontal padding on the Race VDOT Curve chart so edge labels stay cleanly inside card bounds.',
      'Expanded Maya Brennan’s Demo Mode 12-week mileage history to showcase a realistic progressive build with cutback weeks.',
    ],
  },
  {
    version: '1.40.1',
    date: '2026-12-16',
    title: 'TempoHQ.run Launch, Search Indexing & Bebop Solutions Link',
    highlights: [
      'Switched TempoHQ’s canonical landing page, support, privacy, and terms URLs to `https://tempohq.run` with OpenGraph previews and structured metadata.',
      'Added `/robots.txt`, `/sitemap.xml`, and mobile platform highlights across the landing site for search engine discovery.',
      'Connected TempoHQ directly with Bebop Solutions LLC (`https://bebop.solutions/`).',
    ],
  },
  {
    version: '1.40.0',
    date: '2026-12-16',
    title: 'Native iOS & Android App Support',
    highlights: [
      'Added native Capacitor shells for iOS and Android (`com.tempohq.app`) with custom Navy & Gold app icons and splash screens.',
      'Enabled native Google Sign-In deep-link callbacks (`com.tempohq.app://auth-callback`) so athletes and coaches sign in seamlessly from mobile builds.',
      'Added TempoHQ Support documentation and automated TestFlight / Google Play release packaging.',
    ],
  },
  {
    version: '1.39.1',
    date: '2026-12-14',
    title: 'Unified Strides Authoring, Practice Flow & Timer Guide',
    highlights: [
      'Unified Strides into a single control in Coach Day Settings & Practice Flow—removing the duplicate Strides toggle from Routines & Warmups while keeping your team’s customizable Strides cues and progression linked in Settings.',
      'Deduplicated Strides across Practice Flow, Monthly Calendars, Workout Log pre-checks, and Apple/Google Calendar `.ics` feeds, while automatically migrating older workouts cleanly.',
      'Upgraded the Strides guide drawer with an interactive countdown timer for today’s stride duration and clickable Strides rows inside the Athlete Month Calendar.',
    ],
  },
  {
    version: '1.39.0',
    date: '2026-12-14',
    title: 'Streamlined Mobile Athlete Schedule & Auto-Collapse',
    highlights: [
      'Redesigned mobile athlete workout cards into one cohesive layout—merging target pace directly into the workout block, deduplicating repeated workout titles and Strides rows, and removing duplicate Subscribe and group badges from every card.',
      'Workouts now automatically collapse into a compact one-line summary once marked completed (including today’s run) or once in the past, with one-tap expand and quick Log buttons for unlogged past days.',
      'Replaced the cluttered mobile group pill strip with a compact group dropdown in the week header and trimmed redundant mobile labels in Coach View-As mode.',
    ],
  },
  {
    version: '1.38.0',
    date: '2026-12-13',
    title: 'Abbreviated Team Names & Logical Calendar Titles',
    highlights: [
      'Added an editable Abbreviated Name field in Settings → Team Identity & Brand Colors (e.g. `CHS`) with live title preview and smart auto-abbreviation.',
      'Apple Calendar & Google Calendar subscriptions now emit standard RFC 7986 `NAME` + `X-WR-CALNAME` headers, concise logical titles (like `CHS Distance`, `CHS Track`, and `CHS Blue`), and readable `.ics` feed URLs so calendars display cleanly instead of raw `webcal://` strings.',
    ],
  },
  {
    version: '1.37.0',
    date: '2026-12-13',
    title: 'Discipline Summary Calendar View & Feeds',
    highlights: [
      'Added an All Distance Groups (and per-discipline summary) view in Coach Plan → Monthly Calendar showing every color group’s daily workout in one color-coded monthly grid without mixing in Sprints or other disciplines, plus a full multi-group day breakdown panel.',
      'Added All Distance Groups (and per-discipline summary) live subscription feeds in Apple Calendar & Google Calendar Sync (`webcal://`, Google Calendar, and `.ics` downloads) so Distance coaches can subscribe to Blue/Red/Gold/Green/Orange together without Sprints.',
      'Clicking Subscribe from the Monthly Calendar automatically pre-selects your current Discipline Summary or group view in the Calendar Sync dialog.',
    ],
  },
  {
    version: '1.36.1',
    date: '2026-12-13',
    title: 'Coach Studio & Integrations Calendar Sync',
    highlights: [
      'Added direct `Subscribe` / `Subscribe Calendar` buttons across Coach Studio (Coach Home, Weekly Planner, Adult Weekly Planner, Monthly Calendar, and Coach Meets & Events) for one-click Coach Master Calendar or subgroup feeds.',
      'Surfaced Apple Calendar & Google Calendar Sync inside Settings → Integrations for coaches alongside Account settings.',
      'Added a runner feed selector inside the Calendar Sync dialog when coaching in Adult 1-on-1 Mode so coaches can subscribe to or export any runner’s schedule.',
      'Fixed Weekly Workout Planner so clicking Save Week (or editing cells / switching weeks after jumping from Coach Home) no longer unexpectedly pops open today’s day editor drawer.',
    ],
  },
  {
    version: '1.36.0',
    date: '2026-12-13',
    title: 'Apple Calendar & Google Calendar Live Subscriptions',
    highlights: [
      'Added one-tap Apple Calendar (`webcal://`) and Google Calendar live subscriptions (`Subscribe` button on Schedule, Meets & Events, and Settings) backed by private per-user calendar feed tokens.',
      'Subscribed calendars automatically refresh whenever coaches add or update workouts, practice times, locations, meets, banquets, or itineraries—with an option to subscribe to Practices + Meets or Meets & Events Only.',
      'Parents can subscribe cleanly to their linked student’s live schedule (including family events), and athletes or coaches can reset their private feed URL or download instant Full-Season / Current-Week `.ics` files anytime.',
    ],
  },
  {
    version: '1.35.0',
    date: '2026-12-13',
    title: 'Discipline Subgroups & Multi-Event Group Management',
    highlights: [
      'Training color bands (Blue, Red, Gold, Green, Orange) now appear visually nested and indented under Distance, and you can drag and drop any subgroup handle to reorder or move it under another discipline in Settings → Disciplines & Subgroups.',
      'Step-down progression, Leader badges, and cascading Easy/Long cut-downs now scope independently to each discipline so Sprint, Hurdle, or Mid-Distance subgroups never interfere with Distance cut-downs.',
      'Weekly Planner rows, Roster filter pills, and Training Group dropdowns across Roster, Monthly Calendar, and Messages now group cleanly by discipline whenever a program coaches multiple disciplines.',
    ],
  },
  {
    version: '1.34.0',
    date: '2026-12-13',
    title: 'Multi-Child Parent View-Only Accounts & FERPA-Safe Messaging',
    highlights: [
      'Student-athletes and coaches can now generate 7-day single-use Parent invite codes (and revoke parent access anytime in Settings → Family / Parent Access).',
      'Parents get a dedicated view-only view of their linked athlete(s)’ schedule, paces, progress, training log, and meets—plus a one-click Student switcher for multi-child families.',
      'Parents can submit and update RSVPs ONLY on events explicitly marked "Parents Invited" (such as banquets and call-out meetings), while workouts and training logs remain strictly read-only.',
      'Added FERPA-Safe Team, Group, and Coach-to-Athlete Messaging: athlete-to-athlete DMs are blocked everywhere, linked parents automatically get read-only visibility on all relevant threads, coaches can toggle messaging ON/OFF, and the Head Coach / Owner can audit all threads, resolve flagged messages, and export compliance CSVs.',
    ],
  },
  {
    version: '1.33.0',
    date: '2026-12-13',
    title: 'Editable Built-In Routines, Sport-Driven Season Setup & Robust Event Creator',
    highlights: [
      'Every built-in warmup, activation, and cooldown routine in Settings → Routines & Warmups can now be edited directly for your team (keeping its spot across schedules) and reset to default anytime.',
      'Creating or switching a season between Cross Country and Track & Field can now automatically apply matching team defaults (meet format, offered events, disciplines, and warmup presets).',
      'Saving a season with milestone dates (Call-Out Meeting, Championship / State Meet, and End-of-Year Banquet) automatically creates or updates those events on your calendar and Meets & Events tab.',
      'Upgraded the Meet & Team Event Creator with event categories, Parents Invited & RSVP toggles, RSVP deadlines, transportation policies & drop-off notes, a step-by-step Timeline / Itinerary builder (with Banquet, Call-Out, and Meet templates), logistics fields (attire, meals, cost, parking, external links), and removed the legacy Relay Builder.',
    ],
  },
  {
    version: '1.32.1',
    date: '2026-12-13',
    title: 'Multi-Tenant Sync & Goal Race RLS Reliability Fix',
    highlights: [
      'Applied missing Supabase schema updates (`events.meet_type`, `team_settings.meet_event_defaults`, `team_settings.default_volume_unit`, and season milestone date columns) and reloaded the API schema cache.',
      'Fixed cloud sync fallback retries so `program_id`, `athlete_id`, and goal-race fields are always preserved when retrying an upsert, preventing accidental `42501` Row-Level Security errors for non-primary coaching workspaces.',
    ],
  },
  {
    version: '1.32.0',
    date: '2026-12-12',
    title: 'Broadened Team Mode (HS, College & Club) + Admin Live Tenant Preview',
    highlights: [
      'Platform administrators can now click Preview Live on any workspace in Settings → Platform Admin to step directly into that team or coach workspace in a read-only sandbox (with Coach / Athlete view switching and zero cloud or cache writes).',
      'Team Mode now supports High School, Collegiate (NCAA / NAIA), and Club / Post-Collegiate presets right inside Settings → Team Identity & Mode, including one-click Collegiate & Club meet event defaults (6K/8K/10K XC, 1500m, 3000m Steeplechase, 5000m, and 10000m).',
      'Added VDOT race estimation support for 1500m, 3000m, 3000m Steeplechase, 5000m, 6K, 8K, and 10000m across Results entry and analytics, along with Championship and Eligibility wording when Collegiate or Club is selected.',
    ],
  },
  {
    version: '1.31.0',
    date: '2026-12-12',
    title: 'Interactive High School & Adult Coaching Showcase Demos',
    highlights: [
      'Added two full interactive sandbox showcases—Northridge Track & XC (High School Team mode) and Summit Endurance Coaching (Adult 1-on-1 Coaching mode)—loaded with 100% fictional rosters, multi-week schedules, custom pace overrides, inline group XT overrides, meets, goal races, and training logs.',
      'Launch either showcase directly from the Sign-In screen, inside Settings → Account, or via direct URL links (`?demo=hs` and `?demo=adult`), even when cloud sync is active.',
      'Use the sticky Interactive Showcase Demo banner to swap between High School and Adult Coaching, toggle Coach vs. Athlete/Runner views, reset sample data, or exit back to your real account without writing any demo changes to cloud or cache.',
    ],
  },
  {
    version: '1.30.0',
    date: '2026-12-12',
    title: 'Inline Per-Group Workout Type & Pace Zone Switching in Weekly Planner',
    highlights: [
      'Every cell in the coach Weekly Planner grid now features an inline workout-type dropdown directly on the prescription row, making it instant to customize individual training groups (e.g., switching Orange to Recovery / XT or Gold to Tempo on an Easy Run day).',
      'Switching any group cell to Recovery / XT now carries over the cell’s minutes and defaults the activity to Cross-Train; non-running cross-training counts toward weekly aerobic minutes with 0 running miles, and suppressed Strides/Routines follow automatically on Off and XT days.',
      'Overridden running cells automatically adopt their matching default pace zone (plus an inline Pace Zone picker for quality/race overrides) and propagate cleanly across Week Copies, Plan Templates, Athlete Schedule, Month Calendar, Watch Exports (.FIT & Intervals.icu), and Foundry Lift calendar sync.',
    ],
  },
  {
    version: '1.29.0',
    date: '2026-12-12',
    title: 'Per-Athlete Custom Pace Category Overrides',
    highlights: [
      'Coaches can now customize individual pace categories (Easy range, Tempo sub-zones, 5K, Interval/vVO2, 3200m, 1600m, 800m, Half Marathon, and Marathon) for any individual athlete—overriding their VDOT table prescription without changing other zones.',
      'Open the new Custom Pace Categories editor directly from Roster & Staff (`Paces` button on each athlete row), the 1-on-1 Weekly Planner (`Custom Paces` button & VDOT popover), or while previewing an athlete in Training Paces (`Customize Paces`).',
      'Athletes and coaches see clear Coach Override badges and optional coach notes in Training Paces, Schedule quick-reference panels, and Trackside Split Sheets, while all watch exports (.FIT / Intervals.icu) and Foundry Lift calendar syncs automatically use the customized paces.',
    ],
  },
  {
    version: '1.28.0',
    date: '2026-12-12',
    title: 'Laptop-First Runner & Athlete Studio + Monthly Schedule Calendar',
    highlights: [
      'Added a persistent left-sidebar Runner & Athlete Studio on laptop and desktop screens (`>= 1024px`) with active Goal Race countdowns (adult coaching) or season badges, direct tab navigation, quick Log Run CTA, Coach Studio switcher, cloud sync status, and Light/Dark mode.',
      'Upgraded Training Schedule with a Week | Month switcher: a 7-day horizontal Week Calendar with weekly planned-vs-logged volume KPIs, Selected Day inspector, and quick Pace Zones rail, plus a brand-new interactive Month Calendar with weekly mileage/completion rollups and sticky Day Inspector.',
      'Upgraded Progress, Training Paces, Goal Races / Meets, and Training Log with multi-column desktop analytics grids, race & workout tables, 30-day volume metrics, and instant log search/filtering while preserving the phone-first mobile layout.',
    ],
  },
  {
    version: '1.27.0',
    date: '2026-12-12',
    title: 'Laptop-First Coach Studio & Website Settings Redesign',
    highlights: [
      'Added a persistent left-sidebar Coach Studio on laptop and desktop screens (`>= 1024px`) with quick access to Home, Plan, Team, Compete, Settings, Billing & Plan, discipline scoping, Athlete Preview, cloud sync status, and Light/Dark mode.',
      'Replaced redundant stacked top/tab bars on desktop Coach views with a single clean workspace header and inline section switcher, while expanding desktop alert queues and planner toolbars.',
      'Redesigned Settings into a classic 2-column Website Settings studio with grouped left-rail navigation, per-section unsaved change indicators, a Focused vs. Show All toggle, and dedicated sections for Branding, Seasons, Weather & Practice, Training Bands, Disciplines & Meets, Workout Types, Routines, Integrations, and Billing.',
    ],
  },
  {
    version: '1.26.0',
    date: '2026-12-11',
    title: 'Roster Import Wizard, Unified Watch Format & One-Click Foundry Sync',
    highlights: [
      'Added a 3-step Roster Import Wizard in Roster & Staff supporting .csv, .txt/.tsv, .xlsx, Excel-compatible .xls exports, and direct clipboard paste—complete with downloadable CSV and copiable Excel/Sheets templates.',
      'Smart import normalization automatically converts Gender variants (Male/Female/Boys/Girls) and Grades (9–12 / Fr–Sr) to graduation years, strips extra Final Forms PII columns client-side, auto-skips exact duplicates (with optional blank-field backfill), and flags close matches (nicknames, typos, swapped names) for side-by-side Merge, Import New, or Skip review.',
      'Aligned TempoHQ running workouts with Foundry’s canonical step format and Garmin Training API v2 JSON, baking each runner’s live VDOT pace ranges directly into every step.',
      'Added one-click Connect to Foundry (50% Off) in Settings and the Watch Export modal (plus a coach visibility toggle in Settings → Training Setup) to automatically push the next 4 weeks of runs to Foundry Lift.',
    ],
  },
  {
    version: '1.25.2',
    date: '2026-12-11',
    title: 'New TempoHQ Running Emblem & Branded Billing Polish',
    highlights: [
      'Introduced the new TempoHQ running emblem across the app icon, mobile home screen shortcuts, and sign-in header.',
      'Synced TempoHQ Stripe Checkout and the Head Coach Billing Portal with dedicated TempoHQ branding, receipts, and product icons.',
    ],
  },
  {
    version: '1.25.1',
    date: '2026-12-10',
    title: 'Custom Routine Deletion Cleanup Across Workouts & Templates',
    highlights: [
      'Deleting a custom routine in Settings now removes it from all assigned workouts, discipline day overrides, practice flow blocks, athlete schedule chips, and plan templates across the app (including routines deleted previously).',
      'Renaming a custom routine in Settings now propagates cleanly across existing workouts, practice flows, and plan templates on save.',
    ],
  },
  {
    version: '1.25.0',
    date: '2026-12-10',
    title: 'Workout-Sheet Activations & @gocathedral.com Request to Join',
    highlights: [
      'Added 7 activation, warmup, and cooldown routines audited from prior Cathedral workout sheets (Dynamic Flex, XC Dynamic Warmup, T&F 30-Drill Dynamic Warmup, Hip Series, Waterloo Core, Cathedral Cool Down, and Recovery Activation & Hurdle Drills), auto-merging built-in routines into legacy rosters.',
      'Added a Request to Join self-registration flow for signed-in @gocathedral.com athletes not yet on the roster, collecting first/last name, graduation year, gender, event group(s), and optional notes.',
      'Added coach alert badges on the Coach Hub header, Team tab, and Roster & Staff section plus one-click Approve & Add, Link Existing Athlete, and Decline cards on Coach Home and Roster & Staff.',
    ],
  },
  {
    version: '1.24.0',
    date: '2026-12-09',
    title: 'Default Units (mi/min), Adult Workout Types, Planner Undo & Roster Controls',
    highlights: [
      'Added a coach-level Default Run Volume Unit setting (Minutes or Miles) under Settings → Training Setup, automatically initializing empty Easy, Long, Tempo, and Progression cells while preserving per-cell mi/min toggles.',
      'Unlocked the Workout Types manager in Settings for Adult Coaching mode so private coaches can add, rename, disable, reorder, and customize run categories right inside the 1-on-1 Weekly Planner.',
      'Added multi-step Undo & Redo buttons (plus ⌘Z / Ctrl+Z and ⇧⌘Z / Ctrl+Y keyboard shortcuts) to both the 1-on-1 Adult Planner and High School Weekly Workout Planner.',
      'Streamlined VDOT adjustments with − / + steppers, Reset to Auto, and live Easy/Tempo pace previews in Roster Management, plus a quick VDOT adjustment popover right inside the 1-on-1 Weekly Planner header.',
      'Added permanent athlete/runner deletion (with confirmation modal and cascading cleanup alongside the existing Inactive option) to Roster Management.',
    ],
  },
  {
    version: '1.23.1',
    date: '2026-12-09',
    title: 'Athlete Schedule Week Dropdown Navigation',
    highlights: [
      'Replaced the horizontal week pill bar in the Athlete Schedule view with a clean Week dropdown menu (showing Mon–Sun date ranges and highlighting the current week) alongside Previous / Next week stepper buttons.',
    ],
  },
  {
    version: '1.23.0',
    date: '2026-12-09',
    title: 'Adult Coaching Mode Home Dashboard (1-on-1 Client Pulse & Goal Races)',
    highlights: [
      'Tailored Coach Command → Home for Adult Coaching mode with client-first KPIs: Client Check-Ins (flagging quiet runners with 3+ days since last log), Next Week Plans (surfacing clients with 0 workouts scheduled next week), Pain Alerts, and Runner Notes.',
      'Replaced the shared team strip in Adult mode with This Week Across Your Roster & a Client Roster Pulse queue with 1-click Plan handoff straight to that runner in the 1-on-1 Planner.',
      'Added an Upcoming Goal Races panel with runner distance, goal time, and weeks-out countdowns, plus a By Runner | By Date toggle on Recent Runner Logs showing each client’s individualized workout.',
    ],
  },
  {
    version: '1.22.0',
    date: '2026-12-09',
    title: 'Detailed Season Creator Milestones & Boys/Girls State Dates',
    highlights: [
      'Expanded the Season Creator & Editor under Settings with Preseason Conditioning Start Date, optional Call Out Meeting Date, First Day of Official Season, Start of Postseason, Boys & Girls State Championship Dates (with a 1-click "Same for Girls" shortcut), and optional End of Year Banquet Date.',
      'Added inline chronological validation and Edit support for existing seasons while keeping Week 1 anchored to Preseason Conditioning Start Date.',
    ],
  },
  {
    version: '1.21.0',
    date: '2026-12-09',
    title: 'Coaching Hub Home Dashboard & Date-Grouped Athlete Logs',
    highlights: [
      'Redesigned Coach Command → Home with an at-a-glance snapshot: Weekly Check-Ins, Injury Alerts, Unanswered Athlete Notes, and Next Meet countdown KPIs.',
      'Added an interactive Mon–Sun Snapshot of the Week strip (click any day to jump directly into the Weekly Planner), active Alerts & Messages action panel, and still-published Announcements overview.',
      'Moved Recent Athlete Logs to the bottom and combined entries by workout date with summary metrics (completed/modified/missed, total & avg mileage, avg minutes, avg RPE, notes, flags) and a per-date Expand Athletes button.',
    ],
  },
  {
    version: '1.20.0',
    date: '2026-12-08',
    title: 'Meet Type Formats (XC, Indoor & Outdoor) & Indiana Standard Defaults',
    highlights: [
      'Added explicit Meet Types (Outdoor Track, Indoor Track, XC Meet) in the Meet Editor with Indiana (IHSAA & HSR) standard default events (XC defaults strictly to Varsity and JV).',
      'Added a Meet Type Default Events customizer in Settings → Training Setup so programs can tailor and reset Indiana defaults per meet format.',
      'Added per-meet event customization (toggle catalog events or add custom races/relays) cleanly synchronized between Settings, the Meet Editor, and the Meet Registration matrix.',
    ],
  },
  {
    version: '1.19.0',
    date: '2026-12-08',
    title: 'Meet Registration Matrix Spreadsheet & Discipline Permissions',
    highlights: [
      'Added a spreadsheet-style Meet Registration grid under Coach Command → Compete (with Athletes on the vertical axis, Events on the top axis, primary-discipline cell highlighting, and interactive checkboxes).',
      'Added discipline-scoped coaching permissions so event coaches assign entries in their assigned disciplines while the Head Coach can assign across all track & XC events.',
      'Added Upcoming vs. Archived meet partitioning with copy-from-meet support, one-click Copy Table (TSV for Sheets/Excel), and .CSV registration matrix export.',
    ],
  },
  {
    version: '1.18.0',
    date: '2026-12-07',
    title: 'Compact Monthly Plan View, Opt-In Strides & 400m/800m Mid-Distance',
    highlights: [
      'Added a compact Monthly calendar toggle under Coach Command → Plan with color-coded training blocks (Aerobic, Quality/Speed, Meets), weekly volume rollups, group/athlete filters, quick-peek day previews, and 1-click jump straight into the Weekly Planner.',
      'Removed automatic daily strides defaults so Strides are explicitly opt-in per day (None | Add Strides) inside Day Settings, Schedule cards, and Watch exports.',
      'Updated Mid-Distance defaults and preset band labels cleanly to 400m & 800m.',
    ],
  },
  {
    version: '1.17.0',
    date: '2026-12-07',
    title: 'Coach Workspace Pillars, Unified Planner & Multi-Discipline Polish',
    highlights: [
      'Consolidated Coach Command into 4 workspace pillars (Home, Plan, Team, Compete) synced with the 5-tab Coach Bottom Nav, including Meets & Relays management directly under Compete and Announcements inside Home.',
      'Unified schedule editing by retiring the legacy single-day workout modal: clicking Edit on any Schedule card now deep-links straight into that day in the Weekly Planner.',
      'Streamlined the Weekly Planner toolbar with a collapsible Tools bar (Copy Week, Save Template, Postseason) and compacted cell-level type override controls.',
      'Synced the Sprint vs. Distance switcher across Paces & Progress views, surfaced Sprint Volume meters first in Workout Log for sprinters/hurdlers, and normalized hurdle event PRs across 100mH/110mH/300mH/400mH variants.',
    ],
  },
  {
    version: '1.16.0',
    date: '2026-12-07',
    title: 'Tabbed Settings, Role-Aware Navigation & Decluttered Header',
    highlights: [
      'Reorganized Settings into focused tabs (My App, Program & Branding, Training Setup, and Platform Admin) with a floating unsaved-changes Save/Discard bar and a 1-click Sprint & Hurdle Defaults setup helper.',
      'Decluttered the top header and introduced role-aware Coach vs. Athlete bottom navigation with seamless View Athlete ↔ Coach Hub switching.',
      'Collapsed the Coach Discipline Scope control inline into the Coach sub-nav bar and upgraded the athlete badge pill in View As to show Sprint PRs when applicable.',
    ],
  },
  {
    version: '1.15.0',
    date: '2026-12-07',
    title: 'Sprint % PR Paces, Fly-Zone Splits & Sprint Volume Tracking (Phase 3)',
    highlights: [
      'Added Sprint % PR & Fly-Zone Engine in Paces and Schedule View: automatic 60m–400m intensity target matrices (75%–100% of PR), estimated or timed 10m/20m/30m fly splits, mph & m/s top speed, and per-session rep target banners.',
      'Added Sprint % PR mode on the Trackside Clipboard Split Sheet plus discipline-aware header badges (showing primary Sprint/Hurdle PR for pure sprinters/hurdlers while preserving VDOT for distance/mid-distance).',
      'Added Sprint Meter Volume & ≥90% High-Intensity Meter rollups in the Weekly Planner, daily Workout Log modal, Log summary cards, and Progress analytics charts, plus nullable VDOT on sprint/hurdle race marks.',
    ],
  },
  {
    version: '1.14.0',
    date: '2026-12-07',
    title: 'Sprint/Hurdle Routines, Practice Flow & Hurdle Helpers (Phase 2)',
    highlights: [
      'Added 6 built-in Sprint & Hurdle routine presets (Dynamic Sprint Warmup, Wickets, Hurdle Mobility, Block Start Setup, Plyo/Bounding, Sprint Cool-Down) plus a Settings → Routines & Warmups studio to enable, duplicate, or build custom routines with timed drills.',
      'Added drag-and-drop (and Up/Down) Practice Flow chronological ordering in Day Settings & Workout Editor, saved per discipline so athletes see Pre-Session routines, Main Session, and Post-Session blocks in exact practice order.',
      'Added dedicated Hurdle Prescription helpers (rep count, # hurdles, height 30"–42", step rhythm 1-step through 17-step, and spacing presets) inside Weekly Planner cells and Schedule cards.',
    ],
  },
  {
    version: '1.13.0',
    date: '2026-12-07',
    title: 'Multi-Discipline Coaching, Custom Workouts & Coach Scoping (Phase 1)',
    highlights: [
      'Added Settings → Coached Disciplines & Race Events (Sprints, Hurdles, Mid-Distance, Distance) plus checkbox-activatable Workout Types and an Add Custom Workout studio (Sets/Reps/% Effort, Time/Miles, WU/Main/CD, Freeform/Drills).',
      'Added multi-discipline Coaching Staff assignments (with optional scope lock), multi-discipline crossover athlete tags, per-group workout type overrides in the Weekly Planner, and non-cascading Sprint/Hurdle bands.',
      'Scoped Coach Command, Week Planner, Roster, Accountability, Results, and View-As automatically to each coach’s assigned disciplines while preventing same-day schedule overwrites across event groups.',
    ],
  },
  {
    version: '1.12.1',
    date: '2026-12-07',
    title: 'Editable Easy & Long Run Band Cut-Down Times',
    highlights: [
      'Added editable Easy Run and Long Run cut-down minute inputs directly on each training band in Settings → Training Color Bands, plus a Quick Step bar to apply uniform step-downs evenly across the roster.',
      'Propagated custom band cut-downs across the Weekly Workout Planner, Day Settings Drawer, Schedule view, Workout Log prefill, and Garmin/Intervals Watch Export while keeping defaults (−3m Easy / −5m Long) intact.',
    ],
  },
  {
    version: '1.12.0',
    date: '2026-12-07',
    title: 'TempoHQ Platform Brand Rollout',
    highlights: [
      'Introduced TempoHQ as the overarching multi-tenant coaching platform brand across login, onboarding, PWA app icons/metadata, update banners, and What’s New.',
      'Preserved each team and private coaching workspace’s custom branding inside the app (Cathedral Distance Hub remains Cathedral’s instance name while coaches keep full control over their team name, colors, and logo).',
      'Updated external coach setup invites, Admin Tenant Monitor copy, and invite email footers with Powered by TempoHQ branding.',
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-07',
    title: 'Coaching Staff Roster, Role Conversion & Bulk Unregistered Invites',
    highlights: [
      'Added a dedicated Coaching Staff roster inside Roster & Invites where head coaches can add coaches, edit titles, invite unregistered coaches, and toggle active status.',
      'Added 1-click Make Coach / Move to Athlete conversion actions so anyone accidentally listed as an athlete can be moved to Coaching Staff (and their login upgraded automatically).',
      'Added Signed In / Unregistered status badges plus an Email All Unregistered button that composes a privacy-safe BCC email with a pre-built join link for athletes without accounts.',
    ],
  },
  {
    version: '1.10.1',
    date: '2026-12-07',
    title: 'Coach "View As Athlete" Switcher',
    highlights: [
      'Added a Coach "View As Athlete / Runner" dropdown bar across Schedule, Paces, Progress, Meets/Races, and Log views so coaches can inspect any athlete’s personalized paces, workouts, and logs on demand.',
      'Replaces the silent alphabetical fallback that defaulted coaches to the first athlete on the roster.',
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-07',
    title: 'Pinned Team Announcements & Alert Notifications',
    highlights: [
      'Added a dedicated Announcements studio in Coach Command where coaches can compose standard or urgent notices, target specific training groups, set optional expiry dates, and track opened/cleared counts.',
      'Pinned announcements appear prominently at the top of athlete views; athletes open the notice to read full details and can clear it afterward.',
      'Added real-time cloud delivery and opt-in device notifications when new coach announcements are posted.',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-07',
    title: 'Admin Tenant Monitor Mode & Account Moderation',
    highlights: [
      'Upgraded Platform Programs Overview in Settings with an interactive Tenant Monitor mode for super-admins.',
      'Inspect any tenant workspace’s active accounts, last sign-in times, coaches, invite codes, recent workouts, and recent logs from one view.',
      'Added database-enforced Suspend / Reactivate and Delete controls for external workspaces and individual non-admin user accounts.',
    ],
  },
  {
    version: '1.8.4',
    date: '2026-12-07',
    title: 'Invite via Email & Pre-Built Join Links',
    highlights: [
      'Added an Invite via Email workflow on Roster & Invites (both team-wide and per-runner 1-to-1 buttons) that generates a pre-built ?invite=CODE link and opens a ready-to-send email draft or Gmail compose window.',
      'Pre-populated saved athlete email addresses automatically for coaches and persisted URL invite codes cleanly through Google or email sign-in.',
      'Auto-verified invite codes on account setup so invited athletes and runners can join with one tap without re-typing a code.',
    ],
  },
  {
    version: '1.8.3',
    date: '2026-12-07',
    title: 'Reliable Roster Sync & Queue Protection',
    highlights: [
      'Fixed a race condition where newly added athletes/runners could disappear from the roster when tab-refocus cloud refreshes ran or earlier sync operations were still in flight.',
      'Prevented failing head-of-line sync operations from blocking subsequent athlete additions, and added local queue merge protection so unsynced edits survive cloud refreshes.',
      'Surfaced actionable Cloud Sync Error banners with Retry/Discard controls and validated inline Manual VDOT edits on commit (30–85) instead of every keystroke.',
    ],
  },
  {
    version: '1.8.2',
    date: '2026-12-06',
    title: 'External Coach & Athlete Onboarding Fix',
    highlights: [
      'Fixed database profile guard trigger & overload ambiguity so new external coaches and athletes can claim setup/invite codes cleanly.',
      'Improved Supabase RPC error reporting on the setup screen so exact error details appear instead of generic fallback text.',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-06',
    title: 'Athlete Weather Override & General Location Fallback',
    highlights: [
      'Added a My Weather Location control in Settings so athletes and remote runners can enter their own ZIP code or city to override the coach default forecast.',
      'Added 1-tap General Location detection (using coarse browser or IP city-level location with automatic fallback when a coach has not configured a city).',
      'Made SQL policy migrations fully idempotent so database updates can be safely re-run in any order.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-06',
    title: 'Multi-Coach Self-Service, Privacy Guards & Road Race VDOT',
    highlights: [
      'Added Quick Single Race Result entry + 10K, Half Marathon, Marathon, and 10 Mile VDOT estimation and CSV import.',
      'Added Local Weather Location lookup, customizable Practice Location & Time presets, and a Season / Training Block Manager inside Settings.',
      'Added two-way Coach Notes on runner workout logs, private single-runner Invite Codes + email auto-linking, Super-Admin Programs Overview, clean sign-out cache wiping, and lazy-loaded Coach/Settings views.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-06',
    title: 'Team Branding, Coaching Mode & Multi-Coach Workspaces',
    highlights: [
      'Added a dedicated Settings page (gear icon) to customize team/company name, brand colors, emblem or uploaded logo, light/dark theme, and custom Training Color Bands / Cohorts.',
      'Added High School Team vs. Adult / Private 1-on-1 Coaching Mode: Adult mode enables individualized runner weekly plans, an All-Runners Overview matrix, Miles/Minutes Easy & Long toggles, Half/Marathon pace zones & road equivalencies, and personal Goal Races.',
      'Added Coach-Fenced Multi-Tenant Workspaces (program_id) so outside High School and private coaches operate in isolated workspaces onboarded via coach setup codes or direct athlete adds.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-06',
    title: 'Sortable & Sliceable Roster Manager',
    highlights: [
      'Added click-to-sort column headers across Athlete, Group (Blue → Orange hierarchy), Postseason, Manual VDOT, Active VDOT, and Status.',
      'Added color-coded Training Group filter pills with live athlete counts plus Gender and Postseason tier slicers.',
      'Added a Split by Group toggle to view the roster sectioned into Blue, Red, Gold, Green, and Orange bands with per-group average VDOT.',
    ],
  },
  {
    version: '1.5.2',
    date: '2026-12-05',
    title: '12-Week Consistency Chart Layout Alignment',
    highlights: [
      'Flipped the 12-Week Running Consistency calendar so Monday–Sunday run across the top X-axis and weeks stack vertically on the Y-axis with the current week at the top labeled by Monday dates.',
    ],
  },
  {
    version: '1.5.1',
    date: '2026-12-04',
    title: 'Color-Coded Training Group Pills',
    highlights: [
      'Shaded every training group pill, selector tab, and roster/watchlist badge (Blue, Red, Gold, Green, Orange, Varsity, JV) in its matching group color across Schedule, Watchlist, Accountability Matrix, Split Sheet, Roster, and Workout Builders.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-04',
    title: 'Number-First Workout Cells & Preset Day Controls',
    highlights: [
      'Converted Tempo, Progression, PPM, Fartlek, Intervals, Premeet, Recovery/XT, and Race/Meet planner cells to pure numeric inputs + unit toggles and preset dropdowns — zero unnecessary free-text typing.',
      'Auto-syncs Tempo pace zones (25m / 30m / 45m) and Intervals repDistanceM from Blue prescriptions cleanly.',
      'Upgraded Day Settings Drawer with Practice Time & Location presets, conditional Rep Distance, numeric Strides overrides, and Minutes/Seconds duration controls on Watch Step Blocks.',
      'Updated Garmin .FIT & Intervals.icu watch exports to read numeric WU / Main Set / Fartlek / Cooldown fields directly.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-04',
    title: 'Week Builder Postseason Toggle Default Fix',
    highlights: [
      'Stopped the Weekly Workout Planner from automatically turning on the Postseason (Varsity / JV) rows — it now defaults to OFF unless toggled manually.',
      'Scoped season phase detection to each season end date so dates after an archived season finish do not stay stuck in Postseason.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-04',
    title: 'Category-Aware Workout Cells & Locked Easy/Long Inputs',
    highlights: [
      'Easy Run and Long Run planner cells now use a clean minutes box with hardcoded "min Easy Run" / "min Long Run" suffixes that cascade automatically from Blue downward (-3m / -5m).',
      'Added dedicated Warmup (WU) and Cooldown (CD) boxes plus category-specific main fields: workout text for Tempo/PPM/Progression, Reps × On Time / Rec Time for Fartlek, and Reps × Distance / Rec for Intervals.',
      'Weekly mileage totals now sum Warmup + Main Set + Cooldown automatically across Tempo, Fartlek, and Interval sessions.',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-04',
    title: 'Weekly Workout Planner Studio (5-Group × 7-Day Grid)',
    highlights: [
      'New horizontal Mon–Sun × Blue–Orange spreadsheet workspace in Coach Command ("Week Planner") and accessible directly from Schedule via "Plan Week".',
      'Live auto-leveling from Blue downward: Easy runs default to -3 min per tier (15 min floor) and Long Runs default to -5 min per tier (25 min floor), with per-cell manual overrides and 1-click Re-sync / Copy Blue ↓ actions.',
      '1-click "Copy from Week X" across the current season, past seasons, and saved templates into an editable draft before saving.',
      'Added Day Settings drawer (practice time, location, OYO, routines, strides, watch step-blocks) plus live per-group Weekly Volume Totals with >20% mileage jump alerts.',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-04',
    title: 'PWA Auto-Update & Update Now Fix',
    highlights: [
      'Enabled Workbox skipWaiting + clientsClaim auto-updates so new releases activate automatically instead of staying stuck on an older cached Service Worker.',
      'Wired the "Update Now" button to send SKIP_WAITING and await controllerchange before reloading.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-04',
    title: 'Phase 3 — Coach Command Center, Workout Builder, Plan Templates & Meets/Relays',
    highlights: [
      'Added 5-tab Coach Command Center: Weekly Team Digest copy, 7-Day Accountability Matrix with >20% mileage jump alerts, collapsible printable Trackside Split Sheet, Save/Apply Weekly Plan Templates, Batch Meet CSV Importer, and Roster & Invite Code Manager.',
      'Launched Canonical Step-Block Workout Builder & Editor directly from both Schedule cards and Coach Command.',
      'Added the Meets tab with 1-tap .ics calendar export, Athlete Meet RSVP & Banquet guest count, 4x800m/DMR Relay Builder, Coach Registration Grid, and CSV export.',
    ],
  },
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
