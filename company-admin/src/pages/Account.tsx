import { useState, type FormEvent } from 'react';
import { LogOut } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/admin';
import { KeyValue } from '@/components/ui/misc';
import { ErrorText, Section } from '@/components/shared/bits';
import { useAuth } from '@/app/auth';
import { auth } from '@/services/platform';
import { useToast } from '@/components/ui/toast';
import { ROLE_HELP, ROLE_LABEL } from '@/lib/permissions';
import { StrengthHint } from './auth/AcceptInvite';

export default function Account() {
  const { user, signOut } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [everywhere, setEverywhere] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next !== confirm) return setError(new Error('The two new passwords are different.'));
    setBusy(true);
    try {
      await auth.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      toast('Password changed', { body: 'Other devices stay signed in until you sign out everywhere.' });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  if (!user) return null;
  return (
    <>
      <PageHeader title="My account" />
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title="Your details">
          <dl className="grid gap-4 px-6 pb-6 sm:grid-cols-2">
            <KeyValue label="Name">{user.name}</KeyValue>
            <KeyValue label="Email">{user.email}</KeyValue>
            <KeyValue label="Role">{ROLE_LABEL[user.role]}</KeyValue>
            <KeyValue label="Two-step sign-in">On (authenticator app)</KeyValue>
          </dl>
          <p className="border-t border-line px-6 py-4 text-sm text-ink-muted">{ROLE_HELP[user.role]} To change your role or reset your authenticator, ask an owner.</p>
        </Section>
        <Section title="Change password">
          <form onSubmit={submit} className="space-y-4 px-6 pb-6" noValidate>
            <Field label="Current password" htmlFor="cur">
              <Input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
            <Field label="New password" htmlFor="new">
              <Input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
              <StrengthHint password={next} />
            </Field>
            <Field label="Type the new password again" htmlFor="new2">
              <Input id="new2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            <ErrorText error={error} />
            <Button type="submit" loading={busy} disabled={!current || next.length < 12 || !confirm}>Change password</Button>
          </form>
        </Section>
        <Section title="Sign out everywhere" description="Ends every session on every device, including this one. Use it if you lost a device or think someone else signed in.">
          <div className="px-6 pb-6">
            <Button variant="outline" onClick={() => setEverywhere(true)}>
              <LogOut /> Sign out everywhere
            </Button>
          </div>
        </Section>
      </div>
      <ConfirmDialog
        open={everywhere}
        onClose={() => setEverywhere(false)}
        onConfirm={() => signOut({ everywhere: true, reason: 'You signed out on every device.' })}
        title="Sign out everywhere?"
        description="You'll need your password and authenticator code to sign in again."
        confirmLabel="Sign out everywhere"
        tone="danger"
      />
    </>
  );
}
