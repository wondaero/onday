-- 알릴 분 고르기를 관계(그룹)별로 (2026-12-06)
--  화면이 장부 전체를 받지 않고: 그룹 이름·인원(my_people_counts) → 펼친 그룹만 100명씩(my_people) → 보낼 때 서버에서 최종 명단 확정.
--  Supabase는 한 요청에 최대 1000행(max_rows)이라, 장부를 통째로 받던 예전 방식은 1000건이 넘으면 명단이 조용히 빠졌다.

-- 1) my_people: p_group = '' 이면 관계 없는 분만 (나머지는 20261206120000과 같다)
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

-- 2) 최종 받는 분: (고른 그룹 전체 - 뺀 분) + 따로 고른 분. 알림 제외한 분은 늘 빠진다.
--    그룹 '' = 관계 없음. 한 번에 최대 1000명씩(p_offset) — 1000행 제한 때문.
--    history: 받는 분 화면에 보일 최근 3건 (HistoryLine과 같은 모양). total: 전체 인원.
create or replace function public.notify_recipients(
  p_groups text[] default '{}',
  p_include uuid[] default '{}',
  p_exclude uuid[] default '{}',
  p_offset int default 0,
  p_limit int default 1000
) returns table (id uuid, name text, group_label text, phone text, profile_id uuid, history jsonb, total bigint)
language sql stable security invoker set search_path = '' as $$
  with picked as (
    select c.id, c.name, c.group_label
      from public.contacts c
     where c.owner_id = (select auth.uid())
       and not c.notify_excluded
       and ((coalesce(c.group_label, '') = any(coalesce(p_groups, '{}')) and not (c.id = any(coalesce(p_exclude, '{}'))))
            or c.id = any(coalesce(p_include, '{}')))
  )
  select p.id, p.name, p.group_label, s.phone, s.profile_id, coalesce(h.history, '[]'::jsonb), count(*) over ()
    from picked p
    left join lateral (
      select (array_agg(l.counterpart_phone order by l.created_at desc) filter (where l.counterpart_phone is not null))[1] as phone,
             (array_agg(l.counterpart_profile_id order by l.created_at desc) filter (where l.counterpart_profile_id is not null))[1] as profile_id
        from public.ledger_entries l where l.contact_id = p.id
    ) s on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('direction', x.direction, 'amount', x.amount, 'gift_note', x.gift_note,
                                          'event_type', x.event_type, 'event_date', x.event_date, 'date_precision', x.date_precision)) as history
        from (select l.* from public.ledger_entries l where l.contact_id = p.id
               order by coalesce(l.event_date, (l.created_at at time zone 'Asia/Seoul')::date) desc, l.created_at desc limit 3) x
    ) h on true
   order by p.name, p.id
  offset greatest(p_offset, 0)
   limit least(greatest(p_limit, 1), 1000);
$$;
revoke all on function public.notify_recipients(text[], uuid[], uuid[], int, int) from public, anon;
grant execute on function public.notify_recipients(text[], uuid[], uuid[], int, int) to authenticated;

-- 3) '지난번 보낸 명단 그대로' (조의): 그 행사에 보낸 분을 지인으로.
--    같은 사람 판단 규칙대로 가입자·번호로 잇고, 번호 없이 보낸 분은 그 이름의 지인이 한 분뿐일 때만 (동명이인은 고르지 않는다).
create or replace function public.prev_notify_contacts(p_event uuid)
returns table (id uuid, group_label text)
language sql stable security invoker set search_path = '' as $$
  with sent as (
    select s.recipient_name, s.recipient_phone, s.recipient_profile_id
      from public.notifications_sent s
     where s.event_id = p_event
  ), mine as (
    select c.id, c.name, c.group_label
      from public.contacts c
     where c.owner_id = (select auth.uid()) and not c.notify_excluded
  )
  select distinct m.id, m.group_label
    from mine m
   where exists (
           select 1 from sent s join public.ledger_entries l on l.contact_id = m.id
            where (s.recipient_profile_id is not null and l.counterpart_profile_id = s.recipient_profile_id)
               or (s.recipient_phone is not null and l.counterpart_phone = s.recipient_phone))
      or exists (
           select 1 from sent s
            where s.recipient_phone is null and s.recipient_profile_id is null and s.recipient_name = m.name
              and (select count(*) from mine m2 where m2.name = m.name) = 1);
$$;
revoke all on function public.prev_notify_contacts(uuid) from public, anon;
grant execute on function public.prev_notify_contacts(uuid) to authenticated;
