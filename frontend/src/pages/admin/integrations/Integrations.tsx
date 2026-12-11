import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Download, Plug, PlugZap, RefreshCw, ShieldCheck, Unplug, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Select, ToggleChip } from '@/components/ui/form';
import { ConfirmDialog, downloadText, InlineError, Notice, Table, Td, Th, THead, toCsv, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, useBadges, useIntegrations, useSyncRuns } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatDateTime, formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import type { IntegrationConnection, IntegrationProvider, SyncEntity, SyncFrequency } from '@/types/admin';
import { ENTITY_LABEL, FREQ_LABEL, providerIcon } from '@/components/admin/IntegrationMeta';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

export default function Integrations() {
  const q = useIntegrations();
  return (
    <>
      <PageHeader title={t.integrations.title} description={t.integrations.description} />
      {q.isPending ? (
        <div className="space-y-5"><Card><LoadingBlock rows={5} /></Card><Card><LoadingBlock rows={4} /></Card></div>
      ) : q.isError ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : (
        <div className="space-y-6">
          {q.data.connection ? <Connected c={q.data.connection} /> : (
            <Notice tone="mint" icon={<Plug />}>
              No school system connected yet. Connect one below and students, classes and marks will flow in automatically. You can still upload Excel files at any time.
            </Notice>
          )}
          <Catalogue providers={q.data.providers} connected={q.data.connection?.providerId} />
          {q.data.connection && <SyncLog />}
        </div>
      )}
    </>
  );
}

function Connected({ c }: { c: IntegrationConnection }) {
  const toast = useToast();
  const badges = useBadges();
  const sync = useAdminMutation(() => adminService.syncNow());
  const settings = useAdminMutation(adminService.saveSyncSettings);
  const disconnect = useAdminMutation(() => adminService.disconnect());
  const [confirmOff, setConfirmOff] = useState(false);
  const [freq, setFreq] = useState(c.frequency);
  const [entities, setEntities] = useState<SyncEntity[]>(c.entities);
  const [promo, setPromo] = useState(c.handlesPromotion);
  const dirty = freq !== c.frequency || promo !== c.handlesPromotion || entities.join() !== c.entities.join();
  const conflicts = badges.data?.conflicts ?? 0;
  const statusTone = c.lastSyncStatus === 'failed' ? 'danger' : c.lastSyncStatus === 'partial' ? 'amber' : 'ok';

  return (
    <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
      <Card>
        <CardHeader
          title={c.displayName}
          description={`${c.providerName} · connected by ${c.connectedBy} ${formatRelative(c.connectedAt)}`}
          icon={<PlugZap />}
          action={<Badge tone={c.status === 'connected' ? 'ok' : 'danger'}>{c.status === 'connected' ? <><CheckCircle2 aria-hidden /> Connected</> : <><XCircle aria-hidden /> Needs attention</>}</Badge>}
        />
        <CardBody className="space-y-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-2xl bg-canvas p-3"><dt className="text-ink-muted">Last sync</dt><dd className="mt-1 font-medium">{c.lastSyncAt ? formatRelative(c.lastSyncAt) : 'Never'}</dd><dd className="mt-1"><Badge tone={statusTone}>{c.lastSyncStatus === 'partial' ? 'Some records need review' : c.lastSyncStatus === 'failed' ? 'Failed' : 'All good'}</Badge></dd></div>
            <div className="rounded-2xl bg-canvas p-3"><dt className="text-ink-muted">Schedule</dt><dd className="mt-1 font-medium">{FREQ_LABEL[c.frequency]}</dd></div>
            <div className="rounded-2xl bg-canvas p-3"><dt className="text-ink-muted">Access</dt><dd className="mt-1 flex items-center gap-1.5 font-medium"><ShieldCheck className="size-4 text-teal-700" aria-hidden /> Read-only</dd><dd className="mt-1 text-xs text-ink-muted">Raahi never writes to your system.</dd></div>
          </dl>
          {conflicts > 0 && (
            <Notice tone="amber" icon={<AlertTriangle />} action={<Link to="/institution/integrations/conflicts" className={buttonClasses('primary', 'sm')}>Review {conflicts} <ArrowRight /></Link>}>
              {conflicts} values differ between {c.displayName} and Raahi. Nothing changes until you choose.
            </Notice>
          )}
          <InlineError>{sync.error ? errMsg(sync.error) : null}</InlineError>
          <div className="flex flex-wrap gap-2">
            <Button loading={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: (r) => toast('Sync finished', { body: `${r.added} added, ${r.updated} updated, ${r.skipped} skipped.` }) })}><RefreshCw /> Sync now</Button>
            <Link to={`/institution/integrations/connect/${c.providerId}`} className={buttonClasses("outline")}>Change setup</Link>
            <Button variant="ghost" className="text-danger-ink" onClick={() => setConfirmOff(true)}><Unplug /> {t.integrations.disconnect}</Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sync settings" />
        <CardBody className="space-y-4">
          <Field label="How often" htmlFor="freq">
            <Select id="freq" value={freq} onChange={(e) => setFreq(e.target.value as SyncFrequency)}>
              {(Object.keys(FREQ_LABEL) as SyncFrequency[]).map((f) => <option key={f} value={f}>{FREQ_LABEL[f]}</option>)}
            </Select>
          </Field>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">What to bring in</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ENTITY_LABEL) as SyncEntity[]).map((e) => (
                <ToggleChip key={e} selected={entities.includes(e)} onToggle={() => setEntities((l) => (l.includes(e) ? l.filter((x) => x !== e) : [...l, e]))}>{ENTITY_LABEL[e]}</ToggleChip>
              ))}
            </div>
          </fieldset>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={promo} onChange={(e) => setPromo(e.target.checked)} />
            <span><span className="font-medium">My school system moves students up each year</span><span className="block text-ink-muted">Raahi then skips its own year-end promotion and follows your system.</span></span>
          </label>
          <InlineError>{settings.error ? errMsg(settings.error) : null}</InlineError>
          <div className="flex justify-end">
            <Button disabled={!dirty || !entities.length} loading={settings.isPending} onClick={() => settings.mutate({ frequency: freq, entities, handlesPromotion: promo }, { onSuccess: () => toast('Sync settings saved') })}>Save settings</Button>
          </div>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        tone="danger"
        loading={disconnect.isPending}
        title={`Disconnect ${c.displayName}?`}
        confirmLabel="Disconnect"
        requireText="DISCONNECT"
        onConfirm={() => disconnect.mutate(undefined, { onSuccess: () => { setConfirmOff(false); toast('Disconnected', { body: 'Access has been revoked. Your data in Raahi is unchanged.' }); } })}
      >
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><strong>Stays:</strong> every student, mark and document already in Raahi. They keep the “Synced” label.</li>
          <li><strong>Stops:</strong> new changes from your school system. Raahi's access key is deleted.</li>
          <li>You can reconnect later. Open conflicts are kept until you resolve them.</li>
        </ul>
        <InlineError className="mt-3">{disconnect.error ? errMsg(disconnect.error) : null}</InlineError>
      </ConfirmDialog>
    </div>
  );
}

