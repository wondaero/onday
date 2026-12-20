-- 앱 안에서 계정 삭제(탈퇴). 본인만, 되돌릴 수 없다.
--  auth.users를 지우면 profiles → 내 장부·지인·일정·카테고리·내가 만든 행사(행사 지우기 규칙 on_event_delete 그대로)가 연쇄로 지워진다.
--  남는 것: 내가 하객으로 남긴 기록(contributions)은 주최 측 장부의 일부라 남고, 나와의 연결만 끊긴다(guest_profile_id set null).
--          다른 사람 장부에 적힌 나(counterpart_profile_id)도 연결만 끊긴다.
--  행사 대표 사진(storage)은 SQL로 지울 수 없어(storage.protect_objects_delete) 화면이 먼저 Storage API로 지운다.
-- 측(계좌) 관리자 칸: 탈퇴하는 본인이 관리하던 측만 비울 수 있다 (연쇄 set null).
--  관리자가 없는 측의 금액은 아무도 보지 못한다(다른 구성원에게 자동으로 넘기지 않는다: 측별 금액은 그 측 관리자만 본다).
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
    if new.owner_profile_id is null
       and old.owner_profile_id::text = current_setting('onday.deleting_account', true) then
      return new;  -- 탈퇴: 연결만 끊는다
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

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  perform set_config('onday.deleting_account', v_uid::text, true);  -- 이 트랜잭션 안에서만
  delete from auth.users where id = v_uid;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
