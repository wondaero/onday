-- 공동 관리: 참여 승인 + 권한 + 계좌 변경 기록 + 초대 링크 7일
--  - 초대 링크를 열고 로그인하면 '참여 요청'(pending)만 된다. 주인이 수락해야 구성원(active).
--    링크가 새도 모르는 사람은 들어오지 못한다.
--  - 권한은 수락할 때 주인이 고른다 (링크에 붙이지 않는다: 링크가 새면 권한도 새므로).
--      행사 정보 수정 · 알림 보내기 · 계좌 추가: 기본 켜짐
--      계좌 정보 수정(남의 계좌 포함): 기본 꺼짐. 돈이 걸린 권한
--    계좌 관리자(그 계좌를 등록했거나 넘겨받은 사람)와 행사 주인은 늘 자기 계좌를 고칠 수 있다.
--  - 계좌의 은행·번호·예금주·송금 링크가 바뀌면 누가 언제 바꿨는지 남기고 구성원 모두 본다.
--  - 초대 링크는 만든 뒤 7일까지 참여 요청을 받는다. 이미 참여한 사람은 상관없다.

alter table public.event_members
  add column status text not null default 'active' check (status in ('pending', 'active')),
  add column can_edit_info boolean not null default true,
  add column can_notify boolean not null default true,
  add column can_add_side boolean not null default true,
  add column can_edit_accounts boolean not null default false;
-- 새 행은 요청부터 (위 default 'active'는 기존 구성원을 그대로 두기 위한 것)
alter table public.event_members alter column status set default 'pending';

alter table public.events add column join_token_expires_at timestamptz;
update public.events set join_token_expires_at = now() + interval '7 days';
alter table public.events alter column join_token_expires_at set default now() + interval '7 days';

-- 구성원 = 주인 또는 수락된 사람 (요청 중인 사람은 아무것도 못 본다)
create or replace function public.is_event_member(p_event_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event_id and e.owner_id = (select auth.uid()))
      or exists (select 1 from public.event_members m
                  where m.event_id = p_event_id and m.profile_id = (select auth.uid()) and m.status = 'active');
$$;

-- 권한 확인: 주인은 모두, 구성원은 수락할 때 받은 것만
create or replace function public.member_can(p_event_id uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event_id and e.owner_id = (select auth.uid()))
      or exists (
        select 1 from public.event_members m
         where m.event_id = p_event_id and m.profile_id = (select auth.uid()) and m.status = 'active'
           and case p_perm
                 when 'info' then m.can_edit_info
                 when 'notify' then m.can_notify
                 when 'add_side' then m.can_add_side
                 when 'accounts' then m.can_edit_accounts
                 else false
               end);
$$;
revoke execute on function public.member_can(uuid, text) from public, anon;
grant execute on function public.member_can(uuid, text) to authenticated;

-- ── 정책: 권한에 맞춰
drop policy events_member_update on public.events;
create policy events_member_update on public.events for update to authenticated
  using (public.member_can(id, 'info')) with check (public.member_can(id, 'info'));

drop policy sides_member_insert on public.event_sides;
create policy sides_member_insert on public.event_sides for insert to authenticated
  with check (public.member_can(event_id, 'add_side'));
-- 계좌 수정: 그 계좌 관리자, 주인, '계좌 정보 수정'을 받은 구성원. (관리자 넘기기는 event_sides_guard가 관리자만 허용)
drop policy sides_member_update on public.event_sides;
create policy sides_member_update on public.event_sides for update to authenticated
  using (owner_profile_id = (select auth.uid()) or public.member_can(event_id, 'accounts'))
  with check (public.is_event_member(event_id));

drop policy notifications_member_insert on public.notifications_sent;
create policy notifications_member_insert on public.notifications_sent for insert to authenticated
  with check (public.member_can(event_id, 'notify') and created_by = (select auth.uid()));

-- 요청 중인 사람은 구성원 목록을 못 보고, 자기 요청만 본다
drop policy members_select on public.event_members;
create policy members_select on public.event_members for select to authenticated
  using (public.is_event_member(event_id) or profile_id = (select auth.uid()));
-- 권한·상태는 아래 함수로만 바꾼다
revoke insert, update on public.event_members from authenticated;

-- ── 계좌 변경 기록
create table public.event_side_changes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  side_id uuid references public.event_sides (id) on delete set null,
  side_label text not null,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index event_side_changes_event_idx on public.event_side_changes (event_id, changed_at desc);
alter table public.event_side_changes enable row level security;
create policy side_changes_member_select on public.event_side_changes for select to authenticated
  using (public.is_event_member(event_id));
revoke insert, update, delete on public.event_side_changes from authenticated, anon;

