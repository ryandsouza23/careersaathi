import { FolderSync, KeyRound, Mail, PlugZap } from 'lucide-react';
import type { IntegrationProvider, SyncEntity, SyncFrequency } from '@/types/admin';

export const ENTITY_LABEL: Record<SyncEntity, string> = {
  students: 'Students',
  classes: 'Classes & sections',
  teachers: 'Teachers',
  subjects: 'Subjects',
  exams: 'Exams',
  marks: 'Marks',
  attendance: 'Attendance',
  report_cards: 'Report cards',
};
export const FREQ_LABEL: Record<SyncFrequency, string> = { realtime: 'As changes happen', hourly: 'Every hour', daily: 'Every night (2 am)', manual: 'Only when I click Sync now' };
export const providerIcon = (p: Pick<IntegrationProvider, 'auth' | 'id'>) => (p.auth === 'oauth' ? <PlugZap /> : p.auth === 'api_key' ? <KeyRound /> : p.id === 'file-email' ? <Mail /> : <FolderSync />);
