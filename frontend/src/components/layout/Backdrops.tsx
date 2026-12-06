import { cn } from '@/lib/cn';

/*
 * Decorative page backgrounds. Purely visual: fixed, behind everything, ignored by screen readers,
 * no motion. Drawn as SVG so they stay sharp and cost nothing to load.
 */

const BLOBS = {
  aqua: '#BDE7E2',
  butter: '#FCEBBE',
  peach: '#FBD3C9',
  sage: '#DEEBD3',
};

/** A soft "cloud": a few overlapping circles in one colour. */
function Blob({ color, circles, className }: { color: string; circles: [number, number, number][]; className: string }) {
  return (
    <svg viewBox="0 0 400 400" className={cn('absolute', className)} aria-hidden>
      {circles.map(([cx, cy, r], i) => (
        <circle key={i} cx={cx} cy={cy} r={r} fill={color} />
      ))}
    </svg>
  );
}

/** Pastel blobs on warm cream, for the student and staff portals. `subtle` tones them down for staff. */
export function PortalBackdrop({ subtle }: { subtle?: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#FFFCF2]">
      <div className={cn('absolute inset-0', subtle ? 'opacity-45' : 'opacity-80')}>
        <Blob color={BLOBS.aqua} circles={[[150, 150, 170], [250, 230, 120]]} className="-top-52 -left-56 w-[min(420px,75vw)]" />
        <Blob color={BLOBS.butter} circles={[[200, 170, 150], [300, 250, 130], [110, 250, 90]]} className="-top-48 -right-32 w-[min(640px,90vw)]" />
        <Blob color={BLOBS.peach} circles={[[170, 230, 150], [290, 280, 120]]} className="-bottom-44 -left-36 hidden w-[min(560px,70vw)] sm:block" />
        <Blob color={BLOBS.sage} circles={[[230, 220, 150], [130, 290, 110]]} className="-right-36 -bottom-48 hidden w-[min(560px,70vw)] sm:block" />
      </div>
    </div>
  );
}

/** Thick looping ribbons, for the sign-in page. `dark` draws them tone-on-tone on the navy panel. */
export function LoopsBackdrop({ dark, className }: { dark?: boolean; className?: string }) {
  const stroke = dark ? 'rgba(255,255,255,0.045)' : '#C3CDDE';
  const line = 'fill-none [stroke-linecap:round] [stroke-width:46] sm:[stroke-width:62]';
  return (
    <svg
      aria-hidden
      viewBox="0 0 735 1041"
      preserveAspectRatio="xMidYMid slice"
      className={cn('pointer-events-none absolute inset-0 size-full', className)}
    >
      <g stroke={stroke}>
        <path
          className={line}
          d="M575 -40 C580 150 470 300 300 340 C180 368 100 300 110 210 C120 120 225 90 270 150 C320 215 262 300 222 362 C160 455 150 562 232 622 C335 700 495 660 562 520 C622 400 650 300 790 262"
        />
        <path
          className={line}
          d="M-40 662 C100 662 182 722 206 802 C232 892 160 962 98 940 C38 918 52 838 142 810 C262 772 422 800 482 902 C512 952 532 1000 545 1090"
        />
        <path className={line} d="M790 585 C670 615 602 700 612 772 C622 842 702 885 790 885" />
      </g>
    </svg>
  );
}
