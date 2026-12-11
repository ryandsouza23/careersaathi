import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCheck, ClipboardPaste, FileSpreadsheet, Keyboard, Lock, LockOpen, RotateCcw, Send } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Progress } from '@/components/ui/misc';
import { ConfirmDialog, InlineError, Notice, SaveIndicator, useUnsavedWarning } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { ErrorState, LoadingBlock } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { SheetStatusBadge } from '@/components/admin/StatusBadges';
import { adminKeys, useSheet } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { isAdminRole } from '@/lib/permissions';
import { formatStudentId } from '@/utils/text';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { GradingScale, MarkCode, MarksSheet, MarksSheetDetail } from '@/types/admin';

type Row = { components: Record<string, string>; code: MarkCode | '' };
const CODES: MarkCode[] = ['AB', 'EX', 'ML'];
const AUTOSAVE_MS = 800;

function gradeFor(scale: GradingScale, pct: number) {
  return scale.bands.find((b) => pct >= b.min && pct <= b.max)?.grade ?? '—';
}

export default function MarksEntry() {
  const { sheetId = '' } = useParams();
  const q = useSheet(sheetId);
  if (q.isPending) return <Card><LoadingBlock rows={12} /></Card>;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  return <Grid key={sheetId} detail={q.data} />;
}

