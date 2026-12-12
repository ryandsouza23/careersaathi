import { useEffect, useState } from 'react';
import { Info, Megaphone, Pencil, Plus, Square, TriangleAlert, Wrench } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/admin';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { EmptyState, QueryState } from '@/components/shared/States';
import { ErrorText } from '@/components/shared/bits';
import { useAnnouncements, usePlans, usePlatformMutation, useSchools } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { dateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Announcement, AnnouncementInput, AnnouncementLevel } from '@/types';

const LEVEL: Record<AnnouncementLevel, { label: string; icon: typeof Info; cls: string }> = {
  info: { label: 'Info', icon: Info, cls: 'bg-info-soft text-info-ink' },
  warning: { label: 'Warning', icon: TriangleAlert, cls: 'bg-amber-soft text-amber-ink' },
  maintenance: { label: 'Maintenance', icon: Wrench, cls: 'bg-navy-900 text-white' },
};
const STATUS: Record<Announcement['status'], BadgeTone> = { live: 'ok', scheduled: 'info', ended: 'neutral' };

/** What the banner looks like in the school portal. */
function BannerPreview({ level, title, message }: { level: AnnouncementLevel; title: string; message: string }) {
  const L = LEVEL[level];
  return (
    <div className={cn('flex items-start gap-3 rounded-xl px-4 py-3 text-sm', L.cls)}>
      <L.icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        <strong>{title || 'Title'}</strong> {message || 'Your message appears here.'}
      </p>
    </div>
  );
}

/** datetime-local value (IST) ↔ ISO */
const toLocal = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(' ', 'T');
const fromLocal = (v: string) => new Date(`${v}:00+05:30`).toISOString();

