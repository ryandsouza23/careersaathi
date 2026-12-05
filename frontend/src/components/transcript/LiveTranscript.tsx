import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, MessagesSquare } from 'lucide-react';
import { TranscriptBubble } from './TranscriptBubble';
import type { LiveMessage } from '@/hooks/useLiveSession';
import type { Speaker } from '@/types/session';

/**
 * Chronological transcript that auto-scrolls while the user is at the bottom.
 * If they scroll up to read earlier turns, auto-scroll pauses and a "New messages" button appears.
 */
export function LiveTranscript({
  messages,
  partial,
  studentLabel,
  emptyText,
}: {
  messages: LiveMessage[];
  partial: Partial<Record<Speaker, string>>;
  studentLabel: string;
  emptyText: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const prevCount = useRef(messages.length);
  const initialKeys = useRef<Set<string> | null>(null);
  if (initialKeys.current === null && messages.length) initialKeys.current = new Set(messages.map((m) => m.key));

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAtBottom(bottom);
    if (bottom) setUnseen(0);
  };

  const scrollToBottom = (smooth = true) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };

  useLayoutEffect(() => {
    const added = messages.length - prevCount.current;
    prevCount.current = messages.length;
    if (atBottom) scrollToBottom(added < 3);
    else if (added > 0) setUnseen((n) => n + added);
  }, [messages.length, partial.student, partial.assistant]);

  useEffect(() => scrollToBottom(false), []);

  const partials = (Object.entries(partial) as [Speaker, string | undefined][]).filter(([, t]) => t);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        onScroll={onScroll}
        className="h-full overflow-y-auto px-4 py-6 sm:px-8"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversation transcript"
      >
        {messages.length === 0 && partials.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="grid size-14 place-items-center rounded-full bg-mint-100 text-teal-700">
              <MessagesSquare className="size-6" />
            </div>
            <p className="mt-4 max-w-sm text-lg text-ink-muted">{emptyText}</p>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-6">
            {messages.map((m) => (
              <TranscriptBubble
                key={m.key}
                speaker={m.speaker}
                text={m.text}
                timestamp={m.timestamp}
                studentLabel={studentLabel}
                size="lg"
                animate={!initialKeys.current?.has(m.key)}
              />
            ))}
            {partials.map(([speaker, text]) => (
              <TranscriptBubble key={`partial-${speaker}`} speaker={speaker} text={text!} studentLabel={studentLabel} size="lg" partial />
            ))}
          </div>
        )}
      </div>
      {!atBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom()}
          className="absolute bottom-4 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-navy-900 px-4 py-2 text-sm font-medium text-white shadow-pop"
        >
          <ArrowDown className="size-4" /> {unseen ? `${unseen} new message${unseen > 1 ? 's' : ''}` : 'Jump to latest'}
        </button>
      )}
    </div>
  );
}
