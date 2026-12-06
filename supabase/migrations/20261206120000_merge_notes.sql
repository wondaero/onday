-- 합치기 메모 + 같은 번호·다른 이름 확인 (2026-12-06 결정)
--  - 번호가 같은데 이름이 다르면 자동으로 합치지 않는다. 개명·별명일 수도, 가족이 같이 쓰는 번호·잘못 적은 번호일 수도 있고
--    합치면 되돌릴 수 없어서. 따로 두고 contacts.same_phone_as에 '같은 번호인 지인'을 적어 사용자가 정하게 한다
--    (지인 탭: [합치기] 또는 [다른 분이에요]). 직접 적는 화면은 저장할 때 바로 묻는다.
--  - 번호가 같고 이름도 같으면 지금처럼 같은 사람. 가입자(번호 인증한 회원)로 이어진 것도 지금처럼 자동.
--  - 합칠 때마다 '누구를(이름·관계) 언제 왜'를 contact_merges에 남긴다. 본인만 본다.

create table public.contact_merges (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid not null,                     -- 남긴 쪽
  merged_name text not null check (char_length(merged_name) between 1 and 40),
  merged_group text,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  foreign key (contact_id, owner_id) references public.contacts (id, owner_id) on delete cascade
);
create index contact_merges_contact_idx on public.contact_merges (contact_id, created_at desc);
alter table public.contact_merges enable row level security;
create policy contact_merges_owner_all on public.contact_merges for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- 번호로 같은 사람 찾기 (기록을 넣을 때마다 쓴다. 없으면 그 사람 장부 전체를 훑는다)
create index ledger_owner_phone_idx on public.ledger_entries (owner_id, counterpart_phone) where counterpart_phone is not null;

alter table public.contacts add column same_phone_as uuid;
alter table public.contacts
  add constraint contacts_same_phone_fk foreign key (same_phone_as, owner_id)
  references public.contacts (id, owner_id) on delete set null (same_phone_as);

-- 새 기록의 지인 정하기: 가입자 > 번호(이름도 같을 때만) > 새 지인 (번호만 같으면 same_phone_as 표시)
create or replace function public.ledger_set_contact()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_same uuid;
  v_name text := left(trim(new.counterpart_name), 40);
begin
  if new.contact_id is not null then return new; end if;  -- 화면에서 지인을 골랐다(확인을 받았다)
  if new.counterpart_profile_id is not null then
    select l.contact_id into v_id from public.ledger_entries l
     where l.owner_id = new.owner_id and l.counterpart_profile_id = new.counterpart_profile_id and l.contact_id is not null
     order by l.created_at desc limit 1;
  end if;
  if v_id is null and new.counterpart_phone is not null then
    -- 같은 번호 + 같은 이름(지인 이름, 또는 그 번호로 적었던 이름. 지인 이름을 고쳐도 이어지게) → 같은 사람
    select l.contact_id into v_id from public.ledger_entries l
      join public.contacts c on c.id = l.contact_id
     where l.owner_id = new.owner_id and l.counterpart_phone = new.counterpart_phone
       and (c.name = v_name or trim(l.counterpart_name) = v_name)
     order by l.created_at desc limit 1;
    -- 번호만 같고 이름이 다르면 묻지 않고 합치지 않는다: 새 지인 + '같은 번호' 표시
    if v_id is null then
      select coalesce(c.same_phone_as, c.id) into v_same from public.ledger_entries l
        join public.contacts c on c.id = l.contact_id
       where l.owner_id = new.owner_id and l.counterpart_phone = new.counterpart_phone
       order by l.created_at asc limit 1;
    end if;
  end if;
  if v_id is null then
    insert into public.contacts (owner_id, name, group_label, same_phone_as)
    values (new.owner_id, v_name, left(nullif(trim(new.group_label), ''), 20), v_same)
    returning id into v_id;
  end if;
  new.contact_id := v_id;
  return new;
end $$;
revoke all on function public.ledger_set_contact() from public, anon, authenticated;

