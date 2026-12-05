import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';

/** CareerSaathi mark + name. Pass `to` to make it a link (e.g. back to the user's home page). */
export function Logo({
  className,
  light,
  to,
  onClick,
}: {
  className?: string;
  light?: boolean;
  to?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill={light ? '#ffffff' : '#14283F'} />
        <path
          d="M9 19.5c2.5 3 11.5 3 14 0M11 12.5h.01M21 12.5h.01"
          stroke={light ? '#0E8A83' : '#5FD3C6'}
          strokeWidth="2.6"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
      <span className={cn('text-[17px] font-semibold tracking-tight', light ? 'text-white' : 'text-ink')}>
        Career<span className={light ? 'text-teal-300' : 'text-teal-600'}>Saathi</span>
      </span>
    </>
  );
  const classes = cn('flex items-center gap-2.5', className);
  return to ? (
    <Link
      to={to}
      onClick={onClick}
      aria-label="CareerSaathi home"
      className={cn(classes, 'rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600')}
    >
      {content}
    </Link>
  ) : (
    <div className={classes}>{content}</div>
  );
}