export default function Announcements() {
  const { user } = useAuth();
  const q = useAnnouncements();
  const manage = can(user?.role, 'announcements.manage');
  const [editing, setEditing] = useState<Announcement | 'new' | null>(null);
  const [ending, setEnding] = useState<Announcement | null>(null);
  const end = usePlatformMutation((a: Announcement) => platform.updateAnnouncement(a.id, { end: true }), 'Announcement ended');
  return (
    <>
      <PageHeader
        title="Announcements"
        description="Messages to school admins: a notification in the school portal, a banner at the top of it, or both."
        actions={manage && <Button onClick={() => setEditing('new')}><Plus /> New announcement</Button>}
      />
      <QueryState query={q} isEmpty={(l) => l.length === 0} empty={<EmptyState icon={<Megaphone />} title="No announcements yet" />}>
        {(list) => (
          <ul className="space-y-4">
            {list.map((a) => (
              <li key={a.id} className="rounded-[24px] border border-line/70 bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{a.title}</h2>
                      <Badge tone={STATUS[a.status]}>{a.status === 'live' ? 'Live' : a.status === 'scheduled' ? 'Scheduled' : 'Ended'}</Badge>
                      <Badge>{LEVEL[a.level].label}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-ink-muted">
                      {dateTime(a.startsAt)} → {dateTime(a.endsAt)} · {a.channels.map((c) => (c === 'banner' ? 'Portal banner' : 'In-app notification')).join(' + ')} ·{' '}
                      {a.audience.type === 'all' ? 'All schools' : a.audience.type === 'plans' ? 'By plan' : 'Selected schools'} ({a.reach}) · by {a.createdBy}
                    </p>
                  </div>
                  {manage && a.status !== 'ended' && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(a)}><Pencil /> Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEnding(a)}><Square /> End</Button>
                    </div>
                  )}
                </div>
                <div className="mt-4">
                  <BannerPreview level={a.level} title={a.title} message={a.message} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      <AnnouncementDialog value={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!ending}
        onClose={() => (setEnding(null), end.reset())}
        onConfirm={() => ending && end.mutate(ending, { onSuccess: () => setEnding(null) })}
        loading={end.isPending}
        title="End this announcement now?"
        description="The banner disappears from school portals straight away. Notifications already sent stay in their inbox."
        confirmLabel="End now"
      >
        <ErrorText error={end.error} />
      </ConfirmDialog>
    </>
  );
}

function AnnouncementDialog({ value, onClose }: { value: Announcement | 'new' | null; onClose: () => void }) {
  const isNew = value === 'new';
  const plans = usePlans();
  const schools = useSchools({ pageSize: 100 });
  const [f, setF] = useState<AnnouncementInput>(() => blank());
  const m = usePlatformMutation((b: AnnouncementInput) => (isNew ? platform.createAnnouncement(b) : platform.updateAnnouncement((value as Announcement).id, b)), isNew ? 'Announcement created' : 'Announcement saved');
  useEffect(() => {
    if (!value) return;
    m.reset();
    setF(value === 'new' ? blank() : { title: value.title, message: value.message, audience: value.audience, channels: value.channels, level: value.level, startsAt: value.startsAt, endsAt: value.endsAt });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof AnnouncementInput>(k: K, v: AnnouncementInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const timeErr = new Date(f.endsAt) <= new Date(f.startsAt) ? 'The end must be after the start.' : null;
  const ok = f.title.trim() && f.message.trim() && f.channels.length > 0 && !timeErr && (f.audience.type === 'all' || f.audience.ids.length > 0);
  const toggleId = (id: string) => set('audience', { ...f.audience, ids: f.audience.ids.includes(id) ? f.audience.ids.filter((x) => x !== id) : [...f.audience.ids, id] });
  return (
    <Dialog open={!!value} onClose={onClose} title={isNew ? 'New announcement' : 'Edit announcement'} size="lg">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" htmlFor="an-title" className="sm:col-span-2">
          <Input id="an-title" value={f.title} maxLength={80} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label="Message" htmlFor="an-msg" className="sm:col-span-2" hint={`${f.message.length}/280`}>
          <Textarea id="an-msg" value={f.message} maxLength={280} onChange={(e) => set('message', e.target.value)} className="min-h-20" />
        </Field>
        <Field label="Audience" htmlFor="an-aud">
          <Select id="an-aud" value={f.audience.type} onChange={(e) => set('audience', { type: e.target.value as AnnouncementInput['audience']['type'], ids: [] })}>
            <option value="all">All schools</option>
            <option value="plans">Schools on certain plans</option>
            <option value="schools">Selected schools</option>
          </Select>
        </Field>
        <Field label="Level" htmlFor="an-level">
          <Select id="an-level" value={f.level} onChange={(e) => set('level', e.target.value as AnnouncementLevel)}>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="maintenance">Maintenance</option>
          </Select>
        </Field>
        {f.audience.type !== 'all' && (
          <fieldset className="max-h-44 overflow-y-auto rounded-xl border border-line p-3 sm:col-span-2">
            <legend className="px-1 text-sm font-medium">{f.audience.type === 'plans' ? 'Plans' : 'Schools'}</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {(f.audience.type === 'plans' ? (plans.data ?? []).map((p) => ({ id: p.id, label: p.name })) : (schools.data?.items ?? []).map((s) => ({ id: s.id, label: s.name }))).map((o) => (
                <label key={o.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-teal-600" checked={f.audience.ids.includes(o.id)} onChange={() => toggleId(o.id)} /> {o.label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-sm font-medium">Show as</legend>
          <div className="flex flex-wrap gap-4">
            {(['notification', 'banner'] as const).map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-teal-600" checked={f.channels.includes(c)} onChange={() => set('channels', f.channels.includes(c) ? f.channels.filter((x) => x !== c) : [...f.channels, c])} />
                {c === 'notification' ? 'In-app notification for school admins' : 'Banner at the top of the school portal'}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Starts (IST)" htmlFor="an-start">
          <Input id="an-start" type="datetime-local" value={toLocal(f.startsAt)} onChange={(e) => e.target.value && set('startsAt', fromLocal(e.target.value))} />
        </Field>
        <Field label="Ends (IST)" htmlFor="an-end" error={timeErr ?? undefined}>
          <Input id="an-end" type="datetime-local" value={toLocal(f.endsAt)} onChange={(e) => e.target.value && set('endsAt', fromLocal(e.target.value))} />
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium">Preview</p>
          <BannerPreview level={f.level} title={f.title} message={f.message} />
        </div>
        <div className="sm:col-span-2">
          <ErrorText error={m.error} />
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!ok} loading={m.isPending} onClick={() => m.mutate({ ...f, title: f.title.trim(), message: f.message.trim() }, { onSuccess: onClose })}>
          {isNew ? (new Date(f.startsAt) <= new Date() ? 'Publish now' : 'Schedule') : 'Save'}
        </Button>
      </div>
    </Dialog>
  );
}

function blank(): AnnouncementInput {
  const start = new Date();
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
  return { title: '', message: '', audience: { type: 'all', ids: [] }, channels: ['banner'], level: 'info', startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3 * 86400000).toISOString() };
}
