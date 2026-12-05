-- 달력: "갈 곳" 일정 (받은 알림에서 저장한 행사 + 직접 적어 둔 경조사)
-- 내가 연 행사(events)와 장부(ledger_entries)는 기존 테이블에서 바로 읽는다.

create table public.calendar_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  event_type public.event_type,
  mode public.event_mode not null default 'celebration',
  starts_at timestamptz not null,
  all_day boolean not null default false,
  venue_name text,
  counterpart_name text,          -- 누구의 경조사인지
  memo text,
  notification_id uuid references public.notifications_sent (id) on delete set null,
  event_slug text,                -- 받은 알림에서 저장한 경우 하객 페이지로 이동용
  created_at timestamptz not null default now(),
  unique (owner_id, notification_id)
);
create index calendar_items_owner_idx on public.calendar_items (owner_id, starts_at);

alter table public.calendar_items enable row level security;
create policy calendar_owner_all on public.calendar_items for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- 받은 알림(/i/:token)을 내 달력에 저장. 토큰을 아는 사람만 저장할 수 있고,
-- 알림의 받는 사람을 내 계정으로 연결한다(아직 연결되지 않은 경우).
create or replace function public.save_invitation_to_calendar(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  n record;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;

  select ns.id, ns.recipient_profile_id, e.title, e.type, e.mode, e.starts_at, e.venue_name, e.public_slug,
         p.name as sender_name
    into n
  from public.notifications_sent ns
  join public.events e on e.id = ns.event_id
  left join public.profiles p on p.id = e.owner_id
  where ns.token = p_token;
  if n.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;

  update public.notifications_sent set recipient_profile_id = auth.uid()
   where id = n.id and recipient_profile_id is null;

  insert into public.calendar_items
    (owner_id, title, event_type, mode, starts_at, venue_name, counterpart_name, notification_id, event_slug)
  values
    (auth.uid(), n.title, n.type, n.mode, n.starts_at, n.venue_name, n.sender_name, n.id, n.public_slug)
  on conflict (owner_id, notification_id) do update set starts_at = excluded.starts_at
  returning id into v_id;
  return v_id;
end $$;
grant execute on function public.save_invitation_to_calendar(text) to authenticated;
