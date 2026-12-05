import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  Brain,
  CheckCircle2,
  FileText,
  Heart,
  Languages,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserPen,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { Button, buttonClasses } from '@/components/ui/button';
import { Badge, Chip } from '@/components/ui/badge';
import { Progress, Skeleton } from '@/components/ui/misc';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { ActivityIndicator } from '@/components/session/ActivityIndicator';
import { LiveTranscript } from '@/components/transcript/LiveTranscript';
import { AcademicHighlights } from '@/components/profile/AcademicRecordsTable';
import { useLiveSession } from '@/hooks/useLiveSession';
import { sessionService } from '@/services/sessionService';
import { SupportCard } from '@/components/safety/SupportCard';
import { useVoiceCall } from '@/hooks/useVoiceCall';
import { useAcademicRecords, useStudent, useStudentInterests } from '@/hooks/useStudents';
import { useAuth } from '@/hooks/useAuth';
import { formatStudentId, firstName } from '@/utils/text';
import { formatTimer } from '@/utils/formatDuration';
import { formatClock } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import type { CallStatus } from '@/types/voice';

type Display = CallStatus;

const DISPLAY: Record<Display, { label: string; tone: string; dot: string; description: string }> = {
  initializing: { label: 'Initializing', tone: 'bg-navy-100 text-navy-800', dot: 'bg-navy-700', description: 'Preparing your session…' },
  requesting_microphone: { label: 'Requesting microphone', tone: 'bg-info-soft text-info-ink', dot: 'bg-info-ink', description: 'Allow microphone access in your browser.' },
  connecting: { label: 'Connecting', tone: 'bg-info-soft text-info-ink', dot: 'bg-info-ink', description: 'Joining the voice session…' },
  connected: { label: 'Connected', tone: 'bg-ok-soft text-ok-ink', dot: 'bg-ok-ink', description: 'Connected to CareerSaathi.' },
  listening: { label: 'Listening', tone: 'bg-mint-100 text-teal-800', dot: 'bg-teal-600', description: 'CareerSaathi is listening.' },
  thinking: { label: 'Thinking', tone: 'bg-amber-soft text-amber-ink', dot: 'bg-amber-500', description: 'CareerSaathi is thinking.' },
  speaking: { label: 'Speaking', tone: 'bg-teal-600 text-white', dot: 'bg-white', description: 'CareerSaathi is speaking.' },
  reconnecting: { label: 'Reconnecting', tone: 'bg-amber-soft text-amber-ink', dot: 'bg-amber-500', description: 'Connection dropped — reconnecting…' },
  ended: { label: 'Call ended', tone: 'bg-navy-100 text-navy-800', dot: 'bg-navy-700', description: 'Preparing your summary…' },
  summary_ready: { label: 'Summary ready', tone: 'bg-ok-soft text-ok-ink', dot: 'bg-ok-ink', description: 'Your session summary is ready.' },
  failed: { label: 'Call failed', tone: 'bg-danger-soft text-danger-ink', dot: 'bg-danger-ink', description: 'The call could not continue.' },
};

const ACTIVE: Display[] = ['connected', 'listening', 'thinking', 'speaking'];

