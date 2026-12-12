import { useState, type FormEvent } from 'react';
import { EyeOff, ScrollText, StickyNote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { Notice } from '@/components/ui/admin';
import { EmptyState, QueryState } from '@/components/shared/States';
import { ErrorText, Section } from '@/components/shared/bits';
import { useActivity, useNotes, usePlatformMutation } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { dateTime } from '@/lib/format';
import type { SchoolDetail } from '@/types';

export function ActivityTab({ school }: { school: SchoolDetail }) {
  const q = useActivity(school.id);
  return (
    <Section title="Activity" description="The school's own activity log, read-only. Most recent first.">
      <QueryState query={q} isEmpty={(d) => d.items.length === 0} empty={<EmptyState icon={<ScrollText />} title="No activity yet" />}>
        {(d) => (
          <ol className="divide-y divide-line border-t border-line">
            {d.items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 px-6 py-3 text-sm">
                <span className="w-44 shrink-0 text-xs text-ink-muted tabular-nums">{dateTime(a.at)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{a.actor}</span> · {a.action}
                  {a.detail && <span className="text-ink-muted"> · {a.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </QueryState>
    </Section>
  );
}

export function NotesTab({ school }: { school: SchoolDetail }) {
  const { user } = useAuth();
  const q = useNotes(school.id);
  const [text, setText] = useState('');
  const add = usePlatformMutation((t: string) => platform.addNote(school.id, t), 'Note added');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate(text.trim(), { onSuccess: () => setText('') });
  };
  return (
    <Section title="Internal notes">
      <Notice tone="amber" icon={<EyeOff />} className="mx-6 mb-4">
        <strong>Raahi only.</strong> The school never sees these notes. Don't write students' personal details here.
      </Notice>
      {can(user?.role, 'schools.notes') && (
        <form onSubmit={submit} className="space-y-3 px-6 pb-5">
          <label htmlFor="note" className="sr-only">New note</label>
          <Textarea id="note" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note for the Raahi team…" className="min-h-20" maxLength={2000} />
          <ErrorText error={add.error} />
          <div className="flex justify-end">
            <Button type="submit" disabled={!text.trim()} loading={add.isPending}>Add note</Button>
          </div>
        </form>
      )}
      <QueryState query={q} isEmpty={(l) => l.length === 0} empty={<EmptyState icon={<StickyNote />} title="No notes yet" className="py-6" />}>
        {(list) => (
          <ul className="divide-y divide-line border-t border-line">
            {list.map((n) => (
              <li key={n.id} className="px-6 py-4">
                <p className="text-sm whitespace-pre-line">{n.text}</p>
                <p className="mt-1 text-xs text-ink-muted">{n.by} · {dateTime(n.at)}</p>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Section>
  );
}
