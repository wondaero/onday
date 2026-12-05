-- 개인정보 처리방침 3항: IP 변환값(해시)은 7일 보관 후 삭제.
-- 요청 횟수 제한은 최대 1일 범위만 보므로 7일이면 충분하다. Worker 일일 cron이 호출한다.
create or replace function public.purge_old_ip_hashes()
returns integer language sql security definer set search_path = '' as $$
  with u as (
    update public.contributions set ip_hash = null
     where ip_hash is not null and created_at < now() - interval '7 days'
    returning 1
  ) select count(*)::int from u;
$$;
revoke execute on function public.purge_old_ip_hashes() from public, anon, authenticated;
grant execute on function public.purge_old_ip_hashes() to service_role;
