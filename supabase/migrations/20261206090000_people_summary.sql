-- 지인을 사람별 요약과 함께 한 쪽씩 (지인 탭·알릴 분 고르기).
--  화면이 장부 전체를 받아 사람별로 묶던 것을 서버로 옮긴다:
--   - Supabase API는 한 요청에 최대 1000행만 돌려준다(기본값, 공식 문서). 장부가 1000건을 넘으면
--     사람별 횟수·금액이 아무 표시 없이 틀리게 나왔다.
--   - 이제 한 번에 지인 30명(최대 100명)과 그분들의 요약만 받는다.
--  SECURITY INVOKER: RLS로 내 지인·내 장부만 본다.

-- 한 쪽: 검색(이름·관계에 들어간 글자), 관계, 거르기, 정렬
--  p_filter: all | excluded(알림 제외만) | notify(알림 제외 아닌 분만) | recent5(최근 5년 안에 주고받은 분만, 알림 제외 아닌 분만)
--  p_order : name(이름순) | given(내가 준 분 먼저, 최근 순 — 알릴 분 고르기)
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
  last_event_date date
) language sql stable security invoker set search_path = '' as $$
  with base as (
    select c.id, c.name, c.group_label, c.notify_excluded,
           s.phone, s.profile_id,
           coalesce(s.given_count, 0)::int as given_count, coalesce(s.given_sum, 0)::bigint as given_sum,
           coalesce(s.received_count, 0)::int as received_count, coalesce(s.received_sum, 0)::bigint as received_sum,
           s.last_date, s.last_given_date,
           le.direction as last_direction, le.amount as last_amount, le.gift_note as last_gift_note, le.event_date as last_event_date
      from public.contacts c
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

-- 거르기 셀렉트용 숫자: 관계별 인원·알림 제외 인원 (관계 없음은 group_label null 한 줄)
create or replace function public.my_people_counts()
returns table (group_label text, n int, excluded_n int)
language sql stable security invoker set search_path = '' as $$
  select c.group_label, count(*)::int, (count(*) filter (where c.notify_excluded))::int
    from public.contacts c
   where c.owner_id = (select auth.uid())
   group by c.group_label
   order by c.group_label nulls first;
$$;
revoke all on function public.my_people_counts() from public, anon;
grant execute on function public.my_people_counts() to authenticated;
