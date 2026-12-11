import { useMemo, useState } from 'react';
import { Download, History } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { downloadText, FilterSelect, Pagination, Table, Td, Th, THead, toCsv, Tr, usePaged } from '@/components/ui/admin';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { useActivity } from '@/hooks/useAdmin';
import { roleLabel } from '@/lib/permissions';
import { formatDateTime } from '@/utils/formatDate';
import { t } from '@/strings';
import type { ActivityEntry } from '@/types/admin';

const CATS: Record<ActivityEntry['category'], string> = {
  sync: 'Sync',
  marks: 'Marks',
  students: 'Students',
  consent: 'Consent',
  documents: 'Documents',
  settings: 'Settings',
  auth: 'Sign-ins',
  integrations: 'Integrations',
};

export default function ActivityLog() {
  const q = useActivity();
  const [cat, setCat] = useState('');
  const [who, setWho] = useState('');
  const [search, setSearch] = useState('');
  const all = q.data ?? [];
  const list = useMemo(
    () => all.filter((a) => (!cat || a.category === cat) && (!who || a.actorName === who) && (!search || `${a.action} ${a.target ?? ''} ${a.reason ?? ''}`.toLowerCase().includes(search.toLowerCase()))),
    [all, cat, who, search],
  );
  const paged = usePaged(list, 30);
  const actors = [...new Set(all.map((a) => a.actorName))].sort();

  return (
    <>
      <PageHeader
        title={t.activity.title}
        description={t.activity.description}
        actions={<Button variant="outline" disabled={!list.length} onClick={() => downloadText('activity-log.csv', toCsv([['When', 'Who', 'Role', 'Category', 'What', 'About', 'Reason'], ...list.map((a) => [a.at, a.actorName, a.actorRole, a.category, a.action, a.target, a.reason])]))}><Download /> Export CSV</Button>}
      />
      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">Search<Input className="mt-1 h-10 w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Student, exam, action…" /></label>
            <FilterSelect label="Category" value={cat} onChange={setCat} options={[{ value: '', label: 'Everything' }, ...Object.entries(CATS).map(([value, label]) => ({ value, label }))]} />
            <FilterSelect label="Who" value={who} onChange={setWho} options={[{ value: '', label: 'Anyone' }, ...actors.map((a) => ({ value: a, label: a }))]} />
          </div>
          {q.isPending ? <LoadingBlock rows={10} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !list.length ? (
            <EmptyState icon={<History />} title="No activity matches" action={<Button variant="outline" onClick={() => { setCat(''); setWho(''); setSearch(''); }}>Clear filters</Button>} />
          ) : (
            <>
              <Table label="Activity">
                <THead><Th>When</Th><Th>Who</Th><Th>What</Th><Th>Category</Th></THead>
                <tbody>
                  {paged.slice.map((a) => (
                    <Tr key={a.id}>
                      <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(a.at)}</Td>
                      <Td><span className="font-medium">{a.actorName}</span><span className="block text-xs text-ink-muted">{a.actorRole === 'system' ? 'Automatic' : roleLabel(a.actorRole)}</span></Td>
                      <Td>
                        {a.action}
                        {a.target && <span className="block text-xs text-ink-muted">{a.target}</span>}
                        {a.reason && <span className="mt-1 block rounded bg-amber-soft px-2 py-1 text-xs text-amber-ink">Reason: {a.reason}</span>}
                      </Td>
                      <Td><Badge tone={a.category === 'sync' || a.category === 'integrations' ? 'teal' : a.category === 'marks' ? 'navy' : 'neutral'}>{CATS[a.category]}</Badge></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={list.length} shown={paged.slice.length} />
            </>
          )}
        </CardBody>
      </Card>
    </>
  );
}
