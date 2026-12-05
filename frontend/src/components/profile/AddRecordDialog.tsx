import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { useAddAcademicRecord } from '@/hooks/useStudents';
import type { CreateAcademicRecordInput } from '@/types/student';

const schema = z
  .object({
    subject: z.string().trim().min(1, 'Subject is required'),
    assessmentName: z.string().trim().min(1, 'Assessment name is required'),
    marks: z.string().optional(),
    maxMarks: z.string().optional(),
    grade: z.string().trim().optional(),
    date: z.string().min(1, 'Date is required'),
    source: z.string().trim().min(1, 'Say where this result comes from'),
    notes: z.string().trim().optional(),
  })
  .refine((v) => (v.marks ?? '') !== '' || (v.grade ?? '') !== '', {
    message: 'Enter marks or a grade',
    path: ['marks'],
  })
  .refine((v) => !v.marks || (!Number.isNaN(Number(v.marks)) && Number(v.marks) >= 0), {
    message: 'Marks must be a number',
    path: ['marks'],
  })
  .refine((v) => !v.maxMarks || Number(v.maxMarks) >= Number(v.marks || 0), {
    message: 'Maximum must be at least the marks',
    path: ['maxMarks'],
  });
type Values = z.infer<typeof schema>;

export function AddRecordDialog({
  studentId,
  studentName,
  open,
  onClose,
}: {
  studentId: string;
  studentName?: string;
  open: boolean;
  onClose: () => void;
}) {
  const mutation = useAddAcademicRecord(studentId);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { maxMarks: '100', date: new Date().toISOString().slice(0, 10) } });

  const close = () => {
    mutation.reset();
    reset();
    onClose();
  };

  const submit = handleSubmit(async (v) => {
    const input: CreateAcademicRecordInput = {
      subject: v.subject,
      assessmentName: v.assessmentName,
      marks: v.marks ? Number(v.marks) : undefined,
      maxMarks: v.maxMarks ? Number(v.maxMarks) : undefined,
      grade: v.grade || undefined,
      date: v.date,
      source: v.source,
      notes: v.notes || undefined,
    };
    await mutation.mutateAsync(input);
    close();
  });

  return (
    <Dialog open={open} onClose={close} title="Add academic record" description={studentName ? `For ${studentName}` : undefined}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Subject" htmlFor="r-subject" error={errors.subject?.message}>
            <Input id="r-subject" placeholder="e.g. Biology" {...register('subject')} aria-invalid={!!errors.subject} />
          </Field>
          <Field label="Assessment" htmlFor="r-assess" error={errors.assessmentName?.message}>
            <Input id="r-assess" placeholder="e.g. Mid-term 2026" {...register('assessmentName')} aria-invalid={!!errors.assessmentName} />
          </Field>
          <Field label="Marks" htmlFor="r-marks" error={errors.marks?.message}>
            <Input id="r-marks" inputMode="decimal" {...register('marks')} aria-invalid={!!errors.marks} />
          </Field>
          <Field label="Out of" htmlFor="r-max" error={errors.maxMarks?.message} optional>
            <Input id="r-max" inputMode="decimal" {...register('maxMarks')} />
          </Field>
          <Field label="Grade" htmlFor="r-grade" optional>
            <Input id="r-grade" placeholder="e.g. A1" {...register('grade')} />
          </Field>
          <Field label="Date" htmlFor="r-date" error={errors.date?.message}>
            <Input id="r-date" type="date" {...register('date')} aria-invalid={!!errors.date} />
          </Field>
        </div>
        <Field label="Source" htmlFor="r-source" error={errors.source?.message} hint="Where this result comes from, e.g. 'Term 1 report card'.">
          <Input id="r-source" {...register('source')} aria-invalid={!!errors.source} />
        </Field>
        <Field label="Notes" htmlFor="r-notes" optional>
          <Textarea id="r-notes" rows={2} {...register('notes')} />
        </Field>
        {mutation.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{(mutation.error as Error).message}</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending}>Save record</Button>
        </div>
      </form>
    </Dialog>
  );
}
