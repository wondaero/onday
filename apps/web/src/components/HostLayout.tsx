import { Link, NavLink, Outlet } from 'react-router';
import { BRAND } from '@onday/shared';
import { supabase } from '../lib/supabase';
import { DEMO_HOME } from '../lib/mode';

export function HostLayout() {
  return (
    <div className="has-tabbar">
      <div className="topbar">
        <Link to="/host" className="brand">
          {BRAND.name}
        </Link>
        <div className="topbar-links">
          <Link to="/host/install" className="small">
            앱처럼 쓰기
          </Link>
          <NavLink to="/host/notifications" className="topbar-bell">
            알림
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
        <NavLink to="/host/events">행사</NavLink>
        <NavLink to="/host/ledger">장부</NavLink>
      </nav>
    </div>
  );
}
