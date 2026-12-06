-- 관계(그룹) 고르기용: 내가 쓴 관계 이름만 중복 없이.
--  지인 전체를 내려받지 않고 관계 셀렉트를 채우려고 (지인 경조사 적기 화면은 지인을 팝업에서 30명씩만 받는다).
--  SECURITY INVOKER: RLS로 내 지인만 본다. contacts_owner_idx(owner_id, name)를 따라 내 행만 훑는다.
create or replace function public.my_contact_groups()
returns setof text language sql stable security invoker set search_path = '' as $$
  select distinct c.group_label from public.contacts c
   where c.owner_id = (select auth.uid()) and c.group_label is not null
   order by 1;
$$;
revoke all on function public.my_contact_groups() from public, anon;
grant execute on function public.my_contact_groups() to authenticated;
