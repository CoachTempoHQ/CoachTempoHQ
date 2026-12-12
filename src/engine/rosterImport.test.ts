import { describe, expect, it } from 'vitest';
import type { Athlete, TrainingBand } from '../types/domain';
import {
  analyzeRosterImport,
  applyMergeToExistingAthlete,
  autoDetectColumns,
  normalizeGender,
  normalizeGradYear,
  parseDelimitedText,
  parseHtmlTableToRows,
  ROSTER_TEMPLATE_CSV,
  ROSTER_TEMPLATE_TSV,
} from './rosterImport';

const BANDS: TrainingBand[] = [
  { id: 'Blue', name: 'Blue', color: '#2563EB' },
  { id: 'Red', name: 'Red', color: '#DC2626' },
  { id: 'Gold', name: 'Gold', color: '#C8A951' },
];

const EXISTING_ATHLETES: Athlete[] = [
  {
    id: 'ATH-1',
    firstName: 'Lillian',
    lastName: 'Runner',
    displayName: 'Lillian Runner',
    aliases: [],
    gradYear: 2029,
    gender: 'F',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
    email: '',
    disciplines: ['distance'],
  },
  {
    id: 'ATH-2',
    firstName: 'William',
    lastName: 'Strider',
    displayName: 'William Strider',
    aliases: [],
    gradYear: 2028,
    gender: 'M',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: 54,
    isActive: true,
    email: 'wstrider28@example.com',
    disciplines: ['distance'],
  },
  {
    id: 'ATH-3',
    firstName: 'Maya',
    lastName: 'Strider',
    displayName: 'Maya Strider',
    aliases: [],
    gradYear: 2030,
    gender: 'F',
    trainingGroup: 'Gold',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
  },
  {
    id: 'ATH-4',
    firstName: 'Jordan',
    lastName: 'De Los Santos',
    displayName: 'Jordan De Los Santos',
    aliases: [],
    gradYear: 2029,
    gender: 'M',
    trainingGroup: 'Red',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
  },
];

