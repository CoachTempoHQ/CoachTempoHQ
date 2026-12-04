#!/usr/bin/env node
/**
 * Read-only exporter & normalizer for Cathedral Google Sheets -> Supabase Postgres.
 *
 * Usage:
 *   node scripts/migrate-from-sheets.mjs --fetch   # exports DB_* tabs via gsheets (read-only) & builds SQL
 *   node scripts/migrate-from-sheets.mjs           # converts existing .local-migration/sheets/*.tsv -> SQL
 *   node scripts/migrate-from-sheets.mjs --push    # pushes normalized rows via SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.migration
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateSupabaseImportSql,
  parseTabText,
  transformSheetsToNormalized,
} from './sheetParsers.mjs';

const SPREADSHEET_ID = '1qeoyAoXbTlERPOxIX7cqYrU79UdNIy4T4jlz38yQAZQ';
const TABS = [
  'DB_Seasons',
  'DB_Coaches',
  'DB_Athletes',
  'DB_Workouts',
  'DB_Results',
  'DB_WorkoutLogs',
  'DB_Events',
  'DB_EventRSVPs',
];

const rootDir = path.resolve(import.meta.dirname, '..');
const migrationDir = path.join(rootDir, '.local-migration');
const sheetsDir = path.join(migrationDir, 'sheets');

const args = new Set(process.argv.slice(2));
const shouldFetch = args.has('--fetch');
const shouldPush = args.has('--push');

fs.mkdirSync(sheetsDir, { recursive: true });

if (shouldFetch) {
  console.log('Fetching DB_* tabs read-only via gsheets CLI (AGY_ACCOUNT=bgross@gocathedral.com)...');
  for (const tab of TABS) {
    const out = execFileSync(
      'gsheets',
      ['readonly', 'read', SPREADSHEET_ID, `${tab}!A1:Z5000`],
      {
        env: { ...process.env, AGY_ACCOUNT: 'bgross@gocathedral.com' },
        encoding: 'utf8',
      }
    );
    fs.writeFileSync(path.join(sheetsDir, `${tab}.tsv`), out, 'utf8');
    console.log(`  Saved ${tab}.tsv`);
  }
}

const sheetsMap = {};
for (const tab of TABS) {
  const tsvPath = path.join(sheetsDir, `${tab}.tsv`);
  const jsonPath = path.join(sheetsDir, `${tab}.json`);
  if (fs.existsSync(jsonPath)) {
    sheetsMap[tab] = parseTabText(fs.readFileSync(jsonPath, 'utf8'));
  } else if (fs.existsSync(tsvPath)) {
    sheetsMap[tab] = parseTabText(fs.readFileSync(tsvPath, 'utf8'));
  } else {
    sheetsMap[tab] = [];
  }
}

const normalized = transformSheetsToNormalized(sheetsMap);
const sql = generateSupabaseImportSql(normalized);
const sqlOutPath = path.join(migrationDir, 'import_cathedral_data.sql');
fs.writeFileSync(sqlOutPath, sql, 'utf8');

console.log(`Generated ${sqlOutPath}:`);
console.log(
  `  seasons=${normalized.seasons.length}, coaches=${normalized.coaches.length}, athletes=${normalized.athletes.length}, workouts=${normalized.workouts.length}, results=${normalized.results.length}, logs=${normalized.workoutLogs.length}, events=${normalized.events.length}, rsvps=${normalized.eventRsvps.length}`
);

if (shouldPush) {
  const envFile = path.join(rootDir, '.env.migration');
  if (!fs.existsSync(envFile)) {
    console.error('Missing .env.migration (expected SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).');
    process.exit(1);
  }
  const envVars = {};
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/);
    if (m) envVars[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  if (!envVars.SUPABASE_URL || !envVars.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in .env.migration.');
    process.exit(1);
  }

  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(envVars.SUPABASE_URL, envVars.SUPABASE_SERVICE_ROLE_KEY);

  const pushTable = async (table, rows) => {
    if (!rows.length) return;
    const { error } = await sb.from(table).upsert(rows);
    if (error) throw new Error(`${table}: ${error.message}`);
    console.log(`  Pushed ${rows.length} rows -> ${table}`);
  };

  await pushTable('seasons', normalized.seasons);
  await pushTable('coaches', normalized.coaches);
  await pushTable('athletes', normalized.athletes);
  await pushTable('athlete_contacts', normalized.athleteContacts);
  await pushTable('workouts', normalized.workouts);
  await pushTable('results', normalized.results);
  await pushTable('workout_logs', normalized.workoutLogs);
  console.log('Migration push complete.');
}
