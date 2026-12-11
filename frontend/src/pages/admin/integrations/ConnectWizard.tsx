import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select, ToggleChip } from '@/components/ui/form';
import { InlineError, Notice, Stepper, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, useIntegrations, useStructure } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { guessColumn } from '@/lib/sheet';
import { t } from '@/strings';
import type { ConnectionTestResult, IntegrationProvider, SyncEntity, SyncFrequency, SyncPreview } from '@/types/admin';
import { ENTITY_LABEL, FREQ_LABEL, providerIcon } from '@/components/admin/IntegrationMeta';

const STEPS = ['Give access', 'Choose data', 'Test', 'Match classes', 'Preview', 'Finish'];
const FIELDS: { key: string; label: string; aliases: string[] }[] = [
  { key: 'admissionNo', label: 'Admission number', aliases: ['adm_no', 'admission', 'admno'] },
  { key: 'name', label: 'Student name', aliases: ['full_name', 'name', 'student_name'] },
  { key: 'class', label: 'Class', aliases: ['cls', 'class', 'grade'] },
  { key: 'section', label: 'Section', aliases: ['sec', 'section', 'div'] },
  { key: 'dob', label: 'Date of birth', aliases: ['dob', 'birth'] },
  { key: 'gender', label: 'Gender', aliases: ['gender', 'sex'] },
  { key: 'guardianName', label: 'Parent / guardian name', aliases: ['guardian_name', 'parent', 'father'] },
  { key: 'guardianMobile', label: 'Parent / guardian mobile', aliases: ['guardian_phone', 'mobile', 'phone'] },
  { key: 'guardianEmail', label: 'Parent / guardian email', aliases: ['guardian_email', 'email'] },
];
const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

export default function ConnectWizard() {
  const { providerId = '' } = useParams();
  const q = useIntegrations();
  if (q.isPending) return <Card><LoadingBlock rows={8} /></Card>;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const provider = q.data.providers.find((p) => p.id === providerId);
  if (!provider) return <Card><ErrorState error={new ApiError('We don’t know that system. Pick one from the list.', 404, 'NOT_FOUND')} /></Card>;
  const existing = q.data.connection?.providerId === provider.id ? q.data.connection : null;
  return <Wizard provider={provider} existing={existing} />;
}

