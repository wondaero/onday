-- 알림 설정
--   reminder_prefs: 모든 행사에 적용할 기본값 (일정 알림 D-day, 매년 알림)
--   reminder_overrides: 행사별 따로 설정. null = 기본값 따름, '{}' = 이 행사는 끔
-- 고를 수 있는 값: 30(한 달 전)·14·7·3·1·0(당일)일 전. 계산은 packages/shared/src/reminders.ts
-- 대상: 내 행사(events) · 달력 일정(calendar_items). target_id는 둘 중 하나라 FK를 걸지 않는다.

create table public.reminder_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  dday_offsets smallint[] not null default '{7,1,0}'
    check (dday_offsets <@ array[30, 14, 7, 3, 1, 0]::smallint[]),
  annual_offsets smallint[] not null default '{7,0}'
    check (annual_offsets <@ array[30, 14, 7, 3, 1, 0]::smallint[]),
  updated_at timestamptz not null default now()
);

create table public.reminder_overrides (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  target_kind text not null check (target_kind in ('event', 'item')),
  target_id uuid not null,
  dday_offsets smallint[] check (dday_offsets <@ array[30, 14, 7, 3, 1, 0]::smallint[]),
  annual_offsets smallint[] check (annual_offsets <@ array[30, 14, 7, 3, 1, 0]::smallint[]),
  updated_at timestamptz not null default now(),
  primary key (owner_id, target_kind, target_id)
);

alter table public.reminder_prefs enable row level security;
alter table public.reminder_overrides enable row level security;

create policy reminder_prefs_own on public.reminder_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy reminder_overrides_own on public.reminder_overrides for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

revoke all on public.reminder_prefs, public.reminder_overrides from anon;
grant select, insert, update, delete on public.reminder_prefs, public.reminder_overrides to authenticated;

-- 달력 일정을 지우면 그 일정의 따로 설정도 지운다 (내 행사는 events 삭제 시)
create or replace function public.cleanup_reminder_overrides()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.reminder_overrides
   where target_id = old.id and target_kind = case tg_table_name when 'events' then 'event' else 'item' end;
  return old;
end $$;
revoke execute on function public.cleanup_reminder_overrides() from public, anon, authenticated;
create trigger calendar_items_cleanup_reminders after delete on public.calendar_items
  for each row execute function public.cleanup_reminder_overrides();
create trigger events_cleanup_reminders after delete on public.events
  for each row execute function public.cleanup_reminder_overrides();
