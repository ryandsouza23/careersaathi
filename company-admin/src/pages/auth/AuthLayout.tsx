import type { ReactNode } from 'react';
import { Wordmark } from '@/components/layout/Shell';
import { env } from '@/lib/env';

/** Plain, neutral frame for sign-in screens: no hints about what the panel is for. */
export function AuthLayout({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Wordmark />
        </div>
        <div className="rounded-[28px] border border-line/70 bg-white p-8 shadow-card">
          <h1 className="text-2xl font-semibold">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-ink-muted">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {env.useMock && (
          <div className="mt-4 rounded-2xl border border-dashed border-amber-400 bg-amber-soft p-4 text-xs text-amber-ink">
            <p className="font-semibold">Demo mode</p>
            <p className="mt-1">
              Sign in as <strong>owner@raahi.example</strong>, <strong>admin@</strong>, <strong>finance@</strong> or <strong>support@raahi.example</strong> with any password of 12+
              characters and any 6-digit code (000000 shows the error). <strong>viewer@raahi.example</strong> shows first-time authenticator setup.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
