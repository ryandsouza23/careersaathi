import { HeartHandshake, Phone } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Shown to the student when CareerSaathi noticed they seem to be struggling. Calm, not alarming,
 * with tap-to-call numbers. It stays visible after the call.
 */
export function SupportCard({ className }: { className?: string }) {
  return (
    <section
      role="region"
      aria-label="Where to get help"
      className={cn('rounded-3xl bg-white p-5 ring-2 ring-teal-300', className)}
    >
      <div className="flex items-center gap-2 text-teal-800">
        <HeartHandshake className="size-6" aria-hidden />
        <h2 className="text-lg font-semibold">You don't have to handle this alone</h2>
      </div>
      <p className="mt-2 text-sm text-ink-soft">
        Talking to a parent, a trusted adult or your school counsellor can really help. You can also call:
      </p>
      <ul className="mt-3 space-y-2">
        <li>
          <a href="tel:14416" className="flex items-center gap-3 rounded-2xl bg-mint-100 px-4 py-3 ring-1 ring-teal-300 hover:bg-mint-200">
            <Phone className="size-5 text-teal-700" aria-hidden />
            <span>
              <span className="block font-semibold">Tele-MANAS · 14416</span>
              <span className="block text-xs text-ink-soft">Free mental-health support, 24×7, in many Indian languages</span>
            </span>
          </a>
        </li>
        <li>
          <a href="tel:112" className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3 ring-1 ring-line hover:bg-mint-50">
            <Phone className="size-5 text-danger-ink" aria-hidden />
            <span>
              <span className="block font-semibold">Emergency · 112</span>
              <span className="block text-xs text-ink-soft">If you or someone else is in danger right now</span>
            </span>
          </a>
        </li>
      </ul>
    </section>
  );
}
