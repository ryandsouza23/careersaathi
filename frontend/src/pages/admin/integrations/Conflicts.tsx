import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, GitCompareArrows } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/form';
import { Dialog } from '@/components/ui/dialog';
import { BulkBar, Checkbox, FilterSelect, InlineError, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, useConflicts, useIntegrations } from '@/hooks/useAdmin';
import { useMarksMeta } from '@/components/admin/MarksCommon';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import type { ResolveConflictsInput, SyncConflict } from '@/types/admin';

const TYPE_LABEL: Record<SyncConflict['type'], string> = { marks: 'Marks', contact: 'Contact details', profile: 'Student details' };

export default function Conflicts() {
  const q = useConflicts();
  const integ = useIntegrations();
  const meta = useMarksMeta();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<{ ids: string[]; choice: ResolveConflictsInput['choice']; value?: string } | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const resolve = useAdminMutation(adminService.resolveConflicts);
  const system = integ.data?.connection?.displayName ?? 'School system';

  const cls = params.get('class') ?? '';
  const subject = params.get('subject') ?? '';
  const type = params.get('type') ?? '';
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
    setSelected(new Set());
  };

  const all = q.data ?? [];
  const open = all.filter((c) => c.status === 'open');
  const list = useMemo(
    () => (showResolved ? all : open).filter((c) => (!cls || c.classId === cls) && (!subject || c.subjectId === subject) && (!type || c.type === type)),
    [all, open, showResolved, cls, subject, type],
  );
  const selectable = list.filter((c) => c.status === 'open');
  const allSel = selectable.length > 0 && selectable.every((c) => selected.has(c.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const opts = (vals: string[], all: string, label = (v: string) => v) => [{ value: '', label: all }, ...[...new Set(vals)].sort().map((v) => ({ value: v, label: label(v) }))];
  const groupLabel = [cls && `Class ${cls}`, subject && meta.subjectName(subject), type && TYPE_LABEL[type as SyncConflict['type']]].filter(Boolean).join(' ');

  return (
    <>
      <PageHeader back={{ to: '/institution/integrations', label: t.integrations.title }} title={t.integrations.conflictsTitle} description={t.integrations.conflictsDescription} />
      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <FilterSelect label="Class" value={cls} onChange={(v) => set('class', v)} options={opts(open.map((c) => c.classId), 'All classes')} />
            <FilterSelect label="Subject" value={subject} onChange={(v) => set('subject', v)} options={opts(open.flatMap((c) => (c.subjectId ? [c.subjectId] : [])), 'All subjects', meta.subjectName)} />
            <FilterSelect label="Type" value={type} onChange={(v) => set('type', v)} options={opts(open.map((c) => c.type), 'All types', (v) => TYPE_LABEL[v as SyncConflict['type']])} />
            <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-teal-600" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved</label>
          </div>
          {q.isPending ? <LoadingBlock rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !list.length ? (
            <EmptyState icon={<CheckCircle2 />} title="Nothing to review" description={`Raahi and ${system} agree on everything${cls || subject || type ? ' for this filter' : ''}.`} action={(cls || subject || type) && <Button variant="outline" onClick={() => setParams({}, { replace: true })}>Clear filters</Button>} />
          ) : (
            <Table label="Values that differ">
              <THead>
                <Th className="w-10"><Checkbox checked={allSel} indeterminate={!allSel && selected.size > 0} onChange={() => setSelected(allSel ? new Set() : new Set(selectable.map((c) => c.id)))} label="Select all shown" /></Th>
                <Th>Student</Th>
                <Th>What</Th>
                <Th>In Raahi</Th>
                <Th>In {system}</Th>
                <Th><span className="sr-only">Decide</span></Th>
              </THead>
              <tbody>
                {list.map((c) => (
                  <Tr key={c.id} selected={selected.has(c.id)}>
                    <Td>{c.status === 'open' && <Checkbox checked={selected.has(c.id)} onChange={() => toggle(c.id)} label={`Select ${c.studentName} ${c.label}`} />}</Td>
                    <Td><span className="font-medium">{c.studentName}</span><span className="block text-xs text-ink-muted">{c.classId}</span></Td>
                    <Td>{c.label}<span className="block text-xs text-ink-muted">{TYPE_LABEL[c.type]}</span></Td>
                    <Td><Value v={c.raahiValue} who={c.raahiChangedBy} when={c.raahiChangedAt} won={c.resolution?.choice === 'raahi'} /></Td>
                    <Td><Value v={c.schoolValue} who={c.schoolChangedBy} when={c.schoolChangedAt} won={c.resolution?.choice === 'school'} /></Td>
                    <Td className="text-right">
                      {c.status === 'resolved' ? (
                        <span className="text-sm text-ink-muted">{c.resolution?.choice === 'custom' ? `Set to ${c.resolution.value}` : 'Resolved'} · {c.resolution?.by}</span>
                      ) : (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => setPending({ ids: [c.id], choice: 'raahi' })}>{t.integrations.keepRaahi}</Button>
                          <Button size="sm" variant="outline" onClick={() => setPending({ ids: [c.id], choice: 'school' })}>{t.integrations.takeSchool}</Button>
                          <Button size="sm" variant="ghost" onClick={() => setPending({ ids: [c.id], choice: 'custom', value: '' })}>Other…</Button>
                        </div>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardBody>
      </Card>
      {selected.size > 0 && (
        <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
          <Button size="sm" variant="outline" onClick={() => setPending({ ids: [...selected], choice: 'raahi' })}>{t.integrations.keepRaahi} for all</Button>
          <Button size="sm" onClick={() => setPending({ ids: [...selected], choice: 'school' })}>{t.integrations.takeSchool} for all</Button>
        </BulkBar>
      )}
      {pending && (
        <ResolveDialog
          key={pending.ids.join()}
          pending={pending}
          items={all.filter((c) => pending.ids.includes(c.id))}
          system={system}
          group={groupLabel}
          loading={resolve.isPending}
          error={resolve.error ? (resolve.error instanceof ApiError ? resolve.error.message : t.errors.generic) : null}
          onClose={() => { setPending(null); resolve.reset(); }}
          onConfirm={(body) =>
            resolve.mutate(body, {
              onSuccess: (r) => {
                toast(`${r.done} ${r.done === 1 ? 'value' : 'values'} resolved`, { body: 'The change is in the Activity Log.' });
                setPending(null);
                setSelected(new Set());
              },
            })
          }
        />
      )}
    </>
  );
}

function Value({ v, who, when, won }: { v: string; who: string; when: string; won?: boolean }) {
  return (
    <span className="block">
      <span className="flex items-center gap-1.5 font-medium">{v || <span className="text-ink-muted">(empty)</span>}{won && <Badge tone="ok">Kept</Badge>}</span>
      <span className="block text-xs text-ink-muted">{who} · {formatRelative(when)}</span>
    </span>
  );
}

function ResolveDialog({
  pending,
  items,
  system,
  group,
  loading,
  error,
  onClose,
  onConfirm,
}: {
  pending: { ids: string[]; choice: ResolveConflictsInput['choice']; value?: string };
  items: SyncConflict[];
  system: string;
  group: string;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (b: ResolveConflictsInput) => void;
}) {
  const [value, setValue] = useState(pending.value ?? '');
  const [note, setNote] = useState('');
  const custom = pending.choice === 'custom';
  const n = items.length;
  const title = custom ? `Set the correct value` : pending.choice === 'school' ? `Take ${system}'s value${n > 1 ? ` for ${n} records` : ''}?` : `Keep Raahi's value${n > 1 ? ` for ${n} records` : ''}?`;
  return (
    <Dialog open onClose={onClose} title={title} description={n > 1 && group ? `Applies to ${group}.` : undefined}>
      <ul className="max-h-48 space-y-1 overflow-auto rounded-lg bg-canvas p-3 text-sm">
        {items.slice(0, 12).map((c) => (
          <li key={c.id} className="flex justify-between gap-3">
            <span>{c.studentName} · {c.label}</span>
            <span className="font-medium tabular-nums">{custom ? `${c.raahiValue} / ${c.schoolValue}` : pending.choice === 'school' ? `${c.raahiValue} → ${c.schoolValue}` : `keeps ${c.raahiValue}`}</span>
          </li>
        ))}
        {n > 12 && <li className="text-ink-muted">and {n - 12} more</li>}
      </ul>
      {custom && (
        <label className="mt-4 block text-sm font-medium">{t.integrations.typeValue}<Input className="mt-1.5" value={value} onChange={(e) => setValue(e.target.value)} autoFocus /></label>
      )}
      <label className="mt-4 block text-sm font-medium">Note <span className="font-normal text-ink-muted">(optional, saved in the Activity Log)</span><Input className="mt-1.5" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Checked with the class teacher" /></label>
      <p className="mt-3 flex items-start gap-2 text-xs text-ink-muted"><GitCompareArrows className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Raahi only changes its own copy. {system} is never changed.</p>
      <InlineError className="mt-3">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button loading={loading} disabled={custom && !value.trim()} onClick={() => onConfirm({ ids: pending.ids, choice: pending.choice, value: custom ? value.trim() : undefined, note: note.trim() || undefined })}>Confirm</Button>
      </div>
    </Dialog>
  );
}
