-- 전한 방법 '기타': 계좌 이체 / 직접 전달 말고 다른 방법을 글로 남긴다 (예: 동생 편에 전달, 카카오페이)
-- 하객 신고(contributions.method)의 값은 그대로 두고, 장부에만 메모 칸을 둔다.
alter table public.ledger_entries
  add column method_note text check (method_note is null or char_length(method_note) between 1 and 40);

drop function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, public.contribution_method, bigint, text);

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
  p_gift_note text default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_item uuid;
  v_ledger uuid;
  v_note text := nullif(trim(p_method_note), '');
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

  insert into public.calendar_items
    (owner_id, title, counterpart_name, event_type, mode, starts_at, all_day, venue_name, memo)
  values
    (auth.uid(), p_title, nullif(trim(p_counterpart_name), ''), p_event_type, p_mode, p_starts_at, p_all_day,
     nullif(trim(p_venue_name), ''), nullif(trim(p_memo), ''))
  returning id into v_item;

  if p_give then
    insert into public.ledger_entries
      (owner_id, counterpart_name, direction, amount, gift_note, event_type, event_date, method, method_note)
    values
      (auth.uid(), coalesce(nullif(trim(p_counterpart_name), ''), p_title), 'given', p_amount,
       nullif(trim(p_gift_note), ''), p_event_type, (p_starts_at at time zone 'Asia/Seoul')::date,
       -- 선물이면 이체·직접 구분이 의미 없다
       case when p_amount is null then null else p_method end,
       case when p_amount is null then null else v_note end)
    returning id into v_ledger;
    update public.calendar_items set ledger_entry_id = v_ledger where id = v_item;
  end if;

  return v_item;
end $$;
revoke all on function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, boolean, public.contribution_method, text, bigint, text) from public;
grant execute on function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, boolean, public.contribution_method, text, bigint, text) to authenticated;
