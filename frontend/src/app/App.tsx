import { RouterProvider } from 'react-router-dom';
import { Providers } from './providers';
import { router } from './router';
import { MockBanner } from '@/components/shared/MockBanner';
import { OfflineBanner } from '@/components/shared/OfflineBanner';

export default function App() {
  return (
    <Providers>
      <MockBanner />
      <OfflineBanner />
      <RouterProvider router={router} />
    </Providers>
  );
}
