-- 알림·연동 정리 (2026-12-07)
--  1) 사람별 링크(/i/:token) 없앰: 링크가 단톡방 등으로 새면 로그인 없이 주고받은 금액 이력이 보였다.
--     → 받는 화면·달력 저장 함수를 지운다. 하객에게는 행사 공통·계좌별 공개 링크(/e/:slug?s=code)만 쓴다.
--  2) 알림 보내기 = 앱 안 알림함. 연동된 회원에게만 간다(연동 안 된 분은 공유 링크로).
--     보내는 사람이 계좌(측)를 고른다: 받는 분이 행사를 열면 그 계좌가 먼저 골라져 있고, 받는 분이 바꿀 수 있다.
--     알림함에는 행사·보낸 분·고른 계좌만. 금액 이력은 싣지 않는다.
--  3) 연동 범위: 번호 인증 때 '알리지 않음 / 모두 / 골라서' 중 고른다(기본값 없음).
--       모두: 나와 그분이 둘 다 켰으면 묻지 않고 연동 / 골라서: 사람마다 연동·연동 안 함
--  4) 연동은 두 사람 사이에 한 번: 한쪽이 수락하면 양쪽 장부가 함께 이어진다(서로 다시 묻지 않음).
--  5) 받은 기록(내 경조사 하객 명단)에 적은 번호로는 연동 요청을 만들지 않는다. 이미 연동된 사이면 이어지기만 한다.

-- ── 1) 사람별 링크 없앰
drop function if exists public.get_invitation(text);
drop function if exists public.save_invitation_to_calendar(text);
alter table public.notifications_sent alter column token drop not null;
alter table public.notifications_sent alter column token drop default;
update public.notifications_sent set token = null, history = '[]'::jsonb;

-- ── 3) 연동 범위
alter table public.profiles add column link_scope text check (link_scope in ('none', 'all', 'pick'));
update public.profiles set link_scope = case when phone_matching then 'pick' when phone_matching = false then 'none' end;

-- 누가 정했는지: 거절한 뒤 상대가 반대 방향 줄로 다시 켜지 못하게
alter table public.ledger_link_consents add column decided_by uuid references public.profiles (id) on delete set null;

-- ── 4) 두 사람이 연동됐는지 (어느 쪽이든 수락)
create or replace function public.linked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ledger_link_consents c
                  where c.status = 'accepted'
                    and ((c.owner_id = p_a and c.target_id = p_b) or (c.owner_id = p_b and c.target_id = p_a)));
