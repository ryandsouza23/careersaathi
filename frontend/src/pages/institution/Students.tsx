import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronRight, CircleDashed, Clock3, LayoutGrid, Search, UserPlus, Users, X } from 'lucide-react';
import { PillFilter } from '@/components/ui/pills';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { Avatar, Progress } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { ProfileStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { AddStudentDialog } from '@/components/students/AddStudentDialog';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { formatStudentId } from '@/utils/text';
import { formatRelative } from '@/utils/formatDate';
import type { Student } from '@/types/student';

function completion(s: Student) {
  return s.profileCompletion ?? (s.profileStatus === 'completed' ? 100 : s.profileStatus === 'in_progress' ? 50 : 0);
}

export default function Students() {
  const q = useInstitutionStudents();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const search = params.get('q') ?? '';
  const cls = params.get('class') ?? '';
  const status = params.get('status') ?? '';

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const classes = useMemo(
    () => [...new Set((q.data ?? []).map((s) => s.class))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)),
    [q.data],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (q.data ?? []).filter(
      (s) =>
        (!term || s.name.toLowerCase().includes(term) || s.studentId.includes(term) || s.studentCode.includes(term)) &&
        (!cls || s.class === cls) &&
        (!status || s.profileStatus === status),
    );
  }, [q.data, search, cls, status]);

  const hasFilters = !!(search || cls || status);

  return (
    <>
      <PageHeader
        title="Students"
        description="Search the student directory and open a profile."
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus /> Add student
          </Button>
        }
      />

      <PillFilter
        label="Filter by profile status"
        className="mb-5"
        value={status}
        onChange={(v) => setParam('status', v)}
        options={[
          { value: '', label: 'All students', icon: <LayoutGrid />, count: q.data?.length },
          { value: 'completed', label: 'Profile complete', icon: <CheckCircle2 />, count: q.data?.filter((s) => s.profileStatus === 'completed').length },
          { value: 'in_progress', label: 'In progress', icon: <Clock3 />, count: q.data?.filter((s) => s.profileStatus === 'in_progress').length },
          { value: 'not_started', label: 'Not started', icon: <CircleDashed />, count: q.data?.filter((s) => s.profileStatus === 'not_started').length },
        ]}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => setParam('q', e.target.value)}
              placeholder="Search by name or student ID"
              aria-label="Search students"
              className="pl-9"
            />
          </div>
          <div className="flex gap-3">
            <Select value={cls} onChange={(e) => setParam('class', e.target.value)} aria-label="Filter by class" className="sm:w-36">
              <option value="">All classes</option>
              {classes.map((c) => (
                <option key={c} value={c}>Class {c}</option>
              ))}
            </Select>
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
              <X /> Clear
            </Button>
          )}
        </div>

        <QueryState
          query={q}
          loading={<LoadingBlock rows={6} />}
          isEmpty={(d) => d.length === 0}
          empty={
            <EmptyState
              icon={<Users />}
              title="No students yet"
              description="Add your first student to get started."
              action={<Button onClick={() => setAdding(true)}><UserPlus /> Add student</Button>}
            />
          }
        >
          {() =>
            filtered.length === 0 ? (
              <EmptyState icon={<Search />} title="No matching students" description="Try a different name, ID or filter." />
            ) : (
              <>
                <p className="px-5 pt-3 text-xs text-ink-muted" aria-live="polite">
                  Showing {filtered.length} of {q.data?.length} students
                </p>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line text-left text-xs tracking-wide text-ink-muted uppercase">
                        <th className="px-5 py-3 font-medium">Student</th>
                        <th className="px-3 py-3 font-medium">ID</th>
                        <th className="px-3 py-3 font-medium">Class</th>
                        <th className="px-3 py-3 font-medium">Profile</th>
                        <th className="px-3 py-3 font-medium">Interests</th>
                        <th className="px-3 py-3 font-medium">Last session</th>
                        <th className="w-10 px-3 py-3"><span className="sr-only">Open</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((s) => (
                        <tr key={s.studentId} className="border-b border-line/70 last:border-0 hover:bg-canvas/60">
                          <td className="px-5 py-3">
                            <Link to={encodeURIComponent(s.studentId)} className="flex items-center gap-3 hover:text-teal-700">
                              <Avatar name={s.name} className="size-9 text-xs" />
                              <span className="font-medium">{s.name}</span>
                              {s.needsFollowUp && (
                                <Badge tone="amber"><AlertCircle /> Follow-up</Badge>
                              )}
                            </Link>
                          </td>
                          <td className="px-3 py-3 font-mono text-[13px] text-ink-soft">{formatStudentId(s.studentId, s.institutionCode)}</td>
                          <td className="px-3 py-3 text-ink-soft">{s.class}{s.section ? `-${s.section}` : ''}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <Progress value={completion(s)} className="w-20" label={`Profile ${completion(s)}% complete`} />
                              <ProfileStatusBadge status={s.profileStatus} />
                            </div>
                          </td>
                          <td className="max-w-52 px-3 py-3 text-ink-soft">
                            <span className="line-clamp-1">{s.interests?.join(', ') || '—'}</span>
                          </td>
                          <td className="px-3 py-3 text-ink-soft">{s.lastSessionAt ? formatRelative(s.lastSessionAt) : 'No sessions'}</td>
                          <td className="relative px-3 py-3 text-ink-muted">
                            <Link to={encodeURIComponent(s.studentId)} aria-label={`Open ${s.name}`} className="absolute inset-0 grid place-items-center">
                              <ChevronRight className="size-4" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Mobile cards */}
                <ul className="divide-y divide-line md:hidden">
                  {filtered.map((s) => (
                    <li key={s.studentId}>
                      <Link to={encodeURIComponent(s.studentId)} className="flex items-center gap-3 px-4 py-3.5 hover:bg-canvas">
                        <Avatar name={s.name} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{s.name}</p>
                          <p className="text-sm text-ink-muted">
                            Class {s.class}{s.section ? `-${s.section}` : ''} · {formatStudentId(s.studentId, s.institutionCode)}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <ProfileStatusBadge status={s.profileStatus} />
                            {s.needsFollowUp && <Badge tone="amber">Follow-up</Badge>}
                          </div>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-ink-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )
          }
        </QueryState>
      </Card>

      <AddStudentDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
