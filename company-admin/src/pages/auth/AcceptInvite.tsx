import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { LoadingBlock } from '@/components/shared/States';
import { ErrorText } from '@/components/shared/bits';
import { useAuth } from '@/app/auth';
import { auth } from '@/services/platform';
import { ROLE_HELP, ROLE_LABEL } from '@/lib/permissions';
import { cn } from '@/lib/cn';
import type { LoginStep, MfaVerifyResult } from '@/types';
import { AuthLayout } from './AuthLayout';
import { EnrolStep, RecoveryCodesStep } from './Mfa';

/** Rough strength hint; the backend only enforces 12+ characters. */
export function passwordStrength(p: string) {
  if (p.length < 12) return { score: 0, label: `At least 12 characters (${p.length} so far)` };
  let s = 1;
  if (p.length >= 16) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return { score: s, label: ['', 'OK', 'Good', 'Strong', 'Very strong'][s] };
}

export function StrengthHint({ password }: { password: string }) {
  const s = passwordStrength(password);
  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full', s.score >= i ? (s.score >= 3 ? 'bg-ok-ink' : 'bg-amber-500') : 'bg-navy-100')} />
        ))}
      </div>
      <p className="mt-1 text-xs text-ink-muted">{s.label}. A long phrase of several words is easiest to remember.</p>
    </div>
  );
}

export default function AcceptInvite() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { signedIn } = useAuth();
  const invite = useQuery({ queryKey: ['invite', token], queryFn: () => auth.invite(token), retry: false });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [step, setStep] = useState<LoginStep | null>(null);
  const [result, setResult] = useState<MfaVerifyResult | null>(null);
  useEffect(() => setError(null), [password, confirm]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError(new Error('The two passwords are different.'));
    setBusy(true);
    try {
      setStep(await auth.acceptInvite(token, name.trim(), password));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (invite.isPending) return <AuthLayout title="Accept your invite"><LoadingBlock /></AuthLayout>;
  if (invite.isError)
    return (
      <AuthLayout title="This link doesn't work">
        <p className="text-sm text-ink-soft">{(invite.error as Error).message || 'The invite has expired or was already used.'} Ask an owner to send a new invite.</p>
        <Link to="/sign-in" className={cn(buttonClasses('outline'), 'mt-6 w-full')}>Go to sign in</Link>
      </AuthLayout>
    );
  if (result?.recoveryCodes)
    return (
      <AuthLayout title="Save your recovery codes" description="Your account is ready.">
        <RecoveryCodesStep codes={result.recoveryCodes} onContinue={() => (signedIn(result.user), navigate('/', { replace: true }))} />
      </AuthLayout>
    );
  if (step)
    return (
      <AuthLayout title="Set up two-step sign-in" description="Raahi Ops needs a code from an authenticator app every time you sign in.">
        <EnrolStep challengeId={step.challengeId} onDone={(r) => (r.recoveryCodes ? setResult(r) : (signedIn(r.user), navigate('/', { replace: true })))} />
      </AuthLayout>
    );

  const inv = invite.data;
  const ok = name.trim().length > 1 && password.length >= 12 && confirm.length > 0;
  return (
    <AuthLayout
      title="Accept your invite"
      description={
        <>
          {inv.invitedBy} invited <strong>{inv.email}</strong> as <strong>{ROLE_LABEL[inv.role]}</strong>. {ROLE_HELP[inv.role]}
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Your full name" htmlFor="name">
          <Input id="name" autoComplete="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Choose a password" htmlFor="password">
          <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="pw-hint" />
          <div id="pw-hint">
            <StrengthHint password={password} />
          </div>
        </Field>
        <Field label="Type it again" htmlFor="confirm">
          <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!ok}>
          Continue
        </Button>
      </form>
    </AuthLayout>
  );
}
