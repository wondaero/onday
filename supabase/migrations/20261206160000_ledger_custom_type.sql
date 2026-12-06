-- 장부 '기타' 행사 이름 (예: 집들이, 승진). 행사 종류가 other일 때만 쓴다. 20자까지
alter table public.ledger_entries add column custom_type text;
alter table public.ledger_entries add constraint ledger_custom_type_len
  check (custom_type is null or (event_type = 'other' and char_length(custom_type) between 1 and 20));
