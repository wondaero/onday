-- 전화번호 연결을 "가입한 본인이 사람별로 허락"하는 방식으로 바꾼다 (20261205080000의 자동 연결 대체)
--  예) 김민수가 장부에 '홍길동 010-…'를 적어 둠 → 홍길동이 가입·번호 인증
--      → 홍길동에게 "김민수님이 회원님을 장부에 적어 두었어요. 이어질까요?" (금액·행사는 보여 주지 않음)
--      → 이어지기: 김민수 장부에 '가입' 표시 + 이력이 계정과 연결 / 모르는 분: 아무것도 드러나지 않음
--  결정은 사람(장부 주인) 단위. 허락한 사람이 나중에 더 적는 기록은 바로 이어지고, 거절한 사람은 다시 묻지 않는다.
--  허락 전에는 장부 주인에게 "그 번호가 가입자인지"조차 드러나지 않는다 (이 표는 주인이 읽을 수 없다).

drop trigger if exists ledger_link_by_phone on public.ledger_entries;
drop trigger if exists link_ledgers_on_phone_verified on public.profiles;
drop function if exists public.ledger_link_by_phone();
drop function if exists public.link_ledgers_on_phone_verified();

-- 이미 번호로 자동 연결된 기록은 되돌린다 (하객 신고로 생긴 기록은 그대로)
update public.ledger_entries set counterpart_profile_id = null
 where contribution_id is null and counterpart_phone is not null and counterpart_profile_id is not null
   and not exists (select 1 from public.calendar_items c where c.ledger_entry_id = ledger_entries.id);

create type public.link_status as enum ('pending', 'accepted', 'declined');

create table public.ledger_link_consents (
  owner_id uuid not null references public.profiles (id) on delete cascade,   -- 장부 주인 (적은 사람)
  target_id uuid not null references public.profiles (id) on delete cascade,  -- 번호의 주인 (가입한 사람)
  status public.link_status not null default 'pending',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (owner_id, target_id),
  check (owner_id <> target_id)
);
alter table public.ledger_link_consents enable row level security;
-- 정책 없음: 장부 주인·대상 모두 직접 못 읽는다. 대상은 아래 RPC로 이름만 본다.
revoke all on public.ledger_link_consents from anon, authenticated;

-- 연결 적용/해제: 주인의 기록 중 대상 번호로 적힌 것 (하객 신고 기록 제외)
create or replace function public.apply_ledger_link(p_owner uuid, p_target uuid, p_link boolean)
returns void language sql security definer set search_path = '' as $$
  update public.ledger_entries l
     set counterpart_profile_id = case when p_link then p_target end
    from public.profiles p
   where p.id = p_target and l.owner_id = p_owner and l.contribution_id is null
     and l.counterpart_phone = p.phone
     and l.counterpart_profile_id is distinct from (case when p_link then p_target end);
$$;
revoke all on function public.apply_ledger_link(uuid, uuid, boolean) from public, anon, authenticated;

-- 장부에 번호를 적거나 고칠 때
create or replace function public.ledger_phone_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_target uuid; v_status public.link_status;
begin
  if new.contribution_id is not null then return new; end if;
  if tg_op = 'UPDATE' and new.counterpart_phone is not distinct from old.counterpart_phone then return new; end if;
  -- 번호가 바뀌면 이전 번호로 생긴 연결은 푼다 (받은 알림 경로의 연결은 번호가 원래 없어 영향 없음)
  if tg_op = 'UPDATE' and old.counterpart_phone is not null then new.counterpart_profile_id := null; end if;
  if new.counterpart_phone is null then return new; end if;

  select p.id into v_target from public.profiles p
   where p.phone = new.counterpart_phone and p.phone_verified and p.id <> new.owner_id;
  if v_target is null then return new; end if;

  select c.status into v_status from public.ledger_link_consents c where c.owner_id = new.owner_id and c.target_id = v_target;
  if v_status = 'accepted' then
    new.counterpart_profile_id := v_target;
  elsif v_status is null then
    insert into public.ledger_link_consents (owner_id, target_id) values (new.owner_id, v_target) on conflict do nothing;
  end if;
  return new;
end $$;
create trigger ledger_phone_changed before insert or update of counterpart_phone on public.ledger_entries
  for each row execute function public.ledger_phone_changed();

-- 가입자가 번호를 인증하면: 그 번호를 적어 둔 장부 주인마다 '연결 요청'을 만든다 (아직 아무것도 연결하지 않음)
create or replace function public.phone_verified_make_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.phone is not null and new.phone_verified
     and (tg_op = 'INSERT' or old.phone is distinct from new.phone or not old.phone_verified) then
    insert into public.ledger_link_consents (owner_id, target_id)
    select distinct l.owner_id, new.id from public.ledger_entries l
     where l.counterpart_phone = new.phone and l.contribution_id is null and l.owner_id <> new.id
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger phone_verified_make_requests after insert or update of phone, phone_verified on public.profiles
  for each row execute function public.phone_verified_make_requests();

-- 나에게 온 연결 요청 (이름·기록 수만. 금액·행사·메모는 보여 주지 않는다)
create or replace function public.get_my_link_requests()
returns table (owner_id uuid, owner_name text, entry_count bigint, status public.link_status)
language sql stable security definer set search_path = '' as $$
  select c.owner_id, p.name, (
           select count(*) from public.ledger_entries l join public.profiles me on me.id = auth.uid()
            where l.owner_id = c.owner_id and l.counterpart_phone = me.phone and l.contribution_id is null),
         c.status
    from public.ledger_link_consents c join public.profiles p on p.id = c.owner_id
   where c.target_id = auth.uid()
   order by c.status, c.created_at desc;
$$;
grant execute on function public.get_my_link_requests() to authenticated;

-- 이어지기 / 모르는 분 (나중에 바꿀 수 있다)
create or replace function public.decide_link_request(p_owner uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  update public.ledger_link_consents
     set status = case when p_accept then 'accepted' else 'declined' end::public.link_status, decided_at = now()
   where owner_id = p_owner and target_id = auth.uid();
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform public.apply_ledger_link(p_owner, auth.uid(), p_accept);
end $$;
grant execute on function public.decide_link_request(uuid, boolean) to authenticated;
