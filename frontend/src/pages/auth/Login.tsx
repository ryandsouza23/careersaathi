import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Eye, EyeOff, GraduationCap, Building2, MessageCircleHeart, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Logo } from '@/components/layout/Logo';
import { homePathFor } from '@/app/guards';
import { ApiError } from '@/services/api';
import { env } from '@/lib/env';
import { cn } from '@/lib/cn';

const schema = z.object({
  identifier: z.string().trim().min(1, 'Enter your student ID or email'),
  password: z.string().min(1, 'Enter your password'),
});
type FormValues = z.infer<typeof schema>;

type Audience = 'student' | 'institution';

export default function Login() {
  const { login, status, user, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [audience, setAudience] = useState<Audience>('student');
  const [showPw, setShowPw] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user.role)} replace />;

  const onSubmit = async (values: FormValues) => {
    setFormError(null);
    try {
      const u = await login(values);
      const from = (location.state as { from?: string } | null)?.from;
      const home = homePathFor(u.role);
      navigate(from && from.startsWith(home) ? from : home, { replace: true });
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
        <Logo light />
        <div className="my-auto max-w-md">
          <p className="text-sm font-medium tracking-wide text-teal-300 uppercase">Career guidance, one conversation at a time</p>
          <h1 className="mt-4 text-4xl leading-tight font-semibold text-white">
            A guidance companion that gets to know every student.
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-navy-100/80">
            Students talk through their interests and possibilities by voice. CareerSaathi remembers, explores
            options with them, and never decides for them.
          </p>
          <ul className="mt-10 space-y-4 text-[15px] text-navy-100/90">
            {[
              [MessageCircleHeart, 'Voice conversations personalised to each student'],
              [Sparkles, 'Explores creative, academic, vocational and emerging paths'],
              [ShieldCheck, 'Students control who sees their conversations'],
            ].map(([Icon, text], i) => {
              const I = Icon as typeof Sparkles;
              return (
                <li key={i} className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-lg bg-white/10">
                    <I className="size-[18px] text-teal-300" aria-hidden />
                  </span>
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
        <div aria-hidden className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full border-[48px] border-white/[0.03]" />
      </section>

      {/* Form */}
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <Logo className="mb-10 lg:hidden" />
          <h2 className="text-2xl font-semibold">Sign in</h2>
          <p className="mt-1 text-ink-muted">Use the access details provided by your institution.</p>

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
          </form>

          {env.useMock && (
            <p className="mt-6 rounded-lg border border-dashed border-amber-400 bg-amber-soft p-3 text-xs text-amber-ink">
              Mock mode: sign in as student <strong>1230024</strong>, staff <strong>admin@nexus.example</strong> or class
              teacher <strong>teacher@nexus.example</strong> with any password.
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
