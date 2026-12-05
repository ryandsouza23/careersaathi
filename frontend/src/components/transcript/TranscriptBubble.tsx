import { Sparkles, UserRound } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatClock } from '@/utils/formatDate';
import type { Speaker } from '@/types/session';

/** One transcript turn. `size="lg"` is the projector-scale variant. */
export function TranscriptBubble({
  speaker,
  text,
  timestamp,
  studentLabel = 'Student',
  size = 'md',
  partial,
  animate,
}: {
  speaker: Speaker;
  text: string;
  timestamp?: string;
  studentLabel?: string;
  size?: 'md' | 'lg';
  partial?: boolean;
  animate?: boolean;
}) {
  const ai = speaker === 'assistant';
  return (
    <div className={cn('flex gap-3', ai ? 'justify-start' : 'flex-row-reverse', animate && 'animate-fade-up')}>
      <div
        aria-hidden
        className={cn(
          'grid shrink-0 place-items-center rounded-full',
          size === 'lg' ? 'size-10' : 'size-8',
          ai ? 'bg-teal-600 text-white' : 'bg-navy-900 text-white',
        )}
      >
        {ai ? <Sparkles className="size-4" /> : <UserRound className="size-4" />}
      </div>
      <div className={cn('max-w-[85%] sm:max-w-[78%]', !ai && 'text-right')}>
        <p className={cn('mb-1 flex items-center gap-2 text-xs font-semibold tracking-wider uppercase', ai ? 'text-teal-700' : 'flex-row-reverse text-navy-800')}>
          {ai ? 'CareerSaathi' : studentLabel}
          {timestamp && <span className="font-normal tracking-normal text-ink-muted normal-case">{formatClock(timestamp)}</span>}
        </p>
        <div
          className={cn(
            'inline-block rounded-3xl px-5 py-3 text-left leading-relaxed',
            size === 'lg' ? 'text-lg sm:text-xl' : 'text-[15px]',
            ai ? 'rounded-tl-md bg-mint-100 text-ink' : 'rounded-tr-md bg-navy-900 text-white',
            partial && 'opacity-70 italic',
          )}
        >
          {text}
          {partial && <span className="ml-1 inline-block animate-pulse">…</span>}
        </div>
      </div>
    </div>
  );
}
