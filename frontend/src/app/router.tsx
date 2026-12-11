import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from 'react-router-dom';
import { env } from '@/lib/env';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { HomeRedirect, RequireAuth, RequireCap } from './guards';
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
// ---- School admin portal (new) ----
const AcceptInvite = lazy(() => import('@/pages/auth/AcceptInvite'));
const SchoolOnboarding = lazy(() => import('@/pages/admin/Onboarding'));
const StudentUpload = lazy(() => import('@/pages/admin/StudentUpload'));
const StudentForm = lazy(() => import('@/pages/admin/StudentForm'));
const Documents = lazy(() => import('@/pages/admin/Documents'));
const Consent = lazy(() => import('@/pages/admin/Consent'));
const MarksLayout = lazy(() => import('@/pages/admin/marks/MarksLayout'));
const MarksOverview = lazy(() => import('@/pages/admin/marks/MarksOverview'));
const MarksEntry = lazy(() => import('@/pages/admin/marks/MarksEntry'));
const ExamSetup = lazy(() => import('@/pages/admin/marks/ExamSetup'));
const MarksImport = lazy(() => import('@/pages/admin/marks/MarksImport'));
const ReportCards = lazy(() => import('@/pages/admin/marks/ReportCards'));
const BoardMarksheets = lazy(() => import('@/pages/admin/marks/BoardMarksheets'));
const ClassAnalytics = lazy(() => import('@/pages/admin/marks/ClassAnalytics'));
const Integrations = lazy(() => import('@/pages/admin/integrations/Integrations'));
const ConnectWizard = lazy(() => import('@/pages/admin/integrations/ConnectWizard'));
const Conflicts = lazy(() => import('@/pages/admin/integrations/Conflicts'));
const Assessments = lazy(() => import('@/pages/admin/Assessments'));
const Reports = lazy(() => import('@/pages/admin/Reports'));
const Communication = lazy(() => import('@/pages/admin/Communication'));
const ActivityLog = lazy(() => import('@/pages/admin/ActivityLog'));
const Promotion = lazy(() => import('@/pages/admin/Promotion'));
const Schools = lazy(() => import('@/pages/admin/Schools'));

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
  { path: '/invite/:token', element: <Page><AcceptInvite /></Page> },
  {
    // First-login school setup: full screen, no sidebar.
    path: '/onboarding',
    element: (
      <RequireAuth portal="institution">
        <RequireCap cap="settings.manage"><Page><SchoolOnboarding /></Page></RequireCap>
      </RequireAuth>
    ),
  },
  {
    path: '/institution',
    element: (
      <RequireAuth portal="institution">
        <AppShell portal="institution" />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Page><InstitutionDashboard /></Page> },
      { path: 'schools', element: <RequireCap cap="schools.manage"><Page><Schools /></Page></RequireCap> },
      { path: 'students', element: <RequireCap cap="students.view"><Page><Students /></Page></RequireCap> },
      { path: 'students/new', element: <RequireCap cap="students.manage"><Page><StudentForm /></Page></RequireCap> },
      { path: 'students/:studentId', element: <RequireCap cap="students.view"><Page><StudentDetails /></Page></RequireCap> },
      { path: 'students/:studentId/edit', element: <RequireCap cap="students.manage"><Page><StudentForm /></Page></RequireCap> },
      { path: 'upload', element: <RequireCap cap="upload.students"><Page><StudentUpload /></Page></RequireCap> },
      { path: 'documents', element: <RequireCap cap="documents.view"><Page><Documents /></Page></RequireCap> },
      { path: 'consent', element: <RequireCap cap="consent.view"><Page><Consent /></Page></RequireCap> },
      // "Academic Records" is now part of Report Cards & Marks; old links keep working.
      { path: 'academic-records', element: <Navigate to="/institution/marks/records" replace /> },
      {
        path: 'marks',
        element: <RequireCap cap="marks.view"><Page><MarksLayout /></Page></RequireCap>,
        children: [
          { index: true, element: <Page><MarksOverview /></Page> },
          { path: 'entry/:sheetId', element: <RequireCap cap="marks.enter"><Page><MarksEntry /></Page></RequireCap> },
          { path: 'setup', element: <RequireCap cap="marks.setup"><Page><ExamSetup /></Page></RequireCap> },
          { path: 'import', element: <RequireCap cap="marks.enter"><Page><MarksImport /></Page></RequireCap> },
          { path: 'report-cards', element: <RequireCap cap="marks.review"><Page><ReportCards /></Page></RequireCap> },
          { path: 'board', element: <RequireCap cap="consent.view"><Page><BoardMarksheets /></Page></RequireCap> },
          { path: 'analytics', element: <Page><ClassAnalytics /></Page> },
          { path: 'records', element: <Page><AcademicRecords /></Page> },
        ],
      },
      { path: 'assessments', element: <RequireCap cap="assessments.view"><Page><Assessments /></Page></RequireCap> },
      { path: 'reports', element: <RequireCap cap="reports.view"><Page><Reports /></Page></RequireCap> },
      { path: 'communication', element: <RequireCap cap="communication.send"><Page><Communication /></Page></RequireCap> },
      { path: 'integrations', element: <RequireCap cap="integrations.manage"><Page><Integrations /></Page></RequireCap> },
      { path: 'integrations/connect/:providerId', element: <RequireCap cap="integrations.manage"><Page><ConnectWizard /></Page></RequireCap> },
      { path: 'integrations/conflicts', element: <RequireCap cap="integrations.manage"><Page><Conflicts /></Page></RequireCap> },
      { path: 'activity', element: <RequireCap cap="activity.view"><Page><ActivityLog /></Page></RequireCap> },
      { path: 'promotion', element: <RequireCap cap="promotion.run"><Page><Promotion /></Page></RequireCap> },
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

