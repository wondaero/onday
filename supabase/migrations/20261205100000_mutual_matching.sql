-- "번호로 서로 찾기"는 양쪽 모두 켰을 때만 (기본: 정하지 않음 = 꺼짐)
--  - 장부 주인(번호를 적은 사람)과 번호 주인(가입자)이 둘 다 켜야 연결 요청이 생긴다.
--  - 한쪽이라도 끄면 요청이 생기지 않으므로, 신규 가입자도 기존 가입자도 서로 가입했는지 알 수 없다.
--  - 켠다는 것 = "내 번호로 나를 찾을 수 있고, 내가 적은 번호의 주인에게 내 이름이 보이는 요청이 가도 된다"에 동의.
--  - 요청에는 이름만 (기록 건수도 보여 주지 않는다). 받은 사람은 여전히 사람별로 이어지기/모르는 분을 고른다.
--  - 끄면 대기 중인 요청은 지운다. 이미 이어진 연결은 그대로 두고, 사람별로 끊을 수 있다.

alter table public.profiles add column phone_matching boolean;  -- null = 아직 정하지 않음 (꺼짐과 같다)

create or replace function public.matching_on(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select phone_matching from public.profiles where id = p_id), false);
$$;
revoke all on function public.matching_on(uuid) from public, anon, authenticated;

-- 장부에 번호를 적거나 고칠 때: 둘 다 켰을 때만 요청
create or replace function public.ledger_phone_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_target uuid; v_status public.link_status;
begin
  if new.contribution_id is not null then return new; end if;
  if tg_op = 'UPDATE' and new.counterpart_phone is not distinct from old.counterpart_phone then return new; end if;
  if tg_op = 'UPDATE' and old.counterpart_phone is not null then new.counterpart_profile_id := null; end if;
  if new.counterpart_phone is null then return new; end if;

  select p.id into v_target from public.profiles p
   where p.phone = new.counterpart_phone and p.phone_verified and p.id <> new.owner_id;
  if v_target is null then return new; end if;

  select c.status into v_status from public.ledger_link_consents c where c.owner_id = new.owner_id and c.target_id = v_target;
  if v_status = 'accepted' then
    new.counterpart_profile_id := v_target;
  elsif v_status is null and public.matching_on(new.owner_id) and public.matching_on(v_target) then
    insert into public.ledger_link_consents (owner_id, target_id) values (new.owner_id, v_target) on conflict do nothing;
  end if;
  return new;
end $$;

-- 요청 만들기 (둘 다 켰을 때만). p_me 기준 양방향.
create or replace function public.make_link_requests_for(p_me uuid)
returns void language sql security definer set search_path = '' as $$
  -- 내가 번호 주인: 내 번호를 적어 둔 사람들
  insert into public.ledger_link_consents (owner_id, target_id)
  select distinct l.owner_id, me.id
    from public.profiles me join public.ledger_entries l on l.counterpart_phone = me.phone
   where me.id = p_me and me.phone_verified and coalesce(me.phone_matching, false)
     and l.contribution_id is null and l.owner_id <> me.id and public.matching_on(l.owner_id)
  on conflict do nothing;
  -- 내가 장부 주인: 내가 적은 번호의 가입자들
  insert into public.ledger_link_consents (owner_id, target_id)
  select distinct p_me, p.id
    from public.ledger_entries l join public.profiles p on p.phone = l.counterpart_phone and p.phone_verified
   where l.owner_id = p_me and l.contribution_id is null and p.id <> p_me
     and public.matching_on(p_me) and coalesce(p.phone_matching, false)
  on conflict do nothing;
$$;
revoke all on function public.make_link_requests_for(uuid) from public, anon, authenticated;

-- 번호 인증 시
create or replace function public.phone_verified_make_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.phone is not null and new.phone_verified
     and (tg_op = 'INSERT' or old.phone is distinct from new.phone or not old.phone_verified) then
    perform public.make_link_requests_for(new.id);
  end if;
  return new;
end $$;

-- 켜기/끄기 + 상대에게 보일 이름
create or replace function public.set_phone_matching(p_on boolean, p_name text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  update public.profiles
     set phone_matching = p_on,
         name = coalesce(nullif(trim(p_name), ''), name)
   where id = auth.uid();
  if p_on then
    perform public.make_link_requests_for(auth.uid());
  else
    delete from public.ledger_link_consents where status = 'pending' and (owner_id = auth.uid() or target_id = auth.uid());
  end if;
end $$;
grant execute on function public.set_phone_matching(boolean, text) to authenticated;

-- 요청 목록: 이름만 (건수 제외)
drop function public.get_my_link_requests();
create or replace function public.get_my_link_requests()
returns table (owner_id uuid, owner_name text, status public.link_status)
language sql stable security definer set search_path = '' as $$
  select c.owner_id, p.name, c.status
    from public.ledger_link_consents c join public.profiles p on p.id = c.owner_id
   where c.target_id = auth.uid()
   order by c.status, c.created_at desc;
$$;
grant execute on function public.get_my_link_requests() to authenticated;

-- 이 기능 이전에 만들어진 대기 요청은 양쪽 동의가 없으므로 지운다
delete from public.ledger_link_consents where status = 'pending';
