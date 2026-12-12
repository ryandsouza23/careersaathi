import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, Archive, ArrowUpCircle, CheckCircle2, ChevronRight, CircleDashed, ClipboardList, Clock3, LayoutGrid, Search, Send, ShieldAlert, Upload, UserPlus, Users, X } from 'lucide-react';
import { PillFilter } from '@/components/ui/pills';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { Avatar, Progress } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { BulkBar, Checkbox, ConfirmDialog, FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { ProfileStatusBadge } from '@/components/shared/StatusBadge';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { AssessmentBadge, ConsentBadge } from '@/components/admin/StatusBadges';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { useChannelAllowed, useAdminMutation } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { adminService, type BulkAction } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { can } from '@/lib/permissions';
import { formatStudentId } from '@/utils/text';
import { t } from '@/strings';
import type { Student } from '@/types/student';

function completion(s: Student) {
  return s.profileCompletion ?? (s.profileStatus === 'completed' ? 100 : s.profileStatus === 'in_progress' ? 50 : 0);
}

const FILTERS = ['q', 'class', 'section', 'stream', 'consent', 'assessment', 'source', 'status', 'archived'] as const;

export default function Students() {
  const q = useInstitutionStudents();
  const { user } = useAuth();
  const toast = useToast();
  const manage = can(user?.role, 'students.manage');
  const showConsent = can(user?.role, 'consent.view');
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<BulkAction | null>(null);
  const allowed = useChannelAllowed();
  const [channel, setChannel] = useState('whatsapp');
  const bulkMut = useAdminMutation(adminService.bulkStudents);
  const f = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>;

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const all = q.data ?? [];
  const opts = useMemo(() => {
    const uniq = (fn: (s: Student) => string | undefined) => [...new Set(all.map(fn).filter(Boolean) as string[])].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    return { classes: uniq((s) => s.class), sections: uniq((s) => s.section), streams: uniq((s) => s.stream) };
  }, [all]);

  const filtered = useMemo(() => {
    const term = f.q.trim().toLowerCase();
    return all.filter(
      (s) =>
        (f.archived ? s.archived || s.alumni : !s.archived && !s.alumni) &&
        (!term || s.name.toLowerCase().includes(term) || s.studentId.includes(term) || s.studentCode.includes(term)) &&
        (!f.class || s.class === f.class) &&
        (!f.section || s.section === f.section) &&
        (!f.stream || s.stream === f.stream) &&
        (!f.consent || (s.consentStatus ?? 'not_sent') === f.consent) &&
        (!f.assessment || (s.assessmentStatus ?? 'not_assigned') === f.assessment) &&
        (!f.source || s.dataSource === f.source) &&
        (!f.status || s.profileStatus === f.status),
    );
  }, [all, f]);
  const paged = usePaged(filtered, 25);
  const hasFilters = FILTERS.some((k) => f[k]);
  const pageIds = paged.slice.map((s) => s.studentId);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const chosen = all.filter((s) => selected.has(s.studentId));
  const bulkSummary = useMemo(() => {
    if (!bulk) return null;
    if (bulk === 'send_consent') {
      const already = chosen.filter((s) => s.consentStatus === 'accepted').length;
      return { go: chosen.length - already, skip: already, note: `${already} already gave consent and will be skipped.` };
    }
    if (bulk === 'assign_assessment') {
      const already = chosen.filter((s) => s.assessmentStatus !== 'not_assigned').length;
      return { go: chosen.length - already, skip: already, note: `${already} already have an assessment and will be skipped.` };
    }
    if (bulk === 'promote') {
      const g12 = chosen.filter((s) => s.class === '12').length;
      return { go: chosen.length, skip: 0, note: g12 ? `${g12} Grade 12 students will move to Alumni.` : 'Each student moves up one grade and keeps their section.' };
    }
    return { go: chosen.length, skip: 0, note: 'Archived students are hidden from lists and reports. You can find them with the "Archived & alumni" filter.' };
  }, [bulk, chosen]);

  const runBulk = async () => {
    if (!bulk) return;
    try {
      const r = await bulkMut.mutateAsync({ action: bulk, studentIds: [...selected], channel });
      toast(`${t.students.bulk[bulk]}: done for ${r.done} students`, { body: r.skipped ? `${r.skipped} skipped.` : undefined });
      setBulk(null);
      setSelected(new Set());
    } catch {
      /* shown inline */
    }
  };

  return (
    <>
      <PageHeader
        title={t.students.title}
        description={t.students.description}
        actions={
          manage && (
            <>
              <Link to="/institution/upload" className={buttonClasses('outline')}><Upload /> {t.students.upload}</Link>
              <Link to="/institution/students/new" className={buttonClasses('primary')}><UserPlus /> {t.students.add}</Link>
            </>
          )
        }
      />

      <PillFilter
        label="Filter by profile status"
        className="mb-5"
        value={f.status}
        onChange={(v) => setParam('status', v)}
        options={[
          { value: '', label: 'All students', icon: <LayoutGrid />, count: all.filter((s) => !s.archived && !s.alumni).length },
          { value: 'completed', label: 'Profile complete', icon: <CheckCircle2 />, count: all.filter((s) => s.profileStatus === 'completed' && !s.archived).length },
          { value: 'in_progress', label: 'In progress', icon: <Clock3 />, count: all.filter((s) => s.profileStatus === 'in_progress' && !s.archived).length },
          { value: 'not_started', label: 'Not started', icon: <CircleDashed />, count: all.filter((s) => s.profileStatus === 'not_started' && !s.archived).length },
        ]}
      />

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-line p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input type="search" value={f.q} onChange={(e) => setParam('q', e.target.value)} placeholder="Search by name, admission number or student ID" aria-label="Search students" className="pl-9" />
            </div>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
                <X /> {t.common.clearFilters}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <FilterSelect label="Grade" value={f.class} onChange={(v) => setParam('class', v)} options={[{ value: '', label: 'All grades' }, ...opts.classes.map((c) => ({ value: c, label: `Grade ${c}` }))]} />
            <FilterSelect label="Section" value={f.section} onChange={(v) => setParam('section', v)} options={[{ value: '', label: 'All sections' }, ...opts.sections.map((c) => ({ value: c, label: `Section ${c}` }))]} />
            <FilterSelect label="Stream" value={f.stream} onChange={(v) => setParam('stream', v)} options={[{ value: '', label: 'All streams' }, ...opts.streams.map((c) => ({ value: c, label: c }))]} />
            {showConsent && (
              <FilterSelect label="Consent" value={f.consent} onChange={(v) => setParam('consent', v)} options={[{ value: '', label: 'Any consent' }, ...Object.entries(t.consent.status).map(([value, label]) => ({ value, label }))]} />
            )}
            <FilterSelect label="Assessment" value={f.assessment} onChange={(v) => setParam('assessment', v)} options={[{ value: '', label: 'Any assessment' }, { value: 'not_assigned', label: 'Not assigned' }, { value: 'assigned', label: 'Assigned' }, { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Completed' }]} />
            <FilterSelect label="Data source" value={f.source} onChange={(v) => setParam('source', v)} options={[{ value: '', label: 'Any source' }, { value: 'synced', label: t.source.synced }, { value: 'imported', label: t.source.imported }, { value: 'manual', label: t.source.manual }]} />
            <FilterSelect label="Archived" value={f.archived} onChange={(v) => setParam('archived', v)} options={[{ value: '', label: 'Active students' }, { value: '1', label: 'Archived & alumni' }]} />
          </div>
        </div>

        {manage && (
          <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
            <Button size="sm" variant="secondary" onClick={() => setBulk('assign_assessment')}><ClipboardList /> {t.students.bulk.assign_assessment}</Button>
            <Button size="sm" variant="secondary" onClick={() => setBulk('send_consent')}><Send /> {t.students.bulk.send_consent}</Button>
            <Button size="sm" variant="secondary" onClick={() => setBulk('promote')}><ArrowUpCircle /> {t.students.bulk.promote}</Button>
            <Button size="sm" variant="secondary" onClick={() => setBulk('archive')}><Archive /> {t.students.bulk.archive}</Button>
          </BulkBar>
        )}

        <QueryState
          query={q}
          loading={<LoadingBlock rows={8} />}
          isEmpty={(d) => d.length === 0}
          empty={
            <EmptyState
              icon={<Users />}
              title={t.students.empty}
              description={t.students.emptyBody}
              action={<Link to="/institution/upload" className={buttonClasses('primary')}><Upload /> {t.students.upload}</Link>}
            />
          }
        >
          {() =>
            filtered.length === 0 ? (
              <EmptyState icon={<Search />} title={t.students.noMatch} description={t.students.noMatchBody} action={<Button variant="outline" onClick={() => setParams({}, { replace: true })}>{t.common.clearFilters}</Button>} />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table label="Students">
                    <THead>
                      {manage && (
                        <Th className="w-10">
                          <Checkbox
                            label="Select all students on this page"
                            checked={allOnPage}
                            indeterminate={pageIds.some((id) => selected.has(id))}
                            onChange={(v) => setSelected((s) => {
                              const n = new Set(s);
                              pageIds.forEach((id) => (v ? n.add(id) : n.delete(id)));
                              return n;
                            })}
                          />
                        </Th>
                      )}
                      <Th>Student</Th>
                      <Th>ID</Th>
                      <Th>Class</Th>
                      {showConsent && <Th>Consent</Th>}
                      <Th>Assessment</Th>
                      <Th>Profile</Th>
                      <Th>Source</Th>
                      <Th className="w-10"><span className="sr-only">Open</span></Th>
                    </THead>
                    <tbody>
                      {paged.slice.map((s) => (
                        <Tr key={s.studentId} selected={selected.has(s.studentId)}>
                          {manage && (
                            <Td>
                              <Checkbox label={`Select ${s.name}`} checked={selected.has(s.studentId)} onChange={() => toggle(s.studentId)} />
                            </Td>
                          )}
                          <Td>
                            <Link to={encodeURIComponent(s.studentId)} className="flex items-center gap-3 hover:text-teal-700">
                              <Avatar name={s.name} className="size-9 text-xs" />
                              <span className="font-medium">{s.name}</span>
                              {s.needsFollowUp && <Badge tone="amber"><AlertCircle /> Follow-up</Badge>}
                              {s.alumni && <Badge tone="navy">Alumni</Badge>}
                              {s.archived && <Badge>{t.students.archived}</Badge>}
                            </Link>
                          </Td>
                          <Td className="font-mono text-[13px] text-ink-soft">{formatStudentId(s.studentId, s.institutionCode)}</Td>
                          <Td className="text-ink-soft whitespace-nowrap">{s.class}{s.section ? `-${s.section}` : ''}{s.stream ? ` · ${s.stream}` : ''}</Td>
                          {showConsent && <Td><ConsentBadge status={s.consentStatus} /></Td>}
                          <Td><AssessmentBadge status={s.assessmentStatus} /></Td>
                          <Td>
                            <div className="flex items-center gap-2.5">
                              <Progress value={completion(s)} className="w-16" label={`Profile ${completion(s)}% complete`} />
                              <ProfileStatusBadge status={s.profileStatus} />
                            </div>
                          </Td>
                          <Td>{s.dataSource && <SourceBadge source={s.dataSource} />}</Td>
                          <Td className="relative text-ink-muted">
                            <Link to={encodeURIComponent(s.studentId)} aria-label={`Open ${s.name}`} className="absolute inset-0 grid place-items-center">
                              <ChevronRight className="size-4" />
                            </Link>
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                <ul className="divide-y divide-line md:hidden">
                  {paged.slice.map((s) => (
                    <li key={s.studentId} className="flex items-center gap-3 px-4 py-3.5">
                      {manage && <Checkbox label={`Select ${s.name}`} checked={selected.has(s.studentId)} onChange={() => toggle(s.studentId)} />}
                      <Link to={encodeURIComponent(s.studentId)} className="flex min-w-0 flex-1 items-center gap-3">
                        <Avatar name={s.name} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{s.name}</p>
                          <p className="text-sm text-ink-muted">Class {s.class}{s.section ? `-${s.section}` : ''} · {formatStudentId(s.studentId, s.institutionCode)}</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {showConsent && <ConsentBadge status={s.consentStatus} />}
                            {s.dataSource && <SourceBadge source={s.dataSource} />}
                          </div>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-ink-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={filtered.length} shown={paged.slice.length} />
              </>
            )
          }
        </QueryState>
      </Card>

      <ConfirmDialog
        open={!!bulk}
        onClose={() => setBulk(null)}
        onConfirm={() => void runBulk()}
        loading={bulkMut.isPending}
        tone={bulk === 'archive' ? 'danger' : 'primary'}
        title={bulk ? `${t.students.bulk[bulk]} for ${selected.size} students?` : ''}
        confirmLabel={bulk ? `${t.students.bulk[bulk]} (${bulkSummary?.go ?? 0})` : ''}
      >
        {bulkSummary && (
          <div className="space-y-3 text-sm">
            <p><strong className="tabular-nums">{bulkSummary.go}</strong> students will be changed. {bulkSummary.note}</p>
            {bulk === 'send_consent' && (
              <label className="block">
                <span className="mb-1.5 block font-medium">Send by</span>
                <Select value={channel} onChange={(e) => setChannel(e.target.value)}>
                  {allowed('whatsapp') && <option value="whatsapp">WhatsApp</option>}
                  {allowed('sms') && <option value="sms">SMS</option>}
                  <option value="email">Email</option>
                </Select>
              </label>
            )}
            {bulk === 'promote' && (
              <p className="flex items-start gap-2 rounded-lg bg-amber-soft p-3 text-amber-ink">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                For the whole school at year end, use Year-end promotion in Settings: it previews every class first.
              </p>
            )}
            <p className="text-ink-muted">Selected: {chosen.slice(0, 5).map((s) => s.name).join(', ')}{chosen.length > 5 ? ` and ${chosen.length - 5} more` : ''}.</p>
            {bulkMut.error && <InlineError>{bulkMut.error instanceof ApiError ? bulkMut.error.message : t.errors.generic}</InlineError>}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
