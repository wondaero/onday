-- 전화번호로 "나중에 가입한 사람" 자동 연결
--  예) 홍길동 결혼식에 다녀와 '홍길동 010-…'로 적어 둠 → 길동이가 나중에 가입하고 그 번호를 인증하면
--      내 장부의 그 기록이 길동이 계정과 이어진다 (알림·이력 확인이 그 계정으로 간다).
--  번호가 틀리면 엉뚱한 가입자와 이어지므로, 화면에서 번호 확인을 받고, 번호를 고치면 연결을 다시 계산한다.
--  하객 신고로 생긴 기록(contribution_id 있음)은 실제 신고자 계정이 기준이라 번호로 바꾸지 않는다.

-- 형식 통일: 숫자만 (01012345678)
update public.ledger_entries set counterpart_phone = nullif(regexp_replace(counterpart_phone, '[^0-9]', '', 'g'), '')
 where counterpart_phone is not null;
alter table public.ledger_entries
  add constraint counterpart_phone_digits check (counterpart_phone is null or counterpart_phone ~ '^0[0-9]{8,10}$');

-- 기록 저장·번호 수정 시: 인증된 가입자 중 그 번호가 있으면 연결, 없으면 연결 해제
create or replace function public.ledger_link_by_phone()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.contribution_id is not null then return new; end if;
  if tg_op = 'UPDATE' and new.counterpart_phone is not distinct from old.counterpart_phone then return new; end if;
  if new.counterpart_phone is null then
    -- 번호를 지우면 번호로 생긴 연결도 푼다 (받은 알림에서 생긴 연결은 calendar 경로라 phone이 원래 없음 → 유지)
    if tg_op = 'UPDATE' and old.counterpart_phone is not null then new.counterpart_profile_id := null; end if;
    return new;
  end if;
  new.counterpart_profile_id := (
    select p.id from public.profiles p
     where p.phone = new.counterpart_phone and p.phone_verified and p.id <> new.owner_id
  );
  return new;
end $$;
create trigger ledger_link_by_phone before insert or update of counterpart_phone on public.ledger_entries
  for each row execute function public.ledger_link_by_phone();

-- 가입자가 번호를 인증하면: 그 번호로 적힌 남의 장부 기록을 이 계정에 연결
create or replace function public.link_ledgers_on_phone_verified()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.phone is not null and new.phone_verified
     and (tg_op = 'INSERT' or old.phone is distinct from new.phone or not old.phone_verified) then
    update public.ledger_entries
       set counterpart_profile_id = new.id
     where counterpart_phone = new.phone
       and contribution_id is null
       and owner_id <> new.id
       and counterpart_profile_id is distinct from new.id;
  end if;
  return new;
end $$;
create trigger link_ledgers_on_phone_verified after insert or update of phone, phone_verified on public.profiles
  for each row execute function public.link_ledgers_on_phone_verified();
