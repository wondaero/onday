-- 기억이 흐린 기록: "결혼식 다녀온 건 기억나는데 날짜·금액은 모르겠다"
-- 별도 분류가 아니라 같은 장부에 적고 '확인 필요'로 표시해, 나중에 기억나면 고쳐 채운다.
--  date_precision: event_date를 어디까지 믿을 수 있는지 (day 정확 / month 그달쯤 / year 그해쯤).
--                  month·year일 때 event_date는 그달 1일·그해 1월 1일로 저장한다. 날짜를 모르면 event_date null.
--  needs_check: 나중에 확인할 기록
alter table public.ledger_entries
  add column date_precision text not null default 'day' check (date_precision in ('day', 'month', 'year')),
  add column needs_check boolean not null default false;

-- 금액·선물을 모르는 기록은 '확인 필요'일 때만 허용 (그냥 빈 기록이 쌓이지 않게)
alter table public.ledger_entries drop constraint amount_or_gift;
alter table public.ledger_entries add constraint amount_or_gift
  check (amount is not null or nullif(trim(gift_note), '') is not null or needs_check);
