-- 온데이 초기 스키마 (초안)
-- 원칙
--  1) 모든 테이블 RLS. 장부·신고 내역은 본인만 조회.
--  2) 비로그인 하객은 테이블에 직접 쓰지 않는다. Worker(/api/guest/*)가 service_role로
--     submit_contribution()을 호출하고, 그 함수가 IP 해시 기준 요청 횟수를 제한한다.
--  3) 하객 공개 페이지는 get_public_event(slug)로 필요한 필드만 노출한다.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ─────────────────────────────────────────── enums
create type public.event_mode as enum ('celebration', 'condolence');
create type public.event_type as enum
  ('wedding', 'funeral', 'first_birthday', 'seventieth_eightieth', 'opening', 'birth', 'other');
create type public.contribution_status as enum ('reported', 'confirmed', 'unmatched');
create type public.contribution_source as enum ('qr', 'manual', 'reception');
create type public.ledger_direction as enum ('given', 'received');
create type public.notify_channel as enum ('share_link', 'push', 'alimtalk', 'sms');

-- URL에 넣을 짧은 무작위 문자열 (혼동 문자 제외)
create or replace function public.random_slug(len int default 8)
returns text language sql volatile as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', (get_byte(b, i) % 31) + 1, 1), '')
  from (select extensions.gen_random_bytes(len) as b) s, generate_series(0, len - 1) as i;
$$;

-- ─────────────────────────────────────────── profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text,
  phone text unique,             -- 숫자만 (01012345678). 인증된 번호만 저장한다.
  phone_verified boolean not null default false,
  created_at timestamptz not null default now()
);

-- auth.users 생성/변경 시 profile 동기화. 전화번호는 Auth가 인증(phone_confirmed_at)한 경우에만 반영.
create or replace function public.sync_profile_from_auth()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := case when new.phone_confirmed_at is not null and new.phone is not null
                       then '0' || substr(regexp_replace(new.phone, '[^0-9]', '', 'g'), 3)  -- 8210... → 010...
                  end;
begin
  insert into public.profiles (id, name, phone, phone_verified)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'nickname',
             new.raw_user_meta_data ->> 'full_name'),
    v_phone,
    v_phone is not null
  )
  on conflict (id) do update
    set phone = coalesce(excluded.phone, public.profiles.phone),
        phone_verified = public.profiles.phone_verified or excluded.phone_verified,
        name = coalesce(public.profiles.name, excluded.name);
  return new;
end $$;

create trigger on_auth_user_changed
  after insert or update of phone, phone_confirmed_at, raw_user_meta_data on auth.users
  for each row execute function public.sync_profile_from_auth();

-- ─────────────────────────────────────────── events
create table public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  type public.event_type not null,
  custom_type text,
  mode public.event_mode not null,
  title text not null,
  starts_at timestamptz not null,
  venue_name text,
  venue_address text,
  map_url text,
  detail_url text,
  public_slug text not null unique default public.random_slug(8),
  created_at timestamptz not null default now(),
  constraint custom_type_required check (type <> 'other' or nullif(trim(custom_type), '') is not null),
  constraint urls_https check (
    (map_url is null or map_url ~ '^https://') and (detail_url is null or detail_url ~ '^https://')
  )
);
create index events_owner_idx on public.events (owner_id, starts_at desc);

create table public.event_sides (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null,
  sort_order int not null default 0,
  bank_name text,
  account_number text,
  account_holder text,
  toss_link text check (toss_link is null or toss_link ~ '^https://'),
  kakaopay_link text check (kakaopay_link is null or kakaopay_link ~ '^https://'),
  owner_profile_id uuid references public.profiles (id) on delete set null  -- 이 측 장부의 주인 (nullable)
);
create index event_sides_event_idx on public.event_sides (event_id, sort_order);

-- ─────────────────────────────────────────── contributions (하객 신고)
create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  side_id uuid references public.event_sides (id) on delete set null,
  guest_name text not null check (char_length(guest_name) between 1 and 40),
  guest_profile_id uuid references public.profiles (id) on delete set null,
  amount bigint not null check (amount > 0 and amount <= 100000000),
  memo text check (char_length(memo) <= 100),
  message text check (char_length(message) <= 1000),
  status public.contribution_status not null default 'reported',
  source public.contribution_source not null default 'qr',
  claim_token_hash text,     -- 하객이 나중에 가입해 "내 보낸 기록"으로 가져갈 때 쓰는 토큰의 해시
  ip_hash text,              -- 요청 횟수 제한용. 원본 IP는 저장하지 않는다.
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index contributions_event_idx on public.contributions (event_id, created_at desc);
create index contributions_ip_idx on public.contributions (ip_hash, created_at desc);

-- ─────────────────────────────────────────── ledger_entries (장부)
create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  counterpart_name text not null,
  counterpart_phone text,
  counterpart_profile_id uuid references public.profiles (id) on delete set null,
  direction public.ledger_direction not null,
  amount bigint check (amount is null or amount >= 0),
  gift_note text,            -- 현금 아닌 것. 예: "선물 — 약 5만 원 상당"
  event_type public.event_type,
  event_date date,
  memo text,
  contribution_id uuid references public.contributions (id) on delete set null,
  group_label text,
  created_at timestamptz not null default now(),
  constraint amount_or_gift check (amount is not null or nullif(trim(gift_note), '') is not null),
  unique (owner_id, contribution_id)
);
create index ledger_owner_idx on public.ledger_entries (owner_id, event_date desc);

-- ─────────────────────────────────────────── notifications_sent
create table public.notifications_sent (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  recipient_name text not null,
  recipient_phone text,
  recipient_profile_id uuid references public.profiles (id) on delete set null,
  channel public.notify_channel not null default 'share_link',
  token text not null unique default public.random_slug(16),  -- 받는 사람 화면 링크 /i/:token
  history jsonb not null default '[]'::jsonb,                   -- 발송 시점 이력 스냅샷 (HistoryLine[])
  sent_at timestamptz not null default now()
);
create index notifications_event_idx on public.notifications_sent (event_id);

-- ─────────────────────────────────────────── 웹 푸시 구독 (주최자)
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────── 수요 검증용 클릭 집계 (예: 화환 보내기)
create table public.event_metrics (
  id bigint generated always as identity primary key,
  event_id uuid references public.events (id) on delete cascade,
  action text not null check (action in ('wreath_click', 'toss_click', 'kakaopay_click', 'account_copy', 'signup_prompt_click')),
  created_at timestamptz not null default now()
);

-- ═══════════════════════════════════════════ RLS
alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.event_sides enable row level security;
alter table public.contributions enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.notifications_sent enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.event_metrics enable row level security;  -- 정책 없음 = 클라이언트 직접 접근 불가

create or replace function public.is_event_owner(p_event_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event_id and e.owner_id = auth.uid());
$$;

-- profiles: 본인만. phone/phone_verified는 트리거만 바꾼다 (아래 column grant로 강제)
create policy profiles_self_select on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (name) on public.profiles to authenticated;

-- events
create policy events_owner_all on public.events for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- event_sides
create policy sides_owner_all on public.event_sides for all to authenticated
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));

-- contributions: 주최자는 자기 행사 것만 조회·수정·수동 추가. 하객 신고는 RPC로만.
create policy contributions_owner_select on public.contributions for select to authenticated
  using (public.is_event_owner(event_id));
create policy contributions_owner_insert on public.contributions for insert to authenticated
  with check (public.is_event_owner(event_id) and source in ('manual', 'reception') and status = 'reported');
create policy contributions_owner_update on public.contributions for update to authenticated
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));
-- 상태(status/confirmed_at)는 set_contribution_status()로만 바꿔서 장부와 어긋나지 않게 한다
revoke update on public.contributions from authenticated;
grant update (guest_name, amount, memo, side_id) on public.contributions to authenticated;
create policy contributions_owner_delete on public.contributions for delete to authenticated
  using (public.is_event_owner(event_id));
-- 하객 본인(가입 후 연결)도 자기 신고는 볼 수 있다
create policy contributions_guest_select on public.contributions for select to authenticated
  using (guest_profile_id = auth.uid());

-- ledger_entries: 본인만
create policy ledger_owner_all on public.ledger_entries for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- notifications_sent: 행사 주인만
create policy notifications_owner_all on public.notifications_sent for all to authenticated
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));

-- push_subscriptions: 본인만
create policy push_owner_all on public.push_subscriptions for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ═══════════════════════════════════════════ RPC

-- 하객 공개 페이지: 필요한 필드만
create or replace function public.get_public_event(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', e.public_slug, 'type', e.type, 'custom_type', e.custom_type, 'mode', e.mode,
    'title', e.title, 'starts_at', e.starts_at, 'venue_name', e.venue_name,
    'venue_address', e.venue_address, 'map_url', e.map_url, 'detail_url', e.detail_url,
    'sides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'label', s.label, 'bank_name', s.bank_name, 'account_number', s.account_number,
        'account_holder', s.account_holder, 'toss_link', s.toss_link, 'kakaopay_link', s.kakaopay_link
      ) order by s.sort_order)
      from public.event_sides s where s.event_id = e.id), '[]'::jsonb)
  )
  from public.events e where e.public_slug = p_slug;
$$;
grant execute on function public.get_public_event(text) to anon, authenticated;

-- 하객 신고. service_role(Worker)만 호출. 요청 횟수 제한 포함.
-- 반환: { id, claim_token } — claim_token은 원문을 한 번만 돌려주고 DB에는 해시만 둔다.
create or replace function public.submit_contribution(
  p_slug text, p_side_id uuid, p_guest_name text, p_amount bigint,
  p_memo text, p_message text, p_ip_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_event_id uuid;
  v_id uuid;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  select id into v_event_id from public.events where public_slug = p_slug;
  if v_event_id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;

  if p_side_id is not null and not exists (
    select 1 from public.event_sides where id = p_side_id and event_id = v_event_id
  ) then raise exception 'invalid_side' using errcode = '22023'; end if;

  -- 같은 IP: 10분에 10건, 하루 50건
  if (select count(*) from public.contributions
      where ip_hash = p_ip_hash and created_at > now() - interval '10 minutes') >= 10
     or (select count(*) from public.contributions
      where ip_hash = p_ip_hash and created_at > now() - interval '1 day') >= 50 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  insert into public.contributions
    (event_id, side_id, guest_name, amount, memo, message, source, claim_token_hash, ip_hash)
  values
    (v_event_id, p_side_id, trim(p_guest_name), p_amount, nullif(trim(p_memo), ''),
     nullif(trim(p_message), ''), 'qr', encode(extensions.digest(v_token, 'sha256'), 'hex'), p_ip_hash)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'claim_token', v_token);
end $$;
revoke execute on function public.submit_contribution(text, uuid, text, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_contribution(text, uuid, text, bigint, text, text, text) to service_role;

-- 수요 검증 클릭 기록 (service_role 전용, Worker 경유)
create or replace function public.record_metric(p_slug text, p_action text)
returns void language sql security definer set search_path = '' as $$
  insert into public.event_metrics (event_id, action)
  select e.id, p_action from public.events e where e.public_slug = p_slug;
$$;
revoke execute on function public.record_metric(text, text) from public, anon, authenticated;
grant execute on function public.record_metric(text, text) to service_role;

-- 장부 반영: 확인된 신고 → 측 장부 주인(없으면 행사 주인)의 received, 하객이 가입했으면 하객의 given
create or replace function public.apply_contribution_to_ledgers(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  select c0.*, e.owner_id as event_owner, e.type as event_type, e.starts_at, e.title,
         s.label as side_label, s.owner_profile_id as side_owner, p.name as owner_name
    into c
  from public.contributions c0
  join public.events e on e.id = c0.event_id
  left join public.event_sides s on s.id = c0.side_id
  left join public.profiles p on p.id = coalesce(s.owner_profile_id, e.owner_id)
  where c0.id = p_id;

  insert into public.ledger_entries
    (owner_id, counterpart_name, counterpart_profile_id, direction, amount, event_type, event_date,
     memo, contribution_id, group_label)
  values
    (coalesce(c.side_owner, c.event_owner), c.guest_name, c.guest_profile_id, 'received', c.amount,
     c.event_type, (c.starts_at at time zone 'Asia/Seoul')::date, c.memo, c.id, c.side_label)
  on conflict (owner_id, contribution_id) do nothing;

  if c.guest_profile_id is not null then
    insert into public.ledger_entries
      (owner_id, counterpart_name, counterpart_profile_id, direction, amount, event_type, event_date,
       memo, contribution_id)
    values
      (c.guest_profile_id, coalesce(c.owner_name, c.title), coalesce(c.side_owner, c.event_owner),
       'given', c.amount, c.event_type, (c.starts_at at time zone 'Asia/Seoul')::date, c.memo, c.id)
    on conflict (owner_id, contribution_id) do nothing;
  end if;
end $$;
revoke execute on function public.apply_contribution_to_ledgers(uuid) from public, anon, authenticated;

-- 주최자 대조: 상태 변경. confirmed/unmatched → 장부 반영, reported로 되돌리면 자동 생성분 삭제.
create or replace function public.set_contribution_status(p_id uuid, p_status public.contribution_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_event uuid;
begin
  select event_id into v_event from public.contributions where id = p_id;
  if v_event is null or not public.is_event_owner(v_event) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.contributions
     set status = p_status,
         confirmed_at = case when p_status = 'reported' then null else coalesce(confirmed_at, now()) end
   where id = p_id;

  if p_status = 'reported' then
    delete from public.ledger_entries where contribution_id = p_id;
  else
    perform public.apply_contribution_to_ledgers(p_id);
  end if;
end $$;
grant execute on function public.set_contribution_status(uuid, public.contribution_status) to authenticated;

-- 하객이 신고 후 가입했을 때: claim_token으로 자기 신고를 연결한다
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
  if v_status <> 'reported' then perform public.apply_contribution_to_ledgers(p_id); end if;
end $$;
grant execute on function public.claim_contribution(uuid, text) to authenticated;

-- 알림 받는 사람 화면
create or replace function public.get_invitation(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'event', public.get_public_event(e.public_slug),
    'sender_name', p.name,
    'recipient_name', n.recipient_name,
    'history', n.history
  )
  from public.notifications_sent n
  join public.events e on e.id = n.event_id
  left join public.profiles p on p.id = e.owner_id
  where n.token = p_token;
$$;
grant execute on function public.get_invitation(text) to anon, authenticated;

-- 무료 플랜 일시정지 방지용 핑 (Worker cron이 호출)
create or replace function public.ping() returns timestamptz language sql stable as $$ select now(); $$;
grant execute on function public.ping() to anon, authenticated, service_role;
