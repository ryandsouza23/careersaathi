/**
 * Small building blocks shared by the admin screens. Styles follow the existing tables
 * (AcademicRecordsTable, SessionTable) and form controls.
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode, type TdHTMLAttributes, type ThHTMLAttributes } from 'react';
import { AlertCircle, Check, ChevronLeft, ChevronRight, CloudUpload, Loader2 } from 'lucide-react';
import { Button } from './button';
import { Dialog } from './dialog';
import { Field, Input, Select } from './form';
import { cn } from '@/lib/cn';
import { t } from '@/strings';

// ------------------------------------------------------------------ table

export function Table({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full text-sm" aria-label={label}>{children}</table>
    </div>
  );
}

export function Th({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn('px-3 py-3 text-left text-xs font-medium tracking-wide whitespace-nowrap text-ink-muted uppercase first:pl-5 last:pr-5', className)} {...p} />;
}

export function Td({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3 py-3 align-middle first:pl-5 last:pr-5', className)} {...p} />;
}

export function Tr({ className, selected, ...p }: React.HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return <tr className={cn('border-b border-line/70 last:border-0', selected ? 'bg-mint-50' : 'hover:bg-canvas/60', className)} {...p} />;
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead>
      <tr className="border-b border-line">{children}</tr>
    </thead>
  );
}

// ------------------------------------------------------------------ checkbox

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  className,
  disabled,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (v: boolean) => void;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className={cn('size-4 cursor-pointer rounded border-line accent-teal-600 disabled:cursor-not-allowed', className)}
    />
  );
}

// ------------------------------------------------------------------ pagination

export function Pagination({ page, pages, onPage, total, shown }: { page: number; pages: number; onPage: (p: number) => void; total: number; shown: number }) {
  if (total === 0) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm text-ink-muted">
      <span aria-live="polite">{t.common.showing(shown, total)}</span>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="size-9" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <span className="tabular-nums">{t.common.page(page, pages)}</span>
          <Button variant="outline" size="icon" className="size-9" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page">
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}

export function usePaged<T>(items: T[], size = 25) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  return { page: current, pages, setPage, slice: items.slice((current - 1) * size, current * size) };
}

// ------------------------------------------------------------------ stepper

export function Stepper({ steps, current, onJump, maxReached }: { steps: string[]; current: number; onJump?: (i: number) => void; maxReached?: number }) {
  return (
    <nav aria-label="Progress" className="mb-6">
      <p className="mb-2 text-sm text-ink-muted md:hidden">
        Step {current + 1} of {steps.length}: <span className="font-medium text-ink">{steps[current]}</span>
      </p>
      <ol className="flex items-center gap-1.5 md:gap-2">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const reachable = onJump && i <= (maxReached ?? current);
          return (
            <li key={s} className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                disabled={!reachable}
                onClick={() => onJump?.(i)}
                aria-current={active ? 'step' : undefined}
                className="flex min-w-0 items-center gap-2 disabled:cursor-default"
              >
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold',
                    active ? 'bg-teal-600 text-white ring-4 ring-teal-600/15' : done ? 'bg-teal-600/90 text-white' : 'bg-navy-100 text-ink-muted',
                  )}
                >
                  {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
                </span>
                <span className={cn('hidden truncate text-sm md:block', active ? 'font-medium text-ink' : 'text-ink-muted')}>{s}</span>
              </button>
              {i < steps.length - 1 && <span aria-hidden className={cn('h-0.5 min-w-3 flex-1 rounded-full', done ? 'bg-teal-600/70' : 'bg-navy-100')} />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ------------------------------------------------------------------ file drop zone

export function Dropzone({
  onFiles,
  accept,
  multiple,
  title = t.upload.drop,
  hint = t.upload.accepted,
  icon,
  busy,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  title?: string;
  hint?: string;
  icon?: ReactNode;
  busy?: boolean;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        'flex flex-col items-center rounded-[24px] border-2 border-dashed px-6 py-10 text-center transition-colors',
        over ? 'border-teal-600 bg-mint-50' : 'border-mint-200 bg-white',
      )}
    >
      <span className="mb-3 grid size-12 place-items-center rounded-full bg-mint-100 text-teal-700 [&_svg]:size-5">
        {busy ? <Loader2 className="animate-spin" /> : (icon ?? <CloudUpload />)}
      </span>
      <p className="font-medium text-ink">{title}</p>
      <p className="mt-1 text-sm text-ink-muted">{hint}</p>
      <p className="my-3 text-xs text-ink-muted">{t.upload.or}</p>
      <Button variant="secondary" onClick={() => input.current?.click()} disabled={busy}>
        {t.upload.browse}
      </Button>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) onFiles(files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ confirm dialog

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = t.common.confirm,
  tone = 'primary',
  loading,
  children,
  requireText,
  requireReason,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  children?: ReactNode;
  /** User must type this word to confirm (for big, hard-to-undo actions). */
  requireText?: string;
  /** Ask for a reason (logged). */
  requireReason?: string;
}) {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) {
      setTyped('');
      setReason('');
    }
  }, [open]);
  const blocked = (requireText && typed.trim().toUpperCase() !== requireText) || (requireReason && !reason.trim());
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description}>
      {children}
      {requireReason && (
        <Field label={requireReason} htmlFor="confirm-reason" className="mt-4">
          <Input id="confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Re-totalling approved by principal" />
        </Field>
      )}
      {requireText && (
        <Field label={`Type ${requireText} to confirm`} htmlFor="confirm-text" className="mt-4">
          <Input id="confirm-text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </Field>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={() => onConfirm(reason || undefined)} loading={loading} disabled={!!blocked}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ misc

export function InlineError({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <div role="alert" className={cn('flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink', className)}>
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> <div>{children}</div>
    </div>
  );
}

export function Notice({ tone = 'info', icon, children, action, className }: { tone?: 'info' | 'amber' | 'ok' | 'mint'; icon?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  const tones = { info: 'bg-info-soft text-info-ink', amber: 'bg-amber-soft text-amber-ink', ok: 'bg-ok-soft text-ok-ink', mint: 'bg-mint-100 text-teal-800' };
  return (
    <div className={cn('flex flex-col gap-3 rounded-2xl p-4 text-sm sm:flex-row sm:items-center', tones[tone], className)}>
      <div className="flex flex-1 items-start gap-2.5">
        {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>}
        <div className="min-w-0">{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Labelled select used in filter bars. */
export function FilterSelect({ label, value, onChange, options, className }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn('h-10 text-sm sm:w-auto', className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </Select>
  );
}

/** Sticky bar shown while rows are selected. */
export function BulkBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  if (!count) return null;
  return (
    <div className="sticky top-16 z-20 flex flex-wrap items-center gap-2 border-b border-line bg-navy-900 px-5 py-2.5 text-sm text-white lg:top-0">
      <span className="font-medium">{t.common.selected(count)}</span>
      <button type="button" onClick={onClear} className="mr-auto rounded px-2 py-1 text-navy-100 underline-offset-2 hover:underline">
        {t.common.clear}
      </button>
      {children}
    </div>
  );
}

/** "Saved" / "Saving…" indicator for autosaving screens. */
export function SaveIndicator({ state }: { state: 'idle' | 'saving' | 'saved' | 'error' }) {
  return (
    <span aria-live="polite" className={cn('inline-flex items-center gap-1.5 text-sm', state === 'error' ? 'text-danger-ink' : 'text-ink-muted')}>
      {state === 'saving' && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {state === 'saved' && <Check className="size-3.5 text-ok-ink" aria-hidden />}
      {state === 'saving' ? t.common.saving : state === 'saved' ? t.common.saved : state === 'error' ? 'Not saved — check the highlighted cells' : ''}
    </span>
  );
}

/** Warns before closing the tab with unsaved form changes. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
}

/** Download text as a file (CSV error reports etc.). */
export function downloadText(name: string, text: string, mime = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
}
