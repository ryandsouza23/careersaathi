import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Headphones,
  Languages,
  Laptop,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Timer,
} from 'lucide-react';
import { PhoneCallPanel } from '@/components/call/PhoneCallPanel';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { ErrorState } from '@/components/shared/States';
import { useStudentId } from '@/hooks/useAuth';
import { useStudent } from '@/hooks/useStudents';
import { useVoiceCall } from '@/hooks/useVoiceCall';
import { voiceService } from '@/services/voiceService';
import { sessionService } from '@/services/sessionService';
import { ApiError } from '@/services/api';
import { env } from '@/lib/env';
import { firstName } from '@/utils/text';
import type { PhoneCallResponse, RequestCallResponse } from '@/types/voice';
import { cn } from '@/lib/cn';

type MicPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

function useMicPermission(): MicPermission {
  const [state, setState] = useState<MicPermission>('unknown');
  useEffect(() => {
    let status: PermissionStatus | null = null;
    const update = () => status && setState(status.state as MicPermission);
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((s) => {
        status = s;
        update();
        s.addEventListener('change', update);
      })
      .catch(() => setState('unknown'));
    return () => status?.removeEventListener('change', update);
  }, []);
  return state;
}

export default function RequestCall() {
  const studentId = useStudentId();
  const student = useStudent(studentId);
  const voice = useVoiceCall();
  const navigate = useNavigate();
  const mic = useMicPermission();
  const [joinInfo, setJoinInfo] = useState<RequestCallResponse | null>(null);
  const [phoneInfo, setPhoneInfo] = useState<PhoneCallResponse | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [mode, setMode] = useState<'web' | 'phone'>('web');

  const request = useMutation({
    mutationFn: () => voiceService.requestCall(studentId),
    onSuccess: (data) => setJoinInfo(data),
  });
  const requestPhone = useMutation({
    mutationFn: () => voiceService.requestPhoneCall(studentId),
    onSuccess: (data) => setPhoneInfo(data),
  });
  const active = mode === 'phone' ? requestPhone : request;
  // 409 CALL_IN_PROGRESS carries the session that is still running.
  const busySessionId =
    active.error instanceof ApiError && active.error.code === 'CALL_IN_PROGRESS'
      ? (active.error.details?.sessionId as string | undefined)
      : undefined;
  // 429 CALL_COOLDOWN: a short break after a call was ended for repeated misuse.
  const coolingDown = active.error instanceof ApiError && active.error.code === 'CALL_COOLDOWN';
  const endBusy = useMutation({
    mutationFn: (sessionId: string) => sessionService.end(sessionId),
    onSuccess: () => {
      voice.reset();
      active.mutate();
    },
  });
  const startOver = () => {
    setJoinInfo(null);
    setPhoneInfo(null);
    request.reset();
    requestPhone.reset();
    setChoosing(true);
  };

  const inCall = voice.sessionId && ['requesting_microphone', 'connecting', 'connected', 'reconnecting'].includes(voice.phase);

  const join = () => {
    if (!joinInfo) return;
    // join() is started inside this click so the browser allows microphone + audio playback.
    void voice.join(joinInfo);
    navigate(`/live/${encodeURIComponent(joinInfo.sessionId)}`);
  };

  const s = student.data;
  const step = phoneInfo
    ? 'phone'
    : joinInfo
      ? 'ready'
      : active.isPending
        ? 'requesting'
        : active.isError
          ? 'error'
          : choosing
            ? 'choose'
            : 'idle';

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Request a Call" description="Talk to CareerSaathi in your browser or from your phone." />

      {student.isError ? (
        <Card><ErrorState error={student.error} onRetry={() => student.refetch()} /></Card>
      ) : (
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="bg-mint-50 px-6 py-8 text-center sm:px-10">
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-teal-600 text-white shadow-lg shadow-teal-600/25">
                {step === 'ready' ? <CheckCircle2 className="size-8" /> : step === 'phone' ? <Smartphone className="size-7" /> : <PhoneCall className="size-7" />}
              </div>
              {s ? (
                <h2 className="mt-5 text-2xl font-semibold">
                  {step === 'ready'
                    ? 'Your session is ready'
                    : step === 'phone'
                      ? 'Call CareerSaathi from your phone'
                      : step === 'choose' || step === 'requesting' || step === 'error'
                        ? 'How would you like to talk?'
                        : `Ready to talk, ${firstName(s.name)}?`}
                </h2>
              ) : (
                <Skeleton className="mx-auto mt-5 h-8 w-64" />
              )}
              <p className="mx-auto mt-2 max-w-md text-ink-soft">
                {step === 'ready'
                  ? 'Press Join call. Your browser may ask to use your microphone — choose Allow.'
                  : step === 'phone'
                    ? 'Use the code below so CareerSaathi knows it is you.'
                    : step === 'choose' || step === 'requesting' || step === 'error'
                      ? 'Both work the same way. Your summary appears here afterwards.'
                      : "It's a friendly conversation about what you enjoy, not a test. You can stop whenever you like."}
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 ring-1 ring-line">
                  <Languages className="size-4 text-teal-700" /> {s?.preferredLanguage ?? 'English'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 ring-1 ring-line">
                  <Timer className="size-4 text-teal-700" /> About 10–15 minutes
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 ring-1 ring-line">
                  <ShieldCheck className="size-4 text-teal-700" /> Signed in as you
                </span>
              </div>

              <div className="mt-8" aria-live="polite">
                {inCall ? (
                  <Link to={`/live/${encodeURIComponent(voice.sessionId!)}`} className={buttonClasses('primary', 'lg')}>
                    <PhoneCall /> Return to your call
                  </Link>
                ) : step === 'phone' && phoneInfo ? (
                  <PhoneCallPanel info={phoneInfo} onCancel={startOver} />
                ) : step === 'ready' ? (
                  <div className="flex flex-col items-center gap-3">
                    {joinInfo?.mock && (
                      <p role="status" className="max-w-md rounded-lg bg-amber-soft p-3 text-sm text-amber-ink">
                        {joinInfo.notice || 'Test call: the server is in mock mode, so no voice agent will join.'}
                      </p>
                    )}
                    <Button size="lg" onClick={join} className="min-w-48">
                      <Phone /> Join call
                    </Button>
                    <button type="button" className="text-sm text-ink-muted hover:text-ink" onClick={startOver}>
                      Cancel
                    </button>
                  </div>
                ) : step === 'idle' ? (
                  <Button size="lg" onClick={() => setChoosing(true)} disabled={!s} className="min-w-48">
                    <Phone /> Request a Call
                  </Button>
                ) : (
                  <div className="mx-auto max-w-xl">
                    <div role="radiogroup" aria-label="How would you like to talk?" className="grid gap-3 text-left sm:grid-cols-2">
                      {(
                        [
                          ['web', Laptop, 'In this browser', "Use your computer's or phone's microphone. Headphones help."],
                          ['phone', Smartphone, 'From a phone', 'Call a number and enter a one-time code. No internet needed during the call.'],
                        ] as const
                      ).map(([value, Icon, title, text]) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={mode === value}
                          onClick={() => setMode(value)}
                          className={cn(
                            'flex gap-3 rounded-2xl bg-white p-4 text-left ring-1 transition-shadow',
                            mode === value ? 'ring-2 ring-teal-600 shadow-card' : 'ring-line hover:ring-teal-300',
                          )}
                        >
                          <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', mode === value ? 'bg-teal-600 text-white' : 'bg-mint-100 text-teal-700')}>
                            <Icon className="size-5" aria-hidden />
                          </span>
                          <span>
                            <span className="block font-semibold">{title}</span>
                            <span className="mt-0.5 block text-sm text-ink-soft">{text}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="mt-5 flex flex-col items-center gap-2">
                      <Button
                        size="lg"
                        onClick={() => active.mutate()}
                        loading={active.isPending}
                        disabled={!s || (mode === 'web' && mic === 'denied')}
                        className="min-w-48"
                      >
                        {active.isPending ? 'Setting up your session…' : mode === 'phone' ? (<><Smartphone /> Get my code</>) : (<><Phone /> Continue</>)}
                      </Button>
                      <button type="button" className="text-sm text-ink-muted hover:text-ink" onClick={() => setChoosing(false)}>
                        Back
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {active.isError && busySessionId && (
                <div role="alert" className="mx-auto mt-5 max-w-md rounded-lg bg-amber-soft p-4 text-left text-sm text-amber-ink">
                  <p className="font-medium">You already have a call in progress.</p>
                  <p className="mt-0.5">You can go back to it, or end it and start a new one.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link to={`/live/${encodeURIComponent(busySessionId)}`} className={buttonClasses('outline', 'sm', 'bg-white')}>
                      Open that call
                    </Link>
                    <Button size="sm" loading={endBusy.isPending} onClick={() => endBusy.mutate(busySessionId)}>
                      End it and start a new one
                    </Button>
                  </div>
                </div>
              )}
              {active.isError && coolingDown && (
                <div role="status" className="mx-auto mt-5 max-w-md rounded-lg bg-amber-soft p-4 text-left text-sm text-amber-ink">
                  <p className="font-medium">{(active.error as Error).message}</p>
                  <p className="mt-0.5">Take a breather. CareerSaathi will be happy to talk when you're ready.</p>
                </div>
              )}
              {active.isError && !busySessionId && !coolingDown && (
                <div role="alert" className="mx-auto mt-5 flex max-w-md items-start gap-2 rounded-lg bg-danger-soft p-3 text-left text-sm text-danger-ink">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <p className="font-medium">We couldn't start your session.</p>
                    <p>{(active.error as Error).message}</p>
                    <button type="button" className="mt-1 inline-flex items-center gap-1 font-medium underline" onClick={() => active.mutate()}>
                      <RefreshCw className="size-3.5" /> Try again
                    </button>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Microphone guidance (browser calls) */}
          {step !== 'phone' && mode === 'web' && (
          <Card>
            <CardBody className="grid gap-5 sm:grid-cols-3">
              <div className="flex gap-3">
                {mic === 'denied' ? <MicOff className="size-5 shrink-0 text-danger-ink" /> : <Mic className="size-5 shrink-0 text-teal-700" />}
                <div>
                  <p className="font-medium">Microphone</p>
                  {mic === 'denied' ? (
                    <p className="text-sm text-danger-ink">
                      Blocked. Click the lock icon in your browser's address bar, allow the microphone, then reload this page.
                    </p>
                  ) : mic === 'granted' ? (
                    <p className="text-sm text-ink-muted">Allowed — you're all set.</p>
                  ) : (
                    <p className="text-sm text-ink-muted">Your browser will ask for permission. Choose “Allow”.</p>
                  )}
                </div>
              </div>
              <div className="flex gap-3">
                <Headphones className="size-5 shrink-0 text-teal-700" />
                <div>
                  <p className="font-medium">Use headphones</p>
                  <p className="text-sm text-ink-muted">They reduce echo and help CareerSaathi hear you clearly.</p>
                </div>
              </div>
              <div className="flex gap-3">
                <ShieldCheck className="size-5 shrink-0 text-teal-700" />
                <div>
                  <p className="font-medium">Private by default</p>
                  <p className="text-sm text-ink-muted">Your school sees the date and duration, and only summaries you share.</p>
                </div>
              </div>
            </CardBody>
          </Card>
          )}
          {env.useMock && (
            <p className="text-center text-xs text-amber-ink">Mock mode: no real voice room is joined; the live screen replays a scripted, labelled event stream.</p>
          )}
        </div>
      )}
    </div>
  );
}
