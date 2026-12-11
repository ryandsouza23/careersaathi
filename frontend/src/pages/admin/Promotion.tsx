import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, GraduationCap, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Checkbox, ConfirmDialog, InlineError, Notice, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, usePromotionPreview } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { t } from '@/strings';

export default function Promotion() {
  const q = usePromotionPreview();
  const toast = useToast();
  const [hold, setHold] = useState<Set<string> | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<{ promoted: number; alumni: number; held: number } | null>(null);
  const run = useAdminMutation(adminService.promote);
  const held = hold ?? new Set(q.data?.held.map((h) => h.studentId) ?? []);
  const total = q.data?.moves.reduce((n, m) => n + m.count, 0) ?? 0;

  return (
    <>
      <PageHeader back={{ to: '/institution/settings', label: 'Settings' }} title={t.promotion.title} description={t.promotion.description} />
      {q.isPending ? <Card><LoadingBlock rows={8} /></Card> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : done ? (
        <Card><EmptyState icon={<GraduationCap />} title="Promotion complete" description={`${done.promoted} students moved up, ${done.alumni} became alumni, ${done.held} stayed in their class. Marks history is kept for every student.`} action={<Link to="/institution/students" className={buttonClasses('primary')}>Go to students</Link>} /></Card>
      ) : (
        <div className="space-y-5">
          {q.data.handledBySync && (
            <Notice tone="info" icon={<RefreshCw />} action={<Link to="/institution/integrations" className={buttonClasses('outline', 'sm')}>Sync settings</Link>}>
              Your school system handles promotion. The next sync will move students automatically, so you don't need to do this here.
            </Notice>
          )}
          <Card>
            <CardHeader title="What will happen" description="Check every move. Nothing changes until you confirm." />
            <CardBody>
              <Table label="Class moves">
                <THead><Th>From</Th><Th /><Th>To</Th><Th className="text-right">Students</Th></THead>
                <tbody>
                  {q.data.moves.map((m) => (
                    <Tr key={m.from}>
                      <Td className="font-medium">{m.from}</Td>
                      <Td><ArrowRight className="size-4 text-ink-muted" aria-hidden /></Td>
                      <Td>{m.to === 'alumni' ? <span className="flex items-center gap-1.5"><GraduationCap className="size-4" aria-hidden /> Alumni</span> : m.to}</Td>
                      <Td className="text-right tabular-nums">{m.count}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Students to keep in their class" description="Suggested because they are below pass marks in two or more subjects. Untick anyone who should move up." />
            <CardBody>
              {!q.data.held.length ? <p className="text-sm text-ink-muted">No one is suggested to stay back.</p> : (
                <Table label="Students to hold back">
                  <THead><Th className="w-10"><span className="sr-only">Keep</span></Th><Th>Student</Th><Th>Class</Th><Th>Why</Th></THead>
                  <tbody>
                    {q.data.held.map((h) => (
                      <Tr key={h.studentId} selected={held.has(h.studentId)}>
                        <Td><Checkbox checked={held.has(h.studentId)} onChange={(v) => { const n = new Set(held); if (v) n.add(h.studentId); else n.delete(h.studentId); setHold(n); }} label={`Keep ${h.name} in ${h.classId}`} /></Td>
                        <Td className="font-medium">{h.name}</Td>
                        <Td>{h.classId}</Td>
                        <Td className="text-ink-soft">{h.reason}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
              <div className="mt-5 flex justify-end">
                <Button onClick={() => setConfirm(true)} disabled={q.data.handledBySync}>Review and promote</Button>
              </div>
            </CardBody>
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => { setConfirm(false); run.reset(); }}
        tone="danger"
        requireText="PROMOTE"
        loading={run.isPending}
        title="Promote every class?"
        confirmLabel="Promote"
        onConfirm={(_r) => run.mutate({ holdIds: [...held], confirmText: 'PROMOTE' }, { onSuccess: (r) => { setConfirm(false); setDone(r); toast('Students promoted', { body: `${r.promoted} moved up, ${r.alumni} alumni.` }); } })}
      >
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><strong>{total - held.size}</strong> students move up one grade, keeping their section.</li>
          <li>Grade 12 students become alumni. Their records stay readable.</li>
          <li><strong>{held.size}</strong> stay in their current class.</li>
          <li>This is hard to undo. Teacher assignments for the new year are set in Settings.</li>
        </ul>
        <InlineError className="mt-3">{run.error ? (run.error instanceof ApiError ? run.error.message : t.errors.generic) : null}</InlineError>
      </ConfirmDialog>
    </>
  );
}
