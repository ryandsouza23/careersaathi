import { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { InlineError } from '@/components/ui/admin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { env } from '@/lib/env';
import { t } from '@/strings';
import type { AuthUser } from '@/types/api';

type Step = { kind: 'email' } | { kind: 'otp'; challengeId: string; maskedEmail: string } | { kind: '2fa'; challengeId: string };

const message = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

/** Staff sign-in: email → 6-digit code → (school admins and Raahi team) authenticator code. */
export function StaffSignIn({ onSignedIn }: { onSignedIn: (u: AuthUser, token?: string) => void }) {
  const [step, setStep] = useState<Step>({ kind: 'email' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!wait) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new ApiError(t.errors.email(email || ' '), 400, 'VALIDATION_ERROR');
      const r = await adminService.requestOtp(email.trim());
      setCode('');
      setWait(30);
      setStep({ kind: 'otp', challengeId: r.challengeId, maskedEmail: r.maskedEmail });
    });

  const verify = () =>
    run(async () => {
      if (step.kind === 'email') return;
      if (!/^\d{6}$/.test(code)) throw new ApiError(step.kind === 'otp' ? 'Enter the 6-digit code from your email.' : 'Enter the 6-digit code from your authenticator app.', 400, 'INVALID_CODE');
      const r = step.kind === 'otp' ? await adminService.verifyOtp(step.challengeId, code) : await adminService.verify2fa(step.challengeId, code);
      if (r.twoFactorRequired && r.challengeId) {
        setCode('');
        setStep({ kind: '2fa', challengeId: r.challengeId });
        return;
      }
      if (r.user) onSignedIn(r.user, r.token);
    });

  const codeField = (label: string, id: string) => (
    <Field label={label} htmlFor={id}>
      <Input
        id={id}
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className="h-14 text-center font-mono text-2xl tracking-[0.5em]"
        aria-invalid={!!error}
        placeholder="••••••"
      />
    </Field>
  );

  return (
    <div className="mt-6">
      {step.kind === 'email' && (
        <form
          className="space-y-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            sendCode();
          }}
        >
          <InlineError>{error}</InlineError>
          <Field label={t.auth.email} htmlFor="staff-email" hint={t.auth.emailHint}>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input id="staff-email" type="email" autoComplete="email" inputMode="email" placeholder="name@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" aria-invalid={!!error} />
            </div>
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            {t.auth.sendCode}
          </Button>
        </form>
      )}

      {step.kind !== 'email' && (
        <form
          className="space-y-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            verify();
          }}
        >
          <div className="flex items-start gap-3 rounded-2xl bg-mint-50 p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-teal-700 shadow-card">
              {step.kind === 'otp' ? <KeyRound className="size-[18px]" /> : <ShieldCheck className="size-[18px]" />}
            </span>
            <div>
              <p className="font-medium">{step.kind === 'otp' ? t.auth.codeTitle : t.auth.twoFaTitle}</p>
              <p className="mt-0.5 text-sm text-ink-muted">{step.kind === 'otp' ? t.auth.codeSent(step.maskedEmail) : t.auth.twoFaBody}</p>
            </div>
          </div>
          <InlineError>{error}</InlineError>
          {codeField(step.kind === 'otp' ? t.auth.code : t.auth.twoFaCode, step.kind === 'otp' ? 'otp' : 'totp')}
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            {t.auth.verify}
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <button
              type="button"
              onClick={() => {
                setStep({ kind: 'email' });
                setError(null);
              }}
              className="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
            >
              <ArrowLeft className="size-4" aria-hidden /> {t.auth.changeEmail}
            </button>
            {step.kind === 'otp' &&
              (wait > 0 ? (
                <span className="text-ink-muted" aria-live="polite">{t.auth.resendIn(wait)}</span>
              ) : (
                <button type="button" onClick={sendCode} className="font-medium text-teal-700 hover:underline">
                  {t.auth.resend}
                </button>
              ))}
          </div>
          {env.useMock && <p className="text-xs text-amber-ink">{t.auth.mockHint}</p>}
        </form>
      )}
    </div>
  );
}