$$;
revoke execute on function public.linked(uuid, uuid) from public, anon, authenticated;
-- 정책용: 나와 그 사람이 연동됐는지 (남끼리의 연동 여부는 물을 수 없게 auth.uid() 고정)
create or replace function public.linked_with_me(p_other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.linked((select auth.uid()), p_other);
$$;
revoke execute on function public.linked_with_me(uuid) from public, anon;
grant execute on function public.linked_with_me(uuid) to authenticated;

-- 두 사람 연동/해제: 양쪽 방향 모두 같은 상태로, 장부도 양쪽 다
create or replace function public.set_pair_link(p_a uuid, p_b uuid, p_accept boolean, p_by uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.link_status := case when p_accept then 'accepted' else 'declined' end;
begin
  insert into public.ledger_link_consents (owner_id, target_id, status, decided_at, decided_by)
  values (p_a, p_b, v, now(), p_by), (p_b, p_a, v, now(), p_by)
  on conflict (owner_id, target_id) do update set status = excluded.status, decided_at = excluded.decided_at, decided_by = excluded.decided_by;
  perform public.apply_ledger_link(p_a, p_b, p_accept);
  perform public.apply_ledger_link(p_b, p_a, p_accept);
end $$;
revoke execute on function public.set_pair_link(uuid, uuid, boolean, uuid) from public, anon, authenticated;

-- 요청 하나 만들기: 이미 정한 사이면 그대로, '모두'로 정한 사람이 받으면 바로 연동
create or replace function public.make_link_request(p_owner uuid, p_target uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_owner = p_target or not (public.matching_on(p_owner) and public.matching_on(p_target)) then return; end if;
  if exists (select 1 from public.ledger_link_consents c
              where (c.owner_id = p_owner and c.target_id = p_target) or (c.owner_id = p_target and c.target_id = p_owner)) then
    return;
  end if;
  if (select link_scope from public.profiles where id = p_target) = 'all' then
    perform public.set_pair_link(p_owner, p_target, true, p_target);
  else
    insert into public.ledger_link_consents (owner_id, target_id) values (p_owner, p_target) on conflict do nothing;
  end if;
end $$;
revoke execute on function public.make_link_request(uuid, uuid) from public, anon, authenticated;

-- 장부에 번호를 적거나 고칠 때 (5: 받은 기록은 요청을 만들지 않음)
create or replace function public.ledger_phone_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_target uuid;
begin
  if new.contribution_id is not null then return new; end if;
  if tg_op = 'UPDATE' and new.counterpart_phone is not distinct from old.counterpart_phone then return new; end if;
  if tg_op = 'UPDATE' and old.counterpart_phone is not null then new.counterpart_profile_id := null; end if;
  if new.counterpart_phone is null then return new; end if;

  select p.id into v_target from public.profiles p
   where p.phone = new.counterpart_phone and p.phone_verified and p.id <> new.owner_id;
  if v_target is null then return new; end if;

  if public.linked(new.owner_id, v_target) then
    new.counterpart_profile_id := v_target;
  elsif new.direction = 'given' then
    perform public.make_link_request(new.owner_id, v_target);
    if public.linked(new.owner_id, v_target) then new.counterpart_profile_id := v_target; end if;  -- 상대가 '모두'
  end if;
  return new;
end $$;

-- 번호 인증·범위 변경 때 양방향 요청 (보낸 기록만)
create or replace function public.make_link_requests_for(p_me uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select distinct l.owner_id as o, me.id as t
      from public.profiles me join public.ledger_entries l on l.counterpart_phone = me.phone
     where me.id = p_me and me.phone_verified and l.direction = 'given'
       and l.contribution_id is null and l.owner_id <> me.id
    union
    select distinct p_me, p.id
      from public.ledger_entries l join public.profiles p on p.phone = l.counterpart_phone and p.phone_verified
     where l.owner_id = p_me and l.direction = 'given' and l.contribution_id is null and p.id <> p_me
  loop
    perform public.make_link_request(r.o, r.t);
  end loop;
end $$;
revoke execute on function public.make_link_requests_for(uuid) from public, anon, authenticated;

-- 범위 정하기 (+ 상대에게 보일 이름). 'all'로 바꾸면 대기 중인 요청도 모두 연동
create or replace function public.set_link_scope(p_scope text, p_name text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  if p_scope not in ('none', 'all', 'pick') then raise exception 'bad_scope' using errcode = '22023'; end if;
  update public.profiles
     set link_scope = p_scope, phone_matching = (p_scope <> 'none'),
         name = coalesce(nullif(trim(p_name), ''), name)
   where id = auth.uid();
  if p_scope = 'none' then
    delete from public.ledger_link_consents where status = 'pending' and (owner_id = auth.uid() or target_id = auth.uid());
    return;
  end if;
  if p_scope = 'all' then
    for r in select owner_id from public.ledger_link_consents where target_id = auth.uid() and status = 'pending' loop
      perform public.set_pair_link(r.owner_id, auth.uid(), true, auth.uid());
    end loop;
  end if;
  perform public.make_link_requests_for(auth.uid());
end $$;
revoke execute on function public.set_link_scope(text, text) from public, anon;
grant execute on function public.set_link_scope(text, text) to authenticated;

-- 예전 켜기/끄기: 켜기 = 골라서
create or replace function public.set_phone_matching(p_on boolean, p_name text default null)
returns void language sql security definer set search_path = '' as $$
  select public.set_link_scope(case when p_on then 'pick' else 'none' end, p_name);
$$;

-- 요청에 답하기: 두 사람 사이 한 번 (4)
--  끊기는 어느 쪽이든 언제나. 켜기는 요청을 받은 사람(대기 중)이나, 전에 직접 정한 사람만
--  (상대가 '연동 안 함'을 골랐는데 반대 방향 줄로 내가 다시 켜는 일이 없게)
create or replace function public.decide_link_request(p_owner uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.ledger_link_consents;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select * into c from public.ledger_link_consents where owner_id = p_owner and target_id = auth.uid();
  if c.owner_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_accept and c.status <> 'pending' and c.decided_by is distinct from auth.uid() then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  perform public.set_pair_link(p_owner, auth.uid(), p_accept, auth.uid());
end $$;

-- 요청 목록: 반대 방향 줄(내가 상대 장부 주인이 된 짝)은 같은 사람이라 한 줄로
create or replace function public.get_my_link_requests()
returns table (owner_id uuid, owner_name text, status public.link_status)
language sql stable security definer set search_path = '' as $$
  select c.owner_id, p.name, c.status
    from public.ledger_link_consents c join public.profiles p on p.id = c.owner_id
   where c.target_id = (select auth.uid())
   order by c.status, c.created_at desc;
$$;

-- ── 2) 앱 안 알림함
alter type public.notify_channel add value if not exists 'in_app';
alter table public.notifications_sent
  add column side_id uuid references public.event_sides (id) on delete set null,
  add column read_at timestamptz;
create index notifications_recipient_idx on public.notifications_sent (recipient_profile_id, sent_at desc)
  where recipient_profile_id is not null;

-- 보내기: 권한이 있고, 받는 회원은 나와 연동된 분만, 계좌는 이 행사 것만
drop policy notifications_member_insert on public.notifications_sent;
create policy notifications_member_insert on public.notifications_sent for insert to authenticated
  with check (
    public.member_can(event_id, 'notify') and created_by = (select auth.uid())
    and (recipient_profile_id is null or public.linked_with_me(recipient_profile_id))
    and (side_id is null or exists (select 1 from public.event_sides s where s.id = side_id and s.event_id = notifications_sent.event_id))
  );

-- 받은 알림 (나눠 받기). 받는 분 전화번호·이력 같은 보낸 쪽 정보는 주지 않는다
create or replace function public.get_my_inbox(p_offset int default 0, p_limit int default 30)
returns table (id uuid, sent_at timestamptz, read_at timestamptz, sender_name text,
               event_title text, event_type public.event_type, event_mode public.event_mode, custom_type text,
               starts_at timestamptz, venue_name text, public_slug text, side_code text, side_label text, saved boolean)
language sql stable security definer set search_path = '' as $$
  select n.id, n.sent_at, n.read_at, coalesce(p.name, '회원'),
         e.title, e.type, e.mode, e.custom_type, e.starts_at, e.venue_name, e.public_slug, s.code, s.label,
         exists (select 1 from public.calendar_items ci where ci.notification_id = n.id and ci.owner_id = n.recipient_profile_id)
    from public.notifications_sent n
    join public.events e on e.id = n.event_id
    left join public.profiles p on p.id = n.created_by
    left join public.event_sides s on s.id = n.side_id
   where n.recipient_profile_id = (select auth.uid())
   order by n.sent_at desc, n.id
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100);
$$;
revoke execute on function public.get_my_inbox(int, int) from public, anon;
grant execute on function public.get_my_inbox(int, int) to authenticated;

create or replace function public.inbox_unread_count()
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.notifications_sent where recipient_profile_id = (select auth.uid()) and read_at is null;
$$;
revoke execute on function public.inbox_unread_count() from public, anon;
grant execute on function public.inbox_unread_count() to authenticated;

create or replace function public.mark_inbox_read(p_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  update public.notifications_sent set read_at = now()
   where recipient_profile_id = (select auth.uid()) and read_at is null and (p_id is null or id = p_id);
$$;
revoke execute on function public.mark_inbox_read(uuid) from public, anon;
grant execute on function public.mark_inbox_read(uuid) to authenticated;

-- 받은 알림을 내 달력에 (받는 본인만)
create or replace function public.save_inbox_to_calendar(p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; n record;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select ns.id, e.title, e.type, e.mode, e.starts_at, e.venue_name, e.public_slug, p.name as sender_name
    into n
    from public.notifications_sent ns
    join public.events e on e.id = ns.event_id
    left join public.profiles p on p.id = ns.created_by
   where ns.id = p_id and ns.recipient_profile_id = auth.uid();
  if n.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.calendar_items
    (owner_id, title, event_type, mode, starts_at, venue_name, counterpart_name, notification_id, event_slug)
  values (auth.uid(), n.title, n.type, n.mode, n.starts_at, n.venue_name, n.sender_name, n.id, n.public_slug)
  on conflict (owner_id, notification_id) do update set starts_at = excluded.starts_at
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.save_inbox_to_calendar(uuid) from public, anon;
grant execute on function public.save_inbox_to_calendar(uuid) to authenticated;

-- 알릴 분 명단: 회원 표시(profile_id)는 나와 연동된 분만. 연동 안 된 분은 공유 링크로 알린다
create or replace function public.notify_recipients(
  p_groups text[] default '{}',
  p_include uuid[] default '{}',
  p_exclude uuid[] default '{}',
  p_offset int default 0,
  p_limit int default 1000
) returns table (id uuid, name text, group_label text, phone text, profile_id uuid, history jsonb, total bigint)
language sql stable security invoker set search_path = '' as $$
  with picked as (
    select c.id, c.name, c.group_label
      from public.contacts c
     where c.owner_id = (select auth.uid())
       and not c.notify_excluded
       and ((coalesce(c.group_label, '') = any(coalesce(p_groups, '{}')) and not (c.id = any(coalesce(p_exclude, '{}'))))
            or c.id = any(coalesce(p_include, '{}')))
  )
  select p.id, p.name, p.group_label, s.phone, case when public.linked_with_me(s.profile_id) then s.profile_id end, coalesce(h.history, '[]'::jsonb), count(*) over ()
    from picked p
    left join lateral (
      select (array_agg(l.counterpart_phone order by l.created_at desc) filter (where l.counterpart_phone is not null))[1] as phone,
             (array_agg(l.counterpart_profile_id order by l.created_at desc) filter (where l.counterpart_profile_id is not null))[1] as profile_id
        from public.ledger_entries l where l.contact_id = p.id
    ) s on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('direction', x.direction, 'amount', x.amount, 'gift_note', x.gift_note,
                                          'event_type', x.event_type, 'event_date', x.event_date, 'date_precision', x.date_precision)) as history
        from (select l.* from public.ledger_entries l where l.contact_id = p.id
               order by coalesce(l.event_date, (l.created_at at time zone 'Asia/Seoul')::date) desc, l.created_at desc limit 3) x
    ) h on true
   order by p.name, p.id
  offset greatest(p_offset, 0)
   limit least(greatest(p_limit, 1), 1000);
$$;
revoke all on function public.notify_recipients(text[], uuid[], uuid[], int, int) from public, anon;
grant execute on function public.notify_recipients(text[], uuid[], uuid[], int, int) to authenticated;
