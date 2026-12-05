import { useEffect, useRef } from 'react';
import { useVoiceCall } from '@/hooks/useVoiceCall';
import { cn } from '@/lib/cn';

const BARS = 20;

/**
 * Audio activity bars driven by the audio levels LiveKit reports for the student (local mic)
 * and the CareerSaathi agent. Nothing is animated unless LiveKit reports sound.
 */
export function ActivityIndicator({ className }: { className?: string }) {
  const { getLevels, phase, isMock } = useVoiceCall();
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const history = useRef<number[]>(Array(BARS).fill(0));

  useEffect(() => {
    if (isMock || phase !== 'connected') return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 70) return;
      last = t;
      const { student, agent } = getLevels();
      const level = Math.min(1, Math.max(student, agent) * 1.6);
      history.current = [...history.current.slice(1), level];
      history.current.forEach((v, i) => {
        const el = refs.current[i];
        if (el) el.style.transform = `scaleY(${0.08 + v * 0.92})`;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getLevels, phase, isMock]);

  const label = isMock
    ? 'Visual activity indicator — inactive in mock mode (no audio)'
    : phase === 'connected'
      ? 'Live audio level reported by the voice connection'
      : 'Audio indicator — voice not connected in this tab';

  return (
    <div className={cn('flex flex-col items-center gap-1.5', className)}>
      <div className="flex h-10 items-center gap-[3px]" role="img" aria-label={label}>
        {Array.from({ length: BARS }).map((_, i) => (
          <span
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            className="h-full w-1 origin-center rounded-full bg-teal-500 transition-transform duration-75"
            style={{ transform: 'scaleY(0.08)' }}
          />
        ))}
      </div>
      <p className="text-[11px] text-ink-muted">{label}</p>
    </div>
  );
}
