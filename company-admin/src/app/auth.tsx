import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { auth } from '@/services/platform';
import { ApiError, onSessionCheck } from '@/services/api';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { PlatformUser } from '@/types';

type Status = 'loading' | 'signedIn' | 'signedOut';

interface AuthValue {
  user: PlatformUser | null;
  status: Status;
  /** Why the last session ended (shown on the sign-in page). */
  endedReason: string | null;
  signedIn: (u: PlatformUser) => void;
  signOut: (opts?: { everywhere?: boolean; reason?: string }) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

const IDLE_MINUTES = 30;
const WARN_BEFORE_SECONDS = 120;

/** Session lives in the httpOnly rh_ops cookie; the panel only remembers who is signed in, in memory. */
export function AuthProvider() {
  const [user, setUser] = useState<PlatformUser | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [endedReason, setEndedReason] = useState<string | null>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const clear = useCallback(
    (reason: string | null) => {
      setUser(null);
      setStatus('signedOut');
      setEndedReason(reason);
      qc.clear();
      navigate('/sign-in', { replace: true });
    },
    [qc, navigate],
  );

  useEffect(() => {
    let alive = true;
    auth
      .me()
      .then((r) => alive && (setUser(r.user), setStatus('signedIn')))
      .catch(() => alive && setStatus('signedOut'));
    return () => {
      alive = false;
    };
  }, []);

  // A 404 anywhere may mean the session ended (the backend hides the panel behind 404s).
  useEffect(
    () =>
      onSessionCheck(() => {
        if (status !== 'signedIn') return;
        auth.me().catch((e) => {
          if (e instanceof ApiError && e.isNotFound) clear('Your session ended. Please sign in again.');
        });
      }),
    [status, clear],
  );

  const signedIn = useCallback((u: PlatformUser) => {
    setUser(u);
    setStatus('signedIn');
    setEndedReason(null);
  }, []);

  const signOut = useCallback(
    async (opts?: { everywhere?: boolean; reason?: string }) => {
      try {
        await auth.logout(!!opts?.everywhere);
      } catch {
        /* the cookie is cleared server-side either way */
      }
      clear(opts?.reason ?? null);
    },
    [clear],
  );

  const value = useMemo(() => ({ user, status, endedReason, signedIn, signOut }), [user, status, endedReason, signedIn, signOut]);
  return (
    <AuthContext.Provider value={value}>
      <Outlet />
      {status === 'signedIn' && <IdleWatcher onTimeout={() => signOut({ reason: `You were signed out after ${IDLE_MINUTES} minutes without activity.` })} />}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** Warns two minutes before the 30-minute idle limit, then signs out. Matches the backend's idle timeout. */
function IdleWatcher({ onTimeout }: { onTimeout: () => void }) {
  const last = useRef(Date.now());
  const done = useRef(false);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const bump = () => {
      if (left == null) last.current = Date.now();
    };
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const id = window.setInterval(() => {
      const idle = (Date.now() - last.current) / 1000;
      const remaining = Math.ceil(IDLE_MINUTES * 60 - idle);
      if (remaining <= 0) {
        if (!done.current) {
          done.current = true;
          onTimeout();
        }
      }
      else if (remaining <= WARN_BEFORE_SECONDS) setLeft(remaining);
    }, 1000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(id);
    };
  }, [left, onTimeout]);

  const stay = () => {
    last.current = Date.now();
    setLeft(null);
    auth.me().catch(() => undefined); // refreshes the server's idle timer
  };
  return (
    <Dialog open={left != null} onClose={stay} title="Are you still there?" description="For security, Raahi Ops signs you out after 30 minutes without activity.">
      <p className="text-sm text-ink-soft" aria-live="polite">
        You'll be signed out in <strong className="tabular-nums">{Math.floor((left ?? 0) / 60)}:{String((left ?? 0) % 60).padStart(2, '0')}</strong>.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onTimeout}>Sign out now</Button>
        <Button onClick={stay}>Stay signed in</Button>
      </div>
    </Dialog>
  );
}

export function RequireSession({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (status === 'signedOut') navigate('/sign-in', { replace: true });
  }, [status, navigate]);
  if (status !== 'signedIn') return <FullPageLoading />;
  return <>{children}</>;
}

export function FullPageLoading() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true" aria-label="Loading">
      <span className="size-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
    </div>
  );
}
