-- 1) 전한 방법: 계좌이체만 있는 게 아니다. 축의대에 봉투로 직접 낸 경우도 기록한다.
--    주최 측 대조 화면에서 은행 내역이 아니라 축의대 방명록과 맞춰 보면 된다는 걸 알 수 있게.
create type public.contribution_method as enum ('transfer', 'in_person');
alter table public.contributions
  add column method public.contribution_method not null default 'transfer';

drop function public.submit_contribution(text, uuid, text, bigint, text, text, text);
create or replace function public.submit_contribution(
  p_slug text, p_side_id uuid, p_guest_name text, p_amount bigint,
  p_memo text, p_message text, p_ip_hash text,
  p_method public.contribution_method default 'transfer'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_event_id uuid;
  v_id uuid;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  select id into v_event_id from public.events where public_slug = p_slug;
  if v_event_id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;

  if p_side_id is not null and not exists (
    select 1 from public.event_sides where id = p_side_id and event_id = v_event_id
  ) then raise exception 'invalid_side' using errcode = '22023'; end if;

  -- 같은 IP: 10분에 10건, 하루 50건
  if (select count(*) from public.contributions
      where ip_hash = p_ip_hash and created_at > now() - interval '10 minutes') >= 10
     or (select count(*) from public.contributions
      where ip_hash = p_ip_hash and created_at > now() - interval '1 day') >= 50 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  insert into public.contributions
    (event_id, side_id, guest_name, amount, memo, message, source, claim_token_hash, ip_hash, method)
  values
    (v_event_id, p_side_id, trim(p_guest_name), p_amount, nullif(trim(p_memo), ''),
     nullif(trim(p_message), ''), 'qr', encode(extensions.digest(v_token, 'sha256'), 'hex'), p_ip_hash,
     coalesce(p_method, 'transfer'))
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'claim_token', v_token);
end $$;
revoke execute on function public.submit_contribution(text, uuid, text, bigint, text, text, text, public.contribution_method) from public, anon, authenticated;
grant execute on function public.submit_contribution(text, uuid, text, bigint, text, text, text, public.contribution_method) to service_role;

-- 2) 하객 본인만 보는 메모 (예: "예식장 주차장 불편, 지하철 추천")
--    행사 단위로 하나. 주최 측은 어떤 경로로도 읽을 수 없다 (주최 측용 정책 없음, RPC도 본인 것만).
create table public.guest_event_notes (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  note text not null check (char_length(note) between 1 and 500),
  updated_at timestamptz not null default now(),
  primary key (profile_id, event_id)
);
alter table public.guest_event_notes enable row level security;
create policy guest_notes_own_select on public.guest_event_notes for select to authenticated
  using (profile_id = (select auth.uid()));
create policy guest_notes_own_delete on public.guest_event_notes for delete to authenticated
  using (profile_id = (select auth.uid()));
-- 쓰기는 아래 RPC로만 (하객은 events id를 모르고 slug만 안다)
revoke insert, update on public.guest_event_notes from anon, authenticated;

create or replace function public.set_my_event_note(p_slug text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_event uuid;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select id into v_event from public.events where public_slug = p_slug;
  if v_event is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if nullif(trim(p_note), '') is null then
    delete from public.guest_event_notes where profile_id = auth.uid() and event_id = v_event;
  else
    insert into public.guest_event_notes (profile_id, event_id, note)
    values (auth.uid(), v_event, left(trim(p_note), 500))
    on conflict (profile_id, event_id) do update set note = excluded.note, updated_at = now();
  end if;
end $$;
revoke all on function public.set_my_event_note(text, text) from public;
grant execute on function public.set_my_event_note(text, text) to authenticated;

create or replace function public.get_my_event_note(p_slug text)
returns text language sql stable security definer set search_path = '' as $$
  select n.note from public.guest_event_notes n
  join public.events e on e.id = n.event_id
  where e.public_slug = p_slug and n.profile_id = auth.uid();
$$;
revoke all on function public.get_my_event_note(text) from public;
grant execute on function public.get_my_event_note(text) to authenticated;

-- 장부의 "냄" 기록 옆에 그 행사에 남긴 내 메모를 보여 준다 (대표 사진과 같은 연결 경로)
create or replace function public.get_my_ledger_notes()
returns table (entry_id uuid, note text)
language sql stable security definer set search_path = '' as $$
  select l.id, n.note
  from public.ledger_entries l
  join lateral (
    select c.event_id from public.contributions c where c.id = l.contribution_id
    union all
    select ns.event_id from public.calendar_items ci
      join public.notifications_sent ns on ns.id = ci.notification_id
     where ci.ledger_entry_id = l.id and ci.owner_id = l.owner_id
    limit 1
  ) ev on true
  join public.guest_event_notes n on n.event_id = ev.event_id and n.profile_id = l.owner_id
  where l.owner_id = auth.uid() and l.direction = 'given';
$$;
revoke all on function public.get_my_ledger_notes() from public;
grant execute on function public.get_my_ledger_notes() to authenticated;
