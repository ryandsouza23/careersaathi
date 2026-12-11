import { useEffect, useMemo, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound, Save, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmDialog, InlineError, Notice, useUnsavedWarning } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { LoadingBlock } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { useInstitutionStudent } from '@/hooks/useStudents';
import { useAdminMutation, useStructure } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { normaliseMobile } from '@/lib/studentImport';
import { t } from '@/strings';

const mobile = z
  .string()
  .trim()
  .refine((v) => !v || !!normaliseMobile(v), 'Enter a 10-digit mobile number, for example 9876543210.');

const makeSchema = (editing: boolean) => z.object({
  name: z.string().trim().min(2, 'Enter the student’s full name.'),
  studentCode: z.string().trim().regex(/^\d{1,6}$/, 'Admission number should be digits only, for example 0201.'),
  class: z.string().min(1, 'Choose a grade.'),
  section: z.string().min(1, 'Choose a section.'),
  stream: z.string().optional(),
  dob: z.string().optional(),
  gender: z.string().optional(),
  preferredLanguage: z.string().optional(),
  guardianName: z.string().trim().min(2, 'Enter the parent or guardian’s name.'),
  guardianMobile: editing ? mobile : mobile.refine((v) => !!v, 'Enter the parent’s mobile number.'),
  guardianEmail: z.string().trim().refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), 'Enter a valid email address.').optional(),
});
type Values = z.infer<ReturnType<typeof makeSchema>>;

