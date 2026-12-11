import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Building2, Download, GraduationCap, Mail, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, ToggleChip } from '@/components/ui/form';
import { Progress } from '@/components/ui/misc';
import { Tabs } from '@/components/ui/tabs';
import { ConfirmDialog, InlineError, Notice, Table, Td, Th, THead, Tr, useUnsavedWarning } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, useInvoices, useStructure } from '@/hooks/useAdmin';
import { adminService, type SchoolStructure } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { roleLabel } from '@/lib/permissions';
import { formatDate, formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import type { Role } from '@/types/api';
import type { SchoolProfile, StaffMember, TeacherAssignment } from '@/types/admin';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);
const TABS = [
  { id: 'school', label: 'School profile' },
  { id: 'classes', label: 'Classes & sections' },
  { id: 'subjects', label: 'Subjects' },
  { id: 'staff', label: 'Staff & roles' },
  { id: 'branding', label: 'Branding & report card' },
  { id: 'plan', label: 'Plan & billing' },
  { id: 'data', label: 'Data & year-end' },
];

/** School-level settings for admins. Shown above the personal account settings. */
export function SchoolSettings() {
  const q = useStructure();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((x) => x.id === params.get('tab')) ? params.get('tab')! : 'school';
  return (
    <div className="space-y-5">
      <Tabs items={TABS} value={tab} onChange={(id) => setParams({ tab: id }, { replace: true })} />
      {q.isPending ? <Card><LoadingBlock rows={6} /></Card> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <>
          {tab === 'school' && <ProfileTab p={q.data.profile} />}
          {tab === 'classes' && <ClassesTab d={q.data} />}
          {tab === 'subjects' && <SubjectsTab d={q.data} />}
          {tab === 'staff' && <StaffTab d={q.data} />}
          {tab === 'branding' && <BrandingTab p={q.data.profile} />}
          {tab === 'plan' && <PlanTab p={q.data.profile} />}
          {tab === 'data' && <DataTab />}
        </>
      )}
    </div>
  );
}

function ProfileTab({ p }: { p: SchoolProfile }) {
  const toast = useToast();
  const [f, setF] = useState(p);
  const save = useAdminMutation(adminService.saveSchool);
  const dirty = JSON.stringify(f) !== JSON.stringify(p);
  useUnsavedWarning(dirty);
  const field = (k: keyof SchoolProfile, label: string, opts: { optional?: boolean; type?: string } = {}) => (
    <Field label={label} htmlFor={`sp-${k}`} optional={opts.optional}>
      <Input id={`sp-${k}`} type={opts.type} value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <Card>
      <CardHeader title="School profile" description={`School code ${p.code}. Student IDs start with this code and can't be changed.`} icon={<Building2 />} />
      <CardBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {field('name', 'School name')}
          <Field label="Board" htmlFor="sp-board"><Select id="sp-board" value={f.board} onChange={(e) => setF({ ...f, board: e.target.value as SchoolProfile['board'] })}><option>CBSE</option><option>ICSE</option><option>State</option></Select></Field>
          {field('address', 'Address', { optional: true })}
          {field('city', 'City')}
          {field('state', 'State')}
          {field('principalName', 'Principal')}
          {field('phone', 'School phone', { optional: true, type: 'tel' })}
          {field('academicYear', 'Academic year')}
        </div>
        <InlineError>{save.error ? errMsg(save.error) : null}</InlineError>
        <div className="flex justify-end gap-2">
          {dirty && <Button variant="ghost" onClick={() => setF(p)}>Discard</Button>}
          <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: () => toast('School profile saved') })}>{t.common.save}</Button>
        </div>
      </CardBody>
    </Card>
  );
}

