import { Link, NavLink, Outlet } from 'react-router';
import { BRAND } from '@onday/shared';
import { supabase } from '../lib/supabase';
import { HAS_API } from '../lib/url';

export function HostLayout() {
  return (
    <>
      <div className="topbar">
        <Link to="/host" className="brand">
          {BRAND.name}
        </Link>
        <Link to="/host/install" className="small">
          앱처럼 쓰기
        </Link>
      </div>
      {!supabase && (
        <p className="notice small" style={{ margin: 0, borderRadius: 0 }}>
          {HAS_API
            ? 'Supabase가 연결되지 않았습니다. apps/web/.env.local 을 설정하세요 (README 참고). 지금은 화면 뼈대만 보입니다.'
            : '미리보기 화면입니다. 예시 데이터이며 저장되지 않습니다.'}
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
    </>
  );
}
