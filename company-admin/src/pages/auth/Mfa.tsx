import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Checkbox, downloadText } from '@/components/ui/admin';
import { LoadingBlock } from '@/components/shared/States';
import { ErrorText } from '@/components/shared/bits';
import { auth } from '@/services/platform';
import type { MfaSetup, MfaVerifyResult } from '@/types';

/** 6-digit code input: digits only, numeric keyboard, one-time-code autofill. */
export function CodeInput({ value, onChange, id = 'code', autoFocus = true }: { value: string; onChange: (v: string) => void; id?: string; autoFocus?: boolean }) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      autoFocus={autoFocus}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      className="text-center font-mono text-2xl tracking-[0.5em]"
      placeholder="••••••"
    />
  );
}

/** Asks for the 6-digit code (or a recovery code) after the password. */
export function MfaStep({ challengeId, onDone, onRestart }: { challengeId: string; onDone: (r: MfaVerifyResult) => void; onRestart: () => void }) {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(recovery ? await auth.recovery(challengeId, code.trim()) : await auth.mfaVerify(challengeId, code));
    } catch (err) {
      setError(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {recovery ? (
        <Field label="Recovery code" htmlFor="recovery" hint="One of the 10 codes you saved when you set up your authenticator. Each works once.">
          <Input id="recovery" autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} placeholder="abcd-efgh" className="font-mono" />
        </Field>
      ) : (
        <Field label="6-digit code from your authenticator app" htmlFor="code">
          <CodeInput value={code} onChange={setCode} />
        </Field>
      )}
      <ErrorText error={error} />
      <Button type="submit" className="w-full" size="lg" loading={busy} disabled={recovery ? code.trim().length < 6 : code.length !== 6}>
        Verify
      </Button>
      <div className="flex justify-between text-sm">
        <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => (setRecovery((v) => !v), setCode(''), setError(null))}>
          {recovery ? 'Use the authenticator app' : 'Use a recovery code'}
        </button>
        <button type="button" className="text-ink-muted hover:underline" onClick={onRestart}>
          Start again
        </button>
      </div>
    </form>
  );
}

/** First sign-in: scan a QR code (or type the key), confirm with a code. */
export function EnrolStep({ challengeId, onDone }: { challengeId: string; onDone: (r: MfaVerifyResult) => void }) {
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    auth
      .mfaSetup(challengeId)
      .then(async (s) => {
        setSetup(s);
        setQr(await QRCode.toDataURL(s.otpauthUrl, { margin: 1, width: 200, color: { dark: '#14283f', light: '#ffffff' } }));
      })
      .catch(setError);
  }, [challengeId]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await auth.mfaVerify(challengeId, code));
    } catch (err) {
      setError(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  if (!setup) return error ? <ErrorText error={error} /> : <LoadingBlock />;
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <ol className="space-y-4 text-sm text-ink-soft">
        <li>
          <span className="font-medium text-ink">1. Scan this code</span> with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or similar).
          <div className="mt-3 flex justify-center">
            {qr && <img src={qr} alt="QR code for your authenticator app" width={200} height={200} className="rounded-xl border border-line" />}
          </div>
        </li>
        <li>
          <span className="font-medium text-ink">Can't scan?</span> Type this key into the app instead:
          <code className="mt-2 block rounded-lg bg-canvas px-3 py-2 text-center font-mono text-sm tracking-wider text-ink select-all">{setup.secret}</code>
        </li>
        <li>
          <span className="font-medium text-ink">2. Enter the 6-digit code</span> the app shows.
        </li>
      </ol>
      <CodeInput value={code} onChange={setCode} autoFocus={false} />
      <ErrorText error={error} />
      <Button type="submit" className="w-full" size="lg" loading={busy} disabled={code.length !== 6}>
        Confirm and continue
      </Button>
    </form>
  );
}

/** Shows the 10 recovery codes once. The person must confirm they've saved them. */
export function RecoveryCodesStep({ codes, onContinue }: { codes: string[]; onContinue: () => void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      /* clipboard blocked: the person can download instead */
    }
  };
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft">
        If you lose your phone, each of these codes lets you sign in once. <strong>We won't show them again.</strong> Keep them somewhere safe, like a password manager.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-canvas p-4 font-mono text-sm" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c} className="text-center">{c}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="outline" className="flex-1" onClick={() => downloadText('raahi-ops-recovery-codes.txt', `Raahi Ops recovery codes\nEach code works once.\n\n${text}\n`, 'text/plain')}>
          <Download /> Download
        </Button>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Checkbox checked={saved} onChange={setSaved} label="I've saved my recovery codes" />
        I've saved my recovery codes
      </label>
      <Button className="w-full" size="lg" disabled={!saved} onClick={onContinue}>
        Continue
      </Button>
    </div>
  );
}
