import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout/PageHeader';
import { Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { EmptyState, QueryState } from '@/components/shared/States';
import { RevenueChart } from '@/components/shared/RevenueChart';
import { Section, StatTile } from '@/components/shared/bits';
import { useBillingSummary } from '@/hooks/queries';
import { date, daysUntil, rupees, rupeesShort } from '@/lib/format';

export default function BillingSummary() {
  const q = useBillingSummary();
  return (
    <>
      <PageHeader title="Billing summary" description="Recurring revenue, money owed and what's renewing soon. Amounts are before GST except outstanding and overdue." />
      <QueryState query={q}>
        {(b) => (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="MRR" value={rupeesShort(b.mrr)} hint={rupees(b.mrr)} />
              <StatTile label="ARR" value={rupeesShort(b.arr)} hint={rupees(b.arr)} />
              <StatTile label="Outstanding" value={rupees(b.outstanding, true)} to="/billing/invoices?status=issued" />
              <StatTile label="Overdue" value={rupees(b.overdue, true)} tone={b.overdue ? 'danger' : 'default'} to="/billing/invoices?status=overdue" />
            </div>
            <Section title="Revenue by month" description="Payments received">
              <div className="px-4 pb-5">
                <RevenueChart data={b.revenueByMonth} height={300} />
              </div>
            </Section>
            <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
              <Section title="Renewals">
                <dl className="divide-y divide-line border-t border-line">
                  {b.renewals.map((r) => (
                    <div key={r.days} className="flex items-baseline justify-between gap-3 px-6 py-4">
                      <dt className="text-sm text-ink-muted">Next {r.days} days</dt>
                      <dd className="text-right">
                        <span className="font-semibold tabular-nums">{rupees(r.amount)}</span>
                        <span className="block text-xs text-ink-muted">{r.count === 1 ? '1 school' : `${r.count} schools`}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              </Section>
              <Section title="Renewing in the next 90 days">
                {b.upcomingRenewals.length === 0 ? (
                  <EmptyState title="No renewals in the next 90 days" className="py-6" />
                ) : (
                  <Table label="Upcoming renewals">
                    <THead>
                      <Th>School</Th>
                      <Th>Renews</Th>
                      <Th className="text-right">Amount</Th>
                    </THead>
                    <tbody>
                      {b.upcomingRenewals.map((r) => (
                        <Tr key={r.schoolId}>
                          <Td>
                            <Link to={`/schools/${r.schoolId}?tab=billing`} className="font-medium hover:underline">{r.schoolName}</Link>
                          </Td>
                          <Td>
                            {date(r.renewsOn)} <span className="text-xs text-ink-muted">({daysUntil(r.renewsOn)} days)</span>
                          </Td>
                          <Td className="text-right tabular-nums">{rupees(r.amount)}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Section>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}
