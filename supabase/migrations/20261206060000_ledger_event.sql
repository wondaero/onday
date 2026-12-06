-- 받은 기록은 '내 경조사'에 속한다 (내가 주최일 때는 경조사가 단위, 하객은 그 안에).
--  - ledger_entries.event_id: 이 받은 기록이 어느 내 경조사의 것인지. 낸 기록(내가 하객)은 사람이 단위라 비운다.
--  - 내가 관리하는 행사(주인·공동 관리)에만 붙일 수 있다. 기록은 여전히 내 장부(owner_id)에만 있고
--    공동 관리자에게 보이지 않는다 (측별 금액은 그 측 관리자만 본다는 원칙 그대로).
--  - 하객 신고로 생긴 받은 기록은 신고의 행사로 자동 연결.

alter table public.ledger_entries
  add column event_id uuid references public.events (id) on delete set null;
create index ledger_event_idx on public.ledger_entries (event_id) where event_id is not null;

-- 지금 있는 하객 신고 기록 채우기
update public.ledger_entries l set event_id = c.event_id
  from public.contributions c
 where l.contribution_id = c.id and l.direction = 'received' and l.event_id is null;

-- 저장·수정 시: 신고 기록이면 행사를 채우고, 직접 고른 행사는 내가 관리하는 행사인지 확인
--  SECURITY DEFINER: 다른 사람 행사의 존재·관리 여부를 RLS 없이 확인해야 한다. 판단 기준은 기록 주인(new.owner_id).
create or replace function public.ledger_check_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_id is null and new.direction = 'received' and new.contribution_id is not null then
    select c.event_id into new.event_id from public.contributions c where c.id = new.contribution_id;
  end if;
  if new.event_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.event_id is not distinct from old.event_id and new.direction = old.direction then return new; end if;
  if new.direction <> 'received' then
    raise exception 'event_only_for_received' using errcode = '22023';
  end if;
  if not exists (select 1 from public.events e where e.id = new.event_id and e.owner_id = new.owner_id)
     and not exists (select 1 from public.event_members m where m.event_id = new.event_id and m.profile_id = new.owner_id) then
    raise exception 'not_event_manager' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.ledger_check_event() from public, anon, authenticated;
create trigger ledger_check_event before insert or update of event_id, direction on public.ledger_entries
  for each row execute function public.ledger_check_event();
