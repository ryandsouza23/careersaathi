import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Hash, Loader2, PhoneCall, RefreshCw, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { voiceService } from '@/services/voiceService';
import { sessionService } from '@/services/sessionService';
import { cn } from '@/lib/cn';
import type { PhoneCallResponse } from '@/types/voice';

function useSecondsLeft(expiresAt: string) {
  const calc = () => Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000));
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt]);
  return left;
}

/**
 * Dial-in phone call: shows the number and the one-time code, then waits for the backend to report
 * that the agent verified the code, and moves to the live screen.
 */
export function PhoneCallPanel({ info: initial, onCancel }: { info: PhoneCallResponse; onCancel: () => void }) {
  const navigate = useNavigate();
  const [info, setInfo] = useState(initial);
  const left = useSecondsLeft(info.expiresAt);
  const expired = left === 0;

  // Poll until the agent has verified the code (the session goes in progress).
  const state = useQuery({
    queryKey: ['sessions', info.sessionId, 'voice-state', 'phone-wait'],
    queryFn: () => voiceService.sessionState(info.sessionId),
    refetchInterval: 2500,
  });
  const verified = state.data?.status === 'in_progress' || state.data?.identityVerified;
  useEffect(() => {
    if (!verified) return;
    const t = setTimeout(() => navigate(`/live/${encodeURIComponent(info.sessionId)}`), 1200);
    return () => clearTimeout(t);
  }, [verified, navigate, info.sessionId]);

  const refresh = useMutation({
    mutationFn: () => voiceService.refreshPhoneCode(info.sessionId),
    onSuccess: (data) => setInfo(data),
  });
  const cancel = useMutation({
    mutationFn: () => sessionService.end(info.sessionId),
    onSettled: onCancel,
  });

  const telHref = `tel:${info.dialNumber.replace(/[^\d+]/g, '')}`;
  const mm = String(Math.floor(left / 60));
  const ss = String(left % 60).padStart(2, '0');

  if (verified) {
    return (
      <div className="flex flex-col items-center gap-3 py-4" role="status">
        <CheckCircle2 className="size-10 text-ok-ink" />
        <p className="text-lg font-semibold">Code accepted. You're connected!</p>
        <p className="text-ink-soft">Opening your live session…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl text-left">
      {info.mock && (
        <p role="status" className="mb-4 rounded-lg bg-amber-soft p-3 text-sm text-amber-ink">{info.notice}</p>
      )}
      <ol className="space-y-5">
        <li className="flex gap-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-teal-600 text-sm font-semibold text-white">1</span>
          <div className="flex-1">
            <p className="font-medium">Call this number from any phone</p>
            <a
              href={telHref}
              className="mt-2 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-mono text-2xl font-semibold tracking-wide text-ink ring-1 ring-line hover:ring-teal-300"
            >
              <Smartphone className="size-5 text-teal-700" aria-hidden /> {info.dialNumber}
            </a>
            <p className="mt-1 text-xs text-ink-muted">On a mobile? Tap the number to call.</p>
          </div>
        </li>
        <li className="flex gap-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-teal-600 text-sm font-semibold text-white">2</span>
          <div className="flex-1">
            <p className="font-medium">When CareerSaathi asks, say or type this code</p>
            <div
              className={cn('mt-2 flex gap-1.5 sm:gap-2', expired && 'opacity-40')}
              aria-label={`Your code is ${info.code.split('').join(' ')}`}
            >
              {info.code.split('').map((d, i) => (
                <span
                  key={i}
                  className="grid h-14 w-11 place-items-center rounded-xl bg-white font-mono text-3xl font-bold text-navy-900 ring-2 ring-teal-300 sm:w-12"
                  aria-hidden
                >
                  {d}
                </span>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm" aria-live="polite">
              {expired ? (
                <span className="font-medium text-danger-ink">This code has expired.</span>
              ) : (
                <span className="text-ink-soft">
                  <Hash className="mr-1 inline size-3.5" aria-hidden />
                  Valid for <span className="font-mono font-medium text-ink">{mm}:{ss}</span> · works once
                </span>
              )}
              <button
                type="button"
                className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline disabled:opacity-50"
                onClick={() => refresh.mutate()}
                disabled={refresh.isPending}
              >
                <RefreshCw className={cn('size-3.5', refresh.isPending && 'animate-spin')} /> Get a new code
              </button>
            </div>
          </div>
        </li>
        <li className="flex gap-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-teal-600 text-sm font-semibold text-white">3</span>
          <div className="flex-1">
            <p className="font-medium">Talk to CareerSaathi</p>
            <p className="text-sm text-ink-soft">Keep this page open. It switches to your live session as soon as your code is accepted.</p>
          </div>
        </li>
      </ol>

      <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 ring-1 ring-line">
        <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
          <Loader2 className="size-4 animate-spin text-teal-700" aria-hidden /> Waiting for your call…
        </span>
        <Button variant="outline" size="sm" onClick={() => cancel.mutate()} loading={cancel.isPending}>
          Cancel
        </Button>
      </div>
      {refresh.isError && <p className="mt-2 text-sm text-danger-ink">{(refresh.error as Error).message}</p>}
      <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-muted">
        <PhoneCall className="size-3.5" aria-hidden /> The code proves it's you. Never share it with anyone.
      </p>
    </div>
  );
}
