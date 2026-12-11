import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarPlus, CheckCircle2, ListTodo } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { InlineError } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, useBookings, useFollowUps } from '@/hooks/useAdmin';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatDate, formatDateTime } from '@/utils/formatDate';
import { t } from '@/strings';
import type { CounsellingBooking } from '@/types/admin';

const MODE: Record<CounsellingBooking['mode'], string> = { in_person: 'In person', phone: 'Phone call', voice_ai: 'Raahi voice session' };

/** Upcoming follow-up meetings and open follow-up tasks, shown above the session list for counsellors and admins. */
export function CounsellingPanel() {
  const bookings = useBookings();
  const followUps = useFollowUps();
  const toast = useToast();
  const [booking, setBooking] = useState<{ studentId?: string } | null>(null);
  const update = useAdminMutation((v: { id: string; patch: Partial<CounsellingBooking> }) => adminService.updateBooking(v.id, v.patch));
  const done = useAdminMutation((id: string) => adminService.updateNote(id, { done: true }));
  const upcoming = (bookings.data ?? []).filter((b) => b.status === 'scheduled');
  const open = (followUps.data ?? []).filter((n) => n.followUp && !n.followUp.done);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="mb-6 grid gap-5 xl:grid-cols-2">
      <Card>
        <CardHeader title="Upcoming meetings" icon={<CalendarClock />} action={<Button size="sm" onClick={() => setBooking({})}><CalendarPlus /> {t.counselling.book}</Button>} />
        <CardBody>
          {bookings.isPending ? <LoadingBlock rows={3} /> : !upcoming.length ? (
            <EmptyState className="py-6" title="Nothing booked" description="Book a follow-up after a session or when a note needs a conversation." action={<Button variant="outline" onClick={() => setBooking({})}>{t.counselling.book}</Button>} />
          ) : (
            <ul className="divide-y divide-line">
              {upcoming.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <Link to={`/institution/students/${encodeURIComponent(b.studentId)}?tab=notes`} className="font-medium hover:underline">{b.studentName}</Link>
                    <span className="text-sm text-ink-muted"> · {b.classId}</span>
                    <p className="text-sm text-ink-soft">{formatDateTime(b.at)} · {MODE[b.mode]} · with {b.withName}</p>
                    <p className="text-xs text-ink-muted">{b.purpose}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => update.mutate({ id: b.id, patch: { status: 'done' } }, { onSuccess: () => toast('Marked as done') })}>Done</Button>
                    <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: b.id, patch: { status: 'cancelled' } }, { onSuccess: () => toast('Meeting cancelled', { tone: 'info' }) })}>Cancel</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t.counselling.followUps} description="From counselling notes." icon={<ListTodo />} />
        <CardBody>
          {followUps.isPending ? <LoadingBlock rows={3} /> : !open.length ? (
            <EmptyState className="py-6" icon={<CheckCircle2 />} title="All follow-ups done" description="Add follow-ups from a student's Notes tab." />
          ) : (
            <ul className="divide-y divide-line">
              {open.map((n) => {
                const overdue = n.followUp!.due < today;
                return (
                  <li key={n.id} className="flex flex-wrap items-start gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <Link to={`/institution/students/${encodeURIComponent(n.studentId)}?tab=notes`} className="font-medium hover:underline">{n.studentName ?? n.studentId}</Link>
                      <p className="line-clamp-2 text-sm text-ink-soft">{n.text}</p>
                      <p className="mt-1 text-xs">{overdue ? <Badge tone="danger">Overdue · {formatDate(n.followUp!.due)}</Badge> : <span className="text-ink-muted">Due {formatDate(n.followUp!.due)}</span>}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setBooking({ studentId: n.studentId })}>Book</Button>
                      <Button size="sm" variant="outline" onClick={() => done.mutate(n.id, { onSuccess: () => toast('Follow-up done') })}>Done</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
      {booking && <BookDialog studentId={booking.studentId} onClose={() => setBooking(null)} />}
    </div>
  );
}

function BookDialog({ studentId, onClose }: { studentId?: string; onClose: () => void }) {
  const students = useInstitutionStudents();
  const toast = useToast();
  const [f, setF] = useState({ studentId: studentId ?? '', date: '', time: '10:00', mode: 'in_person', purpose: '' });
  const [error, setError] = useState<string | null>(null);
  const book = useAdminMutation(adminService.book);
  return (
    <Dialog open onClose={onClose} title={t.counselling.book}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Student" htmlFor="bk-s" className="sm:col-span-2">
          <Select id="bk-s" value={f.studentId} onChange={(e) => setF({ ...f, studentId: e.target.value })}>
            <option value="">Choose a student…</option>
            {(students.data ?? []).map((s) => <option key={s.studentId} value={s.studentId}>{s.name} · {s.class}-{s.section}</option>)}
          </Select>
        </Field>
        <Field label="Date" htmlFor="bk-d"><Input id="bk-d" type="date" min={new Date().toISOString().slice(0, 10)} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Time" htmlFor="bk-t"><Input id="bk-t" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
        <Field label="How" htmlFor="bk-m" className="sm:col-span-2">
          <Select id="bk-m" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{Object.entries(MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Purpose" htmlFor="bk-p" className="sm:col-span-2"><Input id="bk-p" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder="Discuss stream choice with parents" /></Field>
      </div>
      <InlineError className="mt-4">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button
          loading={book.isPending}
          onClick={() => {
            if (!f.studentId || !f.date) return setError('Choose a student and a date.');
            book.mutate({ studentId: f.studentId, at: new Date(`${f.date}T${f.time}`).toISOString(), mode: f.mode, purpose: f.purpose.trim() || 'Follow-up' }, {
              onSuccess: (b) => { toast('Meeting booked', { body: `${b.studentName}, ${formatDateTime(b.at)}.` }); onClose(); },
              onError: (e) => setError(e instanceof ApiError ? e.message : t.errors.generic),
            });
          }}
        >
          Book
        </Button>
      </div>
    </Dialog>
  );
}
