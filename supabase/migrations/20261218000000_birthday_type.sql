-- 경조사 종류에 '생일' 추가 (기록용. 해마다 돌아오는 생일 알림은 만들지 않는다)
alter type public.event_type add value if not exists 'birthday' before 'other';
