import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Eye, EyeOff, GraduationCap, Building2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Logo } from '@/components/layout/Logo';
import { LoopsBackdrop } from '@/components/layout/Backdrops';
import { LoadingScreen } from '@/components/shared/LoadingScreen';
import mascot from '@/assets/brand/mascot.png';
import { homePathFor } from '@/app/guards';
import { ApiError } from '@/services/api';
import { env } from '@/lib/env';
import { cn } from '@/lib/cn';
import { firstName } from '@/utils/text';
import { StaffSignIn } from './StaffSignIn';
import { t } from '@/strings';
import type { AuthUser } from '@/types/api';

const schema = z.object({
  identifier: z.string().trim().min(1, 'Enter your student ID or email'),
  password: z.string().min(1, 'Enter your password'),
});
type FormValues = z.infer<typeof schema>;

type Audience = 'student' | 'institution';

/** The loader stays at least this long so it never just flickers. */
const MIN_LOADER_MS = 3000;
const FADE_MS = 300;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Login() {
  const { login, status, user, sessionExpired, completeSignIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [audience, setAudience] = useState<Audience>('student');
  const [showPw, setShowPw] = useState(false);
  /** Staff can fall back to a password until the backend's one-time-code endpoints are live. */
  const [staffPassword, setStaffPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [entering, setEntering] = useState<{ message: string; leaving: boolean } | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  // The loader comes first: signing in flips auth status, and we want to finish the hand-off ourselves.
  if (entering) return <LoadingScreen message={entering.message} leaving={entering.leaving} />;
  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user.role)} replace />;

  /** Plays the loader, then opens the right portal. */
  const enter = async (u: AuthUser) => {
      const from = (location.state as { from?: string } | null)?.from;
      const home = homePathFor(u.role);
      const isStudent = home === '/student';
      setEntering({
        message: isStudent && u.name ? `Getting things ready, ${firstName(u.name)}…` : 'Setting up your dashboard…',
        leaving: false,
      });
      // Fetch the dashboard code while the loader plays, so it appears straight away.
      const page = isStudent ? import('@/pages/student/Dashboard') : import('@/pages/institution/Dashboard');
      await Promise.all([page.catch(() => undefined), wait(MIN_LOADER_MS)]);
      setEntering((e) => e && { ...e, leaving: true });
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) await wait(FADE_MS);
      navigate(from && from.startsWith(home) ? from : home, { replace: true });
  };

  const onSubmit = async (values: FormValues) => {
    setFormError(null);
    try {
      await enter(await login(values));
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.status === 401
            ? 'That ID/email and password combination is not correct.'
            : err.message
          : 'Unable to sign in right now. Please try again.',
      );
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col">
        <Logo light className="relative" />
        <div className="relative my-auto max-w-md">
          <div className="mb-8 grid size-36 place-items-center rounded-full bg-[#FBF6EC] shadow-pop">
            <img src={mascot} alt="" aria-hidden className="size-28 object-contain" />
          </div>
          <h1 className="text-4xl leading-tight font-semibold text-white">
            A guidance companion that gets to know every student.
          </h1>
          <p className="mt-3 text-sm font-medium tracking-wide text-teal-300 uppercase">Career guidance, one conversation at a time</p>
          <p className="mt-6 text-lg leading-relaxed text-navy-100/80">
            Students talk through their interests and possibilities by voice. CareerSaathi remembers, explores
            options with them, and never decides for them.
          </p>
        </div>
      </section>

      {/* Form */}
      <section className="relative flex items-center justify-center overflow-hidden bg-[#F7F4F2] px-5 py-10 sm:px-10">
        <LoopsBackdrop />
        <div className="relative w-full max-w-md rounded-3xl bg-white p-6 shadow-pop ring-1 ring-line sm:p-8">
          <Logo className="mb-10 lg:hidden" brand={audience === 'institution' ? 'raahi' : 'careersaathi'} />
          <h2 className="text-2xl font-semibold">{audience === 'institution' ? t.auth.staffTitle : 'Sign in'}</h2>
          <p className="mt-1 text-ink-muted">{audience === 'institution' ? t.auth.staffSubtitle : 'Use the access details provided by your institution.'}</p>

          <div role="radiogroup" aria-label="I am" className="mt-7 grid grid-cols-2 gap-2 rounded-xl bg-navy-100/60 p-1">
            {(
              [
                ['student', 'Student', GraduationCap],
                ['institution', 'Institution staff', Building2],
              ] as const
            ).map(([val, label, Icon]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={audience === val}
                onClick={() => setAudience(val)}
                className={cn(
                  'flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors',
                  audience === val ? 'bg-white text-ink shadow-card' : 'text-ink-muted hover:text-ink',
                )}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </button>
            ))}
          </div>

          {sessionExpired && !formError && (
            <div role="status" className="mt-5 flex items-start gap-2 rounded-lg bg-amber-soft p-3 text-sm text-amber-ink">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> Your session ended. Please sign in again.
            </div>
          )}
          {formError && (
            <div role="alert" className="mt-5 flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> {formError}
            </div>
          )}

          {audience === 'institution' && !staffPassword ? (
            <>
            <StaffSignIn
              onSignedIn={(u, token) => {
                // Hand off to the loader first so the redirect below doesn't race it.
                setEntering({ message: 'Setting up your dashboard…', leaving: false });
                completeSignIn(u, token);
                void enter(u);
              }}
            />
            <button type="button" onClick={() => setStaffPassword(true)} className="mt-4 text-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline">
              Use a password instead
            </button>
            </>
          ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-5" noValidate>
            <Field
              label={audience === 'student' ? 'Student ID' : 'Email'}
              htmlFor="identifier"
              error={errors.identifier?.message}
              hint={audience === 'student' ? 'Your institution ID, for example 1230024.' : undefined}
            >
              <Input
                id="identifier"
                autoComplete="username"
                inputMode={audience === 'student' ? 'numeric' : 'email'}
                placeholder={audience === 'student' ? 'e.g. 1230024' : 'name@school.edu'}
                aria-invalid={!!errors.identifier}
                {...register('identifier')}
              />
            </Field>
            <Field label="Password" htmlFor="password" error={errors.password?.message}>
              <div className="relative">
                <Input
                  id="password"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-invalid={!!errors.password}
                  className="pr-11"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center text-ink-muted hover:text-ink"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                >
                  {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
              Sign in
            </Button>
            {audience === 'institution' && (
              <button type="button" onClick={() => setStaffPassword(false)} className="text-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline">
                Email me a one-time code instead
              </button>
            )}
          </form>
          )}

          {env.useMock && (
            <p className="mt-6 rounded-lg border border-dashed border-amber-400 bg-amber-soft p-3 text-xs text-amber-ink">
              {audience === 'institution' ? (
                <>
                  Mock mode: <strong>admin@nexus.example</strong> (school admin), <strong>teacher@nexus.example</strong> (teacher),{' '}
                  <strong>counsellor@nexus.example</strong> or <strong>team@raahi.example</strong> (Raahi team). Any 6-digit code.
                </>
              ) : (
                <>
                  Mock mode: sign in as student <strong>1230024</strong>, staff <strong>admin@nexus.example</strong> or class
                  teacher <strong>teacher@nexus.example</strong> with any password.
                </>
              )}
            </p>
          )}
          <p className="mt-8 text-center text-xs text-ink-muted">
            Trouble signing in? Contact your school's CareerSaathi coordinator.
          </p>
        </div>
      </section>
    </div>
  );
}
