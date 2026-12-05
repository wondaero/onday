-- 공동 관리: 결혼식 하나를 신랑·신부(혼주)가 같이 관리한다.
-- 신랑·신부가 각자 등록하면 같은 결혼식이 두 개가 되므로,
-- 최초 등록자(owner)가 초대 링크를 보내고, 받은 사람(co_host)은 같은 행사에 자기 계좌를 추가한다.
--
-- 권한
--  owner   : 행사 정보 수정·삭제, 모든 계좌 수정, 모든 받은 내역 대조
--  co_host : 행사 정보 보기, 계좌 추가, 자기가 추가한 계좌만 수정·삭제, 자기 계좌로 들어온 내역만 대조
--  장부: 계좌(측)의 주인(owner_profile_id) 장부에 쌓인다. 비어 있으면 행사 주인 장부.

create table public.event_members (
  event_id uuid not null references public.events (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'co_host' check (role in ('co_host')),
  created_at timestamptz not null default now(),
  primary key (event_id, profile_id)
);
alter table public.event_members enable row level security;

-- 초대 링크 토큰. 다시 만들면 이전 링크는 쓸 수 없다.
alter table public.events add column join_token text unique default public.random_slug(12);
update public.events set join_token = public.random_slug(12) where join_token is null;

create or replace function public.is_event_member(p_event_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event_id and e.owner_id = auth.uid())
      or exists (select 1 from public.event_members m where m.event_id = p_event_id and m.profile_id = auth.uid());
$$;

-- 이 계좌(측)를 내가 관리하는지: 행사 주인이거나, 그 계좌의 주인
create or replace function public.can_manage_side(p_side_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_sides s join public.events e on e.id = s.event_id
    where s.id = p_side_id and (e.owner_id = auth.uid() or s.owner_profile_id = auth.uid())
  );
$$;

-- event_members: 같은 행사 구성원끼리 보기. 추가는 join_event()로만. 주인은 내보내기 가능.
create policy members_select on public.event_members for select to authenticated
  using (public.is_event_member(event_id));
create policy members_owner_delete on public.event_members for delete to authenticated
  using (public.is_event_owner(event_id) or profile_id = auth.uid());

-- events: 구성원도 볼 수 있다 (수정·삭제는 기존 events_owner_all 정책으로 주인만)
create policy events_member_select on public.events for select to authenticated
  using (public.is_event_member(id));

-- event_sides: 기존 주인 정책에 더해 공동 관리자 권한
create policy sides_member_select on public.event_sides for select to authenticated
  using (public.is_event_member(event_id));
create policy sides_cohost_insert on public.event_sides for insert to authenticated
  with check (public.is_event_member(event_id) and owner_profile_id = auth.uid());
create policy sides_cohost_update on public.event_sides for update to authenticated
  using (owner_profile_id = auth.uid()) with check (owner_profile_id = auth.uid());
create policy sides_cohost_delete on public.event_sides for delete to authenticated
  using (owner_profile_id = auth.uid());

-- contributions: 공동 관리자는 자기 계좌로 들어온 내역만
create policy contributions_sideowner_select on public.contributions for select to authenticated
  using (side_id is not null and public.can_manage_side(side_id));
create policy contributions_sideowner_insert on public.contributions for insert to authenticated
  with check (side_id is not null and public.can_manage_side(side_id) and source in ('manual', 'reception') and status = 'reported');
create policy contributions_sideowner_update on public.contributions for update to authenticated
  using (side_id is not null and public.can_manage_side(side_id))
  with check (side_id is not null and public.can_manage_side(side_id));

-- 대조: 행사 주인 또는 그 계좌의 주인
create or replace function public.set_contribution_status(p_id uuid, p_status public.contribution_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_event uuid; v_side uuid;
begin
  select event_id, side_id into v_event, v_side from public.contributions where id = p_id;
  if v_event is null
     or not (public.is_event_owner(v_event) or (v_side is not null and public.can_manage_side(v_side))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.contributions
     set status = p_status,
         confirmed_at = case when p_status = 'reported' then null else coalesce(confirmed_at, now()) end
   where id = p_id;

  if p_status = 'reported' then
    delete from public.ledger_entries where contribution_id = p_id;
  else
    perform public.apply_contribution_to_ledgers(p_id);
  end if;
end $$;

-- 알림 보내기: 공동 관리자도 자기 지인에게 보낼 수 있다. 보낸 사람 이름은 실제 보낸 사람.
alter table public.notifications_sent add column created_by uuid references public.profiles (id) on delete set null default auth.uid();
update public.notifications_sent n set created_by = e.owner_id from public.events e where e.id = n.event_id and n.created_by is null;
create policy notifications_member_insert on public.notifications_sent for insert to authenticated
  with check (public.is_event_member(event_id) and created_by = auth.uid());
create policy notifications_member_select on public.notifications_sent for select to authenticated
  using (created_by = auth.uid());

create or replace function public.get_invitation(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'event', public.get_public_event(e.public_slug),
    'sender_name', coalesce(sp.name, op.name),
    'recipient_name', n.recipient_name,
    'history', n.history
  )
  from public.notifications_sent n
  join public.events e on e.id = n.event_id
  left join public.profiles sp on sp.id = n.created_by
  left join public.profiles op on op.id = e.owner_id
  where n.token = p_token;
$$;

-- 초대 링크 미리보기 (로그인 전후 모두): 어떤 행사에 초대받았는지만 보여준다
create or replace function public.get_join_info(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'event_id', e.id, 'title', e.title, 'type', e.type, 'custom_type', e.custom_type, 'mode', e.mode,
    'starts_at', e.starts_at, 'owner_name', p.name,
    'already_member', public.is_event_member(e.id)
  )
  from public.events e left join public.profiles p on p.id = e.owner_id
  where e.join_token = p_token;
$$;
grant execute on function public.get_join_info(text) to anon, authenticated;

-- 초대 링크로 참여
create or replace function public.join_event(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_event uuid; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select id, owner_id into v_event, v_owner from public.events where join_token = p_token;
  if v_event is null then raise exception 'invalid_token' using errcode = 'P0002'; end if;
  if v_owner <> auth.uid() then
    insert into public.event_members (event_id, profile_id) values (v_event, auth.uid())
    on conflict do nothing;
  end if;
  return v_event;
end $$;
grant execute on function public.join_event(text) to authenticated;

-- 초대 링크 새로 만들기 (주인만). 이전 링크는 무효.
create or replace function public.rotate_join_token(p_event_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v text := public.random_slug(12);
begin
  if not public.is_event_owner(p_event_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.events set join_token = v where id = p_event_id;
  return v;
end $$;
grant execute on function public.rotate_join_token(uuid) to authenticated;
