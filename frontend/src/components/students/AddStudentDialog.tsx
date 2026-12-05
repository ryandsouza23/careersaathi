import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { useCreateStudent } from '@/hooks/useStudents';
import { LANGUAGES } from '@/components/questionnaire/options';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter the student’s full name'),
  class: z.string().trim().min(1, 'Class is required'),
  section: z.string().trim().optional(),
  // Kept as a string to preserve leading zeros (e.g. "0024").
  studentCode: z.string().trim().regex(/^\d{1,8}$/, 'Use digits only, e.g. 0024'),
  registeredMobile: z
    .string()
    .trim()
    .regex(/^\+?[\d\s-]{10,16}$/, 'Enter a valid mobile number'),
  preferredLanguage: z.string().optional(),
});
type Values = z.infer<typeof schema>;

export function AddStudentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const mutation = useCreateStudent();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { preferredLanguage: 'English' } });

  const close = () => {
    reset();
    mutation.reset();
    onClose();
  };

  const submit = handleSubmit(async (v) => {
    const res = await mutation.mutateAsync(v);
    // Keep the dialog open to show a one-time password; otherwise close straight away.
    if (!res.temporaryPassword) close();
  });

  const created = mutation.data?.temporaryPassword ? mutation.data : null;
  if (created) {
    return (
      <Dialog open={open} onClose={close} title="Student added" description="Share these sign-in details with the student.">
        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-2xl bg-mint-50 p-4 text-sm">
            <dt className="text-ink-muted">Name</dt>
            <dd className="font-medium">{created.student.name}</dd>
            <dt className="text-ink-muted">Student ID</dt>
            <dd className="font-mono font-medium">{created.student.studentId}</dd>
            <dt className="text-ink-muted">Temporary password</dt>
            <dd className="font-mono font-medium select-all">{created.temporaryPassword}</dd>
          </dl>
          <p className="text-sm text-ink-soft">This password is shown only once. Write it down or copy it now.</p>
          <div className="flex justify-end">
            <Button type="button" onClick={close}>Done</Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onClose={close} title="Add student" description="The student will use their institution ID to sign in.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" htmlFor="s-name" error={errors.name?.message}>
          <Input id="s-name" {...register('name')} aria-invalid={!!errors.name} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Class" htmlFor="s-class" error={errors.class?.message}>
            <Input id="s-class" placeholder="10" {...register('class')} aria-invalid={!!errors.class} />
          </Field>
          <Field label="Section" htmlFor="s-section" optional>
            <Input id="s-section" placeholder="A" {...register('section')} />
          </Field>
          <Field label="Student code" htmlFor="s-code" error={errors.studentCode?.message}>
            <Input id="s-code" inputMode="numeric" placeholder="0024" {...register('studentCode')} aria-invalid={!!errors.studentCode} />
          </Field>
        </div>
        <Field
          label="Registered mobile"
          htmlFor="s-mobile"
          error={errors.registeredMobile?.message}
          hint="Used to verify the student. Only staff with permission can see it."
        >
          <Input id="s-mobile" type="tel" placeholder="+91 98xxx xxxxx" {...register('registeredMobile')} aria-invalid={!!errors.registeredMobile} />
        </Field>
        <Field label="Preferred language" htmlFor="s-lang" optional>
          <Select id="s-lang" {...register('preferredLanguage')}>
            {LANGUAGES.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </Select>
        </Field>
        {mutation.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{(mutation.error as Error).message}</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending}>Add student</Button>
        </div>
      </form>
    </Dialog>
  );
}