describe('rosterImport engine', () => {
  it('normalizes gender variants without kicking back Male/Female/Boys/Girls/NB', () => {
    expect(normalizeGender('Male')).toBe('M');
    expect(normalizeGender('boys')).toBe('M');
    expect(normalizeGender('m')).toBe('M');
    expect(normalizeGender('Female')).toBe('F');
    expect(normalizeGender('Girls')).toBe('F');
    expect(normalizeGender('F')).toBe('F');
    expect(normalizeGender('Non-Binary')).toBe('X');
    expect(normalizeGender('NB')).toBe('X');
    expect(normalizeGender('')).toBeNull();
  });

  it('converts Grade levels and 2-digit/4-digit grad years cleanly', () => {
    const fall2026 = new Date('2026-12-11T12:00:00Z');
    expect(normalizeGradYear('', '9', fall2026)).toBe(2030);
    expect(normalizeGradYear('', '10th', fall2026)).toBe(2029);
    expect(normalizeGradYear('', 'Junior', fall2026)).toBe(2028);
    expect(normalizeGradYear('', 'Sr', fall2026)).toBe(2027);
    expect(normalizeGradYear("'29", '', fall2026)).toBe(2029);
    expect(normalizeGradYear('Class of 2028', '', fall2026)).toBe(2028);

    const spring2027 = new Date('2027-04-15T12:00:00Z');
    expect(normalizeGradYear('', '12', spring2027)).toBe(2027);
  });

  it('parses CSV, TSV/paste, HTML-table .xls, and strips Final Forms PII columns', () => {
    const finalFormsTsv = [
      'First Name\tLast Name\tGrade\tGender\tEmail\tHome Phone\tStreet Address\tEnrollment Status\tGender\tGraduation Year\tDate of Birth\tPhysical Clearance',
      'Lillian\tRunner\t10\tF\tlrunner29@example.com\t317-555-0101\t123 Oak St\tActive\tFemale\t2029\t01/04/11\tCleared',
      'Will\tStrider\t11\tM\t\t317-555-0102\t456 Maple Ave\tActive\tMale\t2028\t05/12/10\tCleared',
      'Inactive\tPerson\t9\tM\tretired@example.com\t317-555-0199\t789 Pine\tWithdrawn\tMale\t2030\t09/01/11\tNone',
      'Alex\tPace\t9\t\talex.pace@example.com\t317-555-0144\t101 Elm\tActive\tMale\t2030\t08/22/11\tCleared',
    ].join('\n');

    const table = parseDelimitedText(finalFormsTsv, 'txt');
    expect(table.headers).toHaveLength(12);
    const mapping = autoDetectColumns(table.headers);
    expect(mapping.firstName).toBe(0);
    expect(mapping.lastName).toBe(1);
    expect(mapping.gender).toBe(3);
    expect(mapping.genderFallbacks).toEqual([8]);
    expect(mapping.gradYear).toBe(9);

    const analysis = analyzeRosterImport({
      table,
      mapping,
      existingAthletes: EXISTING_ATHLETES,
      trainingBands: BANDS,
      defaultTrainingGroup: 'Gold',
      defaultDisciplines: ['distance'],
      skipInactive: true,
      referenceDate: new Date('2026-12-11T12:00:00Z'),
    });

    // Lillian Runner is exact duplicate (with backfill email!)
    expect(analysis.exactDuplicates).toHaveLength(1);
    expect(analysis.exactDuplicates[0].existingAthlete.id).toBe('ATH-1');
    expect(analysis.exactDuplicates[0].backfill.email).toBe('lrunner29@example.com');

    // Will Strider <-> William Strider (same M, 2028) is close match
    expect(analysis.closeMatches).toHaveLength(1);
    expect(analysis.closeMatches[0].existingAthlete.id).toBe('ATH-2');
    expect(analysis.closeMatches[0].matchReason).toContain('nickname match');

    // Withdrawn row filtered out
    expect(analysis.filteredInactiveRows).toHaveLength(1);
    expect(analysis.filteredInactiveRows[0].displayName).toBe('Inactive Person');

    // Alex Pace used duplicate Gender fallback column ('Male' -> 'M') and is new
    expect(analysis.newRows).toHaveLength(1);
    expect(analysis.newRows[0].gender).toBe('M');
    expect(analysis.newRows[0].gradYear).toBe(2030);
    expect(analysis.newRows[0].trainingGroup).toBe('Gold');
  });

  it('detects swapped first/last names, typos, and avoids false positives on siblings with different gender/gradYear', () => {
    const csv = [
      'First Name,Last Name,Gender,Grad Year',
      'De Los Santos,Jordan,Male,2029',
      'Lilly,Runer,Female,2029',
      'Owen,Strider,Male,2030', // Same last name as Maya (F 2030) and William (M 2028), NOT a close match!
      'Owen,Strider,Male,2030', // Intra-file duplicate!
    ].join('\n');

    const table = parseDelimitedText(csv, 'csv');
    const mapping = autoDetectColumns(table.headers);
    const analysis = analyzeRosterImport({
      table,
      mapping,
      existingAthletes: EXISTING_ATHLETES,
      trainingBands: BANDS,
      defaultTrainingGroup: 'Blue',
      defaultDisciplines: ['distance'],
    });

    expect(analysis.closeMatches).toHaveLength(2);
    expect(analysis.closeMatches[0].existingAthlete.id).toBe('ATH-4');
    expect(analysis.closeMatches[0].matchReason).toContain('swapped first/last name');
    expect(analysis.closeMatches[1].existingAthlete.id).toBe('ATH-1');

    expect(analysis.newRows).toHaveLength(1);
    expect(analysis.newRows[0].displayName).toBe('Owen Strider');
    expect(analysis.exactDuplicates).toHaveLength(1); // intra-file dedup
  });

  it('parses "Last, First" full names and HTML table .xls exports, and merges aliases cleanly', () => {
    const htmlXls = `
      <table>
        <tr><th>Athlete Name</th><th>Gender</th><th>Grade</th><th>Group</th></tr>
        <tr><td>"Runner, Lily"</td><td>Girls</td><td>10th</td><td>Blue</td></tr>
        <tr><td>"Pace, Casey"</td><td>Boys</td><td>11th</td><td>Red</td></tr>
      </table>
    `;
    const table = parseHtmlTableToRows(htmlXls, 'xls');
    // Remove extra quotes if HTML has literal quotes in cell text
    const mapping = autoDetectColumns(table.headers);
    expect(mapping.fullName).toBe(0);

    const cleanCsv = [
      'Name,Gender,Grade,Group',
      '"Runner, Lily",Girls,10th,Blue',
      '"Pace, Casey",Boys,11th,Red',
    ].join('\n');
    const parsed = parseDelimitedText(cleanCsv, 'csv');
    const analysis = analyzeRosterImport({
      table: parsed,
      mapping: autoDetectColumns(parsed.headers),
      existingAthletes: EXISTING_ATHLETES,
      trainingBands: BANDS,
      defaultTrainingGroup: 'Blue',
      defaultDisciplines: ['distance'],
      referenceDate: new Date('2026-12-11T12:00:00Z'),
    });

    expect(analysis.closeMatches).toHaveLength(1);
    const merged = applyMergeToExistingAthlete(
      analysis.closeMatches[0].existingAthlete,
      analysis.closeMatches[0].row,
      true
    );
    expect(merged.aliases).toContain('Lily Runner');
    expect(analysis.newRows).toHaveLength(1);
    expect(analysis.newRows[0].firstName).toBe('Casey');
    expect(analysis.newRows[0].lastName).toBe('Pace');
  });

  it('provides valid CSV and TSV templates that round-trip cleanly', () => {
    const csvTable = parseDelimitedText(ROSTER_TEMPLATE_CSV, 'csv');
    const tsvTable = parseDelimitedText(ROSTER_TEMPLATE_TSV, 'tsv');
    expect(csvTable.headers).toHaveLength(8);
    expect(csvTable.rows).toHaveLength(2);
    expect(tsvTable.headers).toHaveLength(8);
    expect(tsvTable.rows).toHaveLength(2);
  });
});
