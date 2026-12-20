-- 내 카테고리: '기타' 경조사를 사용자가 만든 이름(생일·집들이·승진 …)으로 묶는다.
--  - 손으로 적은 이름('ㅇㅇ의 생일', 'birthday')이 따로 쌓이지 않게, 기록은 카테고리(id)를 가리킨다.
--  - 화면 표시는 지금처럼 custom_type(이름 글자)을 쓴다: 카테고리 이름을 바꾸거나 합치면 이어진 기록의 custom_type도 같이 바뀐다.
--  - 기본 종류 '생일'(birthday)은 고르는 목록에서 빼고, 이미 적은 생일 기록은 '생일' 카테고리로 옮긴다
--    (enum 값은 Postgres에서 뺄 수 없어 그대로 두되 더는 쓰지 않는다).
--  - 대상: 내 장부(ledger_entries)·지인 경조사 일정(calendar_items). 내 경조사(events)는 하객에게 보이는 이름이라 지금처럼 직접 적는다.

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20 and name = btrim(name)),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);
alter table public.categories enable row level security;
create policy categories_owner_all on public.categories for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table public.ledger_entries add column category_id uuid references public.categories (id) on delete set null;
alter table public.calendar_items add column category_id uuid references public.categories (id) on delete set null;
create index ledger_category_idx on public.ledger_entries (category_id) where category_id is not null;
create index calendar_category_idx on public.calendar_items (category_id) where category_id is not null;

-- 남의 카테고리를 가리키지 못하게 (RLS는 참조 대상까지 막지 않는다)
create or replace function public.check_category_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories c where c.id = new.category_id and c.owner_id = new.owner_id
  ) then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
  return new;
end $$;
revoke execute on function public.check_category_owner() from public, anon, authenticated;
create trigger ledger_category_owner before insert or update of category_id, owner_id on public.ledger_entries
  for each row execute function public.check_category_owner();
create trigger calendar_category_owner before insert or update of category_id, owner_id on public.calendar_items
  for each row execute function public.check_category_owner();

-- 이름을 바꾸면 이어진 기록의 표시 이름도 같이 (일정 제목은 'ㅇㅇ님 이름' 꼴만 고친다)
create or replace function public.on_category_rename()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.name is distinct from old.name then
    update public.ledger_entries set custom_type = new.name where category_id = new.id;
    update public.calendar_items set title = left(counterpart_name || '님 ' || new.name, 100)
     where category_id = new.id and counterpart_name is not null and title = counterpart_name || '님 ' || old.name;
  end if;
  return new;
end $$;
revoke execute on function public.on_category_rename() from public, anon, authenticated;
create trigger categories_after_rename after update of name on public.categories
  for each row execute function public.on_category_rename();

-- 합치기: other의 기록·일정을 keep으로 옮기고 other를 지운다 (내 것만: security invoker + RLS)
create or replace function public.merge_categories(p_keep uuid, p_other uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_keep text; v_other text;
begin
  if (select auth.uid()) is null then raise exception 'login_required' using errcode = '42501'; end if;
  select name into v_keep from public.categories where id = p_keep;
  select name into v_other from public.categories where id = p_other;
  if v_keep is null or v_other is null or p_keep = p_other then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.ledger_entries set category_id = p_keep, custom_type = v_keep where category_id = p_other;
  update public.calendar_items set category_id = p_keep,
         title = case when counterpart_name is not null and title = counterpart_name || '님 ' || v_other
                      then left(counterpart_name || '님 ' || v_keep, 100) else title end
   where category_id = p_other;
  delete from public.categories where id = p_other;
end $$;
revoke execute on function public.merge_categories(uuid, uuid) from public, anon;
grant execute on function public.merge_categories(uuid, uuid) to authenticated;

-- 한 해 정리: '기타'는 카테고리(이름)별로 나눠 센다 (반환 열이 늘어 다시 만든다)
drop function public.my_ledger_yearly();
create function public.my_ledger_yearly()
returns table (year int, direction public.ledger_direction, event_type public.event_type, custom_type text, n bigint, amount_sum bigint, unknown_n bigint)
language sql stable security invoker set search_path = '' as $$
  select extract(year from l.event_date)::int, l.direction, l.event_type,
         case when l.event_type = 'other' then nullif(btrim(l.custom_type), '') end,
         count(*), coalesce(sum(l.amount), 0)::bigint, count(*) filter (where l.amount is null)
    from public.ledger_entries l
   where l.owner_id = (select auth.uid())
   group by 1, 2, 3, 4;
$$;
revoke execute on function public.my_ledger_yearly() from public, anon;
grant execute on function public.my_ledger_yearly() to authenticated;

-- ── 기존 데이터 이전 ──
-- 1) 기본 종류 '생일' → 기타 + '생일'
update public.ledger_entries set event_type = 'other', custom_type = '생일' where event_type = 'birthday';
update public.calendar_items set event_type = 'other' where event_type = 'birthday';
-- 일정은 이름 글자가 제목에만 있다: 생일이던 일정은 'ㅇㅇ님 생일' 꼴 그대로라 아래 2)가 '생일'로 읽는다
-- 2) 기타로 적은 이름마다 카테고리를 만든다 (사람마다, 같은 이름은 하나로)
insert into public.categories (owner_id, name)
select distinct l.owner_id, left(btrim(l.custom_type), 20)
  from public.ledger_entries l
 where l.event_type = 'other' and nullif(btrim(l.custom_type), '') is not null
on conflict (owner_id, name) do nothing;
insert into public.categories (owner_id, name)
select distinct c.owner_id, left(btrim(substr(c.title, char_length(c.counterpart_name || '님 ') + 1)), 20)
  from public.calendar_items c
 where c.event_type = 'other' and c.counterpart_name is not null and c.title like c.counterpart_name || '님 %'
   and btrim(substr(c.title, char_length(c.counterpart_name || '님 ') + 1)) <> ''
on conflict (owner_id, name) do nothing;
-- 3) 이어 주기
update public.ledger_entries l set category_id = k.id, custom_type = k.name
  from public.categories k
 where l.event_type = 'other' and k.owner_id = l.owner_id and k.name = left(btrim(l.custom_type), 20);
update public.calendar_items c set category_id = k.id
  from public.categories k
 where c.event_type = 'other' and c.counterpart_name is not null and k.owner_id = c.owner_id
   and k.name = left(btrim(substr(c.title, char_length(c.counterpart_name || '님 ') + 1)), 20);
