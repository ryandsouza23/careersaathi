import { useState, type KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { ToggleChip } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';

/** Multi-select chips with an "add your own" input. */
export function ChipSelect({
  options,
  value,
  onChange,
  allowCustom = true,
  customLabel = 'Add your own',
  max,
  label,
}: {
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  allowCustom?: boolean;
  customLabel?: string;
  max?: number;
  label: string;
}) {
  const [draft, setDraft] = useState('');
  const custom = value.filter((v) => !options.includes(v));
  const toggle = (opt: string) =>
    onChange(value.includes(opt) ? value.filter((v) => v !== opt) : max && value.length >= max ? value : [...value, opt]);
  const add = () => {
    const t = draft.trim().replace(/\s+/g, ' ');
    if (!t) return;
    if (!value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t.slice(0, 40)]);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  };
  return (
    <div className="space-y-3">
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <ToggleChip key={o} selected={value.includes(o)} onToggle={() => toggle(o)}>
            {o}
          </ToggleChip>
        ))}
        {custom.map((c) => (
          <span key={c} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-teal-600 bg-teal-600 pr-1.5 pl-4 text-sm font-medium text-white">
            {c}
            <button type="button" onClick={() => onChange(value.filter((v) => v !== c))} className="grid size-7 place-items-center rounded-full hover:bg-white/20" aria-label={`Remove ${c}`}>
              <X className="size-3.5" />
            </button>
          </span>
        ))}
      </div>
      {allowCustom && (
        <div className="flex max-w-md gap-2">
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder={customLabel} aria-label={customLabel} maxLength={40} />
          <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()} className="h-11">
            <Plus /> Add
          </Button>
        </div>
      )}
    </div>
  );
}
