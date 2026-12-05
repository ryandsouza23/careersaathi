import { useNavigate } from 'react-router-dom';
import { LogOut, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { KeyValue } from '@/components/ui/misc';
import { PrivacyNotice } from '@/components/shared/PrivacyNotice';
import { useAuth } from '@/hooks/useAuth';
import { formatStudentId } from '@/utils/text';

export default function Settings({ portal }: { portal: 'student' | 'institution' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" description="Your account and privacy." />
      <div className="space-y-6">
        <Card>
          <CardHeader icon={<UserRound />} title="Account" />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <KeyValue label="Name">{user?.name}</KeyValue>
              <KeyValue label="Role">{portal === 'student' ? 'Student' : 'Institution staff'}</KeyValue>
              <KeyValue label="Institution">{user?.institutionName ?? '—'}</KeyValue>
              {portal === 'student' ? (
                <KeyValue label="Student ID"><span className="font-mono">{formatStudentId(user?.studentId, user?.institutionCode)}</span></KeyValue>
              ) : (
                <KeyValue label="Email">{user?.email ?? '—'}</KeyValue>
              )}
            </dl>
            <p className="mt-4 text-sm text-ink-muted">To change these details, contact your institution's CareerSaathi coordinator.</p>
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
