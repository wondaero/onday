-- 다녀온 곳 금액 적기(record_calendar_gift): 장부를 '알림을 보낸 사람'과 잇는다.
-- 전에는 행사 최초 등록자(e.owner_id)로 이어, 공동 관리자가 보낸 알림이면 엉뚱한 사람과 이어졌다.
-- 보낸 사람과 나 사이가 연동된 경우에만 잇는다(연동 원칙). 아니면 이름만 남긴다.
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
  v_contact uuid;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select * into c from public.calendar_items where id = p_item_id and owner_id = auth.uid() for update;
  if c.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if c.ledger_entry_id is not null then return c.ledger_entry_id; end if;
  if p_amount is null and nullif(trim(p_gift_note), '') is null then
    raise exception 'amount_or_gift_required' using errcode = '22023';
  end if;

  if c.notification_id is not null then
    select ns.created_by into v_profile from public.notifications_sent ns where ns.id = c.notification_id;
    if v_profile is not null and not public.linked(auth.uid(), v_profile) then v_profile := null; end if;
  end if;

  insert into public.ledger_entries
    (owner_id, counterpart_name, counterpart_profile_id, direction, amount, gift_note, event_type, event_date, group_label, contact_id)
  values
    (auth.uid(),
     coalesce(nullif(trim(p_name), ''), c.counterpart_name, c.title),
     v_profile, 'given', p_amount, nullif(trim(p_gift_note), ''),
     c.event_type, (c.starts_at at time zone 'Asia/Seoul')::date,
     nullif(trim(p_group), ''), c.contact_id)
  returning id, contact_id into v_id, v_contact;

  update public.calendar_items set ledger_entry_id = v_id, contact_id = coalesce(contact_id, v_contact) where id = c.id;
  return v_id;
end $$;
revoke execute on function public.record_calendar_gift(uuid, bigint, text, text, text) from public, anon;
grant execute on function public.record_calendar_gift(uuid, bigint, text, text, text) to authenticated;
