import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { platform, type AuditFilters, type InvoiceFilters, type SchoolFilters } from '@/services/platform';
import { useToast } from '@/components/ui/toast';

/** Every key starts with 'p' so a successful write can refresh the whole panel. */
export const keys = {
  all: ['p'] as const,
  dashboard: ['p', 'dashboard'] as const,
  schools: (f: SchoolFilters) => ['p', 'schools', f] as const,
  school: (id: string) => ['p', 'school', id] as const,
  schoolPart: (id: string, part: string) => ['p', 'school', id, part] as const,
  plans: ['p', 'plans'] as const,
  invoices: (f: InvoiceFilters) => ['p', 'invoices', f] as const,
  invoice: (id: string) => ['p', 'invoice', id] as const,
  billing: ['p', 'billing'] as const,
  support: ['p', 'support'] as const,
  data: (s?: string) => ['p', 'data', s ?? ''] as const,
  announcements: ['p', 'announcements'] as const,
  health: ['p', 'health'] as const,
  team: ['p', 'team'] as const,
  settings: ['p', 'settings'] as const,
  audit: (f: AuditFilters) => ['p', 'audit', f] as const,
};

export const useDashboard = () => useQuery({ queryKey: keys.dashboard, queryFn: platform.dashboard });
export const useSchools = (f: SchoolFilters) => useQuery({ queryKey: keys.schools(f), queryFn: () => platform.schools(f), placeholderData: keepPreviousData });
export const useSchool = (id: string) => useQuery({ queryKey: keys.school(id), queryFn: () => platform.school(id) });
export const useSchoolStaff = (id: string) => useQuery({ queryKey: keys.schoolPart(id, 'staff'), queryFn: () => platform.staff(id) });
export const useUsage = (id: string) => useQuery({ queryKey: keys.schoolPart(id, 'usage'), queryFn: () => platform.usage(id) });
export const useActivity = (id: string) => useQuery({ queryKey: keys.schoolPart(id, 'activity'), queryFn: () => platform.activity(id) });
export const useNotes = (id: string) => useQuery({ queryKey: keys.schoolPart(id, 'notes'), queryFn: () => platform.notes(id) });
export const useSubscription = (id: string) => useQuery({ queryKey: keys.schoolPart(id, 'subscription'), queryFn: () => platform.subscription(id) });
export const useFeatures = (id: string) => useQuery({ queryKey: keys.schoolPart(id, 'features'), queryFn: () => platform.features(id) });
export const usePlans = () => useQuery({ queryKey: keys.plans, queryFn: platform.plans });
export const useInvoices = (f: InvoiceFilters, enabled = true) => useQuery({ queryKey: keys.invoices(f), queryFn: () => platform.invoices(f), placeholderData: keepPreviousData, enabled });
export const useInvoice = (id: string) => useQuery({ queryKey: keys.invoice(id), queryFn: () => platform.invoice(id) });
export const useBillingSummary = () => useQuery({ queryKey: keys.billing, queryFn: platform.billingSummary });
export const useSupportSessions = (enabled = true) => useQuery({ queryKey: keys.support, queryFn: platform.supportSessions, enabled, refetchInterval: 60_000 });
export const useDataRequests = (status?: string) => useQuery({ queryKey: keys.data(status), queryFn: () => platform.dataRequests(status) });
export const useAnnouncements = () => useQuery({ queryKey: keys.announcements, queryFn: platform.announcements });
export const useHealth = () => useQuery({ queryKey: keys.health, queryFn: platform.health, refetchInterval: 60_000, refetchIntervalInBackground: false });
export const useTeam = (enabled = true) => useQuery({ queryKey: keys.team, queryFn: platform.team, enabled });
export const useSettings = (enabled = true) => useQuery({ queryKey: keys.settings, queryFn: platform.settings, enabled });
export const useAudit = (f: AuditFilters) => useQuery({ queryKey: keys.audit(f), queryFn: () => platform.audit(f), placeholderData: keepPreviousData });

/** A write that refreshes everything afterwards and shows a success toast. Errors are shown inline by the caller. */
export function usePlatformMutation<TVars, TData = unknown>(fn: (v: TVars) => Promise<TData>, success?: string | ((d: TData, v: TVars) => string)) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (d, v) => {
      qc.invalidateQueries({ queryKey: keys.all });
      if (success) toast(typeof success === 'function' ? success(d, v) : success);
    },
  });
}