-- 합치기: 메모를 남긴다 (나머지는 20261206070000과 같다)
drop function public.merge_contacts(uuid, uuid[]);
create or replace function public.merge_contacts(p_keep uuid, p_others uuid[], p_note text default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_others uuid[];
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  v_others := array(select distinct x from unnest(p_others) x where x is not null and x <> p_keep);
  if cardinality(v_others) = 0 then raise exception 'nothing_to_merge' using errcode = '22023'; end if;
  if not exists (select 1 from public.contacts where id = p_keep)
     or (select count(*) from public.contacts where id = any(v_others)) <> cardinality(v_others) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- 합친 분의 이름·관계와 메모를 남긴 쪽에 기록. 합친 분이 예전에 합쳤던 기록도 옮긴다
  update public.contact_merges set contact_id = p_keep where contact_id = any(v_others);
  insert into public.contact_merges (owner_id, contact_id, merged_name, merged_group, note)
  select (select auth.uid()), p_keep, o.name, o.group_label, left(nullif(trim(p_note), ''), 200)
    from public.contacts o where o.id = any(v_others);
  update public.contacts k set
    notify_excluded = k.notify_excluded or exists (select 1 from public.contacts o where o.id = any(v_others) and o.notify_excluded),
    group_label = coalesce(k.group_label, (select o.group_label from public.contacts o where o.id = any(v_others) and o.group_label is not null limit 1)),
    same_phone_as = case when k.same_phone_as = any(v_others) then null else k.same_phone_as end,
    updated_at = now()
   where k.id = p_keep;
  update public.ledger_entries set contact_id = p_keep where contact_id = any(v_others);
  update public.calendar_items set contact_id = p_keep where contact_id = any(v_others);
  delete from public.contacts where id = any(v_others);
end $$;
revoke all on function public.merge_contacts(uuid, uuid[], text) from public, anon;
grant execute on function public.merge_contacts(uuid, uuid[], text) to authenticated;

-- 지인 한 쪽: '같은 번호 확인' 칸 추가 (반환 모양이 바뀌어 다시 만든다. 나머지는 20261206090000과 같다)
drop function public.my_people(text, text, text, text, int, int);
create or replace function public.my_people(
  p_q text default null,
  p_group text default null,
  p_filter text default 'all',
  p_order text default 'name',
  p_offset int default 0,
  p_limit int default 30
) returns table (
  id uuid,
  name text,
  group_label text,
  notify_excluded boolean,
  phone text,
  profile_id uuid,
  given_count int,
  given_sum bigint,
  received_count int,
  received_sum bigint,
  last_date date,
  last_given_date date,
  last_direction public.ledger_direction,
  last_amount bigint,
  last_gift_note text,
  last_event_date date,
  same_phone_as uuid,
  same_phone_name text
) language sql stable security invoker set search_path = '' as $$
  with base as (
    select c.id, c.name, c.group_label, c.notify_excluded,
           s.phone, s.profile_id,
           coalesce(s.given_count, 0)::int as given_count, coalesce(s.given_sum, 0)::bigint as given_sum,
           coalesce(s.received_count, 0)::int as received_count, coalesce(s.received_sum, 0)::bigint as received_sum,
           s.last_date, s.last_given_date,
           le.direction as last_direction, le.amount as last_amount, le.gift_note as last_gift_note, le.event_date as last_event_date,
           c.same_phone_as, sp.name as same_phone_name
      from public.contacts c
      left join public.contacts sp on sp.id = c.same_phone_as
      left join lateral (
        select count(*) filter (where l.direction = 'given') as given_count,
               sum(l.amount) filter (where l.direction = 'given') as given_sum,
               count(*) filter (where l.direction = 'received') as received_count,
               sum(l.amount) filter (where l.direction = 'received') as received_sum,
               max(coalesce(l.event_date, (l.created_at at time zone 'Asia/Seoul')::date)) as last_date,
               max(coalesce(l.event_date, (l.created_at at time zone 'Asia/Seoul')::date)) filter (where l.direction = 'given') as last_given_date,
               (array_agg(l.counterpart_phone order by l.created_at desc) filter (where l.counterpart_phone is not null))[1] as phone,
               (array_agg(l.counterpart_profile_id order by l.created_at desc) filter (where l.counterpart_profile_id is not null))[1] as profile_id
          from public.ledger_entries l
         where l.contact_id = c.id
      ) s on true
      left join lateral (
        select l.direction, l.amount, l.gift_note, l.event_date
          from public.ledger_entries l
         where l.contact_id = c.id
         order by coalesce(l.event_date, (l.created_at at time zone 'Asia/Seoul')::date) desc, l.created_at desc
         limit 1
      ) le on true
     where c.owner_id = (select auth.uid())
       and (nullif(trim(p_q), '') is null or strpos(c.name || ' ' || coalesce(c.group_label, ''), trim(p_q)) > 0)
       and (p_group is null or c.group_label = p_group)
       and (case p_filter
              when 'excluded' then c.notify_excluded
              when 'notify' then not c.notify_excluded
              when 'recent5' then not c.notify_excluded
              else true end)
  )
  select * from base b
   where p_filter is distinct from 'recent5'
      or b.last_date >= ((now() at time zone 'Asia/Seoul')::date - interval '5 years')::date
   order by
     case when p_order = 'given' then b.last_given_date is null end,
     case when p_order = 'given' then b.last_given_date end desc nulls last,
     case when p_order = 'given' then b.last_date end desc nulls last,
     b.name, b.id
   offset greatest(p_offset, 0)
   limit least(greatest(p_limit, 1), 100);
$$;
revoke all on function public.my_people(text, text, text, text, int, int) from public, anon;
grant execute on function public.my_people(text, text, text, text, int, int) to authenticated;
