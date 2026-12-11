import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/cn';

type ToastTone = 'success' | 'info';
interface Toast {
  id: number;
  title: string;
  body?: string;
  tone: ToastTone;
}

const ToastContext = createContext<{ toast: (title: string, opts?: { body?: string; tone?: ToastTone }) => void } | null>(null);

/** Success toasts (errors stay inline next to what went wrong). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((x) => x.id !== id)), []);
  const toast = useCallback(
    (title: string, opts?: { body?: string; tone?: ToastTone }) => {
      const id = Date.now() + Math.random();
      setItems((l) => [...l.slice(-2), { id, title, body: opts?.body, tone: opts?.tone ?? 'success' }]);
      window.setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-white p-4 shadow-pop animate-fade-up"
          >
            <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', t.tone === 'success' ? 'bg-ok-soft text-ok-ink' : 'bg-info-soft text-info-ink')}>
              {t.tone === 'success' ? <CheckCircle2 className="size-4" aria-hidden /> : <Info className="size-4" aria-hidden />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">{t.title}</p>
              {t.body && <p className="mt-0.5 text-sm text-ink-muted">{t.body}</p>}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="grid size-7 place-items-center rounded-lg text-ink-muted hover:bg-canvas">
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx.toast;
}
