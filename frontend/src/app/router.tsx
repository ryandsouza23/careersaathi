import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router-dom';
import { env } from '@/lib/env';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { HomeRedirect, RequireAuth } from './guards';
import { NotFoundPage } from '@/components/shared/States';
const Login = lazy(() => import('@/pages/auth/Login'));
const InstitutionDashboard = lazy(() => import('@/pages/institution/Dashboard'));
const Students = lazy(() => import('@/pages/institution/Students'));
const StudentDetails = lazy(() => import('@/pages/institution/StudentDetails'));
const AcademicRecords = lazy(() => import('@/pages/institution/AcademicRecords'));
const InstitutionSessionHistory = lazy(() => import('@/pages/institution/SessionHistory'));
const InstitutionCalendar = lazy(() => import('@/pages/institution/Calendar'));
const InstitutionSessionDetail = lazy(() => import('@/pages/institution/SessionDetail'));
const StudentDashboard = lazy(() => import('@/pages/student/Dashboard'));
const Onboarding = lazy(() => import('@/pages/student/Onboarding'));
const MyProfile = lazy(() => import('@/pages/student/MyProfile'));
const RequestCall = lazy(() => import('@/pages/student/RequestCall'));
const CareerJourney = lazy(() => import('@/pages/student/CareerJourney'));
const StudentSessionHistory = lazy(() => import('@/pages/student/SessionHistory'));
const StudentSessionDetail = lazy(() => import('@/pages/student/SessionDetail'));
const Settings = lazy(() => import('@/pages/shared/Settings'));
const LiveSession = lazy(() => import('@/pages/live/LiveSession'));

function Page({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-[50vh] place-items-center" aria-busy="true">
          <Loader2 className="size-6 animate-spin text-teal-600" aria-label="Loading" />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

const routes: RouteObject[] = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/login', element: <Page><Login /></Page> },
  {
    path: '/institution',
    element: (
      <RequireAuth portal="institution">
        <AppShell portal="institution" />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Page><InstitutionDashboard /></Page> },
      { path: 'students', element: <Page><Students /></Page> },
      { path: 'students/:studentId', element: <Page><StudentDetails /></Page> },
      { path: 'academic-records', element: <Page><AcademicRecords /></Page> },
      { path: 'sessions', element: <Page><InstitutionSessionHistory /></Page> },
      { path: 'sessions/:sessionId', element: <Page><InstitutionSessionDetail /></Page> },
      { path: 'calendar', element: <Page><InstitutionCalendar /></Page> },
      { path: 'settings', element: <Page><Settings portal="institution" /></Page> },
    ],
  },
  {
    path: '/student',
    element: (
      <RequireAuth portal="student">
        <AppShell portal="student" />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Page><StudentDashboard /></Page> },
      { path: 'profile', element: <Page><MyProfile /></Page> },
      { path: 'interests', element: <Page><Onboarding /></Page> },
      { path: 'onboarding', element: <Page><Onboarding /></Page> },
      { path: 'request-call', element: <Page><RequestCall /></Page> },
      { path: 'journey', element: <Page><CareerJourney /></Page> },
      { path: 'sessions', element: <Page><StudentSessionHistory /></Page> },
      { path: 'sessions/:sessionId', element: <Page><StudentSessionDetail /></Page> },
      { path: 'settings', element: <Page><Settings portal="student" /></Page> },
    ],
  },
  {
    // Live counselling screen: full-screen (no sidebar) for projector use. Student only.
    path: '/live/:sessionId',
    element: (
      <RequireAuth portal="student">
        <Page><LiveSession /></Page>
      </RequireAuth>
    ),
  },
  { path: '*', element: <NotFoundPage /> },
];

// Hosted previews run in a sandboxed frame without real URL paths, so they route in memory.
export const router =
  env.routerMode === 'memory'
    ? createMemoryRouter(routes, { initialEntries: ['/login'] })
    : createBrowserRouter(routes);

