-- 다녀온 경조사 → "얼마 하셨어요?" 한 번에 장부로
--  달력의 "갈 곳"이 지나면 금액만 물어 보고, 이름·행사 종류·날짜는 일정에서 채운다.
--  받은 알림에서 저장한 일정이면 상대를 그 행사 주인 계정으로 연결해 동명이인과 섞이지 않게 한다.

alter table public.calendar_items
  add column ledger_entry_id uuid references public.ledger_entries (id) on delete set null,
  add column followup_dismissed boolean not null default false;

create or replace function public.record_calendar_gift(
  p_item_id uuid,
  p_amount bigint,
  p_gift_note text default null,
  p_name text default null,
  p_group text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.calendar_items;
  v_profile uuid;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select * into c from public.calendar_items where id = p_item_id and owner_id = auth.uid() for update;
  if c.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if c.ledger_entry_id is not null then return c.ledger_entry_id; end if;
  if p_amount is null and nullif(trim(p_gift_note), '') is null then
    raise exception 'amount_or_gift_required' using errcode = '22023';
  end if;

  if c.notification_id is not null then
    select e.owner_id into v_profile
      from public.notifications_sent ns join public.events e on e.id = ns.event_id
     where ns.id = c.notification_id;
  end if;

  insert into public.ledger_entries
    (owner_id, counterpart_name, counterpart_profile_id, direction, amount, gift_note, event_type, event_date, group_label)
  values
    (auth.uid(),
     coalesce(nullif(trim(p_name), ''), c.counterpart_name, c.title),
     v_profile, 'given', p_amount, nullif(trim(p_gift_note), ''),
     c.event_type, (c.starts_at at time zone 'Asia/Seoul')::date,
     nullif(trim(p_group), ''))
  returning id into v_id;

  update public.calendar_items set ledger_entry_id = v_id where id = c.id;
  return v_id;
end $$;
revoke all on function public.record_calendar_gift(uuid, bigint, text, text, text) from public;
grant execute on function public.record_calendar_gift(uuid, bigint, text, text, text) to authenticated;
