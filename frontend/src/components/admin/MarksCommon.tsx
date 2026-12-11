import { useMemo } from 'react';
import { FilterSelect } from '@/components/ui/admin';
import { useStructure } from '@/hooks/useAdmin';
import type { SchoolStructure } from '@/services/adminService';

/** Names and options used across the marks screens. */
export function useMarksMeta() {
  const structure = useStructure();
  const d = structure.data;
  return useMemo(() => {
    const subjectName = (id: string) => d?.subjects.find((s) => s.id === id)?.name ?? id;
    const exams = d?.exams ?? [];
    const pastExams = exams.filter((e) => e.startDate <= new Date().toISOString().slice(0, 10) || e.id === d?.currentExamId);
    return { structure, data: d as SchoolStructure | undefined, subjectName, exams, pastExams, currentExamId: d?.currentExamId ?? '', classes: d?.classes ?? [] };
  }, [d, structure]);
}

export function ExamSelect({ value, onChange, onlyPast, className }: { value: string; onChange: (v: string) => void; onlyPast?: boolean; className?: string }) {
  const m = useMarksMeta();
  const list = onlyPast ? m.pastExams : m.exams;
  return (
    <FilterSelect
      label="Exam"
      value={value}
      onChange={onChange}
      className={className}
      options={list.map((e) => ({ value: e.id, label: `${e.name} · ${e.academicYear}${e.id === m.currentExamId ? ' (current)' : ''}` }))}
    />
  );
}

export function ClassSelect({ value, onChange, allowAll, className, only }: { value: string; onChange: (v: string) => void; allowAll?: boolean; className?: string; only?: string[] }) {
  const m = useMarksMeta();
  const list = m.classes.filter((c) => !only || only.includes(c.id));
  return (
    <FilterSelect
      label="Class"
      value={value}
      onChange={onChange}
      className={className}
      options={[...(allowAll ? [{ value: '', label: 'All classes' }] : []), ...list.map((c) => ({ value: c.id, label: `Class ${c.id}${c.stream ? ` · ${c.stream}` : ''}` }))]}
    />
  );
}
