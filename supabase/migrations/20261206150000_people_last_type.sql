-- 지인 요약에 마지막 기록의 행사 종류 (기록 적기의 이름 고르기에 '2024년 결혼식 · 5만 원 냄'처럼 보이게).
-- 반환 모양이 바뀌어 다시 만든다. 나머지는 20261206140000과 같다.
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
  last_event_type public.event_type,
  same_phone_as uuid,
  same_phone_name text
) language sql stable security invoker set search_path = '' as $$
  with base as (
    select c.id, c.name, c.group_label, c.notify_excluded,
           s.phone, s.profile_id,
           coalesce(s.given_count, 0)::int as given_count, coalesce(s.given_sum, 0)::bigint as given_sum,
           coalesce(s.received_count, 0)::int as received_count, coalesce(s.received_sum, 0)::bigint as received_sum,
           s.last_date, s.last_given_date,
           le.direction as last_direction, le.amount as last_amount, le.gift_note as last_gift_note, le.event_date as last_event_date, le.event_type as last_event_type,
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
        select l.direction, l.amount, l.gift_note, l.event_date, l.event_type
          from public.ledger_entries l
         where l.contact_id = c.id
         order by coalesce(l.event_date, (l.created_at at time zone 'Asia/Seoul')::date) desc, l.created_at desc
         limit 1
      ) le on true
     where c.owner_id = (select auth.uid())
       and (nullif(trim(p_q), '') is null or strpos(c.name || ' ' || coalesce(c.group_label, ''), trim(p_q)) > 0)
       and (p_group is null or (p_group = '' and c.group_label is null) or c.group_label = p_group)  -- '' = 관계 없음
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
