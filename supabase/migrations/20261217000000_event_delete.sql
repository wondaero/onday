-- 행사 지우기: 주최 측 것은 모두 지우고, 하객 쪽 기록은 남긴 채 '주최 측이 삭제한 행사'로 표시한다.
--  - 지워짐(주최 측): 행사·계좌·하객이 남긴 기록(contributions)·공동 관리자 연결 (기존 on delete cascade)
--                    + 내 장부의 받은 마음(이 행사로 묶인 received, 주인·공동 관리자 장부 모두)
--  - 남음(하객): 하객 장부의 보낸 마음(host_deleted_at 표시), 하객이 저장한 일정(host_deleted_at 표시),
--               하객의 '나만 보는 메모'(보낸 마음 기록 메모에 옮긴다. 없으면 그 하객의 일정 메모에)
--  표시는 알림이 아니라 하객 화면의 작은 글씨로만 쓴다.

alter table public.ledger_entries add column host_deleted_at timestamptz;
alter table public.calendar_items add column host_deleted_at timestamptz;

create or replace function public.on_event_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- 1) 하객의 '나만 보는 메모'를 지우기 전에 옮긴다 (주최 측은 여전히 읽을 수 없는 하객 본인 기록으로)
  update public.ledger_entries l
     set memo = concat_ws(E'\n', nullif(l.memo, ''), '[행사 메모] ' || n.note)
    from public.guest_event_notes n
   where n.event_id = old.id
     and l.id = (select g.id from public.ledger_entries g
                  join public.contributions c on c.id = g.contribution_id
                 where c.event_id = old.id and g.owner_id = n.profile_id and g.direction = 'given'
                 order by g.created_at, g.id limit 1);
  update public.calendar_items ci
     set memo = concat_ws(E'\n', nullif(ci.memo, ''), '[행사 메모] ' || n.note)
    from public.guest_event_notes n
   where n.event_id = old.id
     and ci.owner_id = n.profile_id
     and ci.event_slug = old.public_slug
     and not exists (select 1 from public.ledger_entries g
                       join public.contributions c on c.id = g.contribution_id
                      where c.event_id = old.id and g.owner_id = n.profile_id and g.direction = 'given');

  -- 2) 하객 쪽: 남기고 표시
  update public.ledger_entries l set host_deleted_at = now()
   where l.direction = 'given'
     and l.contribution_id in (select c.id from public.contributions c where c.event_id = old.id);
  update public.calendar_items ci set host_deleted_at = now()
   where ci.event_slug = old.public_slug;

  -- 3) 주최 측 받은 마음: 행사와 함께 지운다
  delete from public.ledger_entries l
   where l.direction = 'received'
     and (l.event_id = old.id
          or l.contribution_id in (select c.id from public.contributions c where c.event_id = old.id));
  return old;
end $$;
revoke execute on function public.on_event_delete() from public, anon, authenticated;

create trigger events_before_delete before delete on public.events
  for each row execute function public.on_event_delete();
