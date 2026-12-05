import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import './styles/global.css';
import { AuthProvider, RequireHost } from './lib/auth';
import { setupPwa } from './lib/pwa';
import { ROUTER_BASENAME } from './lib/url';
import { HomePage } from './pages/HomePage';
import { DevPage } from './pages/DevPage';
import { LoginPage } from './pages/LoginPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { PhoneVerifyPage } from './pages/PhoneVerifyPage';
import { ClaimPage } from './pages/ClaimPage';
import { LinkRequestsPage } from './pages/LinkRequestsPage';
import { GuestEventPage } from './pages/guest/GuestEventPage';
import { InvitationPage } from './pages/invite/InvitationPage';
import { HostLayout } from './components/HostLayout';
import { DashboardPage } from './pages/host/DashboardPage';
import { EventFormPage } from './pages/host/EventFormPage';
import { EventDetailPage } from './pages/host/EventDetailPage';
import { ReconcilePage } from './pages/host/ReconcilePage';
import { LedgerPage } from './pages/host/LedgerPage';
import { NotifyPage } from './pages/host/NotifyPage';
import { InstallGuidePage } from './pages/host/InstallGuidePage';
import { CalendarPage } from './pages/host/CalendarPage';
import { EventEditPage } from './pages/host/EventEditPage';
import { JoinEventPage } from './pages/host/JoinEventPage';

const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  // 개발용 화면 바로가기 (미리보기에서만)
  { path: '/dev', element: <DevPage /> },
  // 하객·받는 사람: 로그인 없이
  { path: '/e/:slug', element: <GuestEventPage /> },
  { path: '/i/:token', element: <InvitationPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/privacy', element: <PrivacyPage /> },
  { path: '/phone', element: <PhoneVerifyPage /> },
  { path: '/me/claim', element: <ClaimPage /> },
  { path: '/me/links', element: <LinkRequestsPage /> },
  // 주최자
  {
    path: '/host',
    element: (
      <RequireHost>
        <HostLayout />
      </RequireHost>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'events/new', element: <EventFormPage /> },
      { path: 'events/:id', element: <EventDetailPage /> },
      { path: 'events/:id/edit', element: <EventEditPage /> },
      { path: 'events/:id/reconcile', element: <ReconcilePage /> },
      { path: 'join/:token', element: <JoinEventPage /> },
      { path: 'events/:id/notify', element: <NotifyPage /> },
      { path: 'ledger', element: <LedgerPage /> },
      { path: 'calendar', element: <CalendarPage /> },
      { path: 'install', element: <InstallGuidePage /> },
    ],
  },
  { path: '*', element: <main className="page"><h1>페이지를 찾을 수 없습니다</h1></main> },
], { basename: ROUTER_BASENAME });

setupPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
);