function Grid({ detail }: { detail: MarksSheetDetail }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const admin = isAdminRole(user?.role);
  const { exam, students, scale } = detail;
  const comps = exam.components;
  const [sheet, setSheet] = useState<MarksSheet>(detail.sheet);
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      detail.entries.map((e) => [
        e.studentId,
        { components: Object.fromEntries(comps.map((c) => [c.id, e.components[c.id] == null ? '' : String(e.components[c.id])])), code: e.code ?? '' },
      ]),
    ),
  );
  const [sources, setSources] = useState(() => Object.fromEntries(detail.entries.map((e) => [e.studentId, e.source])));
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<string | null>(null);
  // Snapshot of who was missing when the filter was turned on, so rows don't vanish while typing.
  const [onlyEmpty, setOnlyEmpty] = useState<Set<string> | null>(null);
  const [dialog, setDialog] = useState<'submit' | 'unlock' | 'return' | 'lock' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cells = useRef<Map<string, HTMLInputElement | HTMLSelectElement>>(new Map());

  const editable = sheet.status === 'locked' ? admin && !!lockReason : admin ? true : sheet.status === 'not_started' || sheet.status === 'in_progress';
  const subject = sheet.subjectName;

  // ---- validation (instant, per cell)
  const cellError = useCallback(
    (studentId: string, compId: string): string | null => {
      const r = rows[studentId];
      if (!r || r.code) return null;
      const v = r.components[compId]?.trim();
      if (!v) return null;
      const c = comps.find((x) => x.id === compId)!;
      if (!/^\d+(\.5)?$/.test(v)) return `"${v}" isn't a number. Use marks like 42, or AB / EX / ML.`;
      const n = Number(v);
      if (n > c.max) return t.marks.aboveMax(subject, c.label, n, c.max);
      return null;
    },
    [rows, comps, subject],
  );

  const rowState = useCallback(
    (studentId: string) => {
      const r = rows[studentId];
      const errors = comps.map((c) => cellError(studentId, c.id)).filter(Boolean) as string[];
      const filled = comps.every((c) => r?.components[c.id]?.trim());
      const done = !!r?.code || (filled && !errors.length);
      const total = r && !r.code && filled && !errors.length ? comps.reduce((a, c) => a + Number(r.components[c.id]), 0) : null;
      return { errors, done, total, grade: total == null ? null : gradeFor(scale, Math.round((total / exam.maxMarks) * 100)) };
    },
    [rows, comps, cellError, scale, exam.maxMarks],
  );

  const states = useMemo(() => Object.fromEntries(students.map((s) => [s.studentId, rowState(s.studentId)])), [students, rowState]);
  const entered = students.filter((s) => states[s.studentId].done).length;
  const allErrors = students.flatMap((s, i) => states[s.studentId].errors.map((e) => `Row ${i + 1} (${s.name}): ${e}`));
  const visible = onlyEmpty ? students.filter((s) => onlyEmpty.has(s.studentId)) : students;

  // ---- editing
  const setCell = (studentId: string, compId: string, value: string) => {
    const upper = value.trim().toUpperCase();
    setRows((cur) => {
      const r = cur[studentId];
      if (CODES.includes(upper as MarkCode)) return { ...cur, [studentId]: { components: Object.fromEntries(comps.map((c) => [c.id, ''])), code: upper as MarkCode } };
      return { ...cur, [studentId]: { ...r, components: { ...r.components, [compId]: value.replace(/[^\d.]/g, '') } } };
    });
    setDirty((d) => new Set(d).add(studentId));
  };
  const setCode = (studentId: string, code: MarkCode | '') => {
    setRows((cur) => ({ ...cur, [studentId]: { components: code ? Object.fromEntries(comps.map((c) => [c.id, ''])) : cur[studentId].components, code } }));
    setDirty((d) => new Set(d).add(studentId));
  };

  // ---- autosave: valid dirty rows go to the server 0.8s after typing stops
  const flush = useCallback(async () => {
    const ids = [...dirty].filter((id) => !states[id]?.errors.length);
    if (!ids.length) {
      if (dirty.size) setSave('error');
      return true;
    }
    setSave('saving');
    setSaveError(null);
    try {
      const r = await adminService.saveSheet(sheet.id, {
        reason: lockReason ?? undefined,
        entries: ids.map((id) => ({
          studentId: id,
          code: rows[id].code || null,
          components: Object.fromEntries(comps.map((c) => [c.id, rows[id].code || rows[id].components[c.id] === '' ? null : Number(rows[id].components[c.id])])),
        })),
      });
      setSheet(r.sheet);
      setSources((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, 'manual' as const])) }));
      setDirty((d) => {
        const n = new Set(d);
        ids.forEach((id) => n.delete(id));
        setSave(n.size ? 'error' : 'saved');
        return n;
      });
      qc.invalidateQueries({ queryKey: adminKeys.sheets(sheet.examId) });
      qc.invalidateQueries({ queryKey: adminKeys.dashboard });
      return true;
    } catch (e) {
      setSave('error');
      setSaveError(e instanceof ApiError ? e.message : t.errors.generic);
      return false;
    }
  }, [dirty, states, rows, comps, sheet.id, sheet.examId, lockReason, qc]);

  useEffect(() => {
    if (!dirty.size || !editable) return;
    const id = window.setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => window.clearTimeout(id);
  }, [dirty, rows, editable, flush]);
  useUnsavedWarning(dirty.size > 0);

  // ---- keyboard navigation (spreadsheet-like)
  const key = (r: number, c: number) => `${r}:${c}`;
  const focusCell = (r: number, c: number) => {
    const el = cells.current.get(key(r, c));
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>, r: number, c: number) => {
    const input = e.currentTarget instanceof HTMLInputElement ? e.currentTarget : null;
    const atStart = !input || (input.selectionStart === 0 && input.selectionEnd === 0) || input.selectionEnd === input.value.length && input.selectionStart === 0;
    const atEnd = !input || input.selectionEnd === input.value.length;
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && !(e.currentTarget instanceof HTMLSelectElement))) {
      e.preventDefault();
      focusCell(e.shiftKey ? r - 1 : r + 1, c);
    } else if (e.key === 'ArrowUp' && !(e.currentTarget instanceof HTMLSelectElement)) {
      e.preventDefault();
      focusCell(r - 1, c);
    } else if (e.key === 'ArrowLeft' && atStart) {
      e.preventDefault();
      focusCell(r, c - 1);
    } else if (e.key === 'ArrowRight' && atEnd) {
      e.preventDefault();
      focusCell(r, c + 1);
    }
  };

  // ---- paste a block straight from Excel / Google Sheets
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    let n = 0;
    lines.forEach((cellsInLine, i) => {
      const s = visible[r + i];
      if (!s) return;
      cellsInLine.forEach((v, j) => {
        const comp = comps[c + j];
        if (comp) {
          setCell(s.studentId, comp.id, v);
          n++;
        }
      });
    });
    toast(`Pasted ${n} cells`, { tone: 'info', body: 'Check any cells highlighted in red.' });
  };

  // ---- sheet actions
  const act = async (action: 'submit' | 'approve' | 'lock' | 'return', reason?: string) => {
    setActionError(null);
    setBusy(true);
    try {
      if (dirty.size) {
        const ok = await flush();
        if (!ok || allErrors.length) throw new ApiError('Fix the highlighted cells first. Marks with problems are not saved.', 400, 'INVALID');
      }
      const s = await adminService.sheetAction(sheet.id, action, reason);
      setSheet(s);
      setDialog(null);
      qc.invalidateQueries({ queryKey: adminKeys.all });
      toast(
        { submit: 'Sent for review', approve: 'Marks approved', lock: 'Marks locked', return: 'Sent back to the teacher' }[action],
        { body: action === 'submit' ? 'Your school admin will review and approve. You can no longer edit these marks.' : undefined },
      );
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : t.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  const pct = students.length ? Math.round((entered / students.length) * 100) : 0;

  return (
    <>
      <PageHeader
        back={{ to: '/institution/marks', label: t.marks.title }}
        title={`${sheet.classId} · ${subject}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {exam.name} {exam.academicYear} · out of {exam.maxMarks} ({comps.map((c) => `${c.label} ${c.max}`).join(' + ')}) · pass {exam.passMarks}
            {sheet.teacherName && <span>· {sheet.teacherName}</span>}
            <SheetStatusBadge status={sheet.status} />
          </span>
        }
        actions={
          <>
            {editable && (
              <Link to={`/institution/marks/import?exam=${exam.id}&class=${sheet.classId}`} className={buttonClasses('outline')}>
                <FileSpreadsheet /> Import from Excel
              </Link>
            )}
            {!admin && editable && (
              <Button onClick={() => setDialog('submit')}>
                <Send /> {t.marks.submit}
              </Button>
            )}
            {admin && sheet.status === 'in_progress' && (
              <Button onClick={() => setDialog('submit')} variant="outline">
                <Send /> Mark as submitted
              </Button>
            )}
            {admin && sheet.status === 'submitted' && (
              <>
                <Button variant="outline" onClick={() => setDialog('return')}><RotateCcw /> Send back</Button>
                <Button onClick={() => void act('approve')} loading={busy}><CheckCheck /> Approve</Button>
              </>
            )}
            {admin && sheet.status === 'approved' && <Button onClick={() => setDialog('lock')}><Lock /> Lock marks</Button>}
            {admin && sheet.status === 'locked' && !lockReason && (
              <Button variant="outline" onClick={() => setDialog('unlock')}><LockOpen /> Edit locked marks</Button>
            )}
          </>
        }
      />

      {sheet.status === 'locked' && (
        <Notice tone={lockReason ? 'amber' : 'info'} icon={<Lock />} className="mb-4">
          {lockReason ? `Editing locked marks. Reason: “${lockReason}”. Every change is logged.` : 'These marks are locked. Changes need a reason from a school admin and are written to the Activity Log.'}
        </Notice>
      )}
      {!admin && (sheet.status === 'submitted' || sheet.status === 'approved') && (
        <Notice tone="info" icon={<Send />} className="mb-4">
          Submitted for review. Ask your school admin to send it back if you need to change anything.
        </Notice>
      )}
      <InlineError className="mb-4">{actionError}</InlineError>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-5 py-3">
          <div className="flex min-w-56 flex-1 items-center gap-3">
            <Progress value={pct} className="max-w-48" label={`${entered} of ${students.length} entered`} />
            <span className="text-sm tabular-nums"><strong>{entered}</strong>/{students.length} entered</span>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-teal-600" checked={!!onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked ? new Set(students.filter((s) => !states[s.studentId].done).map((s) => s.studentId)) : null)} /> Show only missing
          </label>
          {editable && <SaveIndicator state={save} />}
          <details className="text-sm text-ink-muted">
            <summary className="flex cursor-pointer items-center gap-1.5 hover:text-ink"><Keyboard className="size-4" aria-hidden /> Shortcuts</summary>
            <ul className="absolute z-20 mt-2 w-72 space-y-1 rounded-xl border border-line bg-white p-3 text-ink shadow-pop">
              <li><kbd>Enter</kbd> / <kbd>↓</kbd> next student · <kbd>↑</kbd> previous</li>
              <li><kbd>←</kbd> <kbd>→</kbd> move between columns</li>
              <li>Type <strong>AB</strong>, <strong>EX</strong> or <strong>ML</strong> for absent, exempt, medical</li>
              <li className="flex items-center gap-1"><ClipboardPaste className="size-3.5" aria-hidden /> Paste a block copied from Excel</li>
            </ul>
          </details>
        </div>

        {allErrors.length > 0 && (
          <div role="alert" className="border-b border-line bg-danger-soft/60 px-5 py-3 text-sm text-danger-ink">
            <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" aria-hidden /> {allErrors.length} {allErrors.length === 1 ? 'cell needs' : 'cells need'} fixing. These rows are not saved yet.</p>
            <ul className="mt-1 list-disc pl-6">
              {allErrors.slice(0, 4).map((e) => <li key={e}>{e}</li>)}
              {allErrors.length > 4 && <li>and {allErrors.length - 4} more</li>}
            </ul>
          </div>
        )}
        {saveError && <InlineError className="m-4">{saveError}</InlineError>}

        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" aria-label={`${sheet.classId} ${subject} marks`}>
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="text-left text-xs tracking-wide text-ink-muted uppercase">
                <th scope="col" className="w-10 border-b border-line py-3 pl-5 font-medium">#</th>
                <th scope="col" className="sticky left-0 z-10 min-w-48 border-b border-line bg-white px-3 py-3 font-medium">Student</th>
                {comps.map((c) => (
                  <th key={c.id} scope="col" className="border-b border-line px-2 py-3 text-center font-medium">{c.label}<span className="block font-normal normal-case">out of {c.max}</span></th>
                ))}
                <th scope="col" className="border-b border-line px-2 py-3 text-center font-medium">Absent / exempt</th>
                <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Total /{exam.maxMarks}</th>
                <th scope="col" className="border-b border-line px-3 py-3 font-medium">Grade</th>
                <th scope="col" className="border-b border-line px-3 py-3 pr-5 font-medium">Source</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s, r) => {
                const row = rows[s.studentId];
                const st = states[s.studentId];
                const below = st.total != null && st.total < exam.passMarks;
                return (
                  <tr key={s.studentId} className={cn('group', st.errors.length ? 'bg-danger-soft/30' : 'hover:bg-canvas/60')}>
                    <td className="border-b border-line/70 py-1.5 pl-5 text-ink-muted tabular-nums">{students.indexOf(s) + 1}</td>
                    <th scope="row" className="sticky left-0 border-b border-line/70 bg-white px-3 py-1.5 text-left font-normal group-hover:bg-canvas">
                      <span className="block font-medium">{s.name}</span>
                      <span className="block font-mono text-xs text-ink-muted">{formatStudentId(s.studentId, s.institutionCode)}</span>
                    </th>
                    {comps.map((c, ci) => {
                      const err = cellError(s.studentId, c.id);
                      return (
                        <td key={c.id} className="border-b border-line/70 px-2 py-1.5 text-center">
                          <input
                            ref={(el) => {
                              if (el) cells.current.set(key(r, ci), el);
                              else cells.current.delete(key(r, ci));
                            }}
                            inputMode="decimal"
                            aria-label={`${s.name}, ${c.label} out of ${c.max}`}
                            aria-invalid={!!err}
                            title={err ?? undefined}
                            disabled={!editable || !!row.code}
                            value={row.code ? row.code : row.components[c.id]}
                            onChange={(e) => setCell(s.studentId, c.id, e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            onKeyDown={(e) => onKey(e, r, ci)}
                            onPaste={(e) => onPaste(e, r, ci)}
                            className={cn(
                              'h-10 w-20 rounded-lg border bg-white text-center text-[15px] tabular-nums focus:border-teal-600 focus:ring-3 focus:ring-teal-600/15 focus:outline-none disabled:bg-canvas disabled:text-ink-muted',
                              err ? 'border-danger-ink bg-danger-soft text-danger-ink' : 'border-line',
                            )}
                          />
                        </td>
                      );
                    })}
                    <td className="border-b border-line/70 px-2 py-1.5 text-center">
                      <select
                        ref={(el) => {
                          if (el) cells.current.set(key(r, comps.length), el);
                          else cells.current.delete(key(r, comps.length));
                        }}
                        aria-label={`${s.name}: absent, exempt or medical`}
                        disabled={!editable}
                        value={row.code}
                        onChange={(e) => setCode(s.studentId, e.target.value as MarkCode | '')}
                        onKeyDown={(e) => onKey(e, r, comps.length)}
                        className="h-10 rounded-lg border border-line bg-white px-2 text-sm disabled:bg-canvas"
                      >
                        <option value="">—</option>
                        {CODES.map((c) => <option key={c} value={c}>{t.marks.codes[c]}</option>)}
                      </select>
                    </td>
                    <td className="border-b border-line/70 px-3 py-1.5 text-right font-medium tabular-nums">
                      {row.code ? <span className="text-ink-muted">{t.marks.codes[row.code]}</span> : st.total ?? <span className="text-ink-muted">—</span>}
                      {below && <span className="ml-1.5 text-xs font-normal text-danger-ink">below pass</span>}
                    </td>
                    <td className="border-b border-line/70 px-3 py-1.5 font-medium">{st.grade ?? '—'}</td>
                    <td className="border-b border-line/70 px-3 py-1.5 pr-5">
                      {dirty.has(s.studentId) ? <span className="text-xs text-ink-muted">Unsaved</span> : st.done || row.code ? <SourceBadge source={sources[s.studentId]} /> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && <p className="py-10 text-center text-sm text-ink-muted">Every student has marks. 🎉 You can submit for review.</p>}
        </div>
      </Card>

      <ConfirmDialog
        open={dialog === 'submit'}
        onClose={() => setDialog(null)}
        loading={busy}
        onConfirm={() => void act('submit')}
        title={`Submit ${sheet.classId} ${subject} for review?`}
        confirmLabel="Submit"
      >
        <div className="space-y-2 text-sm">
          <p><strong className="tabular-nums">{entered}</strong> of {students.length} students have marks or are marked absent, exempt or medical.</p>
          {entered < students.length && <p className="rounded-lg bg-amber-soft p-3 text-amber-ink">{students.length - entered} students still have no marks. Enter them, or mark them AB / EX / ML, before submitting.</p>}
          <p className="text-ink-muted">After submitting, the school admin reviews and approves. You won't be able to edit unless they send it back.</p>
          <InlineError>{actionError}</InlineError>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'unlock'}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => {
          setLockReason(reason ?? '');
          setDialog(null);
        }}
        title="Edit locked marks?"
        description="Locked marks are final. Your reason is saved with every change in the Activity Log."
        requireReason={t.marks.lockedReason}
        confirmLabel="Start editing"
      />
      <ConfirmDialog
        open={dialog === 'return'}
        onClose={() => setDialog(null)}
        loading={busy}
        onConfirm={(reason) => void act('return', reason)}
        title="Send back to the teacher?"
        description={`${sheet.teacherName ?? 'The teacher'} can edit again and resubmit.`}
        requireReason="What should be fixed?"
        confirmLabel="Send back"
      />
      <ConfirmDialog
        open={dialog === 'lock'}
        onClose={() => setDialog(null)}
        loading={busy}
        onConfirm={() => void act('lock')}
        title={`Lock ${sheet.classId} ${subject}?`}
        description="Locked marks are used for report cards. Later changes need a reason and are logged."
        confirmLabel="Lock marks"
      />
    </>
  );
}
