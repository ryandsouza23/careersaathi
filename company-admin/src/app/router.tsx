import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { AuthProvider, FullPageLoading, RequireSession, useAuth } from './auth';
import { Shell } from '@/components/layout/Shell';
import { EmptyState, NotFoundPage } from '@/components/shared/States';
import { LoadingBlock } from '@/components/shared/States';
import { can, type Capability } from '@/lib/permissions';
import { env } from '@/lib/env';

const SignIn = lazy(() => import('@/pages/auth/SignIn'));
const AcceptInvite = lazy(() => import('@/pages/auth/AcceptInvite'));
const Account = lazy(() => import('@/pages/Account'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const SchoolsList = lazy(() => import('@/pages/schools/SchoolsList'));
const CreateSchool = lazy(() => import('@/pages/schools/CreateSchool'));
const SchoolDetail = lazy(() => import('@/pages/schools/SchoolDetail'));
const SupportSessions = lazy(() => import('@/pages/SupportSessions'));
const Plans = lazy(() => import('@/pages/plans/Plans'));
const Invoices = lazy(() => import('@/pages/billing/Invoices'));
const InvoiceDetail = lazy(() => import('@/pages/billing/InvoiceDetail'));
const BillingSummary = lazy(() => import('@/pages/billing/BillingSummary'));
const DataRequests = lazy(() => import('@/pages/DataRequests'));
const Announcements = lazy(() => import('@/pages/Announcements'));
const Health = lazy(() => import('@/pages/Health'));
const Team = lazy(() => import('@/pages/Team'));
const Settings = lazy(() => import('@/pages/Settings'));
const Audit = lazy(() => import('@/pages/Audit'));

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingBlock rows={6} />}>{children}</Suspense>;
}

function RequireCap({ cap, children }: { cap: Capability; children: ReactNode }) {
  const { user } = useAuth();
  if (!can(user?.role, cap))
    return <EmptyState icon={<Lock />} title="Not available to your role" description="Ask an owner if you need access to this page." className="py-24" />;
  return <Page>{children}</Page>;
}

const guarded = (path: string, cap: Capability, el: ReactNode): RouteObject => ({ path, element: <RequireCap cap={cap}>{el}</RequireCap> });

const routes: RouteObject[] = [
  {
    element: <AuthProvider />,
    children: [
      { path: '/sign-in', element: <Suspense fallback={<FullPageLoading />}><SignIn /></Suspense> },
      { path: '/invite/:token', element: <Suspense fallback={<FullPageLoading />}><AcceptInvite /></Suspense> },
      {
        path: '/',
        element: (
          <RequireSession>
            <Shell />
          </RequireSession>
        ),
        children: [
          { index: true, element: <RequireCap cap="dashboard.view"><Dashboard /></RequireCap> },
          guarded('schools', 'schools.view', <SchoolsList />),
          guarded('schools/new', 'schools.manage', <CreateSchool />),
          guarded('schools/:id', 'schools.view', <SchoolDetail />),
          guarded('support-sessions', 'support.sessions', <SupportSessions />),
          guarded('plans', 'plans.view', <Plans />),
          guarded('billing/invoices', 'billing.view', <Invoices />),
          guarded('billing/invoices/:id', 'billing.view', <InvoiceDetail />),
          guarded('billing/summary', 'billing.view', <BillingSummary />),
          guarded('data-requests', 'data.view', <DataRequests />),
          guarded('announcements', 'announcements.view', <Announcements />),
          guarded('health', 'health.view', <Health />),
          guarded('team', 'team.manage', <Team />),
          guarded('settings', 'settings.manage', <Settings />),
          guarded('audit', 'audit.view', <Audit />),
          { path: 'account', element: <Page><Account /></Page> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const router = env.routerMode === 'memory' ? createMemoryRouter(routes, { initialEntries: ['/sign-in'] }) : createBrowserRouter(routes);
