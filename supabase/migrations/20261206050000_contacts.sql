-- 지인 목록: 장부 기록을 사람 단위로 묶어 직접 관리한다 (이름 고치기·관계·알림 제외·합치기·삭제).
--  - 지금까지는 화면이 기록을 '가입자 > 전화번호 > 이름+관계'로 즉석에서 묶었다. 같은 기준으로 지인을 한 번 만들고,
--    이후 새 기록은 트리거가 같은 기준으로 지인을 찾아(없으면 만들어) 연결한다. 기록이 들어오는 길
--    (직접 적기 · 일정에서 적기 · 받은 알림 · 하객 신고)이 여럿이라 한곳(트리거)에서 처리한다.
--  - 전화번호·가입자 연결은 지금처럼 장부 기록에 둔다 (번호 연결·동의 흐름을 건드리지 않는다).
--  - 지인은 본인만 본다. 공동 관리자에게도 보이지 않는다.

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  group_label text check (group_label is null or char_length(group_label) between 1 and 20),
  notify_excluded boolean not null default false,   -- 알림 보낼 사람 고르기에서 빼기
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)                              -- 장부 기록이 남의 지인에 붙지 못하게 (아래 복합 FK)
);
create index contacts_owner_idx on public.contacts (owner_id, name);
alter table public.contacts enable row level security;
create policy contacts_owner_all on public.contacts for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table public.ledger_entries add column contact_id uuid;
alter table public.ledger_entries
  add constraint ledger_contact_fk foreign key (contact_id, owner_id)
  references public.contacts (id, owner_id) on delete set null (contact_id);
create index ledger_contact_idx on public.ledger_entries (contact_id);

-- ── 기존 기록으로 지인 만들기 (화면의 groupCounterparts와 같은 기준)
create temporary table _contact_keys as
select l.id as entry_id, l.owner_id, l.counterpart_name, nullif(trim(l.group_label), '') as grp,
       coalesce(l.event_date, l.created_at::date) as d, l.created_at,
       case when l.counterpart_profile_id is not null then 'p:' || l.counterpart_profile_id
            when l.counterpart_phone is not null then 't:' || l.counterpart_phone
            else 'n:' || trim(l.counterpart_name) || '|' || coalesce(trim(l.group_label), '') end as k
  from public.ledger_entries l;

alter table public.contacts add column _k text;
insert into public.contacts (owner_id, name, group_label, _k)
select distinct on (owner_id, k)
       owner_id, left(trim(counterpart_name), 40),
       (select left(x.grp, 20) from _contact_keys x where x.owner_id = c.owner_id and x.k = c.k and x.grp is not null
         order by x.d desc, x.created_at desc limit 1),
       k
  from _contact_keys c
 order by owner_id, k, d desc, created_at desc;
update public.ledger_entries l set contact_id = ct.id
  from _contact_keys c join public.contacts ct on ct.owner_id = c.owner_id and ct._k = c.k
 where l.id = c.entry_id;
alter table public.contacts drop column _k;
drop table _contact_keys;

-- ── 새 기록: 지인을 찾아 연결, 없으면 만든다
--  SECURITY DEFINER: 하객 신고·받은 알림처럼 기록 주인이 아닌 쪽(service_role·상대)이 넣는 경우가 있다.
--  기록의 owner_id 그대로 지인을 쓰므로 기록을 넣을 수 있었던 범위를 넘지 않는다.
--  이름이 ledger_phone_changed 등보다 뒤라 같은 BEFORE INSERT에서 가입자 연결이 먼저 정해진다.
create or replace function public.ledger_set_contact()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if new.contact_id is not null then return new; end if;
  if new.counterpart_profile_id is not null then
    select l.contact_id into v_id from public.ledger_entries l
     where l.owner_id = new.owner_id and l.counterpart_profile_id = new.counterpart_profile_id and l.contact_id is not null
     order by l.created_at desc limit 1;
  end if;
  if v_id is null and new.counterpart_phone is not null then
    select l.contact_id into v_id from public.ledger_entries l
     where l.owner_id = new.owner_id and l.counterpart_phone = new.counterpart_phone and l.contact_id is not null
     order by l.created_at desc limit 1;
  end if;
  if v_id is null and new.counterpart_profile_id is null and new.counterpart_phone is null then
    select c.id into v_id from public.contacts c
     where c.owner_id = new.owner_id and c.name = trim(new.counterpart_name)
       and c.group_label is not distinct from nullif(trim(new.group_label), '')
     order by c.created_at limit 1;
  end if;
  if v_id is null then
    insert into public.contacts (owner_id, name, group_label)
    values (new.owner_id, left(trim(new.counterpart_name), 40), left(nullif(trim(new.group_label), ''), 20))
    returning id into v_id;
  end if;
  new.contact_id := v_id;
  return new;
end $$;
revoke all on function public.ledger_set_contact() from public, anon, authenticated;
create trigger ledger_set_contact before insert on public.ledger_entries
  for each row execute function public.ledger_set_contact();

-- ── 합치기: p_others의 기록을 p_keep으로 옮기고 지운다. 되돌릴 수 없다.
--  알림 제외는 하나라도 켜져 있으면 유지 (실수로 보내지 않게). 관계는 남길 쪽이 비었으면 채운다.
--  SECURITY INVOKER: RLS로 본인 것만 보이고 고쳐진다.
create or replace function public.merge_contacts(p_keep uuid, p_others uuid[])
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
  update public.contacts k set
    notify_excluded = k.notify_excluded or exists (select 1 from public.contacts o where o.id = any(v_others) and o.notify_excluded),
    group_label = coalesce(k.group_label, (select o.group_label from public.contacts o where o.id = any(v_others) and o.group_label is not null limit 1)),
    updated_at = now()
   where k.id = p_keep;
  update public.ledger_entries set contact_id = p_keep where contact_id = any(v_others);
  delete from public.contacts where id = any(v_others);
end $$;
revoke all on function public.merge_contacts(uuid, uuid[]) from public, anon;
grant execute on function public.merge_contacts(uuid, uuid[]) to authenticated;

-- ── 삭제: 기록을 남기면 연결만 끊긴다(장부 '기록별'에는 그대로). 함께 지우면 그 사람의 장부 기록도 지운다.
create or replace function public.delete_contact(p_id uuid, p_with_entries boolean)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_required' using errcode = '42501'; end if;
  if not exists (select 1 from public.contacts where id = p_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_with_entries then delete from public.ledger_entries where contact_id = p_id; end if;
  delete from public.contacts where id = p_id;
end $$;
revoke all on function public.delete_contact(uuid, boolean) from public, anon;
grant execute on function public.delete_contact(uuid, boolean) to authenticated;
