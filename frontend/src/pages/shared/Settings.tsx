import { useNavigate } from 'react-router-dom';
import { LogOut, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { KeyValue } from '@/components/ui/misc';
import { PrivacyNotice } from '@/components/shared/PrivacyNotice';
import { useAuth } from '@/hooks/useAuth';
import { formatStudentId } from '@/utils/text';
import { can, roleLabel } from '@/lib/permissions';
import { SchoolSettings } from '@/components/admin/SchoolSettings';

export default function Settings({ portal }: { portal: 'student' | 'institution' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const school = portal === 'institution' && can(user?.role, 'settings.manage');
  return (
    <div className={school ? undefined : 'max-w-3xl'}>
      <PageHeader title="Settings" description={school ? 'Your school, staff, report cards and plan, plus your own account.' : 'Your account and privacy.'} />
      {school && <SchoolSettings />}
      <div className={school ? 'mt-8 max-w-3xl space-y-6' : 'space-y-6'}>
        {school && <h2 className="text-lg font-semibold">Your account</h2>}
        <Card>
          <CardHeader icon={<UserRound />} title="Account" />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <KeyValue label="Name">{user?.name}</KeyValue>
              <KeyValue label="Role">{portal === 'student' ? 'Student' : roleLabel(user?.role)}</KeyValue>
              <KeyValue label="Institution">{user?.institutionName ?? '—'}</KeyValue>
              {portal === 'student' ? (
                <KeyValue label="Student ID"><span className="font-mono">{formatStudentId(user?.studentId, user?.institutionCode)}</span></KeyValue>
              ) : (
                <KeyValue label="Email">{user?.email ?? '—'}</KeyValue>
              )}
            </dl>
            <p className="mt-4 text-sm text-ink-muted">{portal === 'student' ? "To change these details, contact your institution's CareerSaathi coordinator." : 'To change these details, contact your school admin.'}</p>
          </CardBody>
        </Card>
        <PrivacyNotice audience={portal} />
        <Card>
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Sign out</p>
              <p className="text-sm text-ink-muted">Sign out on shared or school computers.</p>
            </div>
            <Button variant="outline" onClick={async () => { await logout(); navigate('/login', { replace: true }); }}>
              <LogOut /> Sign out
            </Button>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
