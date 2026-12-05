-- 공동 관리 정책 변경
--  1) 수정은 모두 같이: 초대받은 공동 관리자도 행사 정보·모든 계좌를 고칠 수 있다.
--     (행사 삭제만 최초 등록자)
--  2) 돈 데이터는 계좌 주인만: 받은 내역·대조·장부·내가 보낸 알림 명단은 그 계좌의 관리자만 본다.
--     최초 등록자라도 다른 사람 계좌의 내역은 못 본다. (결혼식은 하나, 신부 측 데이터는 신랑이 못 봄)
--  3) 계좌 관리자 넘기기: 그 계좌의 현재 관리자만 다른 구성원에게 넘길 수 있다.
--     남의 계좌를 자기 것으로 가져오는 것은 막는다 (수정 권한으로 남의 내역을 보게 되는 것 방지).
--  4) 행사 단위 합계(금액·인원)를 돌려주는 함수·뷰를 만들지 않는다. 전체 − 내 것 = 상대 측이 되기 때문.
--     집계는 계좌 관리자 단위로만.

-- ── 모든 계좌에 관리자를 명시 (비어 있으면 행사 주인)
update public.event_sides s set owner_profile_id = e.owner_id
  from public.events e where e.id = s.event_id and s.owner_profile_id is null;

create or replace function public.event_sides_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_profile_id := coalesce(new.owner_profile_id, auth.uid());
    if auth.uid() is not null and new.owner_profile_id <> auth.uid() then
      raise exception 'side_owner_must_be_self' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE: 관리자 변경은 현재 관리자만, 받는 사람은 이 행사의 구성원이어야 함
  if new.owner_profile_id is distinct from old.owner_profile_id then
    if auth.uid() is not null and old.owner_profile_id is distinct from auth.uid() then
      raise exception 'only_side_owner_can_transfer' using errcode = '42501';
    end if;
    if new.owner_profile_id is null or not (
      exists (select 1 from public.events e where e.id = new.event_id and e.owner_id = new.owner_profile_id)
      or exists (select 1 from public.event_members m where m.event_id = new.event_id and m.profile_id = new.owner_profile_id)
    ) then
      raise exception 'new_owner_not_member' using errcode = '22023';
    end if;
  end if;
  if new.event_id <> old.event_id then raise exception 'cannot_move_side' using errcode = '42501'; end if;
  return new;
end $$;
create trigger event_sides_guard before insert or update on public.event_sides
  for each row execute function public.event_sides_guard();

-- 이 계좌의 관리자인지 (명시된 관리자만)
create or replace function public.can_manage_side(p_side_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_sides s where s.id = p_side_id and s.owner_profile_id = auth.uid());
$$;

-- ── events: 구성원 모두 수정 가능, 삭제는 주인만
drop policy events_owner_all on public.events;
create policy events_owner_insert on public.events for insert to authenticated with check (owner_id = auth.uid());
-- insert ... returning 이 바로 보이도록 주인 조건은 함수 없이 직접 둔다
create policy events_owner_select on public.events for select to authenticated using (owner_id = auth.uid());
create policy events_member_update on public.events for update to authenticated
  using (public.is_event_member(id)) with check (public.is_event_member(id));
create policy events_owner_delete on public.events for delete to authenticated using (owner_id = auth.uid());
-- 주인(owner_id)은 바뀌지 않게 컬럼 권한으로 막는다
revoke update on public.events from authenticated;
grant update (type, custom_type, mode, title, starts_at, venue_name, venue_address, map_url, detail_url) on public.events to authenticated;

-- ── event_sides: 구성원 모두 보기·추가·수정, 삭제는 그 계좌 관리자만
drop policy sides_owner_all on public.event_sides;
drop policy sides_cohost_insert on public.event_sides;
drop policy sides_cohost_update on public.event_sides;
drop policy sides_cohost_delete on public.event_sides;
create policy sides_member_insert on public.event_sides for insert to authenticated
  with check (public.is_event_member(event_id));
create policy sides_member_update on public.event_sides for update to authenticated
  using (public.is_event_member(event_id)) with check (public.is_event_member(event_id));
create policy sides_manager_delete on public.event_sides for delete to authenticated
  using (owner_profile_id = auth.uid());

-- ── contributions: 계좌 관리자만. 계좌가 없는 기록(side_id null)은 행사 주인만.
drop policy contributions_owner_select on public.contributions;
drop policy contributions_owner_insert on public.contributions;
drop policy contributions_owner_update on public.contributions;
drop policy contributions_owner_delete on public.contributions;
drop policy contributions_sideowner_select on public.contributions;
drop policy contributions_sideowner_insert on public.contributions;
drop policy contributions_sideowner_update on public.contributions;

create or replace function public.can_manage_contribution_side(p_event_id uuid, p_side_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_side_id is null then public.is_event_owner(p_event_id)
              else public.can_manage_side(p_side_id) end;
$$;

create policy contributions_manager_select on public.contributions for select to authenticated
  using (public.can_manage_contribution_side(event_id, side_id));
create policy contributions_manager_insert on public.contributions for insert to authenticated
  with check (public.can_manage_contribution_side(event_id, side_id) and source in ('manual', 'reception') and status = 'reported');
create policy contributions_manager_update on public.contributions for update to authenticated
  using (public.can_manage_contribution_side(event_id, side_id))
  with check (public.can_manage_contribution_side(event_id, side_id));
create policy contributions_manager_delete on public.contributions for delete to authenticated
  using (public.can_manage_contribution_side(event_id, side_id));

create or replace function public.set_contribution_status(p_id uuid, p_status public.contribution_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_event uuid; v_side uuid;
begin
  select event_id, side_id into v_event, v_side from public.contributions where id = p_id;
  if v_event is null or not public.can_manage_contribution_side(v_event, v_side) then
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

-- ── notifications_sent: 내가 보낸 것만 (다른 측 지인 명단·이력이 보이지 않게)
drop policy notifications_owner_all on public.notifications_sent;
drop policy notifications_member_select on public.notifications_sent;
create policy notifications_sender_select on public.notifications_sent for select to authenticated
  using (created_by = auth.uid());
create policy notifications_sender_update on public.notifications_sent for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());
create policy notifications_sender_delete on public.notifications_sent for delete to authenticated
  using (created_by = auth.uid());

-- ── 구성원 목록 (계좌 관리자 표시·넘기기용): 이름만
create or replace function public.get_event_members(p_event_id uuid)
returns table (profile_id uuid, name text, is_owner boolean) language sql stable security definer set search_path = '' as $$
  select p.id, p.name, true from public.events e join public.profiles p on p.id = e.owner_id
   where e.id = p_event_id and public.is_event_member(p_event_id)
  union all
  select p.id, p.name, false from public.event_members m join public.profiles p on p.id = m.profile_id
   where m.event_id = p_event_id and public.is_event_member(p_event_id);
$$;
grant execute on function public.get_event_members(uuid) to authenticated;
