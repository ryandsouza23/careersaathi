import { FlaskConical } from 'lucide-react';
import { env } from '@/lib/env';

/** Always visible while VITE_USE_MOCK=true so mock data is never mistaken for the real demo. */
export function MockBanner() {
  if (!env.useMock) return null;
  return (
    <div className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-400 px-3 py-1 text-center text-xs font-semibold text-navy-950">
      <FlaskConical className="size-3.5" aria-hidden />
      MOCK MODE — fictional development data, no real backend or voice call. Set VITE_USE_MOCK=false for the demo.
    </div>
  );
}
