-- 지인 경조사 적기 = 지인을 등록하는 곳.
--  - 이름을 적을 때 지인 목록에서 고를 수 있다 (한 분이 결혼식·돌잔치를 따로 치를 수 있으므로 같은 지인으로 묶는다).
--  - 관계(그룹)를 고르거나 직접 적을 수 있다 (안 해도 된다).
--  - 마음 전달 없이 일정만 적어도 지인 목록에 들어간다: calendar_items.contact_id
--  - 지인은 본인 것만 (복합 FK로 남의 지인에 붙지 못한다).

alter table public.calendar_items add column contact_id uuid;
alter table public.calendar_items
  add constraint calendar_contact_fk foreign key (contact_id, owner_id)
  references public.contacts (id, owner_id) on delete set null (contact_id);
create index calendar_contact_idx on public.calendar_items (contact_id) where contact_id is not null;

-- 합치기: 일정도 남길 쪽으로 옮긴다 (나머지는 20261206050000과 같다)
create or replace function public.merge_contacts(p_keep uuid, p_others uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare v_others uuid[];
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  v_others := array(select distinct x from unnest(p_others) x where x is not null and x <> p_keep);
  if cardinality(v_others) = 0 then raise exception 'nothing_to_merge' using errcode = '22023'; end if;
  if not exists (select 1 from public.contacts where id = p_keep)
     or (select count(*) from public.contacts where id = any(v_others)) <> cardinality(v_others) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.contacts k set
    notify_excluded = k.notify_excluded or exists (select 1 from public.contacts o where o.id = any(v_others) and o.notify_excluded),
    group_label = coalesce(k.group_label, (select o.group_label from public.contacts o where o.id = any(v_others) and o.group_label is not null limit 1)),
    updated_at = now()
   where k.id = p_keep;
  update public.ledger_entries set contact_id = p_keep where contact_id = any(v_others);
  update public.calendar_items set contact_id = p_keep where contact_id = any(v_others);
  delete from public.contacts where id = any(v_others);
end $$;

-- 지인 경조사 저장: 지인(고른 분 또는 이름·관계로 찾기/만들기)을 정하고 일정·장부에 같이 붙인다
drop function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, boolean, public.contribution_method, text, bigint, text);

create or replace function public.add_calendar_item(
  p_title text,
  p_counterpart_name text,
  p_event_type public.event_type,
  p_mode public.event_mode,
  p_starts_at timestamptz,
  p_all_day boolean,
  p_venue_name text default null,
  p_memo text default null,
  p_give boolean default false,                        -- false = 미정(일정만)
  p_method public.contribution_method default null,    -- null + p_method_note = 기타
  p_method_note text default null,
  p_amount bigint default null,
  p_gift_note text default null,
  p_contact_id uuid default null,                      -- 지인 목록에서 고른 분
  p_group_label text default null                      -- 관계 (고른 분이면 그 지인의 관계를 이것으로 바꾼다)
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_item uuid;
  v_ledger uuid;
  v_contact uuid;
  v_note text := nullif(trim(p_method_note), '');
  v_name text := nullif(trim(p_counterpart_name), '');
  v_group text := left(nullif(trim(p_group_label), ''), 20);
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;

  if p_give then
    if p_amount is null and nullif(trim(p_gift_note), '') is null then
      raise exception 'amount_or_gift_required' using errcode = '22023';
    end if;
    -- 직접 전달·기타는 다녀온 뒤에만 (미리 보내는 건 계좌 이체)
    if (p_method is distinct from 'transfer' and p_amount is not null)
       and (p_starts_at at time zone 'Asia/Seoul')::date > (now() at time zone 'Asia/Seoul')::date then
      raise exception 'not_transfer_future' using errcode = '22023';
    end if;
  end if;

  -- 지인 정하기. SECURITY INVOKER라 RLS로 내 지인만 보이고 고쳐진다
  if p_contact_id is not null then
    update public.contacts set group_label = v_group, updated_at = now()
     where id = p_contact_id and group_label is distinct from v_group
    returning id into v_contact;
    if v_contact is null then
      select id into v_contact from public.contacts where id = p_contact_id;
    end if;
    if v_contact is null then raise exception 'contact_not_found' using errcode = 'P0002'; end if;
  elsif v_name is not null then
    -- 장부 트리거(ledger_set_contact)와 같은 기준: 이름 + 관계
    select id into v_contact from public.contacts
     where owner_id = auth.uid() and name = v_name and group_label is not distinct from v_group
     order by created_at limit 1;
    if v_contact is null then
      insert into public.contacts (owner_id, name, group_label) values (auth.uid(), left(v_name, 40), v_group)
      returning id into v_contact;
    end if;
  end if;

  insert into public.calendar_items
    (owner_id, title, counterpart_name, event_type, mode, starts_at, all_day, venue_name, memo, contact_id)
  values
    (auth.uid(), p_title, v_name, p_event_type, p_mode, p_starts_at, p_all_day,
     nullif(trim(p_venue_name), ''), nullif(trim(p_memo), ''), v_contact)
  returning id into v_item;

  if p_give then
    insert into public.ledger_entries
      (owner_id, counterpart_name, direction, amount, gift_note, event_type, event_date, method, method_note, contact_id, group_label)
    values
      (auth.uid(), coalesce(v_name, p_title), 'given', p_amount,
       nullif(trim(p_gift_note), ''), p_event_type, (p_starts_at at time zone 'Asia/Seoul')::date,
       -- 선물이면 이체·직접 구분이 의미 없다
       case when p_amount is null then null else p_method end,
       case when p_amount is null then null else v_note end,
       v_contact, v_group)
    returning id into v_ledger;
    update public.calendar_items set ledger_entry_id = v_ledger where id = v_item;
  end if;

  return v_item;
end $$;
revoke all on function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, boolean, public.contribution_method, text, bigint, text, uuid, text) from public;
grant execute on function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, boolean, public.contribution_method, text, bigint, text, uuid, text) to authenticated;

-- 일정에서 나중에 낸 마음 적기: 일정의 지인으로 장부에 붙이고, 일정에 지인이 없었으면 장부가 정한 지인을 일정에도 남긴다
--  (나머지는 20261205050000과 같다. SECURITY DEFINER: 받은 알림의 행사 주인을 찾아야 한다. 판단 기준은 일정 주인 = auth.uid())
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
    select e.owner_id into v_profile
      from public.notifications_sent ns join public.events e on e.id = ns.event_id
     where ns.id = c.notification_id;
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
revoke all on function public.record_calendar_gift(uuid, bigint, text, text, text) from public;
grant execute on function public.record_calendar_gift(uuid, bigint, text, text, text) to authenticated;
