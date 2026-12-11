import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './AuthProvider';
import { VoiceCallProvider } from './VoiceCallProvider';
import { ApiError } from '@/services/api';
import { ToastProvider } from '@/components/ui/toast';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Don't retry auth/permission/not-found errors; retry transient ones twice.
      retry: (count, err) => {
        if (err instanceof ApiError && [400, 401, 403, 404].includes(err.status)) return false;
        return count < 2;
      },
    },
  },
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <VoiceCallProvider>{children}</VoiceCallProvider>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
