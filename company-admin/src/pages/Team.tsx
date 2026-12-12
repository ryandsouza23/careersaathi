import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { ConfirmDialog, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { QueryState } from '@/components/shared/States';
import { ErrorText, MEMBER_STATUS, StatusBadge } from '@/components/shared/bits';
import { usePlatformMutation, useTeam } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { ROLE_HELP, ROLE_LABEL } from '@/lib/permissions';
import { relative } from '@/lib/format';
import type { CompanyRole, TeamMember } from '@/types';

const ROLES = Object.keys(ROLE_LABEL) as CompanyRole[];
type Act = { m: TeamMember; action: 'disable' | 'enable' | 'reset-mfa' } | { m: TeamMember; action: 'role'; role: CompanyRole };

export default function Team() {
  const { user } = useAuth();
  const q = useTeam();
  const [inviting, setInviting] = useState(false);
  const [act, setAct] = useState<Act | null>(null);
  const mut = usePlatformMutation(
    (a: Act) => (a.action === 'role' ? platform.updateMember(a.m.id, { role: a.role }) : platform.memberAction(a.m.id, a.action)),
    (_d, a) => (a.action === 'role' ? `${a.m.name} is now ${ROLE_LABEL[a.role]}` : a.action === 'disable' ? `${a.m.name} disabled` : a.action === 'enable' ? `${a.m.name} enabled` : `${a.m.name} will set up their authenticator again`),
  );
  useEffect(() => mut.reset(), [act]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = act && {
    role: act.action === 'role' ? { t: `Make ${act.m.name} ${ROLE_LABEL[act.role]}?`, d: `${ROLE_HELP[act.role]} They're signed out and sign in again with the new role.`, l: 'Change role', danger: false } : null,
    disable: { t: `Disable ${act.m.name}?`, d: "They're signed out everywhere and can't sign in until enabled again.", l: 'Disable', danger: true },
    enable: { t: `Enable ${act.m.name}?`, d: 'They can sign in again with their password and authenticator.', l: 'Enable', danger: false },
    'reset-mfa': { t: `Reset ${act.m.name}'s authenticator?`, d: "Their current authenticator and recovery codes stop working. They're signed out and set up a new authenticator at their next sign-in. Do this only after checking it's really them asking.", l: 'Reset', danger: true },
  }[act.action];

  return (
    <>
      <PageHeader title="Team" description="Raahi staff who can use this panel." actions={<Button onClick={() => setInviting(true)}><UserPlus /> Invite</Button>} />
      <div className="rounded-[24px] border border-line/70 bg-white">
        <QueryState query={q}>
          {(list) => {
            const owners = list.filter((m) => m.role === 'owner' && m.status === 'active').length;
            return (
              <Table label="Team">
                <THead>
                  <Th>Name</Th>
                  <Th>Role</Th>
                  <Th>Status</Th>
                  <Th>Two-step sign-in</Th>
                  <Th>Last active</Th>
                  <Th><span className="sr-only">Actions</span></Th>
                </THead>
                <tbody>
                  {list.map((m) => {
                    const lastOwner = m.role === 'owner' && m.status === 'active' && owners <= 1;
                    const self = m.id === user?.id;
                    return (
                      <Tr key={m.id}>
                        <Td>
                          <p className="font-medium">{m.name}{self && <span className="ml-1 text-xs text-ink-muted">(you)</span>}</p>
                          <p className="text-xs text-ink-muted">{m.email}</p>
                        </Td>
                        <Td>
                          <Select
                            aria-label={`Role for ${m.name}`}
                            value={m.role}
                            disabled={lastOwner || m.status === 'disabled'}
                            title={lastOwner ? "The last owner can't change role" : undefined}
                            onChange={(e) => setAct({ m, action: 'role', role: e.target.value as CompanyRole })}
                            className="h-9 w-36 text-sm"
                          >
                            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                          </Select>
                        </Td>
                        <Td><StatusBadge map={MEMBER_STATUS} value={m.status} /></Td>
                        <Td>
                          {m.mfaEnabled ? (
                            <span className="inline-flex items-center gap-1 text-sm text-ok-ink"><ShieldCheck className="size-4" aria-hidden /> On</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-sm text-ink-muted"><ShieldOff className="size-4" aria-hidden /> {m.status === 'invited' ? 'After invite' : 'Set up at next sign-in'}</span>
                          )}
                        </Td>
                        <Td className="text-ink-muted">{m.status === 'invited' ? `Invited by ${m.invitedBy ?? '—'}` : relative(m.lastActiveAt)}</Td>
                        <Td className="text-right whitespace-nowrap">
                          {m.mfaEnabled && !self && <Button size="sm" variant="ghost" onClick={() => setAct({ m, action: 'reset-mfa' })}>Reset 2FA</Button>}
                          {m.status === 'active' && !self && !lastOwner && <Button size="sm" variant="ghost" onClick={() => setAct({ m, action: 'disable' })}>Disable</Button>}
                          {m.status === 'disabled' && <Button size="sm" variant="ghost" onClick={() => setAct({ m, action: 'enable' })}>Enable</Button>}
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            );
          }}
        </QueryState>
      </div>
      <p className="mt-4 text-sm text-ink-muted">There must always be at least one owner. To change the last owner, make someone else an owner first.</p>
      <ConfirmDialog
        open={!!act}
        onClose={() => setAct(null)}
        onConfirm={() => act && mut.mutate(act, { onSuccess: () => setAct(null) })}
        loading={mut.isPending}
        title={copy?.t ?? ''}
        description={copy?.d}
        confirmLabel={copy?.l}
        tone={copy?.danger ? 'danger' : 'primary'}
      >
        <ErrorText error={mut.error} />
      </ConfirmDialog>
      <InviteDialog open={inviting} onClose={() => setInviting(false)} />
    </>
  );
}

function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CompanyRole>('support');
  const m = usePlatformMutation((b: { name: string; email: string; role: CompanyRole }) => platform.inviteMember(b), (_d, b) => `Invite sent to ${b.email}`);
  useEffect(() => {
    if (open) {
      setName('');
      setEmail('');
      setRole('support');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return (
    <Dialog open={open} onClose={onClose} title="Invite to the team" description="They get a link that works once, for 7 days. They choose a password and set up an authenticator app.">
      <div className="space-y-4">
        <Field label="Full name" htmlFor="ti-name">
          <Input id="ti-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Work email" htmlFor="ti-email" error={email && !emailOk ? 'Enter a valid email.' : undefined}>
          <Input id="ti-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Role" htmlFor="ti-role" hint={ROLE_HELP[role]}>
          <Select id="ti-role" value={role} onChange={(e) => setRole(e.target.value as CompanyRole)}>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={name.trim().length < 2 || !emailOk} loading={m.isPending} onClick={() => m.mutate({ name: name.trim(), email: email.trim(), role }, { onSuccess: onClose })}>
          Send invite
        </Button>
      </div>
    </Dialog>
  );
}
