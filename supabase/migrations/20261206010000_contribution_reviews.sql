-- 받은 기록 확인: 주최 측 메모 + 지우기(되돌릴 수 있음)
--
-- 왜 contributions에 칼럼을 더하지 않나:
--   하객은 가져간(claim) 자기 기록을 contributions에서 읽을 수 있다(contributions_guest_select).
--   같은 행에 주최 측 메모·"안 들어옴" 표시를 두면 하객에게 보인다. 그래서 측 관리자만 읽는 표를 따로 둔다.
--
-- 지우기는 실제 삭제가 아니라 표시만 한다 (돈 기록이라 실수로 지우면 복구가 안 되므로).
--   지운 기록은 합계·주최 측 장부에서 빠지고, 되돌리면 다시 확인 상태에 따라 장부에 반영된다.
--   하객 쪽 '냄' 장부는 하객 본인의 기록이므로 건드리지 않는다.

create table public.contribution_reviews (
  contribution_id uuid primary key references public.contributions (id) on delete cascade,
  note text check (char_length(note) <= 300),
  removed_at timestamptz,
  removed_reason text check (removed_reason in ('duplicate', 'not_received', 'mistake')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((removed_at is null) = (removed_reason is null))
);

alter table public.contribution_reviews enable row level security;

-- 그 기록의 측(계좌) 관리자만 읽는다. 쓰기는 아래 함수로만.
create policy contribution_reviews_manager_select on public.contribution_reviews for select to authenticated
  using (exists (
    select 1 from public.contributions c
     where c.id = contribution_id and public.can_manage_contribution_side(c.event_id, c.side_id)
  ));
revoke all on public.contribution_reviews from anon, authenticated;
grant select on public.contribution_reviews to authenticated;

create or replace function public.assert_can_review_contribution(p_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_event uuid; v_side uuid;
begin
  select event_id, side_id into v_event, v_side from public.contributions where id = p_id;
  if v_event is null or not public.can_manage_contribution_side(v_event, v_side) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.assert_can_review_contribution(uuid) from public, anon, authenticated;

create or replace function public.is_contribution_removed(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contribution_reviews where contribution_id = p_id and removed_at is not null);
$$;
revoke execute on function public.is_contribution_removed(uuid) from public, anon;
grant execute on function public.is_contribution_removed(uuid) to authenticated;

-- 메모 (빈 글이면 지움)
create or replace function public.set_contribution_note(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_can_review_contribution(p_id);
  insert into public.contribution_reviews (contribution_id, note, updated_by)
  values (p_id, nullif(trim(p_note), ''), auth.uid())
  on conflict (contribution_id) do update
    set note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- 지우기: 이유를 남기고 주최 측 장부에서 뺀다
create or replace function public.remove_contribution(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_can_review_contribution(p_id);
  if p_reason not in ('duplicate', 'not_received', 'mistake') then
    raise exception 'bad_reason' using errcode = '22023';
  end if;
  insert into public.contribution_reviews (contribution_id, removed_at, removed_reason, updated_by)
  values (p_id, now(), p_reason, auth.uid())
  on conflict (contribution_id) do update
    set removed_at = now(), removed_reason = excluded.removed_reason,
        updated_by = excluded.updated_by, updated_at = now();
  delete from public.ledger_entries where contribution_id = p_id and direction = 'received';
end $$;

-- 되돌리기: 확인된 기록이었으면 장부에 다시 넣는다
create or replace function public.restore_contribution(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_status public.contribution_status;
begin
  perform public.assert_can_review_contribution(p_id);
  update public.contribution_reviews
     set removed_at = null, removed_reason = null, updated_by = auth.uid(), updated_at = now()
   where contribution_id = p_id;
  select status into v_status from public.contributions where id = p_id;
  if v_status <> 'reported' then
    perform public.apply_contribution_to_ledgers(p_id);
  end if;
end $$;

revoke execute on function public.set_contribution_note(uuid, text) from public, anon;
revoke execute on function public.remove_contribution(uuid, text) from public, anon;
revoke execute on function public.restore_contribution(uuid) from public, anon;
grant execute on function public.set_contribution_note(uuid, text) to authenticated;
grant execute on function public.remove_contribution(uuid, text) to authenticated;
grant execute on function public.restore_contribution(uuid) to authenticated;

-- 지운 기록은 확인 처리할 수 없다 (되돌린 뒤 확인)
create or replace function public.set_contribution_status(p_id uuid, p_status public.contribution_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_event uuid; v_side uuid;
begin
  select event_id, side_id into v_event, v_side from public.contributions where id = p_id;
  if v_event is null or not public.can_manage_contribution_side(v_event, v_side) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.is_contribution_removed(p_id) then
    raise exception 'removed' using errcode = '22023';
  end if;

  update public.contributions
     set status = p_status,
         confirmed_at = case when p_status = 'reported' then null else coalesce(confirmed_at, now()) end
   where id = p_id;

  if p_status = 'reported' then
    delete from public.ledger_entries where contribution_id = p_id and direction = 'received';
  else
    perform public.apply_contribution_to_ledgers(p_id);
  end if;
end $$;
