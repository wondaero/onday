-- 로그인하지 않은 사용자(anon)가 실행할 수 있는 함수를 공개 페이지용으로만 줄인다.
--  실제 Supabase에서 확인(2026-12-06): Supabase는 public 스키마에 새로 만드는 함수에 anon·authenticated 실행 권한을
--  자동으로 준다. 그래서 'revoke ... from public'만 한 함수도 anon이 부를 수 있었다(테스트용 흉내 환경에서는 안 보였음).
--  함수 안에서 로그인을 확인하더라도, 로그인 전용 함수는 애초에 anon이 부를 수 없게 막는다(방어 한 겹 더).
--  공개 페이지가 쓰는 것만 남긴다: 공개 행사·청첩장·참여 안내·연결 확인.
--  로그인한 사용자(authenticated)가 원래 쓸 수 있던 함수는 그대로 쓸 수 있게 다시 준다.
--  Supabase가 관리하는 함수(rls_auto_enable 등, 우리 마이그레이션이 만들지 않은 것)는 건드리지 않는다.
do $$
declare
  f record;
  keep_anon constant text[] := array['get_public_event', 'get_invitation', 'get_join_info', 'ping'];
  had_auth boolean;
begin
  for f in
    select p.oid, p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname <> 'rls_auto_enable'
       and p.prokind = 'f'
       and not (p.proname = any(keep_anon))
  loop
    had_auth := has_function_privilege('authenticated', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if had_auth then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;

  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'rls_auto_enable'
       and not (p.proname = any(keep_anon)) and has_function_privilege('anon', p.oid, 'execute')
  ) then
    raise exception 'anon can still execute a non-public function';
  end if;
end $$;
