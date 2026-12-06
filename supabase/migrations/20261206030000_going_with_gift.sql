-- 지인 경조사 적기: 일정 + (냈으면) 장부 '냄' 기록을 한 번에.
--  - 장부에 '전한 방법'(계좌 이체 / 직접 냄)을 남긴다. 하객 신고와 같은 값(contribution_method)을 쓴다.
--  - 일정과 장부를 따로 저장하면 하나만 남는 반쪽 상태가 생길 수 있어 함수 하나로 묶는다(실패하면 둘 다 취소).
--  - SECURITY INVOKER: 본인 행만 쓰는 일이라 RLS를 그대로 받는다.

alter table public.ledger_entries
  add column method public.contribution_method;   -- null = 모름/해당 없음(옛 기록, 받은 기록)

create or replace function public.add_calendar_item(
  p_title text,
  p_counterpart_name text,
  p_event_type public.event_type,
  p_mode public.event_mode,
  p_starts_at timestamptz,
  p_all_day boolean,
  p_venue_name text default null,
  p_memo text default null,
  p_method public.contribution_method default null,   -- null = 아직 안 함
  p_amount bigint default null,
  p_gift_note text default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_item uuid;
  v_ledger uuid;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;

  if p_method is not null then
    if p_amount is null and nullif(trim(p_gift_note), '') is null then
      raise exception 'amount_or_gift_required' using errcode = '22023';
    end if;
    -- 직접 냄은 다녀온 뒤에만 (미리 보내는 건 계좌 이체)
    if p_method = 'in_person'
       and (p_starts_at at time zone 'Asia/Seoul')::date > (now() at time zone 'Asia/Seoul')::date then
      raise exception 'in_person_future' using errcode = '22023';
    end if;
  end if;

  insert into public.calendar_items
    (owner_id, title, counterpart_name, event_type, mode, starts_at, all_day, venue_name, memo)
  values
    (auth.uid(), p_title, nullif(trim(p_counterpart_name), ''), p_event_type, p_mode, p_starts_at, p_all_day,
     nullif(trim(p_venue_name), ''), nullif(trim(p_memo), ''))
  returning id into v_item;

  if p_method is not null then
    insert into public.ledger_entries
      (owner_id, counterpart_name, direction, amount, gift_note, event_type, event_date, method)
    values
      (auth.uid(), coalesce(nullif(trim(p_counterpart_name), ''), p_title), 'given', p_amount,
       nullif(trim(p_gift_note), ''), p_event_type, (p_starts_at at time zone 'Asia/Seoul')::date,
       case when p_amount is null then null else p_method end)   -- 선물이면 이체·직접 구분이 의미 없다
    returning id into v_ledger;
    update public.calendar_items set ledger_entry_id = v_ledger where id = v_item;
  end if;

  return v_item;
end $$;
revoke all on function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, public.contribution_method, bigint, text) from public;
grant execute on function public.add_calendar_item(text, text, public.event_type, public.event_mode, timestamptz, boolean, text, text, public.contribution_method, bigint, text) to authenticated;
