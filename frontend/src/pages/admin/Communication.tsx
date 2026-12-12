import { useState } from 'react';
import { Megaphone, MessageSquareText, Pencil, Plus, Send } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea, ToggleChip } from '@/components/ui/form';
import { Tabs } from '@/components/ui/tabs';
import { ConfirmDialog, InlineError, useUnsavedWarning } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { useChannelAllowed, useAdminMutation, useAnnouncements, useStructure, useTemplates } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import type { Announcement, Channel, MessageTemplate } from '@/types/admin';

type Ch = Announcement['channels'][number];
const CHANNELS: Ch[] = ['portal', 'whatsapp', 'sms', 'email'];
const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

export default function Communication() {
  const [tab, setTab] = useState('announce');
  return (
    <>
      <PageHeader title={t.communication.title} description={t.communication.description} />
      <Tabs className="mb-5" items={[{ id: 'announce', label: 'Announcements' }, { id: 'templates', label: 'Message templates' }]} value={tab} onChange={setTab} />
      {tab === 'announce' ? <Announcements /> : <Templates />}
    </>
  );
}

function Announcements() {
  const allowed = useChannelAllowed();
  const structure = useStructure();
  const q = useAnnouncements();
  const toast = useToast();
  const grades = structure.data?.profile.grades ?? [];
  const sections = [...new Set(structure.data?.classes.map((c) => c.section) ?? [])].sort();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [g, setG] = useState<string[]>([]);
  const [s, setS] = useState<string[]>([]);
  const [channels, setChannels] = useState<Ch[]>(['portal', 'whatsapp']);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const send = useAdminMutation(adminService.sendAnnouncement);
  const tog = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const secs = s.length ? s : sections;
  const reach = (structure.data?.classes ?? []).filter((c) => g.includes(c.grade) && secs.includes(c.section)).reduce((n, c) => n + (c.studentCount ?? 0), 0);
  useUnsavedWarning(!!(title || body));

  const review = () => {
    if (!title.trim() || !body.trim()) return setError('Add a title and a message.');
    if (!g.length) return setError('Choose at least one grade.');
    if (!channels.length) return setError('Choose at least one way to send.');
    setError(null);
    setConfirm(true);
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
      <Card>
        <CardHeader title="New announcement" icon={<Megaphone />} />
        <CardBody className="space-y-4">
          <Field label="Title" htmlFor="an-t"><Input id="an-t" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Career week: Monday 15 December" /></Field>
          <Field label="Message" htmlFor="an-b" hint={`${body.length}/500. SMS sends the first 160 characters with a link.`}><Textarea id="an-b" value={body} maxLength={500} rows={5} onChange={(e) => setBody(e.target.value)} /></Field>
          <fieldset><legend className="mb-2 text-sm font-medium">Grades</legend><div className="flex flex-wrap gap-2">{grades.map((x) => <ToggleChip key={x} selected={g.includes(x)} onToggle={() => setG(tog(g, x))}>Grade {x}</ToggleChip>)}</div></fieldset>
          <fieldset><legend className="mb-2 text-sm font-medium">Sections <span className="font-normal text-ink-muted">(none chosen = all)</span></legend><div className="flex flex-wrap gap-2">{sections.map((x) => <ToggleChip key={x} selected={s.includes(x)} onToggle={() => setS(tog(s, x))}>{x}</ToggleChip>)}</div></fieldset>
          <fieldset><legend className="mb-2 text-sm font-medium">Send by</legend><div className="flex flex-wrap gap-2">{CHANNELS.filter(allowed).map((c) => <ToggleChip key={c} selected={channels.includes(c)} onToggle={() => setChannels(tog(channels, c))}>{t.communication.channels[c]}</ToggleChip>)}</div></fieldset>
          <InlineError>{error}</InlineError>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-ink-muted">{g.length ? `Reaches about ${reach} families` : ''}</p>
            <Button onClick={review}><Send /> Review and send</Button>
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Sent" />
        <CardBody>
          {q.isPending ? <LoadingBlock rows={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? (
            <EmptyState icon={<Megaphone />} title="No announcements yet" description="Your first announcement will show here." />
          ) : (
            <ul className="divide-y divide-line">
              {q.data.map((a) => (
                <li key={a.id} className="py-3">
                  <div className="flex items-start justify-between gap-3"><p className="font-medium">{a.title}</p><span className="shrink-0 text-xs text-ink-muted">{formatRelative(a.sentAt)}</span></div>
                  <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{a.body}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                    Grades {a.audience.grades.join(', ')} · {a.recipients} families · {a.sentBy}
                    {a.channels.map((c) => <Badge key={c} tone="neutral">{t.communication.channels[c]}</Badge>)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        loading={send.isPending}
        title="Send this announcement?"
        confirmLabel="Send now"
        onConfirm={() =>
          send.mutate(
            { title: title.trim(), body: body.trim(), audience: { grades: g, sections: secs }, channels },
            { onSuccess: (a) => { setConfirm(false); setTitle(''); setBody(''); setG([]); setS([]); toast('Announcement sent', { body: `${a.recipients} families will receive it.` }); } },
          )
        }
      >
        <div className="space-y-2 text-sm">
          <p className="font-medium">{title}</p>
          <p className="rounded-lg bg-canvas p-3 whitespace-pre-wrap">{body}</p>
          <p>To grades {g.join(', ')} (sections {secs.join(', ')}), about <strong>{reach}</strong> families, by {channels.map((c) => t.communication.channels[c]).join(', ')}.</p>
          <p className="text-ink-muted">Families without consent only see it in the Raahi app.</p>
          <InlineError>{send.error ? errMsg(send.error) : null}</InlineError>
        </div>
      </ConfirmDialog>
    </div>
  );
}

function Templates() {
  const q = useTemplates();
  const [editing, setEditing] = useState<Partial<MessageTemplate> | null>(null);
  return (
    <Card>
      <CardHeader title="Message templates" description="Reused for consent requests, report cards and reminders. {student}, {guardian}, {link} and {school} are filled in for you." icon={<MessageSquareText />} action={<Button onClick={() => setEditing({ channel: 'whatsapp', name: '', body: '' })}><Plus /> New template</Button>} />
      <CardBody>
        {q.isPending ? <LoadingBlock rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? (
          <EmptyState title="No templates yet" action={<Button onClick={() => setEditing({ channel: 'whatsapp', name: '', body: '' })}>New template</Button>} />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {q.data.map((tpl) => (
              <li key={tpl.id} className="rounded-2xl border border-line p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{tpl.name}</p>
                  <span className="flex items-center gap-1"><Badge tone="neutral">{t.communication.channels[tpl.channel]}</Badge><Button size="icon" variant="ghost" aria-label={`Edit ${tpl.name}`} onClick={() => setEditing(tpl)}><Pencil /></Button></span>
                </div>
                <p className="mt-2 text-sm whitespace-pre-wrap text-ink-soft">{tpl.body}</p>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {editing && <TemplateDialog tpl={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function TemplateDialog({ tpl, onClose }: { tpl: Partial<MessageTemplate>; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState(tpl);
  const [error, setError] = useState<string | null>(null);
  const save = useAdminMutation(adminService.saveTemplate);
  const sample = (v.body ?? '').replace(/\{student\}/g, 'Aisha Sharma').replace(/\{guardian\}/g, 'Mrs. Sharma').replace(/\{school\}/g, 'Nexus International School').replace(/\{link\}/g, 'raahi.example/r/8KD2');
  return (
    <Dialog open onClose={onClose} title={tpl.id ? `Edit ${tpl.name}` : 'New template'} size="lg">
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="Name" htmlFor="tp-n"><Input id="tp-n" value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Channel" htmlFor="tp-c"><Select id="tp-c" value={v.channel} onChange={(e) => setV({ ...v, channel: e.target.value as Channel })}>{(['whatsapp', 'sms', 'email'] as Channel[]).map((c) => <option key={c} value={c}>{t.communication.channels[c]}</option>)}</Select></Field>
          <Field label="Message" htmlFor="tp-b" hint={v.channel === 'sms' ? `${(v.body ?? '').length}/160 characters` : undefined}><Textarea id="tp-b" rows={6} value={v.body ?? ''} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Preview</p>
          <div className="rounded-2xl bg-mint-50 p-4 text-sm whitespace-pre-wrap">{sample || <span className="text-ink-muted">Start typing…</span>}</div>
        </div>
      </div>
      <InlineError className="mt-4">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button
          loading={save.isPending}
          onClick={() => {
            if (!v.name?.trim() || !v.body?.trim()) return setError('Add a name and a message.');
            if (v.channel === 'sms' && (v.body ?? '').length > 160) return setError('SMS templates must be 160 characters or fewer.');
            save.mutate(v, { onSuccess: () => { toast('Template saved'); onClose(); }, onError: (e) => setError(errMsg(e)) });
          }}
        >
          Save template
        </Button>
      </div>
    </Dialog>
  );
}
