import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { NotificationBell } from './NotificationBell';
import { Logo } from './Logo';
import { supabase } from '../lib/supabase';
import { DEMO_HOME, LOCAL } from '../lib/mode';
import { LocalBanner, LocalMoveSheet } from './LocalMode';

export function HostLayout() {
  const { pathname } = useLocation();
  return (
    <div className="has-tabbar">
      <div className="topbar">
        <Link to="/host" className="brand">
          <Logo />
        </Link>
        <div className="topbar-links">
          {!LOCAL && <NotificationBell key={pathname} />}
          <NavLink to="/host/menu" className="topbar-bell" aria-label="메뉴">
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </NavLink>
        </div>
      </div>
      <LocalBanner />
      <LocalMoveSheet />
      {!supabase && !LOCAL && (
        <p className="demo-banner" role="status">
          예시 화면 · 저장되지 않아요 · <a href={DEMO_HOME}>예시 목록</a>
        </p>
      )}
      <Outlet />
      <nav className="tabbar" aria-label="주요 메뉴">
        <NavLink to="/host" end>
          <svg className="tab-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9" />
          </svg>
          <span>홈</span>
        </NavLink>
        <NavLink to="/host/events">
          <svg className="tab-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <span>경조사</span>
        </NavLink>
        <NavLink to="/host/people">
          <svg className="tab-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
          <span>지인</span>
        </NavLink>
      </nav>
    </div>
  );
}
