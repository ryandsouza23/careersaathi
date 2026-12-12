import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { ErrorText } from '@/components/shared/bits';
import { useAuth } from '@/app/auth';
import { auth } from '@/services/platform';
import type { LoginStep, MfaVerifyResult } from '@/types';
import { AuthLayout } from './AuthLayout';
import { EnrolStep, MfaStep, RecoveryCodesStep } from './Mfa';

export default function SignIn() {
  const { status, signedIn, endedReason } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [step, setStep] = useState<LoginStep | null>(null);
  const [result, setResult] = useState<MfaVerifyResult | null>(null);

  useEffect(() => {
    if (status === 'signedIn' && !result) navigate('/', { replace: true });
  }, [status, result, navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setStep(await auth.login(email.trim(), password));
      setPassword('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const done = (r: MfaVerifyResult) => {
    if (r.recoveryCodes?.length) setResult(r);
    else {
      signedIn(r.user);
      navigate('/', { replace: true });
    }
  };
  const restart = () => {
    setStep(null);
    setError(null);
  };

  if (result?.recoveryCodes)
    return (
      <AuthLayout title="Save your recovery codes" description="Your authenticator app is set up.">
        <RecoveryCodesStep
          codes={result.recoveryCodes}
          onContinue={() => {
            signedIn(result.user);
            navigate('/', { replace: true });
          }}
        />
      </AuthLayout>
    );
  if (step?.step === 'enrol')
    return (
      <AuthLayout title="Set up two-step sign-in" description="Raahi Ops needs a code from an authenticator app every time you sign in.">
        <EnrolStep challengeId={step.challengeId} onDone={done} />
      </AuthLayout>
    );
  if (step?.step === 'mfa')
    return (
      <AuthLayout title="Enter your code" description="Open your authenticator app.">
        <MfaStep challengeId={step.challengeId} onDone={done} onRestart={restart} />
      </AuthLayout>
    );

  return (
    <AuthLayout title="Sign in">
      {endedReason && <p className="mb-5 rounded-lg bg-info-soft p-3 text-sm text-info-ink" role="status">{endedReason}</p>}
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!email.trim() || !password}>
          Continue
        </Button>
      </form>
    </AuthLayout>
  );
}
