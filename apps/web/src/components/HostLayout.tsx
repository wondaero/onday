import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { NotificationBell } from './NotificationBell';
import { BRAND } from '@onday/shared';
import { supabase } from '../lib/supabase';
import { DEMO_HOME } from '../lib/mode';

export function HostLayout() {
  const { pathname } = useLocation();
  return (
    <div className="has-tabbar">
      <div className="topbar">
        <Link to="/host" className="brand">
          {BRAND.name}
        </Link>
        <div className="topbar-links">
          <NotificationBell key={pathname} />
          <NavLink to="/host/menu" className="topbar-bell" aria-label="메뉴">
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </NavLink>
        </div>
      </div>
      {!supabase && (
        <p className="demo-banner" role="status">
          예시 화면 · 저장되지 않아요 · <a href={DEMO_HOME}>예시 목록</a>
        </p>
      )}
      <Outlet />
      <nav className="tabbar" aria-label="주요 메뉴">
        <NavLink to="/host" end>
          달력
        </NavLink>
        <NavLink to="/host/events">내 경조사</NavLink>
        <NavLink to="/host/ledger">장부</NavLink>
        <NavLink to="/host/people">지인</NavLink>
      </nav>
    </div>
  );
}