export default function StudentForm() {
  const { studentId = '' } = useParams();
  const editing = !!studentId;
  const navigate = useNavigate();
  const toast = useToast();
  const structure = useStructure();
  const detail = useInstitutionStudent(studentId);
  const create = useAdminMutation(adminService.createStudent);
  const update = useAdminMutation((v: Record<string, unknown>) => adminService.updateStudent(studentId, v));
  const [created, setCreated] = useState<{ id: string; name: string; password?: string } | null>(null);
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(makeSchema(editing)), defaultValues: { preferredLanguage: 'English', guardianMobile: '' } });

  const s = detail.data?.student;
  useEffect(() => {
    if (editing && s)
      reset({
        name: s.name,
        studentCode: s.studentCode,
        class: s.class,
        section: s.section ?? '',
        stream: s.stream ?? '',
        dob: s.dob ?? '',
        gender: s.gender ?? '',
        preferredLanguage: s.preferredLanguage ?? 'English',
        guardianName: s.guardianName ?? '',
        guardianMobile: '',
        guardianEmail: s.guardianEmail ?? '',
      });
  }, [editing, s, reset]);

  const grade = watch('class');
  const grades = useMemo(() => [...new Set(structure.data?.classes.map((c) => c.grade) ?? [])], [structure.data]);
  const sections = structure.data?.classes.filter((c) => c.grade === grade).map((c) => c.section) ?? [];

  useUnsavedWarning(isDirty && !saved);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isDirty && !saved && currentLocation.pathname !== nextLocation.pathname);

  const apiError = (create.error ?? update.error) as unknown;

  const onSubmit = async (v: Values) => {
    const m = normaliseMobile(v.guardianMobile);
    const body = { ...v, stream: Number(v.class) >= 11 ? v.stream : undefined, guardianMobile: m || undefined, registeredMobile: m || undefined };
    try {
      if (editing) {
        if (!m) delete body.guardianMobile;
        delete (body as Partial<typeof body>).registeredMobile;
        await update.mutateAsync(body);
        setSaved(true);
        toast('Student details saved');
        navigate(`/institution/students/${encodeURIComponent(studentId)}`);
      } else {
        if (!m) return;
        const r = await create.mutateAsync(body);
        setSaved(true);
        setCreated({ id: r.student.studentId, name: r.student.name, password: r.temporaryPassword });
      }
    } catch {
      /* shown inline */
    }
  };

  if (editing && detail.isPending) return <Card><LoadingBlock rows={8} /></Card>;

  return (
    <>
      <PageHeader
        title={editing ? `Edit ${s?.name ?? 'student'}` : t.students.add}
        description={editing ? 'Changes are saved to Raahi and logged in the Activity Log.' : 'Use this for a student who is not in your school system or upload file.'}
        back={editing ? { to: `/institution/students/${encodeURIComponent(studentId)}`, label: s?.name ?? 'Student' } : { to: '/institution/students', label: 'All students' }}
      />
      {editing && s?.dataSource === 'synced' && (
        <Notice tone="info" className="mb-6" icon={<SourceBadge source="synced" />}>
          This student comes from your school system. If you change a field here and the school system changes it too, you'll be asked which value to keep.
        </Notice>
      )}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
        <Card>
          <CardHeader title="Student" />
          <CardBody className="grid gap-5 md:grid-cols-2">
            <Field label="Full name" htmlFor="name" error={errors.name?.message}>
              <Input id="name" autoComplete="off" aria-invalid={!!errors.name} {...register('name')} />
            </Field>
            <Field label="Admission number" htmlFor="studentCode" error={errors.studentCode?.message} hint={editing ? 'Admission numbers can’t be changed.' : `Student ID will be ${structure.data?.profile.code ?? ''} + this number.`}>
              <Input id="studentCode" inputMode="numeric" disabled={editing} aria-invalid={!!errors.studentCode} {...register('studentCode')} />
            </Field>
            <Field label="Grade" htmlFor="class" error={errors.class?.message}>
              <Select id="class" aria-invalid={!!errors.class} {...register('class')}>
                <option value="">Choose a grade</option>
                {grades.map((g) => <option key={g} value={g}>Grade {g}</option>)}
              </Select>
            </Field>
            <Field label="Section" htmlFor="section" error={errors.section?.message}>
              <Select id="section" aria-invalid={!!errors.section} disabled={!grade} {...register('section')}>
                <option value="">{grade ? 'Choose a section' : 'Choose a grade first'}</option>
                {sections.map((x) => <option key={x} value={x}>Section {x}</option>)}
              </Select>
            </Field>
            {Number(grade) >= 11 && (
              <Field label="Stream" htmlFor="stream">
                <Select id="stream" {...register('stream')}>
                  <option value="">Choose a stream</option>
                  <option>Science</option>
                  <option>Commerce</option>
                  <option>Humanities</option>
                </Select>
              </Field>
            )}
            <Field label="Date of birth" htmlFor="dob" optional>
              <Input id="dob" type="date" {...register('dob')} />
            </Field>
            <Field label="Gender" htmlFor="gender" optional>
              <Select id="gender" {...register('gender')}>
                <option value="">Prefer not to say</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Preferred language" htmlFor="lang" optional hint="Used for voice counselling.">
              <Select id="lang" {...register('preferredLanguage')}>
                {['English', 'Hindi', 'Kannada', 'Marathi', 'Tamil', 'Telugu', 'Malayalam', 'Bengali'].map((l) => <option key={l}>{l}</option>)}
              </Select>
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Parent or guardian" description="Used for consent requests and report cards." />
          <CardBody className="grid gap-5 md:grid-cols-2">
            <Field label="Name" htmlFor="guardianName" error={errors.guardianName?.message}>
              <Input id="guardianName" aria-invalid={!!errors.guardianName} {...register('guardianName')} />
            </Field>
            <Field
              label="Mobile"
              htmlFor="guardianMobile"
              error={errors.guardianMobile?.message}
              hint={editing ? `Currently ${s?.guardianMobile ?? 'not set'}. Leave blank to keep it.` : 'Stored masked. Only the last 3 digits are ever shown.'}
            >
              <Input id="guardianMobile" inputMode="tel" autoComplete="off" placeholder={editing ? s?.guardianMobile : '98765 43210'} aria-invalid={!!errors.guardianMobile} {...register('guardianMobile')} />
            </Field>
            <Field label="Email" htmlFor="guardianEmail" optional error={errors.guardianEmail?.message}>
              <Input id="guardianEmail" type="email" aria-invalid={!!errors.guardianEmail} {...register('guardianEmail')} />
            </Field>
          </CardBody>
        </Card>
        {apiError ? <InlineError>{apiError instanceof ApiError ? apiError.message : t.errors.generic}</InlineError> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>{t.common.cancel}</Button>
          <Button type="submit" loading={isSubmitting}>
            {editing ? <><Save /> Save changes</> : <><UserPlus /> Add student</>}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
        title="Leave without saving?"
        description={t.common.unsaved}
        confirmLabel="Leave"
        tone="danger"
      />

      <Dialog open={!!created} onClose={() => navigate(`/institution/students/${encodeURIComponent(created!.id)}`)} title={`${created?.name} was added`}>
        <div className="space-y-4">
          {created?.password && (
            <div className="flex items-start gap-3 rounded-xl bg-amber-soft p-4 text-amber-ink">
              <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p className="text-sm">
                Temporary student password: <strong className="font-mono">{created.password}</strong>. It is shown only once. Give it to the student privately.
              </p>
            </div>
          )}
          <p className="text-sm text-ink-muted">Next: send a consent request to the parent from the Consent page.</p>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setCreated(null);
                setSaved(false);
                reset({ preferredLanguage: 'English', guardianMobile: '' });
              }}
            >
              Add another
            </Button>
            <Button onClick={() => navigate(`/institution/students/${encodeURIComponent(created!.id)}`)}>Open profile</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
