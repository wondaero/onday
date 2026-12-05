-- 내 장부의 "냄" 기록 옆에 그 결혼식의 대표 사진을 보여 준다 ("마음을 기억하다")
--  하객은 events 테이블을 볼 수 없으므로, 내 기록과 연결된 행사의 사진 경로만 돌려주는 RPC를 둔다.
--  연결 경로: 하객 신고(contribution_id) 또는 받은 알림에서 저장한 일정(calendar_items.ledger_entry_id).
--  하객 페이지와 같은 조건: 축하 행사이고 행사 시작 이후.
create or replace function public.get_my_ledger_photos()
returns table (entry_id uuid, cover_photo_path text)
language sql stable security definer set search_path = '' as $$
  select l.id, ev.cover_photo_path
  from public.ledger_entries l
  join lateral (
    select e.* from public.contributions c join public.events e on e.id = c.event_id
     where c.id = l.contribution_id
    union all
    select e.* from public.calendar_items ci
      join public.notifications_sent ns on ns.id = ci.notification_id
      join public.events e on e.id = ns.event_id
     where ci.ledger_entry_id = l.id and ci.owner_id = l.owner_id
    limit 1
  ) ev on true
  where l.owner_id = auth.uid()
    and l.direction = 'given'
    and ev.cover_photo_path is not null
    and ev.mode = 'celebration'
    and ev.starts_at <= now();
$$;
revoke all on function public.get_my_ledger_photos() from public;
grant execute on function public.get_my_ledger_photos() to authenticated;
