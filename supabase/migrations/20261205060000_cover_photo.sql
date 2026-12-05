-- 행사 대표 사진 1장 + 감사 인사 (행사가 끝난 뒤 하객 페이지 위에 보인다)
--  - 구성원 누구나 올리고 바꿀 수 있다 (수정은 모두 같이).
--  - 하객 페이지(get_public_event)에는 행사 시작 시각 이후에만 내보낸다.
--  - 파일은 Storage 공개 버킷 event-photos/{event_id}/{무작위}.jpg 에 둔다.
--    공개 버킷은 URL로 읽을 때 정책이 필요 없고, 쓰기·지우기만 정책으로 막는다.
--    (Supabase 문서: 공개 버킷 다운로드는 정책 불필요 / 덮어쓰기·삭제는 SELECT 정책도 필요)

alter table public.events
  add column cover_photo_path text,
  add column thanks_message text check (thanks_message is null or char_length(thanks_message) <= 300),
  add constraint cover_path_in_event_folder check (cover_photo_path is null or cover_photo_path like id::text || '/%');
grant update (cover_photo_path, thanks_message) on public.events to authenticated;

-- 폴더 이름(event_id)으로 구성원인지 확인. uuid가 아닌 폴더는 거절 (형변환 오류 방지)
create or replace function public.can_edit_event_photo(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_folder text := split_part(p_name, '/', 1);
begin
  if v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.is_event_member(v_folder::uuid);
end $$;
grant execute on function public.can_edit_event_photo(text) to authenticated;

-- 버킷: 공개, 2MB 제한(브라우저에서 1600px JPEG로 줄여 올린다), JPEG/WebP만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-photos', 'event-photos', true, 2097152, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy event_photos_member_select on storage.objects for select to authenticated
  using (bucket_id = 'event-photos' and public.can_edit_event_photo(name));
create policy event_photos_member_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'event-photos' and public.can_edit_event_photo(name));
create policy event_photos_member_delete on storage.objects for delete to authenticated
  using (bucket_id = 'event-photos' and public.can_edit_event_photo(name));

-- 하객 페이지: 행사 시작 이후에만 사진·감사 인사 포함
create or replace function public.get_public_event(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', e.public_slug, 'type', e.type, 'custom_type', e.custom_type, 'mode', e.mode,
    'title', e.title, 'starts_at', e.starts_at, 'venue_name', e.venue_name,
    'venue_address', e.venue_address, 'map_url', e.map_url, 'detail_url', e.detail_url,
    'cover_photo_path', case when e.starts_at <= now() then e.cover_photo_path end,
    'thanks_message', case when e.starts_at <= now() then e.thanks_message end,
    'sides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'code', s.code, 'label', s.label, 'bank_name', s.bank_name,
        'account_number', s.account_number, 'account_holder', s.account_holder,
        'toss_link', s.toss_link, 'kakaopay_link', s.kakaopay_link
      ) order by s.sort_order)
      from public.event_sides s where s.event_id = e.id), '[]'::jsonb)
  )
  from public.events e where e.public_slug = p_slug;
$$;