function Wizard({ provider, existing }: { provider: IntegrationProvider; existing: { classMap: Record<string, string>; fieldMap: Record<string, string>; entities: SyncEntity[]; frequency: SyncFrequency; displayName: string } | null }) {
  const nav = useNavigate();
  const toast = useToast();
  const structure = useStructure();
  const [step, setStep] = useState(0);
  const [maxReached, setMax] = useState(0);
  const [authorised, setAuthorised] = useState(false);
  const [authorising, setAuthorising] = useState(false);
  const [apiUrl, setApiUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [displayName, setDisplayName] = useState(existing?.displayName ?? provider.name);
  const [entities, setEntities] = useState<SyncEntity[]>(existing?.entities ?? provider.supports.filter((e) => e !== 'attendance'));
  const [frequency, setFrequency] = useState<SyncFrequency>(existing?.frequency ?? (provider.auth === 'file' ? 'daily' : 'daily'));
  const [test, setTest] = useState<ConnectionTestResult | null>(null);
  const [classMap, setClassMap] = useState<Record<string, string>>(existing?.classMap ?? {});
  const [fieldMap, setFieldMap] = useState<Record<string, string>>(existing?.fieldMap ?? {});
  const [preview, setPreview] = useState<SyncPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const testM = useAdminMutation(adminService.testConnection);
  const previewM = useAdminMutation(adminService.previewSync);
  const connectM = useAdminMutation(adminService.connect);
  const classes = structure.data?.classes ?? [];
  const isFile = provider.auth === 'file';

  const go = (n: number) => {
    setError(null);
    setStep(n);
    setMax((m) => Math.max(m, n));
  };

  // When the test finds remote classes, guess the mapping ("X-A" → "10-A").
  useEffect(() => {
    if (!test) return;
    const roman: Record<string, string> = { VIII: '8', IX: '9', X: '10', XI: '11', XII: '12' };
    setClassMap((cur) => Object.fromEntries(test.remoteClasses.map((rc) => {
      const [g, s] = rc.split('-');
      const guess = `${roman[g] ?? g}-${s}`;
      return [rc, cur[rc] ?? (classes.some((c) => c.id === guess) ? guess : '')];
    })));
    setFieldMap((cur) => Object.fromEntries(FIELDS.map((f) => [f.key, cur[f.key] ?? guessColumn(test.remoteFields, f.aliases)])));
  }, [test, classes]);

  const runTest = () =>
    testM.mutate(
      { providerId: provider.id, apiUrl, apiKey },
      { onSuccess: (r) => setTest(r), onError: (e) => setError(errMsg(e)) },
    );

  const next = () => {
    setError(null);
    if (step === 0) {
      if (provider.auth === 'oauth' && !authorised) return setError(`Sign in to ${provider.name} and approve access first.`);
      if (provider.auth === 'api_key' && (!apiUrl.trim() || !apiKey.trim())) return setError('Enter the API address and key from your school system.');
      return go(1);
    }
    if (step === 1) {
      if (!entities.length) return setError('Choose at least one kind of data.');
      go(2);
      runTest();
      return;
    }
    if (step === 2) {
      if (!test?.ok) return setError('The connection test must pass before you continue.');
      return go(3);
    }
    if (step === 3) {
      const unmapped = Object.entries(classMap).filter(([, v]) => !v).map(([k]) => k);
      if (!fieldMap.admissionNo || !fieldMap.name) return setError('Choose which field holds the admission number and the student name.');
      go(4);
      previewM.mutate({ classMap, entities }, { onSuccess: setPreview, onError: (e) => setError(errMsg(e)) });
      if (unmapped.length) toast(`${unmapped.length} classes will be skipped`, { tone: 'info', body: `${unmapped.join(', ')} are not matched to a Raahi class.` });
      return;
    }
    if (step === 4) return go(5);
  };

  const finish = () =>
    connectM.mutate(
      { providerId: provider.id, displayName, entities, frequency, classMap, fieldMap },
      {
        onSuccess: () => {
          toast(`${displayName} connected`, { body: 'The first sync is done. You will only be asked when something needs a decision.' });
          nav('/institution/integrations');
        },
        onError: (e) => setError(errMsg(e)),
      },
    );

  return (
    <>
      <PageHeader back={{ to: '/institution/integrations', label: t.integrations.title }} title={`Connect ${provider.name}`} description="Read-only: Raahi reads from your system and never changes it. About five minutes." />
      <Card className="mx-auto max-w-4xl">
        <CardBody className="space-y-6">
          <Stepper steps={STEPS} current={step} maxReached={maxReached} onJump={(i) => i <= maxReached && i < step && go(i)} />

          {step === 0 && (
            <section className="space-y-4" aria-labelledby="s0">
              <h2 id="s0" className="flex items-center gap-2 text-lg font-semibold"><span className="[&_svg]:size-5 text-teal-700">{providerIcon(provider)}</span> Give Raahi access</h2>
              {provider.auth === 'oauth' && (
                <>
                  <p className="text-sm text-ink-soft">You'll sign in to {provider.name} in a new window and approve <strong>read-only</strong> access. Ask your IT admin if you don't have admin access.</p>
                  {authorised ? (
                    <Notice tone="ok" icon={<CheckCircle2 />}>Access approved by your {provider.name} admin account.</Notice>
                  ) : (
                    <Button
                      loading={authorising}
                      onClick={() => {
                        setAuthorising(true);
                        window.setTimeout(() => { setAuthorising(false); setAuthorised(true); }, 900);
                      }}
                    >
                      <ExternalLink /> Sign in to {provider.name}
                    </Button>
                  )}
                </>
              )}
              {provider.auth === 'api_key' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="API address" htmlFor="api-url" hint="Usually on the ERP's Settings → API page." className="sm:col-span-2">
                    <Input id="api-url" placeholder="https://erp.yourschool.in/api" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
                  </Field>
                  <Field label="API key" htmlFor="api-key" hint="Create a read-only key. It is stored encrypted and never shown again.">
                    <Input id="api-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                  </Field>
                </div>
              )}
              {isFile && (
                <div className="space-y-3 text-sm text-ink-soft">
                  {provider.id === 'file-email' ? (
                    <p>Ask your school system to email its nightly student and marks export to <strong className="font-mono text-ink">nexus-123@sync.raahi.example</strong>. Raahi reads attachments from that address only.</p>
                  ) : (
                    <p>Ask your school system to save its nightly export to the shared folder below. Raahi checks it every night at 2 am.</p>
                  )}
                  <ol className="list-decimal space-y-1 pl-5">
                    <li>Export students (and marks, if you have them) as Excel or CSV.</li>
                    <li>Keep the same column names every time so the mapping keeps working.</li>
                    <li>Raahi only adds and updates. It never deletes students from a file.</li>
                  </ol>
                  {provider.id === 'file-folder' && <p className="rounded-lg bg-canvas p-3 font-mono text-ink">sftp://sync.raahi.example/nexus-123/incoming</p>}
                </div>
              )}
              <Field label="Name for this connection" htmlFor="disp" className="max-w-sm"><Input id="disp" value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
            </section>
          )}

          {step === 1 && (
            <section className="space-y-5" aria-labelledby="s1">
              <h2 id="s1" className="text-lg font-semibold">What should Raahi bring in?</h2>
              <div className="flex flex-wrap gap-2">
                {provider.supports.map((e) => (
                  <ToggleChip key={e} selected={entities.includes(e)} onToggle={() => setEntities((l) => (l.includes(e) ? l.filter((x) => x !== e) : [...l, e]))}>{ENTITY_LABEL[e]}</ToggleChip>
                ))}
              </div>
              <Notice tone="info" icon={<ShieldCheck />}>Direction: <strong>from your school system into Raahi only</strong>. Changes you make in Raahi stay in Raahi. If both change the same value, you'll be asked which to keep.</Notice>
              <Field label="How often" htmlFor="wf" className="max-w-sm">
                <Select id="wf" value={frequency} onChange={(e) => setFrequency(e.target.value as SyncFrequency)}>
                  {(Object.keys(FREQ_LABEL) as SyncFrequency[]).filter((f) => provider.realtime || f !== 'realtime').map((f) => <option key={f} value={f}>{FREQ_LABEL[f]}</option>)}
                </Select>
              </Field>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-4" aria-labelledby="s2" aria-live="polite">
              <h2 id="s2" className="text-lg font-semibold">Testing the connection</h2>
              {testM.isPending && <p className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking…</p>}
              {test && (
                <ul className="space-y-2">
                  {test.checks.map((c) => (
                    <li key={c.label} className="flex items-start gap-2 text-sm">
                      {c.ok ? <CheckCircle2 className="mt-0.5 size-4 text-ok-ink" aria-hidden /> : <XCircle className="mt-0.5 size-4 text-danger-ink" aria-hidden />}
                      <span><span className="font-medium">{c.label}</span>{c.detail && <span className="block text-ink-muted">{c.detail}</span>}</span>
                    </li>
                  ))}
                </ul>
              )}
              {test && !test.ok && <Button variant="outline" onClick={() => go(0)}><ArrowLeft /> Fix access details</Button>}
              {!testM.isPending && <Button variant="ghost" onClick={runTest}>Run the test again</Button>}
            </section>
          )}

          {step === 3 && test && (
            <section className="space-y-6" aria-labelledby="s3">
              <div>
                <h2 id="s3" className="text-lg font-semibold">Match classes</h2>
                <p className="mt-1 text-sm text-ink-muted">Your system names classes differently. We guessed where we could; check the rest. Unmatched classes are skipped.</p>
              </div>
              <Table label="Class matching">
                <THead><Th>In {provider.name}</Th><Th>In Raahi</Th></THead>
                <tbody>
                  {Object.keys(classMap).map((rc) => (
                    <Tr key={rc} className={!classMap[rc] ? 'bg-amber-soft/50' : undefined}>
                      <Td className="font-mono">{rc}</Td>
                      <Td>
                        <Select aria-label={`Raahi class for ${rc}`} className="h-9 max-w-48" value={classMap[rc]} onChange={(e) => setClassMap({ ...classMap, [rc]: e.target.value })}>
                          <option value="">Skip this class</option>
                          {classes.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}
                        </Select>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <div>
                <h3 className="font-semibold">Match fields</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {FIELDS.map((f) => (
                    <Field key={f.key} label={f.label} htmlFor={`fm-${f.key}`}>
                      <Select id={`fm-${f.key}`} value={fieldMap[f.key] ?? ''} onChange={(e) => setFieldMap({ ...fieldMap, [f.key]: e.target.value })}>
                        <option value="">Not in my system</option>
                        {test.remoteFields.map((r) => <option key={r} value={r}>{r}</option>)}
                      </Select>
                    </Field>
                  ))}
                </div>
              </div>
            </section>
          )}

          {step === 4 && (
            <section className="space-y-4" aria-labelledby="s4">
              <h2 id="s4" className="text-lg font-semibold">What the first sync will do</h2>
              {!preview ? <LoadingBlock rows={4} /> : (
                <>
                  <dl className="grid gap-3 sm:grid-cols-4">
                    {[
                      ['New students', preview.students.add],
                      ['Students updated', preview.students.update],
                      ['Classes', preview.classes],
                      ['Marks', preview.marks],
                    ].map(([l, v]) => (
                      <div key={l} className="rounded-2xl bg-canvas p-3"><dt className="text-sm text-ink-muted">{l}</dt><dd className="text-2xl font-semibold tabular-nums">{v}</dd></div>
                    ))}
                  </dl>
                  <p className="text-sm text-ink-muted">{preview.students.unchanged} students already match and won't change. Values you've edited in Raahi are never overwritten silently.</p>
                  <Table label="Sample of records">
                    <THead><Th>Student</Th><Th>Their class</Th><Th>Raahi class</Th><Th>Action</Th></THead>
                    <tbody>
                      {preview.sample.map((s) => (
                        <Tr key={s.name}><Td>{s.name}</Td><Td className="font-mono">{s.remoteClass}</Td><Td>{s.mappedClass}</Td><Td><Badge tone={s.action === 'add' ? 'teal' : 'neutral'}>{s.action === 'add' ? 'Add' : 'Update'}</Badge></Td></Tr>
                      ))}
                    </tbody>
                  </Table>
                </>
              )}
            </section>
          )}

          {step === 5 && (
            <section className="space-y-3" aria-labelledby="s5">
              <h2 id="s5" className="text-lg font-semibold">Ready to connect</h2>
              <ul className="space-y-1.5 text-sm">
                <li><strong>{displayName}</strong> ({provider.name}), read-only.</li>
                <li>Brings in: {entities.map((e) => ENTITY_LABEL[e].toLowerCase()).join(', ')}.</li>
                <li>Schedule: {FREQ_LABEL[frequency].toLowerCase()}.</li>
                <li>{Object.values(classMap).filter(Boolean).length} classes matched{Object.values(classMap).some((v) => !v) && `, ${Object.values(classMap).filter((v) => !v).length} skipped`}.</li>
                <li>Every synced record shows a “Synced” label so staff know where it came from.</li>
              </ul>
            </section>
          )}

          <InlineError>{error}</InlineError>

          <div className="flex items-center justify-between border-t border-line pt-5">
            {step === 0 ? (
              <Link to="/institution/integrations" className={buttonClasses('ghost')}>{t.common.cancel}</Link>
            ) : (
              <Button variant="ghost" onClick={() => go(step - 1)}><ArrowLeft /> {t.common.back}</Button>
            )}
            {step < 5 ? (
              <Button onClick={next} disabled={(step === 2 && testM.isPending) || (step === 4 && !preview)}>{t.common.continue} <ArrowRight /></Button>
            ) : (
              <Button onClick={finish} loading={connectM.isPending}>Connect and run first sync</Button>
            )}
          </div>
        </CardBody>
      </Card>
    </>
  );
}