function Panel({ title, icon, action, children, className }: { title: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-3xl bg-white p-5 ring-1 ring-line/70', className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-wide text-ink-muted uppercase [&_svg]:size-4 [&_svg]:text-teal-700">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export default function LiveSession() {
  const { sessionId = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const voice = useVoiceCall();
  const { state, realtime, meta } = useLiveSession(sessionId);

  const studentId = meta.data?.studentId ?? user?.studentId ?? '';
  const student = useStudent(studentId);
  const interests = useStudentInterests(studentId);
  const records = useAcademicRecords(studentId);

  const voiceHere = voice.sessionId === sessionId;

  /**
   * The state shown on screen. Every branch comes from a real signal:
   * the LiveKit connection (voice.phase), the agent's published state (lk.agent.state),
   * or backend call_status events / polled session status.
   */
  const display: Display = useMemo(() => {
    if (voiceHere && voice.phase === 'failed') return 'failed';
    if (state.callStatus === 'summary_ready' || state.summaryReady) return 'summary_ready';
    if (state.callStatus === 'ended' || state.callStatus === 'failed') return state.callStatus;
    if (voiceHere && voice.phase === 'ended') return 'ended';
    if (voiceHere && voice.phase === 'requesting_microphone') return 'requesting_microphone';
    if (voiceHere && voice.phase === 'connecting') return 'connecting';
    if (voiceHere && voice.phase === 'reconnecting') return 'reconnecting';
    const agent = voiceHere ? voice.agentState : null;
    if (agent === 'listening' || agent === 'thinking' || agent === 'speaking') return agent;
    if (state.callStatus) return state.callStatus;
    if (voiceHere && voice.phase === 'connected') return 'connected';
    return 'initializing';
  }, [voiceHere, voice.phase, voice.agentState, state.callStatus, state.summaryReady]);

  const isLive = ACTIVE.includes(display);
  const isPhone = meta.data?.channel === 'phone';
  const endedForMisuse = state.statusReason === 'ended_for_misuse' || meta.data?.endReason === 'ended_for_misuse';

  // The backend ended the call (e.g. after repeated misuse, or the provider reported the end):
  // disconnect this browser too, so the student isn't left in an empty "listening" call.
  useEffect(() => {
    const backendEnded = state.callStatus === 'ended' || state.callStatus === 'failed' || state.callStatus === 'summary_ready';
    if (voiceHere && backendEnded && ['connecting', 'connected', 'reconnecting'].includes(voice.phase)) {
      void voice.leave();
    }
  }, [voiceHere, state.callStatus, voice]);
  const isOver = display === 'ended' || display === 'summary_ready' || display === 'failed';

  // Post-call summary state from the backend (polled): lets the screen stop waiting when it failed.
  const pipeline = meta.data?.pipelineStatus;
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const retrySummary = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      await sessionService.regenerateSummary(sessionId);
      navigate(`/student/sessions/${encodeURIComponent(sessionId)}`);
    } catch (e) {
      const notReady = e instanceof Error && /not ready/i.test(e.message);
      setRetryError(
        notReady && isPhone
          ? 'Still fetching the conversation from your phone call. Please check again in a minute.'
          : (e as Error)?.message || 'Still not ready. Please try again in a minute.',
      );
    } finally {
      setRetrying(false);
      void meta.refetch();
    }
  };

  const startIso = state.connectedAt ?? meta.data?.startedAt;
  const endIso = state.endedAt ?? meta.data?.endedAt;
  const now = useNow(!!startIso && !isOver);
  const elapsed = startIso ? ((isOver && endIso ? Date.parse(endIso) : now) - Date.parse(startIso)) / 1000 : null;

  const s = student.data;
  const studentLabel = s ? firstName(s.name) : 'Student';
  const d = DISPLAY[display];
  const hobbies = interests.data?.hobbies?.length ? interests.data.hobbies : s?.interests ?? [];
  const completion = s?.profileCompletion ?? (s?.profileStatus === 'completed' ? 100 : 0);

  const endCall = async () => {
    await voice.leave();
  };

  const transcriptLabel =
    state.transcriptKind === 'post_call' ? 'Post-call transcript' : isLive ? 'Live transcript' : 'Transcript';

  return (
    <div className="flex min-h-dvh flex-col bg-canvas lg:h-dvh">
      {/* ---------- Top bar ---------- */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-4 py-3 sm:px-6">
        <Link to="/student" className="flex items-center gap-2 text-ink-muted hover:text-ink" aria-label="Back to dashboard">
          <ArrowLeft className="size-4" />
          <Logo className="hidden sm:flex" />
        </Link>

        <div className="flex items-center gap-3">
          {isLive ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-danger-ink px-3 py-1 text-xs font-bold tracking-widest text-white">
              <span className="size-2 animate-pulse-dot rounded-full bg-white" aria-hidden /> LIVE
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-navy-100 px-3 py-1 text-xs font-bold tracking-widest text-navy-800">
              {isOver ? 'ENDED' : 'NOT LIVE'}
            </span>
          )}
          <span className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium', d.tone)} aria-live="polite">
            <span className={cn('size-2 rounded-full', d.dot, isLive && 'animate-pulse-dot')} aria-hidden />
            {d.label}
          </span>
          {elapsed != null && (
            <span className="font-mono text-lg font-semibold tabular-nums" aria-label="Call duration">
              {formatTimer(elapsed)}
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          {voice.isMock && voiceHere && <Badge tone="amber">Mock — no audio</Badge>}
          <span
            className={cn('hidden items-center gap-1.5 text-xs md:inline-flex', realtime === 'open' ? 'text-ok-ink' : 'text-amber-ink')}
            title="Connection to the CareerSaathi event stream"
          >
            {realtime === 'open' ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
            {realtime === 'open' ? 'Live updates on' : realtime === 'unauthorized' ? 'Not authorised' : 'Reconnecting updates…'}
          </span>
          {voiceHere && !isOver && voice.phase !== 'failed' && (
            <>
              <Button
                variant="outline"
                size="icon"
                onClick={() => voice.toggleMic()}
                aria-pressed={!voice.micEnabled}
                aria-label={voice.micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                disabled={voice.phase !== 'connected'}
              >
                {voice.micEnabled ? <Mic /> : <MicOff className="text-danger-ink" />}
              </Button>
              <Button variant="danger" onClick={endCall} disabled={voice.phase === 'requesting_microphone'}>
                <PhoneOff /> <span className="hidden sm:inline">End call</span>
              </Button>
            </>
          )}
        </div>
      </header>

      {/* ---------- Alerts ---------- */}
      <div className="space-y-2 px-4 pt-3 empty:hidden sm:px-6">
        {voiceHere && voice.error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="flex-1">{voice.error.message}</span>
            <Link to="/student/request-call" onClick={() => voice.reset()} className={buttonClasses('outline', 'sm', 'bg-white')}>
              <RefreshCw /> Try again
            </Link>
          </div>
        )}
        {voiceHere && voice.phase === 'connected' && !voice.canPlayAudio && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-soft px-4 py-3 text-sm text-amber-ink">
            <Volume2 className="size-4" />
            <span className="flex-1">Your browser paused the audio.</span>
            <Button size="sm" onClick={() => voice.enableAudio()}>Turn on sound</Button>
          </div>
        )}
        {isPhone && !isOver && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-info-soft px-4 py-3 text-sm text-info-ink">
            <Smartphone className="size-4" />
            <span className="flex-1">
              You're talking on the phone. Keep this page open: when you hang up, the conversation and your summary appear here.
            </span>
          </div>
        )}
        {!voiceHere && !isPhone && !isOver && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-info-soft px-4 py-3 text-sm text-info-ink">
            <Mic className="size-4" />
            <span className="flex-1">The voice call isn't connected in this browser tab. Transcript updates still appear here.</span>
            <Link to="/student/request-call" className={buttonClasses('outline', 'sm', 'bg-white')}>Request a call</Link>
          </div>
        )}
        {realtime === 'unauthorized' && (
          <div role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">
            You don't have permission to view this session's live updates.
          </div>
        )}
        {endedForMisuse && (
          <div role="status" className="flex items-center gap-2 rounded-2xl bg-amber-soft px-4 py-3 text-sm text-amber-ink">
            <AlertTriangle className="size-4 shrink-0" />
            This call was ended because the conversation wasn't respectful. You can start a new call after a short break.
          </div>
        )}
        {state.errors.map((e) => (
          <div key={e.key} role="alert" className="flex items-center gap-2 rounded-2xl bg-danger-soft px-4 py-2 text-sm text-danger-ink">
            <AlertTriangle className="size-4" /> {e.text}
          </div>
        ))}
      </div>

      {/* ---------- Three panels ---------- */}
      <div className="grid min-h-0 flex-1 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(260px,300px)_1fr_minmax(280px,320px)]">
        {/* Centre — transcript (first on mobile) */}
        <main className="order-1 flex min-h-[60vh] flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-line/70 lg:order-2 lg:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3 sm:px-8">
            <h1 className="flex items-center gap-2 text-sm font-semibold tracking-wide text-ink-muted uppercase">
              <FileText className="size-4 text-teal-700" /> {transcriptLabel}
            </h1>
            <div className="flex items-center gap-3 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-teal-600" /> CareerSaathi</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-navy-900" /> {studentLabel}</span>
            </div>
          </div>
          <LiveTranscript
            messages={state.messages}
            partial={state.partial}
            studentLabel={studentLabel}
            emptyText={
              isOver
                ? isPhone && meta.data?.pipelineStatus !== 'skipped_no_transcript' && meta.data?.pipelineStatus !== 'completed'
                  ? 'Fetching the conversation from your phone call…'
                  : 'No transcript was received for this session.'
                : isPhone
                  ? 'On a phone call, the conversation appears here after you hang up.'
                : display === 'initializing' || display === 'connecting' || display === 'requesting_microphone'
                  ? 'The conversation will appear here once the call connects.'
                  : 'Waiting for the first words…'
            }
          />
          <div className="flex flex-col items-center gap-2 border-t border-line px-5 py-3 sm:flex-row sm:justify-between">
            <p className="flex items-center gap-2 text-sm text-ink-soft" aria-live="polite">
              {isLive && <span className={cn('size-2 animate-pulse-dot rounded-full', d.dot === 'bg-white' ? 'bg-teal-600' : d.dot)} />}
              {d.description}
            </p>
            {voiceHere && !isOver && <ActivityIndicator />}
          </div>
        </main>

        {/* Left — student context */}
        <aside className="order-3 space-y-4 lg:order-1 lg:overflow-y-auto" aria-label="Student context">
          <Panel title="Student">
            {s ? (
              <>
                <p className="text-2xl font-semibold">{s.name}</p>
                <p className="mt-0.5 text-ink-muted">
                  Class {s.class}{s.section ? `-${s.section}` : ''} · <span className="font-mono">{formatStudentId(s.studentId, s.institutionCode)}</span>
                </p>
                <p className="mt-0.5 text-sm text-ink-muted">{s.institutionName}</p>
                <div className="mt-4 flex items-center gap-3">
                  <Progress value={completion} className="flex-1" label="Profile completion" />
                  <span className="text-sm font-medium tabular-nums">{completion}%</span>
                </div>
                <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-ink-soft">
                  <Languages className="size-4 text-teal-700" /> {state.language ?? s.preferredLanguage ?? 'English'}
                </p>
              </>
            ) : student.isError ? (
              <p className="text-sm text-ink-muted">Student details unavailable.</p>
            ) : (
              <div className="space-y-2"><Skeleton className="h-7 w-40" /><Skeleton className="h-4 w-32" /></div>
            )}
          </Panel>
          <Panel title="Interests" icon={<Heart />} action={<SourceBadge source="student_stated" />}>
            {hobbies.length ? (
              <div className="flex flex-wrap gap-1.5">{hobbies.map((h) => <Chip key={h}>{h}</Chip>)}</div>
            ) : (
              <p className="text-sm text-ink-muted">{interests.isPending ? 'Loading…' : 'Not shared yet.'}</p>
            )}
          </Panel>
          <Panel title="Academic highlights" icon={<BookOpenCheck />}>
            {records.data ? <AcademicHighlights records={records.data} /> : <Skeleton className="h-24" />}
          </Panel>
        </aside>

        {/* Right — session intelligence */}
        <aside className="order-2 space-y-4 lg:order-3 lg:overflow-y-auto" aria-label="Session details">
          {(state.wellbeingSupport || meta.data?.wellbeingSupport) && <SupportCard />}
          {isOver && (
            <section className="rounded-3xl bg-navy-900 p-5 text-white">
              {display === 'summary_ready' ? (
                <>
                  <CheckCircle2 className="size-7 text-teal-300" />
                  <p className="mt-3 text-lg font-semibold text-white">Your summary is ready</p>
                  <p className="mt-1 text-sm text-navy-100/80">See what you talked about, pathways explored and next steps.</p>
                  <Button className="mt-4 w-full bg-teal-500 hover:bg-teal-600" onClick={() => navigate(`/student/sessions/${encodeURIComponent(sessionId)}`)}>
                    Open summary
                  </Button>
                </>
              ) : display === 'failed' ? (
                <>
                  <AlertTriangle className="size-7 text-amber-300" />
                  <p className="mt-3 text-lg font-semibold text-white">The call didn't complete</p>
                  <Link to="/student/request-call" onClick={() => voice.reset()} className={buttonClasses('primary', 'md', 'mt-4 w-full bg-teal-500')}>
                    Try again
                  </Link>
                </>
              ) : pipeline === 'failed' && !retrying ? (
                <>
                  <AlertTriangle className="size-7 text-amber-300" />
                  <p className="mt-3 text-lg font-semibold text-white">Summary not ready</p>
                  <p className="mt-1 text-sm text-navy-100/80">
                    Your conversation is saved, but we couldn't create the summary just now.
                  </p>
                  <Button className="mt-4 w-full bg-teal-500 hover:bg-teal-600" onClick={retrySummary}>
                    <RefreshCw /> Try again
                  </Button>
                  {retryError && <p className="mt-2 text-sm text-amber-200">{retryError}</p>}
                </>
              ) : pipeline === 'skipped_no_transcript' ? (
                <>
                  <AlertTriangle className="size-7 text-amber-300" />
                  <p className="mt-3 text-lg font-semibold text-white">No summary for this call</p>
                  <p className="mt-1 text-sm text-navy-100/80">
                    {isPhone
                      ? "We couldn't get the conversation from your phone call yet."
                      : 'No conversation was recorded, so there is nothing to summarise.'}
                  </p>
                  {isPhone && (
                    <Button className="mt-4 w-full bg-teal-500 hover:bg-teal-600" onClick={retrySummary} loading={retrying}>
                      <RefreshCw /> Check for the conversation again
                    </Button>
                  )}
                  {isPhone && retryError && <p className="mt-2 text-sm text-amber-200">{retryError}</p>}
                  <Link
                    to="/student/request-call"
                    onClick={() => voice.reset()}
                    className={buttonClasses(isPhone ? 'outline' : 'primary', 'md', cn('mt-3 w-full', isPhone ? 'bg-transparent text-white ring-white/30' : 'bg-teal-500'))}
                  >
                    Start a new call
                  </Link>
                </>
              ) : (
                <>
                  <Loader2 className="size-7 animate-spin text-teal-300" />
                  <p className="mt-3 text-lg font-semibold text-white">Call ended</p>
                  <p className="mt-1 text-sm text-navy-100/80">CareerSaathi is preparing your summary. This page updates automatically.</p>
                </>
              )}
            </section>
          )}

          <Panel title="Session">
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-muted">Status</dt><dd className="font-medium">{d.label}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-muted">Duration</dt><dd className="font-mono font-medium">{elapsed != null ? formatTimer(elapsed) : '—'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-muted">Language</dt><dd className="font-medium">{state.language ?? s?.preferredLanguage ?? '—'}</dd></div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Identity</dt>
                <dd className="font-medium">
                  {state.identityVerified ? (
                    <span className="inline-flex items-center gap-1 text-ok-ink"><ShieldCheck className="size-4" /> Verified</span>
                  ) : (
                    <span className="text-ink-muted">Signed-in student</span>
                  )}
                </dd>
              </div>
              {voiceHere && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Agent</dt>
                  <dd className="font-medium">{voice.agentPresent ? 'In the call' : voice.isMock ? 'Mock' : isOver ? 'Left the call' : 'Not joined yet'}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3"><dt className="text-ink-muted">Session ID</dt><dd className="truncate font-mono text-xs">{sessionId}</dd></div>
            </dl>
          </Panel>

          {(state.topic || state.progress) && (
            <Panel title="Current topic" icon={<Sparkles />}>
              {state.topic && <p className="text-lg font-semibold">{state.topic}</p>}
              {state.progress?.index != null && state.progress?.total ? (
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs text-ink-muted">
                    <span>{state.progress.stage}</span>
                    <span>Stage {state.progress.index} of {state.progress.total}</span>
                  </div>
                  <Progress value={(state.progress.index / state.progress.total) * 100} label="Conversation progress" />
                </div>
              ) : null}
            </Panel>
          )}

          <Panel title="Profile updates" icon={<UserPen />}>
            {state.profileUpdates.length ? (
              <ul className="space-y-2">
                {state.profileUpdates.map((u) => (
                  <li key={u.key} className="animate-fade-up rounded-2xl bg-mint-50 p-3 text-sm">
                    <p>{u.text}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-xs text-ink-muted">{formatClock(u.timestamp)}</span>
                      {u.source && <SourceBadge source={u.source} />}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">Confirmed changes to the profile will appear here.</p>
            )}
          </Panel>

          <Panel title="Memory" icon={<Brain />}>
            {state.memories.length ? (
              <ul className="space-y-2">
                {state.memories.map((m) => (
                  <li key={m.key} className="animate-fade-up rounded-2xl border border-line p-3 text-sm">
                    <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok-ink" /> {m.text}</p>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-ink-muted">Saved {formatClock(m.timestamp)}</span>
                      <span className="flex gap-1">
                        {m.confidence === 'tentative' && <Badge tone="amber">Tentative</Badge>}
                        {m.source && <SourceBadge source={m.source} />}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">Nothing saved yet this session.</p>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
