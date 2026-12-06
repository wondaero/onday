-- 권한 규칙(RLS) 속도: auth.uid()를 (select auth.uid())로 감싼다.
--  Supabase RLS 성능 안내(공식): 감싸면 쿼리마다 한 번만 부르고(initPlan) 그 값을 모든 행에 쓴다.
--  감싸지 않으면 행마다 부를 수 있어 장부처럼 행이 많은 표에서 모든 조회가 느려진다. 결과는 같다.
--  (auth.uid()는 행에 따라 바뀌지 않으므로 감싸도 된다.)
--  초기 마이그레이션의 정책들은 감싸지 않은 채였다. 하나씩 손으로 고치면 빠뜨리기 쉬워서,
--  public 스키마의 정책 중 감싸지 않은 auth.uid()가 있는 것을 모두 찾아 같은 조건으로 다시 쓴다.
--  is_event_owner(event_id)처럼 행 값을 받는 함수는 감쌀 수 없으므로 그대로 둔다.

do $$
declare
  p record;
  v_using text;
  v_check text;
  -- 이미 감싼 것: Postgres가 되돌려 주는 모양은 '( SELECT auth.uid() AS uid)'
  wrapped constant text := '( SELECT auth.uid() AS uid)';
  mark constant text := '__ONDAY_WRAPPED_UID__';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (replace(coalesce(qual, ''), wrapped, '') like '%auth.uid()%'
            or replace(coalesce(with_check, ''), wrapped, '') like '%auth.uid()%')
  loop
    v_using := replace(replace(replace(p.qual, wrapped, mark), 'auth.uid()', '(select auth.uid())'), mark, wrapped);
    v_check := replace(replace(replace(p.with_check, wrapped, mark), 'auth.uid()', '(select auth.uid())'), mark, wrapped);
    if v_using is not null then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, v_using);
    end if;
    if v_check is not null then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, v_check);
    end if;
  end loop;

  -- 남은 것이 있으면 실패 (다음 마이그레이션에서 감싸지 않은 정책을 새로 만들면 여기서는 못 잡으니, 새 정책은 처음부터 감싸 쓸 것)
  if exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and (replace(coalesce(qual, ''), wrapped, '') like '%auth.uid()%'
            or replace(coalesce(with_check, ''), wrapped, '') like '%auth.uid()%')
  ) then
    raise exception 'unwrapped auth.uid() remains in a policy';
  end if;
end $$;
