import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import mascotMark from '@/assets/brand/mascot-mark.png';

/**
 * The CareerSaathi mascot on its own. On dark backgrounds (`onDark`) it sits on a soft cream tile,
 * because the mascot's navy outline would disappear into the navy.
 */
export function Mascot({ className, onDark }: { className?: string; onDark?: boolean }) {
  return onDark ? (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl bg-[#FBF6EC] p-0.5 shadow-card', className)}>
      <img src={mascotMark} alt="" aria-hidden className="size-full object-contain" />
    </span>
  ) : (
    <img src={mascotMark} alt="" aria-hidden className={cn('size-10 shrink-0 object-contain', className)} />
  );
}

/** CareerSaathi mascot + name. Pass `to` to make it a link (e.g. back to the user's home page). */
export function Logo({
  className,
  light,
  to,
  onClick,
  brand = 'careersaathi',
}: {
  /** The admin portal shows the Raahi wordmark; the mascot stays the same. */
  brand?: 'careersaathi' | 'raahi';
  className?: string;
  /** Use on dark backgrounds. */
  light?: boolean;
  to?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <Mascot onDark={light} />
      <span className={cn('text-lg font-bold tracking-tight', light ? 'text-white' : 'text-navy-900')}>
        {brand === 'raahi' ? (
          <>
            Raa<span className={light ? 'text-teal-300' : 'text-teal-600'}>hi</span>
          </>
        ) : (
          <>
            Career<span className={light ? 'text-teal-300' : 'text-teal-600'}>Saathi</span>
          </>
        )}
      </span>
    </>
  );
  const classes = cn('flex items-center gap-2.5', className);
  return to ? (
    <Link
      to={to}
      onClick={onClick}
      aria-label={brand === 'raahi' ? 'Raahi home' : 'CareerSaathi home'}
      className={cn(classes, 'rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600')}
    >
      {content}
    </Link>
  ) : (
    <div className={classes}>{content}</div>
  );
}
