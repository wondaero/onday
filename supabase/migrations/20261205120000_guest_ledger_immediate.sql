-- 하객 장부는 주최 측 확인을 기다리지 않는다.
-- 내가 낸 돈은 내가 아는 사실이고, 나중에 내 경조사 때 참고하려면 바로 남아 있어야 한다.
-- 주최 측 장부(received)만 "확인"을 거친다. 확인을 되돌려도 하객 장부는 지우지 않는다.

-- 하객 쪽 '냄' 기록만 만든다 (로그인 상태로 남기거나, 나중에 가입해 가져갈 때)
create or replace function public.apply_contribution_to_guest_ledger(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select c0.*, e.owner_id as event_owner, e.type as event_type, e.starts_at, e.title,
         s.owner_profile_id as side_owner, p.name as owner_name
    into c
  from public.contributions c0
  join public.events e on e.id = c0.event_id
  left join public.event_sides s on s.id = c0.side_id
  left join public.profiles p on p.id = coalesce(s.owner_profile_id, e.owner_id)
  where c0.id = p_id;
  if c.guest_profile_id is null then return; end if;

  insert into public.ledger_entries
    (owner_id, counterpart_name, counterpart_profile_id, direction, amount, event_type, event_date,
     memo, contribution_id)
  values
    (c.guest_profile_id, coalesce(c.owner_name, c.title), coalesce(c.side_owner, c.event_owner),
     'given', c.amount, c.event_type, (c.starts_at at time zone 'Asia/Seoul')::date, c.memo, c.id)
  on conflict (owner_id, contribution_id) do nothing;
end $$;
revoke execute on function public.apply_contribution_to_guest_ledger(uuid) from public, anon, authenticated;

-- 주최 측 확인: 주최 측 장부 + (아직 없으면) 하객 장부
create or replace function public.apply_contribution_to_ledgers(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select c0.*, e.owner_id as event_owner, e.type as event_type, e.starts_at, s.label as side_label,
         s.owner_profile_id as side_owner
    into c
  from public.contributions c0
  join public.events e on e.id = c0.event_id
  left join public.event_sides s on s.id = c0.side_id
  where c0.id = p_id;

  insert into public.ledger_entries
    (owner_id, counterpart_name, counterpart_profile_id, direction, amount, event_type, event_date,
     memo, contribution_id, group_label)
  values
    (coalesce(c.side_owner, c.event_owner), c.guest_name, c.guest_profile_id, 'received', c.amount,
     c.event_type, (c.starts_at at time zone 'Asia/Seoul')::date, c.memo, c.id, c.side_label)
  on conflict (owner_id, contribution_id) do nothing;

  perform public.apply_contribution_to_guest_ledger(p_id);
end $$;
revoke execute on function public.apply_contribution_to_ledgers(uuid) from public, anon, authenticated;

-- 확인 되돌리기: 주최 측 장부(received)만 지운다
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
    delete from public.ledger_entries where contribution_id = p_id and direction = 'received';
  else
    perform public.apply_contribution_to_ledgers(p_id);
  end if;
end $$;

-- 가져가기: 상태와 상관없이 하객 장부에 바로 남긴다
create or replace function public.claim_contribution(p_id uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_status public.contribution_status;
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  update public.contributions
     set guest_profile_id = auth.uid(), claim_token_hash = null
   where id = p_id
     and guest_profile_id is null
     and claim_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  returning status into v_status;
  if not found then raise exception 'invalid_claim' using errcode = '22023'; end if;
  if v_status <> 'reported' then perform public.apply_contribution_to_ledgers(p_id);
  else perform public.apply_contribution_to_guest_ledger(p_id);
  end if;
end $$;

-- 이미 가져갔지만 확인 전이라 하객 장부에 없던 기록 채우기
do $$ declare r record; begin
  for r in select c.id from public.contributions c
            where c.guest_profile_id is not null
              and not exists (select 1 from public.ledger_entries l
                               where l.contribution_id = c.id and l.owner_id = c.guest_profile_id)
  loop perform public.apply_contribution_to_guest_ledger(r.id); end loop;
end $$;
