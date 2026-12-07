-- 매년 알림을 음력 날짜로 (기일 등). 행사별·사람별 선택이라 reminder_overrides에 둔다.
-- dday_offsets·annual_offsets가 null(기본값 따름)이어도 lunar만 켜 둘 수 있다.
-- 계산은 packages/shared/src/reminders.ts (lunar.ts, 한국천문연구원 기준 표, 2050년까지)
alter table public.reminder_overrides add column lunar boolean not null default false;
