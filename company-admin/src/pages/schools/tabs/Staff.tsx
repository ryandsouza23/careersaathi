import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { ConfirmDialog, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { EmptyState, QueryState } from '@/components/shared/States';
import { ErrorText, MEMBER_STATUS, Section, StatusBadge } from '@/components/shared/bits';
import { usePlatformMutation, useSchoolStaff } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { relative } from '@/lib/format';
import type { SchoolDetail, SchoolStaff } from '@/types';

const ROLE: Record<SchoolStaff['role'], string> = { institution_admin: 'School admin', instructor: 'Teacher', counsellor: 'Counsellor' };

export function StaffTab({ school }: { school: SchoolDetail }) {
  const { user } = useAuth();
  const q = useSchoolStaff(school.id);
  const manage = can(user?.role, 'schools.staff');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<{ st: SchoolStaff; action: 'disable' | 'enable' } | null>(null);
  const act = usePlatformMutation(
    (v: { st: SchoolStaff; action: 'resend-invite' | 'disable' | 'enable' }) => platform.staffAction(school.id, v.st.id, v.action),
    (_d, v) => (v.action === 'resend-invite' ? `Invite resent to ${v.st.email}` : v.action === 'disable' ? `${v.st.name} disabled` : `${v.st.name} enabled`),
  );
  return (
    <Section
      title="School staff"
      description="People at the school with a Raahi account. Schools manage their own staff; use this when they need help."
      action={
        manage && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <UserPlus /> Add school admin
          </Button>
        )
      }
    >
      {!confirm && <div className="px-6"><ErrorText error={act.error} /></div>}
      <QueryState query={q} isEmpty={(l) => l.length === 0} empty={<EmptyState title="No staff yet" />}>
        {(list) => (
          <Table label="School staff">
            <THead>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th>Last active</Th>
              {manage && <Th><span className="sr-only">Actions</span></Th>}
            </THead>
            <tbody>
              {list.map((st) => (
                <Tr key={st.id}>
                  <Td>
                    <p className="font-medium">{st.name}</p>
                    <p className="text-xs text-ink-muted">{st.email}</p>
                  </Td>
                  <Td>{ROLE[st.role]}</Td>
                  <Td><StatusBadge map={MEMBER_STATUS} value={st.status} /></Td>
                  <Td className="text-ink-muted">{st.status === 'invited' ? 'Not yet' : relative(st.lastActiveAt)}</Td>
                  {manage && (
                    <Td className="text-right whitespace-nowrap">
                      {st.status === 'invited' && (
                        <Button size="sm" variant="ghost" loading={act.isPending && act.variables?.st.id === st.id} onClick={() => act.mutate({ st, action: 'resend-invite' })}>
                          Resend invite
                        </Button>
                      )}
                      {st.status === 'active' && <Button size="sm" variant="ghost" onClick={() => setConfirm({ st, action: 'disable' })}>Disable</Button>}
                      {st.status === 'disabled' && <Button size="sm" variant="ghost" onClick={() => setConfirm({ st, action: 'enable' })}>Enable</Button>}
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </QueryState>
      <ConfirmDialog
        open={!!confirm}
        onClose={() => (setConfirm(null), act.reset())}
        onConfirm={() => confirm && act.mutate(confirm, { onSuccess: () => setConfirm(null) })}
        loading={act.isPending}
        title={confirm?.action === 'disable' ? `Disable ${confirm.st.name}?` : `Enable ${confirm?.st.name}?`}
        description={confirm?.action === 'disable' ? "They're signed out and can't sign in until enabled again. Their work stays." : 'They can sign in again.'}
        confirmLabel={confirm?.action === 'disable' ? 'Disable' : 'Enable'}
        tone={confirm?.action === 'disable' ? 'danger' : 'primary'}
      >
        <ErrorText error={act.error} />
      </ConfirmDialog>
      <AddAdminDialog school={school} open={adding} onClose={() => setAdding(false)} />
    </Section>
  );
}

function AddAdminDialog({ school, open, onClose }: { school: SchoolDetail; open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const m = usePlatformMutation((b: { name: string; email: string }) => platform.inviteSchoolAdmin(school.id, b), (_d, b) => `Invite sent to ${b.email}`);
  useEffect(() => {
    if (open) {
      setName('');
      setEmail('');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return (
    <Dialog open={open} onClose={onClose} title="Add a school admin" description={`They get an invite email and full admin access to ${school.name}.`}>
      <div className="space-y-4">
        <Field label="Full name" htmlFor="aa-name">
          <Input id="aa-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="aa-email" error={email && !emailOk ? 'Enter a valid email.' : undefined}>
          <Input id="aa-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={name.trim().length < 2 || !emailOk} loading={m.isPending} onClick={() => m.mutate({ name: name.trim(), email: email.trim() }, { onSuccess: onClose })}>
          Send invite
        </Button>
      </div>
    </Dialog>
  );
}
