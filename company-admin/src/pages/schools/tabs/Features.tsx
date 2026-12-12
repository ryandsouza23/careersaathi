import { useEffect, useState } from 'react';
import { Check, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { Badge } from '@/components/ui/badge';
import { QueryState } from '@/components/shared/States';
import { ErrorText, FEATURE_LABEL, Section } from '@/components/shared/bits';
import { useFeatures, usePlatformMutation } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { date, istDateToIso, todayIst } from '@/lib/format';
import type { FeatureKey, FeatureState, SchoolDetail } from '@/types';

export function FeaturesTab({ school }: { school: SchoolDetail }) {
  const { user } = useAuth();
  const q = useFeatures(school.id);
  const [editing, setEditing] = useState<FeatureState | null>(null);
  const manage = can(user?.role, 'features.manage');
  return (
    <Section title="Features" description={`What ${school.name} can use. The plan (${school.planName}) decides, unless you add an override for this school.`}>
      <QueryState query={q}>
        {(list) => (
          <Table label="Features">
            <THead>
              <Th>Feature</Th>
              <Th>In plan</Th>
              <Th>Override</Th>
              <Th>School gets</Th>
              {manage && <Th><span className="sr-only">Actions</span></Th>}
            </THead>
            <tbody>
              {list.map((f) => (
                <Tr key={f.key}>
                  <Td className="font-medium">{FEATURE_LABEL[f.key]}</Td>
                  <Td>{f.inPlan ? <Check className="size-4 text-ok-ink" aria-label="Yes" /> : <Minus className="size-4 text-ink-muted" aria-label="No" />}</Td>
                  <Td>
                    {f.override ? (
                      <div>
                        <Badge tone={f.override.enabled ? 'teal' : 'amber'}>Forced {f.override.enabled ? 'on' : 'off'}</Badge>
                        <p className="mt-1 max-w-sm text-xs text-ink-muted">
                          {f.override.reason} · {f.override.by}
                          {f.override.expiresAt ? ` · until ${date(f.override.expiresAt)}` : ' · no end date'}
                        </p>
                      </div>
                    ) : (
                      <span className="text-ink-muted">Follows plan</span>
                    )}
                  </Td>
                  <Td>{f.effective ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}</Td>
                  {manage && (
                    <Td className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(f)}>Change</Button>
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </QueryState>
      <OverrideDialog school={school} feature={editing} onClose={() => setEditing(null)} />
    </Section>
  );
}

function OverrideDialog({ school, feature, onClose }: { school: SchoolDetail; feature: FeatureState | null; onClose: () => void }) {
  const [mode, setMode] = useState<'plan' | 'on' | 'off'>('plan');
  const [reason, setReason] = useState('');
  const [expires, setExpires] = useState('');
  const m = usePlatformMutation((b: { key: FeatureKey; enabled: boolean | null; reason?: string; expiresAt?: string }) => platform.setFeatures(school.id, [b]), 'Feature updated');
  useEffect(() => {
    if (feature) {
      setMode(feature.override ? (feature.override.enabled ? 'on' : 'off') : 'plan');
      setReason('');
      setExpires('');
      m.reset();
    }
  }, [feature]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!feature) return <Dialog open={false} onClose={onClose} title=""><span /></Dialog>;
  const ok = mode === 'plan' ? !!feature.override : reason.trim().length > 0;
  return (
    <Dialog open={!!feature} onClose={onClose} title={FEATURE_LABEL[feature.key]} description={`${school.name}. The plan ${feature.inPlan ? 'includes' : "doesn't include"} this feature.`}>
      <fieldset className="space-y-2">
        <legend className="sr-only">Setting</legend>
        {(['plan', 'on', 'off'] as const).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input type="radio" className="accent-teal-600" checked={mode === k} onChange={() => setMode(k)} />
            {k === 'plan' ? `Follow the plan (${feature.inPlan ? 'on' : 'off'})` : k === 'on' ? 'Force on for this school' : 'Force off for this school'}
          </label>
        ))}
      </fieldset>
      {mode !== 'plan' && (
        <div className="mt-4 space-y-4">
          <Field label="Reason" htmlFor="ov-reason">
            <Textarea id="ov-reason" className="min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field label="Ends on" htmlFor="ov-exp" optional hint="After this date the school follows the plan again.">
            <Input id="ov-exp" type="date" min={todayIst()} value={expires} onChange={(e) => setExpires(e.target.value)} className="max-w-56" />
          </Field>
        </div>
      )}
      <div className="mt-4">
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          disabled={!ok}
          loading={m.isPending}
          onClick={() =>
            m.mutate(
              mode === 'plan'
                ? { key: feature.key, enabled: null }
                : { key: feature.key, enabled: mode === 'on', reason: reason.trim(), expiresAt: expires ? istDateToIso(expires) : undefined },
              { onSuccess: onClose },
            )
          }
        >
          Save
        </Button>
      </div>
    </Dialog>
  );
}