function ClassesTab({ d }: { d: SchoolStructure }) {
  const toast = useToast();
  const [grade, setGrade] = useState(d.profile.grades[0] ?? '');
  const [section, setSection] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const add = useAdminMutation((v: { grade: string; section: string }) => adminService.addClass(v.grade, v.section));
  const remove = useAdminMutation((id: string) => adminService.removeClass(id));
  const teacher = (id?: string) => d.staff.find((s) => s.id === id)?.name;
  return (
    <Card>
      <CardHeader title="Classes & sections" description={d.classes.some((c) => c.studentCount) ? 'Classes with students can only be removed after moving the students.' : undefined} />
      <CardBody className="space-y-5">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Grade" htmlFor="cl-g"><Select id="cl-g" className="w-32" value={grade} onChange={(e) => setGrade(e.target.value)}>{d.profile.grades.map((g) => <option key={g}>{g}</option>)}</Select></Field>
          <Field label="Section" htmlFor="cl-s"><Input id="cl-s" className="w-28" maxLength={3} value={section} onChange={(e) => setSection(e.target.value.toUpperCase())} placeholder="E" /></Field>
          <Button disabled={!section.trim()} loading={add.isPending} onClick={() => add.mutate({ grade, section: section.trim() }, { onSuccess: () => { toast(`Class ${grade}-${section} added`); setSection(''); } })}><Plus /> Add class</Button>
        </div>
        <InlineError>{add.error ? errMsg(add.error) : null}</InlineError>
        {d.profile.grades.map((g) => (
          <div key={g}>
            <h3 className="mb-2 text-sm font-semibold">Grade {g}</h3>
            <ul className="flex flex-wrap gap-2">
              {d.classes.filter((c) => c.grade === g).map((c) => (
                <li key={c.id} className="flex items-center gap-2 rounded-xl border border-line bg-white py-1.5 pr-1.5 pl-3 text-sm">
                  <span className="font-medium">{c.id}</span>
                  {c.stream && <span className="text-ink-muted">{c.stream}</span>}
                  <span className="text-ink-muted">· {c.studentCount ?? 0} students{teacher(c.classTeacherId) ? ` · ${teacher(c.classTeacherId)}` : ''}</span>
                  <Button size="icon" variant="ghost" className="size-8" aria-label={`Remove ${c.id}`} disabled={!!c.studentCount} onClick={() => setRemoving(c.id)}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardBody>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} tone="danger" loading={remove.isPending} title={`Remove class ${removing}?`} description="Its marks sheets and teacher assignments are removed too." confirmLabel="Remove" onConfirm={() => removing && remove.mutate(removing, { onSuccess: () => { toast('Class removed'); setRemoving(null); } })}>
        <InlineError>{remove.error ? errMsg(remove.error) : null}</InlineError>
      </ConfirmDialog>
    </Card>
  );
}

function SubjectsTab({ d }: { d: SchoolStructure }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [grades, setGrades] = useState<string[]>([]);
  const add = useAdminMutation((v: { name: string; grades: string[] }) => adminService.addSubject(v.name, v.grades));
  const update = useAdminMutation((v: { id: string; grades: string[] }) => adminService.updateSubject(v.id, { grades: v.grades }));
  return (
    <Card>
      <CardHeader title="Subjects" description="Tick the grades that study each subject. Marks sheets follow these." />
      <CardBody className="space-y-5">
        <Table label="Subjects by grade">
          <THead><Th>Subject</Th>{d.profile.grades.map((g) => <Th key={g} className="text-center">{g}</Th>)}<Th>Stream</Th></THead>
          <tbody>
            {d.subjects.map((s) => (
              <Tr key={s.id}>
                <Td className="font-medium">{s.name}</Td>
                {d.profile.grades.map((g) => (
                  <Td key={g} className="text-center">
                    <input type="checkbox" className="size-4 accent-teal-600" aria-label={`${s.name} in grade ${g}`} checked={s.grades.includes(g)} onChange={(e) => update.mutate({ id: s.id, grades: e.target.checked ? [...s.grades, g] : s.grades.filter((x) => x !== g) })} />
                  </Td>
                ))}
                <Td className="text-ink-muted">{s.streams?.join(', ') ?? 'All'}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        <InlineError>{update.error ? errMsg(update.error) : null}</InlineError>
        <div className="rounded-2xl bg-canvas p-4">
          <p className="mb-3 font-medium">Add a subject</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Name" htmlFor="sb-n"><Input id="sb-n" className="w-56" value={name} onChange={(e) => setName(e.target.value)} placeholder="Computer Science" /></Field>
            <div className="flex flex-wrap gap-1.5">{d.profile.grades.map((g) => <ToggleChip key={g} selected={grades.includes(g)} onToggle={() => setGrades((l) => (l.includes(g) ? l.filter((x) => x !== g) : [...l, g]))}>{g}</ToggleChip>)}</div>
            <Button disabled={!name.trim() || !grades.length} loading={add.isPending} onClick={() => add.mutate({ name: name.trim(), grades }, { onSuccess: () => { toast(`${name} added`); setName(''); setGrades([]); } })}><Plus /> Add</Button>
          </div>
          <InlineError className="mt-3">{add.error ? errMsg(add.error) : null}</InlineError>
        </div>
      </CardBody>
    </Card>
  );
}

function StaffTab({ d }: { d: SchoolStructure }) {
  const toast = useToast();
  const [editing, setEditing] = useState<StaffMember | 'new' | null>(null);
  const [disabling, setDisabling] = useState<StaffMember | null>(null);
  const update = useAdminMutation((v: { id: string; patch: Partial<StaffMember> }) => adminService.updateStaff(v.id, v.patch));
  const subjectName = (id: string) => d.subjects.find((s) => s.id === id)?.name ?? id;
  return (
    <Card>
      <CardHeader title="Staff & roles" description="Teachers only see their own classes and subjects. Counsellors see marks but can't change them." action={<Button onClick={() => setEditing('new')}><UserPlus /> Invite staff</Button>} />
      <CardBody>
        <Table label="Staff">
          <THead><Th>Name</Th><Th>Role</Th><Th>Teaches</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></THead>
          <tbody>
            {d.staff.map((s) => (
              <Tr key={s.id}>
                <Td><span className="font-medium">{s.name}</span><span className="block text-xs text-ink-muted">{s.email}</span></Td>
                <Td>{roleLabel(s.role)}</Td>
                <Td className="max-w-xs text-sm text-ink-soft">{s.assignments.length ? summarise(s.assignments, subjectName) : '—'}</Td>
                <Td>
                  <Badge tone={s.status === 'active' ? 'ok' : s.status === 'invited' ? 'info' : 'neutral'}>{s.status === 'active' ? 'Active' : s.status === 'invited' ? 'Invited' : 'Disabled'}</Badge>
                  {s.lastActiveAt && <span className="block text-xs text-ink-muted">{formatRelative(s.lastActiveAt)}</span>}
                </Td>
                <Td className="text-right whitespace-nowrap">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Edit</Button>
                  {s.status === 'invited' && <Button size="sm" variant="ghost" onClick={() => toast(`Invite sent again to ${s.email}`)}><Mail /> Resend</Button>}
                  {s.status === 'active' && s.role !== 'institution_admin' && <Button size="sm" variant="ghost" className="text-danger-ink" onClick={() => setDisabling(s)}>Disable</Button>}
                  {s.status === 'disabled' && <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: s.id, patch: { status: 'active' } }, { onSuccess: () => toast(`${s.name} can sign in again`) })}>Enable</Button>}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </CardBody>
      {editing && <StaffDialog d={d} member={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!disabling} onClose={() => setDisabling(null)} tone="danger" loading={update.isPending} title={`Disable ${disabling?.name}?`} description="They can no longer sign in. Marks they entered stay." confirmLabel="Disable" onConfirm={() => disabling && update.mutate({ id: disabling.id, patch: { status: 'disabled' } }, { onSuccess: () => { toast(`${disabling.name} disabled`); setDisabling(null); } })} />
    </Card>
  );
}

function summarise(a: TeacherAssignment[], name: (id: string) => string) {
  const by = new Map<string, string[]>();
  a.forEach((x) => by.set(x.subjectId, [...(by.get(x.subjectId) ?? []), x.classId]));
  return [...by].map(([s, cls]) => `${name(s)}: ${cls.join(', ')}`).join(' · ');
}

function StaffDialog({ d, member, onClose }: { d: SchoolStructure; member: StaffMember | null; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(member?.name ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [role, setRole] = useState<Role>(member?.role ?? 'instructor');
  const [assign, setAssign] = useState<TeacherAssignment[]>(member?.assignments ?? []);
  const [cls, setCls] = useState(d.classes[0]?.id ?? '');
  const [sub, setSub] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useAdminMutation(async () => (member ? adminService.updateStaff(member.id, { role, assignments: assign }) : adminService.inviteStaff({ name, email, role, assignments: assign })));
  const grade = d.classes.find((c) => c.id === cls)?.grade;
  const subs = d.subjects.filter((s) => grade && s.grades.includes(grade));
  useEffect(() => setSub(subs[0]?.id ?? ''), [cls]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open onClose={onClose} title={member ? `Edit ${member.name}` : 'Invite staff'} description={member ? undefined : 'They get an email to set up their account.'} size="lg">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" htmlFor="st-n"><Input id="st-n" value={name} disabled={!!member} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Work email" htmlFor="st-e"><Input id="st-e" type="email" value={email} disabled={!!member} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Role" htmlFor="st-r">
          <Select id="st-r" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="instructor">Teacher</option>
            <option value="counsellor">Counsellor</option>
            <option value="institution_admin">School admin</option>
          </Select>
        </Field>
      </div>
      {role === 'instructor' && (
        <div className="mt-5">
          <p className="mb-2 text-sm font-medium">Classes and subjects</p>
          <div className="flex flex-wrap items-end gap-2">
            <Select aria-label="Class" className="w-32" value={cls} onChange={(e) => setCls(e.target.value)}>{d.classes.map((c) => <option key={c.id}>{c.id}</option>)}</Select>
            <Select aria-label="Subject" className="w-48" value={sub} onChange={(e) => setSub(e.target.value)}>{subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            <Button variant="outline" disabled={!sub || assign.some((a) => a.classId === cls && a.subjectId === sub)} onClick={() => setAssign([...assign, { classId: cls, subjectId: sub }])}><Plus /> Add</Button>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {assign.map((a) => (
              <li key={`${a.classId}-${a.subjectId}`} className="flex items-center gap-1 rounded-full bg-mint-100 py-1 pr-1 pl-3 text-sm text-teal-800">
                {a.classId} · {d.subjects.find((s) => s.id === a.subjectId)?.name}
                <button type="button" className="grid size-6 place-items-center rounded-full hover:bg-mint-200" aria-label={`Remove ${a.classId} ${a.subjectId}`} onClick={() => setAssign(assign.filter((x) => x !== a))}>×</button>
              </li>
            ))}
            {!assign.length && <li className="text-sm text-ink-muted">No classes yet. Teachers without classes can't enter marks.</li>}
          </ul>
        </div>
      )}
      <InlineError className="mt-4">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button
          loading={save.isPending}
          onClick={() => {
            if (!member && (!name.trim() || !/^\S+@\S+\.\S+$/.test(email))) return setError('Enter a name and a valid email.');
            save.mutate(undefined, { onSuccess: () => { toast(member ? 'Staff updated' : `Invite sent to ${email}`); onClose(); }, onError: (e) => setError(errMsg(e)) });
          }}
        >
          {member ? t.common.save : 'Send invite'}
        </Button>
      </div>
    </Dialog>
  );
}

function BrandingTab({ p }: { p: SchoolProfile }) {
  const toast = useToast();
  const [rc, setRc] = useState(p.reportCard);
  const [color, setColor] = useState(p.brandColor ?? '#0e8a83');
  const save = useAdminMutation(adminService.saveSchool);
  const dirty = JSON.stringify(rc) !== JSON.stringify(p.reportCard) || color !== (p.brandColor ?? '#0e8a83');
  useUnsavedWarning(dirty);
  const check = (k: 'showRank' | 'showAttendance' | 'showRemarks', label: string, hint: string) => (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={rc[k]} onChange={(e) => setRc({ ...rc, [k]: e.target.checked })} />
      <span><span className="font-medium">{label}</span><span className="block text-ink-muted">{hint}</span></span>
    </label>
  );
  return (
    <Card>
      <CardHeader title="Branding & report card" description="How your report cards look when printed or sent to parents." />
      <CardBody className="space-y-5">
        <Field label="School colour" htmlFor="br-c" hint="Used for headings on report cards.">
          <span className="flex items-center gap-2"><input id="br-c" type="color" className="h-11 w-16 rounded-lg border border-line" value={color} onChange={(e) => setColor(e.target.value)} /><span className="font-mono text-sm">{color}</span></span>
        </Field>
        <Field label="School logo" htmlFor="br-l" optional hint="PNG or SVG, at least 200 px wide."><Input id="br-l" type="file" accept=".png,.svg" className="py-2" onChange={(e) => e.target.files?.[0] && toast('Logo uploaded', { body: 'Demo mode: the Raahi logo is used on previews.' })} /></Field>
        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-medium">Show on report cards</legend>
          {check('showRank', 'Class rank', 'Some schools prefer not to show ranks.')}
          {check('showAttendance', 'Attendance', 'From your school system, if connected.')}
          {check('showRemarks', "Class teacher's remarks", 'A short line per student.')}
        </fieldset>
        <Field label="Signature name" htmlFor="br-s" className="max-w-sm"><Input id="br-s" value={rc.signatureName} onChange={(e) => setRc({ ...rc, signatureName: e.target.value })} /></Field>
        <div className="flex flex-wrap justify-between gap-2">
          <Link to="/institution/marks/report-cards" className={buttonClasses('ghost')}>Preview a report card <ArrowRight /></Link>
          <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate({ reportCard: rc, brandColor: color }, { onSuccess: () => toast('Report card settings saved') })}>{t.common.save}</Button>
        </div>
      </CardBody>
    </Card>
  );
}

function PlanTab({ p }: { p: SchoolProfile }) {
  const q = useInvoices();
  const pct = Math.round((p.plan.used / p.plan.seats) * 100);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
      <Card>
        <CardHeader title={`${p.plan.name} plan`} description={`Renews ${formatDate(p.plan.renewsOn)}`} />
        <CardBody className="space-y-3">
          <Progress value={pct} label={`${p.plan.used} of ${p.plan.seats} student seats used`} />
          <p className="text-sm"><strong className="tabular-nums">{p.plan.used}</strong> of {p.plan.seats} student seats used</p>
          {pct > 85 && <Notice tone="amber">You're close to your seat limit. Contact Raahi to add seats before uploading more students.</Notice>}
          <a href="mailto:schools@raahi.example" className={buttonClasses('outline')}>Talk to Raahi about seats</a>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Invoices" />
        <CardBody>
          {q.isPending ? <LoadingBlock rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
            <Table label="Invoices">
              <THead><Th>Invoice</Th><Th>Date</Th><Th className="text-right">Amount</Th><Th>Status</Th><Th><span className="sr-only">Download</span></Th></THead>
              <tbody>
                {q.data.map((i) => (
                  <Tr key={i.id}>
                    <Td className="font-mono">{i.number}</Td>
                    <Td>{formatDate(i.date)}</Td>
                    <Td className="text-right tabular-nums">₹{i.amount.toLocaleString('en-IN')}</Td>
                    <Td><Badge tone={i.status === 'paid' ? 'ok' : 'amber'}>{i.status === 'paid' ? 'Paid' : 'Due'}</Badge></Td>
                    <Td className="text-right"><Button size="icon" variant="ghost" aria-label={`Download ${i.number}`} onClick={() => window.print()}><Download /></Button></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function DataTab() {
  const toast = useToast();
  const [confirm, setConfirm] = useState<'export' | 'deletion' | null>(null);
  const req = useAdminMutation((type: 'export' | 'deletion') => adminService.dataRequest(type));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Set-up and year-end" icon={<GraduationCap />} />
        <CardBody className="space-y-3">
          <Link to="/onboarding" className="flex items-center justify-between rounded-2xl border border-line p-4 hover:bg-mint-50">
            <span><span className="flex items-center gap-2 font-medium"><RotateCcw className="size-4" aria-hidden /> Run the setup guide again</span><span className="block text-sm text-ink-muted">Review grades, sections, subjects and staff step by step.</span></span><ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link to="/institution/promotion" className="flex items-center justify-between rounded-2xl border border-line p-4 hover:bg-mint-50">
            <span><span className="flex items-center gap-2 font-medium"><GraduationCap className="size-4" aria-hidden /> Year-end promotion</span><span className="block text-sm text-ink-muted">Move every class up one grade.</span></span><ArrowRight className="size-4" aria-hidden />
          </Link>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Your data" description="Under India's DPDP Act, your school can get a copy of its data or ask for it to be deleted." />
        <CardBody className="space-y-3">
          <Button variant="outline" className="w-full justify-start" onClick={() => setConfirm('export')}><Download /> Request a full data export</Button>
          <Button variant="ghost" className="w-full justify-start text-danger-ink" onClick={() => setConfirm('deletion')}><Trash2 /> Request deletion of all school data</Button>
        </CardBody>
      </Card>
      <ConfirmDialog
        open={!!confirm}
        onClose={() => { setConfirm(null); req.reset(); }}
        tone={confirm === 'deletion' ? 'danger' : 'primary'}
        requireText={confirm === 'deletion' ? 'DELETE' : undefined}
        loading={req.isPending}
        title={confirm === 'deletion' ? 'Request deletion of all school data?' : 'Request a data export?'}
        description={confirm === 'deletion' ? 'Raahi will contact your principal to confirm. After 30 days every student, mark and document is permanently deleted.' : 'We prepare a ZIP of every student, mark and document and email a secure link to school admins.'}
        confirmLabel={confirm === 'deletion' ? 'Request deletion' : 'Request export'}
        onConfirm={() => confirm && req.mutate(confirm, { onSuccess: (r) => { toast('Request received', { body: `Reference ${r.id}. Expected by ${formatDate(r.eta)}.` }); setConfirm(null); } })}
      >
        <InlineError>{req.error ? errMsg(req.error) : null}</InlineError>
      </ConfirmDialog>
    </div>
  );
}
