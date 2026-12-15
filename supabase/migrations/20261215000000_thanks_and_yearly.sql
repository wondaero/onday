-- 1) 감사 인사 체크: 내 경조사에서 받은 기록마다 '인사했음' 표시 (내 장부라 나만 본다)
alter table public.ledger_entries add column thanked_at timestamptz;
-- '인사 안 한 분만' 보기·세기: 행사별, 아직 안 한 기록만
create index ledger_event_unthanked_idx on public.ledger_entries (event_id)
  where event_id is not null and thanked_at is null;

-- 2) 한 해 정리: 내 장부를 해·주고받음·행사 종류별로 서버에서 요약 (기록 전체를 받지 않는다)
--    날짜를 모르는 기록은 year = null. 금액 모름·선물은 합계에서 빠지고 unknown_n으로 센다.
--    security invoker + owner 조건: RLS와 같은 범위(내 기록)만 본다.
create or replace function public.my_ledger_yearly()
returns table (year int, direction public.ledger_direction, event_type public.event_type, n bigint, amount_sum bigint, unknown_n bigint)
language sql stable security invoker set search_path = '' as $$
  select extract(year from l.event_date)::int, l.direction, l.event_type,
         count(*), coalesce(sum(l.amount), 0)::bigint, count(*) filter (where l.amount is null)
    from public.ledger_entries l
   where l.owner_id = (select auth.uid())
   group by 1, 2, 3;
$$;
revoke execute on function public.my_ledger_yearly() from public, anon;
grant execute on function public.my_ledger_yearly() to authenticated;