function Catalogue({ providers, connected }: { providers: IntegrationProvider[]; connected?: string }) {
  const systems = providers.filter((p) => p.auth !== 'file');
  const files = providers.filter((p) => p.auth === 'file');
  const card = (p: IntegrationProvider) => (
    <li key={p.id} className="flex flex-col rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-mint-100 text-teal-700 [&_svg]:size-5">{providerIcon(p)}</span>
        <div className="min-w-0">
          <p className="font-medium">{p.name}</p>
          <p className="text-xs text-ink-muted">{p.auth === 'oauth' ? 'Sign in to approve' : p.auth === 'api_key' ? 'API key' : 'File drop'}{p.realtime ? ' · real-time' : ''}</p>
        </div>
      </div>
      <p className="mt-3 flex-1 text-sm text-ink-soft">{p.description}</p>
      <p className="mt-2 text-xs text-ink-muted">Brings in {p.supports.map((s) => ENTITY_LABEL[s].toLowerCase()).join(', ')}.</p>
      <div className="mt-4">
        {connected === p.id ? <Badge tone="ok"><CheckCircle2 aria-hidden /> Connected</Badge> : (
          <Link to={`/institution/integrations/connect/${p.id}`} className={buttonClasses(connected ? 'outline' : 'secondary', 'sm')} aria-label={`Connect ${p.name}`}>
            {connected ? 'Switch to this' : 'Connect'}
          </Link>
        )}
      </div>
    </li>
  );
  return (
    <>
      <Card>
        <CardHeader title="School systems" description="Connect the ERP or student information system your school already uses." />
        <CardBody><ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{systems.map(card)}</ul></CardBody>
      </Card>
      <Card>
        <CardHeader title="Scheduled file sync" description="No API? Your system can drop an export file every night and Raahi picks it up." />
        <CardBody><ul className="grid gap-4 sm:grid-cols-2">{files.map(card)}</ul></CardBody>
      </Card>
    </>
  );
}

function SyncLog() {
  const q = useSyncRuns();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="Sync history" description="Every sync, what changed and anything that failed." />
      <CardBody>
        {q.isPending ? <LoadingBlock rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
          <Table label="Sync history">
            <THead>
              <Th>When</Th>
              <Th>Started by</Th>
              <Th className="text-right">Added</Th>
              <Th className="text-right">Updated</Th>
              <Th className="text-right">Skipped</Th>
              <Th className="text-right">Failed</Th>
              <Th className="text-right">To review</Th>
              <Th><span className="sr-only">Errors</span></Th>
            </THead>
            <tbody>
              {q.data.slice(0, 14).map((r) => (
                <Fragment key={r.id}>
                  <Tr>
                    <Td className="whitespace-nowrap">{formatDateTime(r.startedAt)}</Td>
                    <Td>{r.trigger === 'scheduled' ? 'Schedule' : r.trigger === 'file_drop' ? 'File drop' : 'Manual'}</Td>
                    <Td className="text-right tabular-nums">{r.added}</Td>
                    <Td className="text-right tabular-nums">{r.updated}</Td>
                    <Td className="text-right tabular-nums">{r.skipped}</Td>
                    <Td className={`text-right tabular-nums ${r.failed ? 'font-medium text-danger-ink' : ''}`}>{r.failed}</Td>
                    <Td className="text-right tabular-nums">{r.conflicts}</Td>
                    <Td className="text-right whitespace-nowrap">
                      {r.errors.length > 0 && (
                        <>
                          <Button size="sm" variant="ghost" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Hide' : 'Errors'}</Button>
                          <Button size="icon" variant="ghost" aria-label="Download errors as CSV" onClick={() => downloadText(`sync-errors-${r.startedAt.slice(0, 10)}.csv`, toCsv([['Record', 'Problem'], ...r.errors.map((e) => [e.record, e.message])]))}><Download /></Button>
                        </>
                      )}
                    </Td>
                  </Tr>
                  {open === r.id && (
                    <tr>
                      <td colSpan={8} className="bg-danger-soft/40 px-5 py-3 text-sm">
                        <ul className="space-y-1">{r.errors.map((e, i) => <li key={i}><strong>{e.record}:</strong> {e.message}</li>)}</ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}
