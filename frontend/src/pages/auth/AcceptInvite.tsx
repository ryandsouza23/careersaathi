import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { LoopsBackdrop } from '@/components/layout/Backdrops';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Chip } from '@/components/ui/badge';
import { Checkbox, InlineError } from '@/components/ui/admin';
import { EmptyState, LoadingBlock } from '@/components/shared/States';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { useAuth } from '@/hooks/useAuth';
import { roleLabel } from '@/lib/permissions';
import { env } from '@/lib/env';
import { t } from '@/strings';
import type { Role } from '@/types/api';

export default function AcceptInvite() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { completeSignIn } = useAuth();
  const invite = useQuery({ queryKey: ['invite', token], queryFn: () => adminService.invite(token), retry: false });
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accept = async () => {
    setError(null);
    if (!(name || invite.data?.name)?.trim()) return setError(t.errors.required(t.invite.name));
    if (!agree) return setError('Please tick the box to agree before continuing.');
    setBusy(true);
    try {
      const r = await adminService.acceptInvite(token, { name: name || invite.data?.name || '', agree });
      completeSignIn(r.user);
      navigate('/institution', { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#F7F4F2] px-5 py-10">
      <LoopsBackdrop />
      <div className="relative w-full max-w-md rounded-3xl bg-white p-6 shadow-pop ring-1 ring-line sm:p-8">
        <Logo brand="raahi" className="mb-8" />
        {invite.isPending ? (
          <LoadingBlock rows={4} />
        ) : invite.isError ? (
          <EmptyState
            title={t.invite.expired}
            description={invite.error instanceof ApiError ? invite.error.message : t.errors.generic}
            action={<Link to="/login" className={buttonClasses('outline')}>Go to sign in</Link>}
          />
        ) : (
          <>
            <span className="mb-4 grid size-12 place-items-center rounded-full bg-mint-100 text-teal-700">
              <MailCheck className="size-5" aria-hidden />
            </span>
            <h1 className="text-2xl font-semibold">{t.invite.title(invite.data.schoolName)}</h1>
            <p className="mt-1 text-ink-muted">{t.invite.body(invite.data.invitedBy, roleLabel(invite.data.role as Role).toLowerCase())}</p>
            {invite.data.assignments.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-medium">You'll teach</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {invite.data.assignments.map((a) => (
                    <Chip key={a.classId + a.subjectId}>{a.classId} · {a.subjectId === 'eng' ? 'English' : a.subjectId}</Chip>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-6 space-y-4">
              <InlineError>{error}</InlineError>
              <Field label={t.invite.name} htmlFor="invite-name">
                <Input id="invite-name" defaultValue={invite.data.name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </Field>
              <Field label="Email" htmlFor="invite-email" hint="You'll sign in with a one-time code sent here.">
                <Input id="invite-email" value={invite.data.email} disabled />
              </Field>
              <label className="flex items-start gap-3 text-sm">
                <Checkbox checked={agree} onChange={setAgree} label={t.invite.agree} className="mt-0.5" />
                <span>{t.invite.agree}</span>
              </label>
              <Button size="lg" className="w-full" onClick={accept} loading={busy}>
                {t.invite.accept}
              </Button>
            </div>
          </>
        )}
        {env.useMock && <p className="mt-6 text-xs text-amber-ink">Mock mode: the demo invite link is /invite/demo-invite.</p>}
      </div>
    </div>
  );
}
