import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { isStudentRole } from '@/types/api';
import { can, type Capability } from '@/lib/permissions';
import { ErrorState } from '@/components/shared/States';
import { ApiError } from '@/services/api';

function FullPageLoader() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true">
      <Loader2 className="size-7 animate-spin text-teal-600" aria-label="Loading" />
    </div>
  );
}

export function homePathFor(role?: string) {
  return isStudentRole(role as never) ? '/student' : '/institution';
}

/** Requires login, and optionally a portal. Wrong portal → redirect to the user's own home. */
export function RequireAuth({ portal, children }: { portal?: 'student' | 'institution'; children: ReactNode }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader />;
  if (status === 'anonymous' || !user)
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  const isStudent = isStudentRole(user.role);
  if (portal === 'student' && !isStudent) return <Navigate to="/institution" replace />;
  if (portal === 'institution' && isStudent) return <Navigate to="/student" replace />;
  if (portal === 'student' && !user.studentId)
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <p className="max-w-sm text-ink-soft">
          This student account isn't linked to a student record yet. Please contact your institution.
        </p>
      </div>
    );
  return <>{children}</>;
}

export function HomeRedirect() {
  const { status, user } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={homePathFor(user.role)} replace />;
}

/** Hides a whole screen from roles without the capability (the nav already hides the link). */
export function RequireCap({ cap, children }: { cap: Capability; children: ReactNode }) {
  const { user } = useAuth();
  if (!can(user?.role, cap))
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <ErrorState error={new ApiError("This page isn't part of your role. Ask your school admin if you need it.", 403, 'FORBIDDEN')} />
      </div>
    );
  return <>{children}</>;
}
