import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  FileSpreadsheet,
  GitMerge,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  DisciplineId,
  TrainingBand,
} from '../../types/domain';
import { ALL_DISCIPLINES, getBandDiscipline } from '../../lib/disciplines';
import {
  analyzeRosterImport,
  applyMergeToExistingAthlete,
  autoDetectColumns,
  buildAthleteFromImportRow,
  parsePastedRoster,
  parseRosterFile,
  ROSTER_TEMPLATE_CSV,
  ROSTER_TEMPLATE_TSV,
  type ColumnMapping,
  type ParsedRosterTable,
} from '../../engine/rosterImport';

type CloseMatchAction = 'merge' | 'new' | 'skip';

interface RosterImportModalProps {
  open: boolean;
  existingAthletes: Athlete[];
  trainingBands: TrainingBand[];
  enabledDisciplines: DisciplineId[];
  coachingMode: CoachingMode;
  athleteLimit?: number | null;
  onImport: (payload: { created: Athlete[]; updated: Athlete[] }) => void;
  onClose: () => void;
}

export function RosterImportModal({
  open,
  existingAthletes,
  trainingBands,
  enabledDisciplines,
  coachingMode,
  athleteLimit = null,
  onImport,
  onClose,
}: RosterImportModalProps) {
  const isAdult = coachingMode === 'adult';
  const showDisciplineSelect = !isAdult && enabledDisciplines.length > 1;
  const bandIds = useMemo(() => trainingBands.map((b) => b.id), [trainingBands]);
  const fallbackGroup = bandIds[bandIds.length - 1] ?? bandIds[0] ?? 'Blue';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<'source' | 'map' | 'review'>('source');
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [copiedTemplate, setCopiedTemplate] = useState(false);

  const [table, setTable] = useState<ParsedRosterTable | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [defaultGroup, setDefaultGroup] = useState<string>(fallbackGroup);
  const [defaultDisciplines, setDefaultDisciplines] = useState<DisciplineId[]>(() =>
    enabledDisciplines.length > 0 ? [enabledDisciplines[0]] : ['distance']
  );
  const [skipInactive, setSkipInactive] = useState(true);
  const [backfillDuplicates, setBackfillDuplicates] = useState(false);

  const [closeActions, setCloseActions] = useState<Record<number, CloseMatchAction>>({});
  const [excludedNewRows, setExcludedNewRows] = useState<Set<number>>(new Set());
  const [groupOverrides, setGroupOverrides] = useState<Record<number, string>>({});
  const [showExactDups, setShowExactDups] = useState(false);

  const activeCount = useMemo(
    () => existingAthletes.filter((a) => a.isActive).length,
    [existingAthletes]
  );

  const analysis = useMemo(() => {
    if (!table || !mapping) return null;
    return analyzeRosterImport({
      table,
      mapping,
      existingAthletes,
      trainingBands,
      defaultTrainingGroup: defaultGroup,
      defaultDisciplines,
      skipInactive,
    });
  }, [table, mapping, existingAthletes, trainingBands, defaultGroup, defaultDisciplines, skipInactive]);

  if (!open) return null;

  const initFromParsed = (parsed: ParsedRosterTable) => {
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setParseError('No header row and athlete rows were detected.');
      return;
    }
    const detected = autoDetectColumns(parsed.headers);
    setTable(parsed);
    setMapping(detected);
    setCloseActions({});
    setExcludedNewRows(new Set());
    setGroupOverrides({});
    setParseError(null);
    setStep('map');
  };

  const handleFilePicked = async (file: File) => {
    setParseError(null);
    try {
      const parsed = await parseRosterFile(file);
      initFromParsed(parsed);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to parse that file.'
      );
    }
  };

  const handleParsePaste = () => {
    setParseError(null);
    const parsed = parsePastedRoster(pasteText);
    initFromParsed(parsed);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([ROSTER_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tempohq-roster-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(ROSTER_TEMPLATE_TSV);
      setCopiedTemplate(true);
      setTimeout(() => setCopiedTemplate(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const getCloseAction = (rowIndex: number, confidence: 'high' | 'medium'): CloseMatchAction =>
    closeActions[rowIndex] ?? (confidence === 'high' ? 'merge' : 'skip');

  const selectedNewCount = analysis
    ? analysis.newRows.filter((r) => !excludedNewRows.has(r.rowIndex)).length +
      analysis.closeMatches.filter(
        (m) => getCloseAction(m.row.rowIndex, m.confidence) === 'new'
      ).length
    : 0;

  const mergeCount = analysis
    ? analysis.closeMatches.filter(
        (m) => getCloseAction(m.row.rowIndex, m.confidence) === 'merge'
      ).length
    : 0;

  const backfillCount =
    analysis && backfillDuplicates
      ? analysis.exactDuplicates.filter((d) => Object.keys(d.backfill).length > 0).length
      : 0;

  const overRosterCap =
    athleteLimit != null && activeCount + selectedNewCount > athleteLimit;

  const handleCommit = () => {
    if (!analysis || overRosterCap) return;
    const created: Athlete[] = [];
    const updatedById = new Map<string, Athlete>();

    for (const row of analysis.newRows) {
      if (excludedNewRows.has(row.rowIndex)) continue;
      const ovGroup = groupOverrides[row.rowIndex];
      const resolvedDiscs =
        showDisciplineSelect && !row.disciplines?.length
          ? [getBandDiscipline(trainingBands.find((b) => b.id === (ovGroup || row.trainingGroup)))]
          : row.disciplines;
      created.push(buildAthleteFromImportRow(row, ovGroup, resolvedDiscs));
    }

    for (const match of analysis.closeMatches) {
      const action = getCloseAction(match.row.rowIndex, match.confidence);
      if (action === 'skip') continue;
      if (action === 'new') {
        created.push(buildAthleteFromImportRow(match.row, groupOverrides[match.row.rowIndex]));
        continue;
      }
      const base = updatedById.get(match.existingAthlete.id) ?? match.existingAthlete;
      updatedById.set(base.id, applyMergeToExistingAthlete(base, match.row, true));
    }

    if (backfillDuplicates) {
      for (const dup of analysis.exactDuplicates) {
        if (Object.keys(dup.backfill).length === 0) continue;
        const base = updatedById.get(dup.existingAthlete.id) ?? dup.existingAthlete;
        updatedById.set(base.id, applyMergeToExistingAthlete(base, dup.row, true));
      }
    }

    onImport({
      created,
      updated: Array.from(updatedById.values()),
    });
    onClose();
  };

  const mappingFields: Array<{
    key: Exclude<keyof ColumnMapping, 'genderFallbacks'>;
    label: string;
  }> = [
    { key: 'firstName', label: 'First Name' },
    { key: 'lastName', label: 'Last Name' },
    { key: 'fullName', label: 'Full Name (or "Last, First")' },
    { key: 'gender', label: 'Gender' },
    { key: 'gradYear', label: 'Grad Year' },
    { key: 'grade', label: 'Grade (9–12 / Fr–Sr)' },
    { key: 'email', label: 'Email' },
    { key: 'trainingGroup', label: 'Training Group' },
    { key: 'disciplines', label: 'Discipline' },
    { key: 'manualVdot', label: 'VDOT' },
    { key: 'enrollmentStatus', label: 'Enrollment / Active Status' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import Roster"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
                Bulk {isAdult ? 'Client' : 'Roster'} Import &amp; Deduplication
              </span>
              <h3 className="text-base font-bold">
                {step === 'source'
                  ? '1. Upload File or Paste Roster'
                  : step === 'map'
                    ? '2. Column Mapping & Defaults'
                    : '3. Review Duplicates & Import'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close roster import modal"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {step === 'source' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--emerald)]/30 bg-[var(--emerald-soft)]/55 px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--emerald)] shrink-0" />
                  Final Forms ready: extra PII columns (phone, address, DOB, physicals) are automatically stripped and never uploaded.
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setInputMode('file')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                      inputMode === 'file'
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('paste')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                      inputMode === 'paste'
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste Rows
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Download CSV Template
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyTemplate()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                  >
                    {copiedTemplate ? (
                      <Check className="w-3.5 h-3.5 text-[var(--emerald)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    )}
                    {copiedTemplate ? 'Copied for Sheets/Excel!' : 'Copy Template'}
                  </button>
                </div>
              </div>

              {inputMode === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleFilePicked(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition space-y-2 ${
                    dragOver
                      ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.txt,.tsv,.xlsx,.xls,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFilePicked(f);
                      e.target.value = '';
                    }}
                  />
                  <Upload className="w-8 h-8 mx-auto text-[var(--brand-accent)]" />
                  <p className="text-sm font-bold">
                    Drop a Final Forms or roster file here, or click to browse
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Supports <strong>.csv</strong>, <strong>.txt / .tsv</strong>, <strong>.xlsx</strong>, and Excel-compatible <strong>.xls</strong> exports. Automatically normalizes Male/Female/Boys/Girls and Grade → Grad Year.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <textarea
                    rows={8}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`Paste rows directly from Excel, Google Sheets, or Final Forms (include header row):\nFirst Name\tLast Name\tGender\tGrad Year\tEmail\nJordan\tRunner\tFemale\t2029\tjrunner29@example.com`}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs font-mono"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!pasteText.trim()}
                      onClick={handleParsePaste}
                      className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-45"
                    >
                      Continue to Mapping →
                    </button>
                  </div>
                </div>
              )}

              {parseError && (
                <div className="rounded-xl border border-[var(--rose)]/40 bg-[var(--rose-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--rose)]">
                  {parseError}
                </div>
              )}
            </>
          )}

          {step === 'map' && table && mapping && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Default {isAdult ? 'Cohort' : 'Training Group'}
                  </label>
                  <select
                    value={defaultGroup}
                    onChange={(e) => setDefaultGroup(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                  >
                    {trainingBands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Used when the file doesn&apos;t specify a Training Group.
                  </p>
                </div>

                {showDisciplineSelect && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                      Default Event Group / Discipline
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_DISCIPLINES.filter((d) => enabledDisciplines.includes(d.id)).map((d) => {
                        const active = defaultDisciplines.includes(d.id);
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() =>
                              setDefaultDisciplines((prev) =>
                                active
                                  ? prev.length > 1
                                    ? prev.filter((x) => x !== d.id)
                                    : prev
                                  : [...prev, d.id]
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                              active
                                ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)] text-[var(--text-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  Detected Columns ({table.rows.length} rows found)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {mappingFields.map(({ key, label }) => (
                    <div key={key} className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                        {label}
                      </label>
                      <select
                        value={mapping[key] ?? ''}
                        onChange={(e) =>
                          setMapping((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  [key]: e.target.value === '' ? null : Number(e.target.value),
                                }
                              : prev
                          )
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      >
                        <option value="">— Not mapped —</option>
                        {table.headers.map((h, idx) => (
                          <option key={`${h}-${idx}`} value={idx}>
                            {h || `Column ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipInactive}
                    onChange={(e) => setSkipInactive(e.target.checked)}
                    className="rounded"
                  />
                  <span>
                    Skip rows marked <strong>Inactive / Withdrawn</strong> in Final Forms
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={backfillDuplicates}
                    onChange={(e) => setBackfillDuplicates(e.target.checked)}
                    className="rounded"
                  />
                  <span>
                    Backfill blank fields (missing email, grad year, gender, or VDOT) on exact duplicates
                  </span>
                </label>
              </div>
            </div>
          )}

          {step === 'review' && analysis && (
            <div className="space-y-4">
              {/* Summary Bar */}
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <span className="px-2.5 py-1 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                  {selectedNewCount} New {isAdult ? 'Runners' : 'Athletes'}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[var(--gold-soft)] text-[var(--text-primary)] border border-[var(--brand-accent)]/40">
                  {analysis.closeMatches.length} Close Matches to Review
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[var(--bg-input)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                  {analysis.exactDuplicates.length} Exact Duplicates (auto-skipped)
                </span>
                {analysis.filteredInactiveRows.length > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                    {analysis.filteredInactiveRows.length} Inactive Filtered
                  </span>
                )}
              </div>

              {overRosterCap && (
                <div className="rounded-xl border border-[var(--rose)]/45 bg-[var(--rose-soft)] p-3 text-xs font-semibold text-[var(--rose)] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Importing {selectedNewCount} new athletes would put your active roster at{' '}
                    {activeCount + selectedNewCount}/{athleteLimit}. Uncheck some rows or upgrade
                    your plan in Settings → Billing &amp; Plan.
                  </span>
                </div>
              )}

              {/* Close Matches Review Queue */}
              {analysis.closeMatches.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Close Matches — Review ({analysis.closeMatches.length})
                  </h4>
                  <div className="space-y-2">
                    {analysis.closeMatches.map((m) => {
                      const action = getCloseAction(m.row.rowIndex, m.confidence);
                      return (
                        <div
                          key={m.row.rowIndex}
                          className="rounded-xl border border-[var(--brand-accent)]/45 bg-[var(--gold-soft)]/45 p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[var(--text-primary)]">
                              {m.matchReason}
                            </span>
                            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5 text-[11px] font-semibold">
                              <button
                                type="button"
                                onClick={() =>
                                  setCloseActions((prev) => ({
                                    ...prev,
                                    [m.row.rowIndex]: 'merge',
                                  }))
                                }
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md ${
                                  action === 'merge'
                                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                                    : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                <GitMerge className="w-3 h-3" />
                                Merge
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCloseActions((prev) => ({
                                    ...prev,
                                    [m.row.rowIndex]: 'new',
                                  }))
                                }
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md ${
                                  action === 'new'
                                    ? 'bg-[var(--emerald)] text-white'
                                    : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                <UserPlus className="w-3 h-3" />
                                Import New
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCloseActions((prev) => ({
                                    ...prev,
                                    [m.row.rowIndex]: 'skip',
                                  }))
                                }
                                className={`px-2 py-1 rounded-md ${
                                  action === 'skip'
                                    ? 'bg-[var(--text-muted)] text-white'
                                    : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                Skip
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] p-2">
                              <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Uploaded Row #{m.row.rowIndex}
                              </p>
                              <p className="font-bold">{m.row.displayName}</p>
                              <p className="text-[11px] text-[var(--text-secondary)]">
                                {m.row.gender}
                                {m.row.gradYear ? ` • '${String(m.row.gradYear).slice(-2)}` : ''}
                                {m.row.email ? ` • ${m.row.email}` : ''}
                              </p>
                            </div>
                            <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] p-2">
                              <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Existing on Roster
                              </p>
                              <p className="font-bold">{m.existingAthlete.displayName}</p>
                              <p className="text-[11px] text-[var(--text-secondary)]">
                                {m.existingAthlete.gender}
                                {m.existingAthlete.gradYear
                                  ? ` • '${String(m.existingAthlete.gradYear).slice(-2)}`
                                  : ''}
                                {' • '}
                                {m.existingAthlete.trainingGroup}
                                {m.existingAthlete.email ? ` • ${m.existingAthlete.email}` : ''}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* New Athletes Table */}
              {analysis.newRows.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    New {isAdult ? 'Runners' : 'Athletes'} ({analysis.newRows.length})
                  </h4>
                  <div className="max-h-60 overflow-y-auto rounded-xl border border-[var(--border-subtle)]">
                    <table className="w-full text-xs">
                      <thead className="bg-[var(--bg-input)] text-[11px] text-[var(--text-muted)] sticky top-0">
                        <tr>
                          <th className="p-2 text-left w-8">Add</th>
                          <th className="p-2 text-left">Name</th>
                          <th className="p-2 text-left">Gender / Class</th>
                          <th className="p-2 text-left">Group</th>
                          <th className="p-2 text-left">Email</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {analysis.newRows.map((r) => {
                          const included = !excludedNewRows.has(r.rowIndex);
                          return (
                            <tr key={r.rowIndex} className={included ? '' : 'opacity-45'}>
                              <td className="p-2">
                                <input
                                  type="checkbox"
                                  checked={included}
                                  onChange={(e) => {
                                    setExcludedNewRows((prev) => {
                                      const next = new Set(prev);
                                      if (e.target.checked) next.delete(r.rowIndex);
                                      else next.add(r.rowIndex);
                                      return next;
                                    });
                                  }}
                                />
                              </td>
                              <td className="p-2 font-semibold">{r.displayName}</td>
                              <td className="p-2 text-[var(--text-secondary)]">
                                {r.gender}
                                {r.gradYear ? ` • '${String(r.gradYear).slice(-2)}` : ''}
                              </td>
                              <td className="p-2">
                                <select
                                  value={groupOverrides[r.rowIndex] ?? r.trainingGroup}
                                  onChange={(e) =>
                                    setGroupOverrides((prev) => ({
                                      ...prev,
                                      [r.rowIndex]: e.target.value,
                                    }))
                                  }
                                  className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px]"
                                >
                                  {trainingBands.map((b) => (
                                    <option key={b.id} value={b.id}>
                                      {b.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2 text-[var(--text-muted)] truncate max-w-[160px]">
                                {r.email || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Exact Duplicates Accordion */}
              {analysis.exactDuplicates.length > 0 && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]">
                  <button
                    type="button"
                    onClick={() => setShowExactDups((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {showExactDups ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                      Exact Duplicates Auto-Skipped ({analysis.exactDuplicates.length})
                      {backfillDuplicates && backfillCount > 0
                        ? ` · ${backfillCount} will backfill blank fields`
                        : ''}
                    </span>
                  </button>
                  {showExactDups && (
                    <div className="px-3.5 pb-3 space-y-1 text-[11px] text-[var(--text-muted)] max-h-40 overflow-y-auto">
                      {analysis.exactDuplicates.map((d) => (
                        <div key={d.row.rowIndex} className="flex items-center justify-between gap-2">
                          <span>
                            <strong>{d.row.displayName}</strong> — {d.matchReason}
                          </span>
                          {backfillDuplicates && Object.keys(d.backfill).length > 0 && (
                            <span className="text-[var(--emerald)] font-semibold">
                              Backfills {Object.keys(d.backfill).join(', ')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] flex items-center justify-between gap-2">
          {step === 'source' ? (
            <>
              <span className="text-[11px] text-[var(--text-muted)]">
                Import is additive — existing athletes missing from the file remain untouched.
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                Cancel
              </button>
            </>
          ) : step === 'map' ? (
            <>
              <button
                type="button"
                onClick={() => setStep('source')}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                ← Back
              </button>
              <button
                type="button"
                onClick={() => setStep('review')}
                className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
              >
                Review Matches →
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('map')}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={
                  overRosterCap ||
                  (selectedNewCount === 0 && mergeCount === 0 && backfillCount === 0)
                }
                onClick={handleCommit}
                className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-45"
              >
                Import {selectedNewCount} New
                {mergeCount > 0 ? ` • Merge ${mergeCount}` : ''}
                {backfillCount > 0 ? ` • Backfill ${backfillCount}` : ''}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
