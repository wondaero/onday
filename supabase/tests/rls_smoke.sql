-- 기대 결과: anon/타인 접근 0건, NOTICE "... blocked ok", 확인 시 양쪽 장부 2건, 되돌리면 0건, 11번째 요청에서 rate_limited
\set ON_ERROR_STOP 1
grant usage on schema extensions to anon, authenticated, service_role;
insert into auth.users (id, raw_user_meta_data) values
 ('11111111-1111-1111-1111-111111111111', '{"nickname":"주최자"}'),
 ('22222222-2222-2222-2222-222222222222', '{"nickname":"하객"}'),
 ('33333333-3333-3333-3333-333333333333', '{"nickname":"남"}');
update auth.users set phone='821012345678', phone_confirmed_at=now() where id='11111111-1111-1111-1111-111111111111';
select name, phone, phone_verified from profiles order by name;

set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into events (owner_id, type, mode, title, starts_at) values (auth.uid(), 'wedding', 'celebration', '우리 결혼식', '2026-05-01 00:30+09') returning public_slug \gset
insert into event_sides (event_id, label) select id, '신랑' from events;
reset role;

set role service_role;
select submit_contribution(:'public_slug', (select id from event_sides limit 1), '김하객', 100000, '팀 일동', '축하해', 'iphash') as r \gset
reset role;
select :'r'::jsonb ->> 'claim_token' as tok, :'r'::jsonb ->> 'id' as cid \gset

-- anon cannot insert / call submit
set role anon;
select get_public_event(:'public_slug') ->> 'title' as public_title;
do $$ begin perform public.submit_contribution('x', null, 'a', 1, null, null, 'i'); raise exception 'should fail'; exception when insufficient_privilege then raise notice 'anon submit blocked ok'; end $$;
select count(*) as anon_sees_contribs from contributions;
reset role;

-- other user can't see
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as stranger_sees from contributions;
do $$ begin perform public.set_contribution_status((select id from public.contributions limit 1), 'confirmed'); exception when others then raise notice 'stranger status: %', sqlerrm; end $$;
reset role;

-- guest claims, then owner confirms
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select claim_contribution(:'cid'::uuid, :'tok');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select set_contribution_status(:'cid'::uuid, 'confirmed');
do $$ begin update public.contributions set status='reported'; raise exception 'should fail'; exception when insufficient_privilege then raise notice 'direct status update blocked ok'; end $$;
select direction, amount, event_date, counterpart_name from ledger_entries;
insert into notifications_sent (event_id, recipient_name, history) select id, '김하객', '[{"direction":"received","amount":100000}]' from events returning token \gset
reset role;
select owner_id, direction, counterpart_name, event_date from ledger_entries order by direction;
set role anon; select get_invitation(:'token') ->> 'sender_name' as inv_sender; reset role;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111', false);
set role authenticated; select set_contribution_status(:'cid'::uuid, 'reported'); reset role;
select count(*) as ledger_after_revert from ledger_entries;
-- rate limit
set role service_role;
do $$ declare i int; begin for i in 1..12 loop perform public.submit_contribution((select public_slug from public.events limit 1), null, 'x', 1000, null, null, 'spam'); end loop; exception when others then raise notice 'rate limit hit at %: %', i, sqlerrm; end $$;

-- 달력: 받은 알림 저장 (가입한 하객 22…가 주최자 11…의 알림을 저장)
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select save_invitation_to_calendar(:'token') is not null as saved;
select save_invitation_to_calendar(:'token') is not null as saved_again_idempotent;
select count(*) as my_calendar_items, max(counterpart_name) as from_whom from calendar_items;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as stranger_calendar_items from calendar_items;
reset role;

-- 측별 코드: 공개 페이지에 code 노출, 행사 안에서 유일
set role anon;
select jsonb_array_length(get_public_event(:'public_slug') -> 'sides') as sides,
       length(get_public_event(:'public_slug') -> 'sides' -> 0 ->> 'code') as code_len;
reset role;
