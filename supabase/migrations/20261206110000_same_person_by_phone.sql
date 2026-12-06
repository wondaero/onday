-- 같은 사람 판단 규칙 (2026-12-06 결정):
--  - 프로그램은 번호(또는 가입자)로만 같은 사람이라고 정한다. 번호가 같으면 이름이 달라도 같은 사람, 번호가 다르면 이름이 같아도 다른 사람.
--  - 번호 없는 기록은 이름·관계가 같아도 묶지 않는다(새 지인). 같은 분이면 사용자가 고르거나(지인 찾기) 지인 탭에서 합친다.
--    잘못 합쳐진 것은 눈에 안 띄고 되돌릴 수 없지만, 따로 남은 것은 보이고 합치기로 고칠 수 있어서.
--  바뀌는 곳: 장부 트리거(ledger_set_contact)와 지인 경조사 적기(add_calendar_item)의 '이름+관계로 찾기'를 뺀다.

create or replace function public.ledger_set_contact()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if new.contact_id is not null then return new; end if;  -- 화면에서 지인을 골랐다
  if new.counterpart_profile_id is not null then
    select l.contact_id into v_id from public.ledger_entries l
     where l.owner_id = new.owner_id and l.counterpart_profile_id = new.counterpart_profile_id and l.contact_id is not null
     order by l.created_at desc limit 1;
  end if;
  if v_id is null and new.counterpart_phone is not null then
    -- 번호는 숫자만 저장된다(counterpart_phone_digits). 이름은 보지 않는다
    select l.contact_id into v_id from public.ledger_entries l
     where l.owner_id = new.owner_id and l.counterpart_phone = new.counterpart_phone and l.contact_id is not null
     order by l.created_at desc limit 1;
  end if;
  if v_id is null then
    insert into public.contacts (owner_id, name, group_label)
    values (new.owner_id, left(trim(new.counterpart_name), 40), left(nullif(trim(new.group_label), ''), 20))
    returning id into v_id;
  end if;
  new.contact_id := v_id;
  return new;
end $$;
revoke all on function public.ledger_set_contact() from public, anon, authenticated;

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
    -- 고르지 않았으면 새 지인. 이름(+관계)만으로는 같은 사람이라고 정하지 않는다 (합치기는 사용자가)
    insert into public.contacts (owner_id, name, group_label) values (auth.uid(), left(v_name, 40), v_group)
    returning id into v_contact;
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
