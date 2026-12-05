import { Link, NavLink, Outlet } from 'react-router';
import { BRAND } from '@onday/shared';
import { supabase } from '../lib/supabase';
import { HAS_API } from '../lib/url';

export function HostLayout() {
  return (
    <div className="has-tabbar">
      <div className="topbar">
        <Link to="/host" className="brand">
          {BRAND.name}
        </Link>
        <Link to="/host/install" className="small">
          앱처럼 쓰기
        </Link>
      </div>
      {!supabase && (
        <p className="demo-banner" role="status">
          {HAS_API ? 'Supabase 미연결: apps/web/.env.local 설정 필요 (README)' : '미리보기 · 예시 데이터라 저장되지 않아요'}
        </p>
      )}
      <Outlet />
      <nav className="tabbar" aria-label="주요 메뉴">
        <NavLink to="/host" end>
          행사
        </NavLink>
        <NavLink to="/host/calendar">달력</NavLink>
        <NavLink to="/host/ledger">장부</NavLink>
        <NavLink to="/host/events/new">새 행사</NavLink>
      </nav>
    </div>
  );
}
