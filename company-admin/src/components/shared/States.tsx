import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Inbox, Lock, RefreshCw, WifiOff } from 'lucide-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button, buttonClasses } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { ApiError } from '@/services/api';
import { cn } from '@/lib/cn';

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-10 text-center', className)}>
      <div className="mb-3 grid size-11 place-items-center rounded-full bg-mint-100 text-teal-700 [&_svg]:size-5">
        {icon ?? <Inbox />}
      </div>
      <p className="font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  className,
  compact,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
  compact?: boolean;
}) {
  const e = error instanceof ApiError ? error : null;
  const forbidden = e?.isForbidden;
  const network = e?.isNetwork || (typeof navigator !== 'undefined' && !navigator.onLine);
  const Icon = forbidden ? Lock : network ? WifiOff : AlertTriangle;
  const title = forbidden
    ? 'Not available to your account'
    : network
      ? "You're offline or the server can't be reached"
      : e?.isNotFound
        ? 'Not found'
        : "Couldn't load this";
  const message = e?.message ?? 'Something went wrong. Please try again.';
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center text-center',
        compact ? 'px-4 py-6' : 'px-6 py-10',
        className,
      )}
    >
      <div className={cn('mb-3 grid size-11 place-items-center rounded-full [&_svg]:size-5', forbidden ? 'bg-navy-100 text-navy-800' : 'bg-danger-soft text-danger-ink')}>
        <Icon />
      </div>
      <p className="font-medium text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-ink-muted">{message}</p>
      {onRetry && !forbidden && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw /> Try again
        </Button>
      )}
    </div>
  );
}

export function LoadingBlock({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3 p-5', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cn('h-4', i === 0 ? 'w-2/5' : i % 2 ? 'w-full' : 'w-4/5')} />
      ))}
    </div>
  );
}

/**
 * Renders loading / error (with retry) / empty / data for a TanStack query so no page is
 * ever left blank.
 */
export function QueryState<T>({
  query,
  children,
  isEmpty,
  empty,
  loading,
  compact,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loading?: ReactNode;
  compact?: boolean;
}) {
  if (query.isPending) return <>{loading ?? <LoadingBlock />}</>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} compact={compact} />;
  if (isEmpty?.(query.data)) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return <>{children(query.data)}</>;
}

export function NotFoundPage() {
  return (
    <div className="grid min-h-[60vh] place-items-center p-6">
      <EmptyState
        title="Page not found"
        description="The page you were looking for doesn't exist."
        action={<Link to="/" className={buttonClasses('outline')}>Go to the dashboard</Link>}
      />
    </div>
  );
}