create or replace function public.log_side_account_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.bank_name, new.account_number, new.account_holder, new.toss_link, new.kakaopay_link)
     is distinct from (old.bank_name, old.account_number, old.account_holder, old.toss_link, old.kakaopay_link) then
    insert into public.event_side_changes (event_id, side_id, side_label, changed_by)
    values (new.event_id, new.id, new.label, auth.uid());
  end if;
  return new;
end $$;
revoke execute on function public.log_side_account_change() from public, anon, authenticated;
create trigger event_sides_log_change after update on public.event_sides
  for each row execute function public.log_side_account_change();

-- ── 참여 요청 (초대 링크)
drop function public.join_event(text);
create function public.join_event(p_token text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_event uuid; v_owner uuid; v_exp timestamptz; v_status text;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  select id, owner_id, join_token_expires_at into v_event, v_owner, v_exp from public.events where join_token = p_token;
  if v_event is null then raise exception 'invalid_token' using errcode = 'P0002'; end if;
  if v_owner = auth.uid() then return 'owner'; end if;
  select status into v_status from public.event_members where event_id = v_event and profile_id = auth.uid();
  if v_status is not null then return v_status; end if;
  if v_exp is not null and v_exp < now() then raise exception 'expired' using errcode = '22023'; end if;
  insert into public.event_members (event_id, profile_id, status) values (v_event, auth.uid(), 'pending');
  return 'pending';
end $$;
revoke execute on function public.join_event(text) from public, anon;
grant execute on function public.join_event(text) to authenticated;

-- 초대 링크 미리보기: 만료·내 상태 포함
create or replace function public.get_join_info(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'event_id', e.id, 'title', e.title, 'type', e.type, 'custom_type', e.custom_type, 'mode', e.mode,
    'starts_at', e.starts_at, 'owner_name', p.name,
    'already_member', public.is_event_member(e.id),
    'pending', exists (select 1 from public.event_members m where m.event_id = e.id and m.profile_id = (select auth.uid()) and m.status = 'pending'),
    'expired', e.join_token_expires_at is not null and e.join_token_expires_at < now()
  )
  from public.events e left join public.profiles p on p.id = e.owner_id
  where e.join_token = p_token;
$$;

-- 새 링크: 이전 링크는 무효, 7일
create or replace function public.rotate_join_token(p_event_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v text := public.random_slug(12);
begin
  if not public.is_event_owner(p_event_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.events set join_token = v, join_token_expires_at = now() + interval '7 days' where id = p_event_id;
  return v;
end $$;

-- ── 구성원 목록: 이름·상태·권한. 요청 중인 사람은 주인에게만 보인다
drop function public.get_event_members(uuid);
create function public.get_event_members(p_event_id uuid)
returns table (profile_id uuid, name text, is_owner boolean, status text,
               can_edit_info boolean, can_notify boolean, can_add_side boolean, can_edit_accounts boolean,
               requested_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, true, 'active', true, true, true, true, e.created_at
    from public.events e join public.profiles p on p.id = e.owner_id
   where e.id = p_event_id and public.is_event_member(p_event_id)
  union all
  select p.id, p.name, false, m.status, m.can_edit_info, m.can_notify, m.can_add_side, m.can_edit_accounts, m.created_at
    from public.event_members m join public.profiles p on p.id = m.profile_id
   where m.event_id = p_event_id and public.is_event_member(p_event_id)
     and (m.status = 'active' or public.is_event_owner(p_event_id));
$$;
revoke execute on function public.get_event_members(uuid) from public, anon;
grant execute on function public.get_event_members(uuid) to authenticated;

-- 수락 / 권한 바꾸기 (주인만). p_side를 주면 주인이 관리하는 그 계좌를 이 사람에게 넘긴다
create or replace function public.approve_member(
  p_event_id uuid, p_profile uuid,
  p_info boolean default true, p_notify boolean default true, p_add_side boolean default true, p_accounts boolean default false,
  p_side uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_event_owner(p_event_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.event_members
     set status = 'active', can_edit_info = p_info, can_notify = p_notify, can_add_side = p_add_side, can_edit_accounts = p_accounts
   where event_id = p_event_id and profile_id = p_profile;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_side is not null then
    -- event_sides_guard: 지금 관리자(=주인 본인)만 넘길 수 있다
    update public.event_sides set owner_profile_id = p_profile where id = p_side and event_id = p_event_id;
    if not found then raise exception 'side_not_found' using errcode = 'P0002'; end if;
  end if;
end $$;
revoke execute on function public.approve_member(uuid, uuid, boolean, boolean, boolean, boolean, uuid) from public, anon;
grant execute on function public.approve_member(uuid, uuid, boolean, boolean, boolean, boolean, uuid) to authenticated;
