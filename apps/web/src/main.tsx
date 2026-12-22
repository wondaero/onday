import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
// 본문 글꼴 Pretendard (OFL). 글자 묶음별로 나눠져 있어 화면에 나온 글자의 묶음만 받는다
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles/global.css';
import { AuthProvider, RequireHost, ServerGate } from './lib/auth';
import { DEMO, REAL_HOME, SHOW_DEV } from './lib/mode';
import { setupPwa } from './lib/pwa';
import { hideSplashWhenReady } from './lib/splash';
import { ROUTER_BASENAME } from './lib/url';
import { HomePage } from './pages/HomePage';
import { DevPage } from './pages/DevPage';
import { LoginPage } from './pages/LoginPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { AccountDeletePage } from './pages/AccountDeletePage';
import { PhoneVerifyPage } from './pages/PhoneVerifyPage';
import { ClaimPage } from './pages/ClaimPage';
import { LinkRequestsPage } from './pages/LinkRequestsPage';
import { GuestEventPage } from './pages/guest/GuestEventPage';
import { HostLayout } from './components/HostLayout';
import { DashboardPage } from './pages/host/DashboardPage';
import { EventFormPage } from './pages/host/EventFormPage';
import { EventDetailPage } from './pages/host/EventDetailPage';
import { ReconcilePage } from './pages/host/ReconcilePage';
import { NotificationsPage } from './pages/host/NotificationsPage';
import { MenuPage } from './pages/host/MenuPage';
import { GoingDetailPage } from './pages/host/GoingDetailPage';
import { ReminderSettingsPage } from './pages/host/ReminderSettingsPage';
import { GoingFormPage } from './pages/host/GoingFormPage';
import { ImportPage } from './pages/host/ImportPage';
import { PeoplePage } from './pages/host/PeoplePage';
import { StatsPage } from './pages/host/StatsPage';
import { CategoriesPage } from './pages/host/CategoriesPage';
import { RecordPage } from './pages/host/RecordPage';
import { NotifyPage } from './pages/host/NotifyPage';
import { InstallGuidePage } from './pages/host/InstallGuidePage';
import { NeedAccount } from './components/LocalMode';
import { CalendarPage } from './pages/host/CalendarPage';
import { EventEditPage } from './pages/host/EventEditPage';
import { JoinEventPage } from './pages/host/JoinEventPage';

const router = createBrowserRouter([
  // 예시 모드(/dev)의 첫 화면은 화면별 예시 목록, 실제 주소는 서비스 소개
  { path: '/', element: DEMO ? <DevPage /> : <HomePage /> },
  // 하객·받는 사람: 로그인 없이
  { path: '/e/:slug', element: <GuestEventPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/privacy', element: <PrivacyPage /> },
  { path: '/phone', element: <ServerGate><PhoneVerifyPage /></ServerGate> },
  { path: '/me/claim', element: <ServerGate><ClaimPage /></ServerGate> },
  { path: '/me/delete', element: <ServerGate><AccountDeletePage /></ServerGate> },
  { path: '/me/links', element: <ServerGate><LinkRequestsPage /></ServerGate> },
  // 주최자
  {
    path: '/host',
    element: (
      <RequireHost>
        <HostLayout />
      </RequireHost>
    ),
    children: [
      // 첫 화면은 달력. 행사 목록은 /host/events
      { index: true, element: <CalendarPage /> },
      { path: 'events', element: <DashboardPage /> },
      // 로그인 없이 이용(기기 저장) 중이면 서버가 필요한 화면은 로그인 안내 (NeedAccount)
      { path: 'events/new', element: <NeedAccount what="내 경조사 만들기"><EventFormPage /></NeedAccount> },
      { path: 'events/:id', element: <NeedAccount what="내 경조사"><EventDetailPage /></NeedAccount> },
      { path: 'events/:id/edit', element: <NeedAccount what="내 경조사"><EventEditPage /></NeedAccount> },
      { path: 'events/:id/reconcile', element: <NeedAccount what="받은 기록 확인"><ReconcilePage /></NeedAccount> },
      { path: 'join/:token', element: <NeedAccount what="함께 관리하기"><JoinEventPage /></NeedAccount> },
      { path: 'events/:id/notify', element: <NeedAccount what="소식 알리기"><NotifyPage /></NeedAccount> },
      // 장부 탭은 없앴다: 예전 주소는 기록 적기 / 경조사 탭으로
      { path: 'ledger', element: <LedgerRedirect /> },
      { path: 'import', element: <ImportPage /> },
      { path: 'people', element: <PeoplePage /> },
      { path: 'stats', element: <StatsPage /> },
      { path: 'categories', element: <CategoriesPage /> },
      { path: 'records/new', element: <RecordPage /> },
      { path: 'records/:id', element: <RecordPage /> },
      { path: 'calendar', element: <Navigate to="/host" replace /> },
      { path: 'calendar/new', element: <GoingFormPage /> },
      { path: 'calendar/:id', element: <GoingDetailPage /> },
      { path: 'install', element: <InstallGuidePage /> },
      { path: 'notifications', element: <NeedAccount what="알림"><NotificationsPage /></NeedAccount> },
      { path: 'menu', element: <MenuPage /> },
      { path: 'notifications/settings', element: <NeedAccount what="알림 설정"><ReminderSettingsPage /></NeedAccount> },
    ],
  },
  { path: '*', element: <main className="page"><h1>페이지를 찾을 수 없습니다</h1></main> },
], { basename: ROUTER_BASENAME });

// 실제 서비스에서 예시(/dev)를 닫아 둔 경우 처음 화면으로
if (DEMO && !SHOW_DEV) window.location.replace(REAL_HOME);

setupPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
);
hideSplashWhenReady();

/** 예전 /host/ledger 주소: ?new=1이면 기록 적기, 아니면 경조사 탭 */
function LedgerRedirect() {
  return <Navigate to={new URLSearchParams(window.location.search).get('new') ? '/host/records/new' : '/host/events'} replace />;
}
