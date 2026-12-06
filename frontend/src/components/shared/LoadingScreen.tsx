import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';

/** Frame shown as a still image when the user prefers reduced motion. */
const STILL_FRAME = 25;

/**
 * Full-screen brand loader shown right after sign-in.
 * The animation player and its data are loaded on demand, so the sign-in page stays light.
 */
export function LoadingScreen({ message, leaving = false }: { message: string; leaving?: boolean }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    Promise.all([import('lottie-web/build/player/lottie_light'), import('@/assets/animations/loading.json')])
      .then(([{ default: lottie }, { default: animationData }]) => {
        if (cancelled || !box.current) return;
        const anim = lottie.loadAnimation({
          container: box.current,
          renderer: 'svg',
          loop: !still,
          autoplay: !still,
          animationData,
          rendererSettings: { preserveAspectRatio: 'xMidYMid meet' },
        });
        // At normal speed one full pulse lasts 3 seconds, the same as the time on screen.
        if (still) anim.goToAndStop(STILL_FRAME, true);
        destroy = () => anim.destroy();
      })
      .catch(() => {
        /* The message alone is enough if the animation fails to load. */
      });

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed inset-0 z-50 grid place-items-center bg-[#FFFCF2] motion-safe:transition-opacity motion-safe:duration-300',
        leaving ? 'opacity-0' : 'opacity-100 animate-fade-up',
      )}
    >
      <div className="flex flex-col items-center gap-5 px-6 text-center">
        <div ref={box} aria-hidden className="size-40" />
        <p className="text-base font-medium text-ink">{message}</p>
        <span className="sr-only">Signing you in</span>
      </div>
    </div>
  );
}
