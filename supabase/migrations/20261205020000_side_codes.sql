-- 측별 QR: 신랑·신부(혼주)는 청첩장을 따로 찍으므로 측마다 QR이 필요하다.
-- 하객 링크 /e/:slug?s=:code 로 들어오면 그 측 계좌가 바로 보인다.
-- code는 짧게(QR이 덜 촘촘해지도록) 행사 안에서만 유일하게 둔다.

alter table public.event_sides add column code text;
update public.event_sides set code = public.random_slug(4) where code is null;
alter table public.event_sides alter column code set default public.random_slug(4);
alter table public.event_sides alter column code set not null;
alter table public.event_sides add constraint event_sides_code_unique unique (event_id, code);

-- 공개 페이지에 code 포함
create or replace function public.get_public_event(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', e.public_slug, 'type', e.type, 'custom_type', e.custom_type, 'mode', e.mode,
    'title', e.title, 'starts_at', e.starts_at, 'venue_name', e.venue_name,
    'venue_address', e.venue_address, 'map_url', e.map_url, 'detail_url', e.detail_url,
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
