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
-- 하객 장부는 주최 측 확인 전에 바로 생긴다
select count(*) as guest_given_before_confirm_1 from ledger_entries where direction = 'given';
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select set_contribution_status(:'cid'::uuid, 'confirmed');
do $$ begin update public.contributions set status='reported'; raise exception 'should fail'; exception when insufficient_privilege then raise notice 'direct status update blocked ok'; end $$;
select direction, amount, event_date, counterpart_name from ledger_entries;
-- 연동 안 된 회원에게는 앱 알림을 못 보낸다 (이름만 적은 기록은 된다)
insert into notifications_sent (event_id, recipient_name) select id, '김하객' from events;
do $$ begin
  insert into public.notifications_sent (event_id, recipient_name, recipient_profile_id) select id, '김하객', '22222222-2222-2222-2222-222222222222' from public.events;
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'blocked ok: notify_unlinked_member'; end $$;
reset role;
select set_pair_link('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', true);
select linked('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111') as pair_linked_both_ways;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111', false);
set role authenticated;
insert into notifications_sent (event_id, recipient_name, recipient_profile_id, side_id)
  select e.id, '김하객', '22222222-2222-2222-2222-222222222222', (select s.id from event_sides s where s.event_id = e.id limit 1) from events e returning id as inbox_id \gset
reset role;
select owner_id, direction, counterpart_name, event_date from ledger_entries order by direction;
select count(*) as per_person_link_funcs_0 from pg_proc where proname in ('get_invitation', 'save_invitation_to_calendar');
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111', false);
set role authenticated; select set_contribution_status(:'cid'::uuid, 'reported'); reset role;
select count(*) filter (where direction = 'received') as host_after_revert_0, count(*) filter (where direction = 'given') as guest_kept_after_revert_1 from ledger_entries;
-- rate limit
set role service_role;
do $$ declare i int; begin for i in 1..12 loop perform public.submit_contribution((select public_slug from public.events limit 1), null, 'x', 1000, null, null, 'spam'); end loop; exception when others then raise notice 'rate limit hit at %: %', i, sqlerrm; end $$;

-- 달력: 받은 알림 저장 (가입한 하객 22…가 주최자 11…의 알림을 저장)
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select inbox_unread_count() as unread_1;
select sender_name is not null as inbox_has_sender, side_code is not null as inbox_has_side, saved as saved_before from get_my_inbox();
select save_inbox_to_calendar(:'inbox_id') is not null as saved;
select save_inbox_to_calendar(:'inbox_id') is not null as saved_again_idempotent;
select saved as inbox_saved_after from get_my_inbox();
select mark_inbox_read(); select inbox_unread_count() as unread_0;
select count(*) as my_calendar_items, max(counterpart_name) as from_whom from calendar_items;
do $$ begin perform 1 from public.notifications_sent; raise notice 'recipient direct rows: %', (select count(*) from public.notifications_sent); end $$;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as stranger_calendar_items from calendar_items;
select count(*) as stranger_inbox_0 from get_my_inbox();
do $$ begin
  perform public.save_inbox_to_calendar((select id from public.notifications_sent limit 1));
  raise exception 'should fail';
exception when others then raise notice 'stranger cannot save inbox: %', sqlerrm; end $$;
reset role;
-- 아래 '번호로 서로 찾기' 시험을 위해 연동을 지운다
delete from ledger_link_consents;

-- 측별 코드: 공개 페이지에 code 노출, 행사 안에서 유일
set role anon;
select jsonb_array_length(get_public_event(:'public_slug') -> 'sides') as sides,
       length(get_public_event(:'public_slug') -> 'sides' -> 0 ->> 'code') as code_len;
reset role;

-- ── 공동 관리: 주최자(11)가 만든 행사에 신부(33)가 초대 링크로 참여해 자기 계좌를 추가
select join_token as jt from events limit 1 \gset
set role anon; select get_join_info(:'jt') ->> 'title' as join_title; reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as before_join_sees_events from events;
-- 참여는 요청만: 주인이 수락하기 전에는 아무것도 못 본다
select join_event(:'jt') as join_status_pending;
select count(*) as pending_sees_events_0 from events;
select count(*) as pending_members_0 from get_event_members((select e.id from events e limit 1));
reset role;
-- 주인(11)이 수락 (기본 권한: 정보·알림·계좌 추가, 계좌 정보 수정은 꺼짐)
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) filter (where status = 'pending') as owner_sees_request_1 from get_event_members((select id from events limit 1));
select approve_member((select id from events limit 1), '33333333-3333-3333-3333-333333333333');
reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as after_join_sees_events, count(*) filter (where true) from events;
insert into event_sides (event_id, label, bank_name, account_number, owner_profile_id)
  select id, '신부', '예시은행', '111', auth.uid() from events returning id as bride_side \gset
-- 계좌 정보 수정 권한이 없으면 남의 계좌(신랑)는 못 고친다
update event_sides set account_holder = '김민수(수정)' where label = '신랑';
select count(*) as no_perm_cannot_edit_owner_side_0 from event_sides where account_holder = '김민수(수정)';
-- 자기 계좌는 고칠 수 있다
update event_sides set account_number = '112' where id = :'bride_side';
reset role;
-- 주인이 '계좌 정보 수정'을 켜 주면 고칠 수 있고, 바뀐 기록이 남는다
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select approve_member((select id from events limit 1), '33333333-3333-3333-3333-333333333333', p_accounts => true);
reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
update event_sides set account_holder = '김민수(수정)' where label = '신랑';
select count(*) = 1 as cohost_with_perm_can_edit_owner_side from event_sides where account_holder = '김민수(수정)';
select string_agg(side_label, ',' order by side_label) as side_changes_logged from event_side_changes;
do $$ begin
  insert into public.event_side_changes (event_id, side_label) select id, '가짜' from public.events;
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'direct side change log blocked ok'; end $$;
do $$ begin
  update public.event_members set can_edit_accounts = true;
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'member cannot change own perms ok'; end $$;
-- 하지만 신랑 계좌를 자기 것으로 가져올 수는 없음
do $$ begin
  update public.event_sides set owner_profile_id = auth.uid() where label = '신랑';
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'cohost cannot take over owner side ok'; end $$;
do $$ begin
  delete from public.event_sides where label = '신랑';
  if not exists (select 1 from public.event_sides where label = '신랑') then raise exception 'cohost deleted owner side!'; end if;
  raise notice 'cohost cannot delete owner side ok';
end $$;
do $$ begin
  insert into public.event_sides (event_id, label, owner_profile_id) select id, 'x', '11111111-1111-1111-1111-111111111111' from public.events;
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'cohost cannot create side for others ok'; end $$;
update events set venue_name = '신부가 고친 장소';
select count(*) = 1 as cohost_can_edit_event from events where venue_name = '신부가 고친 장소';
do $$ begin
  delete from public.events;
  if not exists (select 1 from public.events) then raise exception 'cohost deleted event!'; end if;
  raise notice 'cohost cannot delete event ok';
end $$;
reset role;
-- 하객이 신부 계좌로 기록 → 신부만(+주인) 보고 확인, 장부는 신부 장부로
set role service_role;
select submit_contribution(:'public_slug', :'bride_side'::uuid, '신부친구', 70000, null, null, 'ipB') ->> 'id' as bcid \gset
reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as bride_sees_contribs from contributions;
select set_contribution_status(:'bcid'::uuid, 'confirmed');
select counterpart_name, direction, amount from ledger_entries;
-- 신부도 알림 보내기 가능, 보낸 사람 이름은 신부
insert into notifications_sent (event_id, recipient_name) select id, '신부지인' from events;
reset role;
-- 신랑(최초 등록자)은 신부 계좌 내역·신부가 보낸 알림을 못 본다
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) as owner_sees_contribs_only_own_1 from contributions;
select count(*) filter (where recipient_name = '신부지인') as owner_sees_bride_notifications_0 from notifications_sent;
do $$ begin
  perform public.set_contribution_status((select id from public.contributions where guest_name = '신부친구'), 'reported');
  raise exception 'should fail';
exception when others then raise notice 'owner cannot reconcile bride side: %', sqlerrm; end $$;
-- 신랑이 혼자 등록한 '신부 부모' 계좌를 신부에게 넘기기
insert into event_sides (event_id, label) select id, '신부 부모' from events returning id as bp_side \gset
select owner_profile_id = auth.uid() as creator_is_manager from event_sides where id = :'bp_side';
update event_sides set owner_profile_id = '33333333-3333-3333-3333-333333333333' where id = :'bp_side';
do $$ begin
  update public.event_sides set owner_profile_id = '22222222-2222-2222-2222-222222222222' where label = '신랑';
  raise exception 'should fail';
exception when others then raise notice 'cannot hand over to non-member ok: %', sqlerrm; end $$;
select count(*) as members from get_event_members((select id from events limit 1));
select rotate_join_token((select id from events limit 1)) <> :'jt' as rotated;
-- 신부의 알림 권한을 끄면 알림을 못 보낸다
select approve_member((select id from events limit 1), '33333333-3333-3333-3333-333333333333', p_notify => false);
reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
do $$ begin
  insert into public.notifications_sent (event_id, recipient_name) select id, '권한없음' from public.events;
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'notify without perm blocked ok'; end $$;
reset role;
-- 만료된 초대 링크로는 요청할 수 없다
update events set join_token_expires_at = now() - interval '1 day';
select join_token as jt2 from events limit 1 \gset
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select (get_join_info(:'jt2') ->> 'expired')::boolean as link_expired;
select set_config('test.jt2', :'jt2', false) is not null as jt2_set;
do $$ begin
  perform public.join_event(current_setting('test.jt2'));
  raise exception 'should fail';
exception when sqlstate '22023' then raise notice 'expired join blocked ok'; end $$;
reset role;
update events set join_token_expires_at = now() + interval '7 days';

-- 다녀온 일정 → 장부 (하객 22…가 저장한 일정)
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select record_calendar_gift((select id from calendar_items limit 1), 100000) is not null as gift_recorded;
select record_calendar_gift((select id from calendar_items limit 1), 999) = (select ledger_entry_id from calendar_items limit 1) as gift_idempotent;
-- 위에서 연동을 지웠으므로(84줄) 보낸 사람(11)과 잇지 않는다: 연동된 사이일 때만 잇는다 (20261208000000)
select counterpart_profile_id is null as unlinked_sender_not_linked, amount, direction, event_date is not null as has_date
  from ledger_entries where id = (select ledger_entry_id from calendar_items limit 1);
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
do $$ begin
  perform public.record_calendar_gift((select id from public.calendar_items limit 1), 1);
  raise exception 'should fail';
exception when others then raise notice 'stranger cannot record: %', sqlerrm; end $$;
reset role;

-- 대표 사진: 구성원은 자기 행사 폴더에만 올리고, 하객 페이지에는 행사 시작 뒤에만 나온다
select id as ev_id, public_slug as ev_slug from events limit 1 \gset
update events set starts_at = now() + interval '30 days';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into storage.objects (bucket_id, name) values ('event-photos', :'ev_id' || '/a.jpg');
select count(*) as member_photo_uploaded from storage.objects;
update events set cover_photo_path = id::text || '/a.jpg', thanks_message = '감사합니다';
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select set_config('test.ev', :'ev_id', false);
do $$ begin
  insert into storage.objects (bucket_id, name) values ('event-photos', current_setting('test.ev') || '/x.jpg');
  raise exception 'should fail';
exception when others then raise notice 'non-member upload blocked: %', sqlerrm; end $$;
do $$ begin
  insert into storage.objects (bucket_id, name) values ('event-photos', 'not-a-uuid/x.jpg');
  raise exception 'should fail';
exception when others then raise notice 'bad folder blocked: %', sqlerrm; end $$;
reset role;
set role anon;
select (get_public_event(:'ev_slug') ->> 'title') is not null as found, get_public_event(:'ev_slug') ->> 'cover_photo_path' is null as hidden_before_event;
reset role;
update events set starts_at = now() - interval '1 day';
set role anon;
select get_public_event(:'ev_slug') ->> 'thanks_message' as shown_after_event;
reset role;
do $$ begin
  update public.events set cover_photo_path = 'other/a.jpg';
  raise exception 'should fail';
exception when others then raise notice 'path outside event folder blocked: %', sqlerrm; end $$;

-- 장부 사진: 그 결혼식에 낸 하객(22…)의 장부에만, 다른 사람에게는 없음
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) as guest_ledger_photos, max(cover_photo_path) like '%/a.jpg' as is_event_cover from get_my_ledger_photos();
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as other_ledger_photos_0 from get_my_ledger_photos();
reset role;

-- 하객 본인 메모: 본인만 읽고, 주최 측(33…, 행사 멤버)은 못 읽는다. 장부 '냄' 기록에 붙는다.
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select set_my_event_note(:'ev_slug', '예식장 주차장 불편, 지하철 추천');
select get_my_event_note(:'ev_slug') as my_note;
select count(*) as guest_ledger_notes from get_my_ledger_notes();
do $$ begin
  insert into public.guest_event_notes (profile_id, event_id, note) values (auth.uid(), current_setting('test.ev')::uuid, 'x');
  raise exception 'should fail';
exception when others then raise notice 'direct note insert blocked: %', sqlerrm; end $$;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as host_sees_guest_notes_0 from guest_event_notes;
select get_my_event_note(:'ev_slug') is null as host_note_null;
select count(*) as host_ledger_notes_0 from get_my_ledger_notes();
reset role;
set role anon;
do $$ begin perform public.set_my_event_note('x', 'y'); raise exception 'should fail'; exception when others then raise notice 'anon note blocked: %', sqlerrm; end $$;
reset role;
-- 직접 전달(봉투) 기록
set role service_role;
select (submit_contribution(:'ev_slug', null, '봉투하객', 50000, null, null, 'iphash-ip', 'in_person') ->> 'id') as ip_id \gset
reset role;
select method as handed_method from contributions where id = :'ip_id';

-- 전화번호 연결: 양쪽 모두 '번호로 서로 찾기'를 켰을 때만 요청, 받은 사람이 사람별로 허락
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount)
  values (auth.uid(), '신부', '01055556666', 'given', 50000) returning id as pl_id \gset
do $$ begin
  perform 1 from public.ledger_link_consents;
  raise exception 'should fail';
exception when others then raise notice 'owner cannot read consents: %', sqlerrm; end $$;
reset role;
-- 33…(신부) 가입·인증. 아무도 켜지 않음 → 요청 없음
update auth.users set phone = '821055556666', phone_confirmed_at = now() where id = '33333333-3333-3333-3333-333333333333';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as no_request_when_both_off from get_my_link_requests();
-- 신부만 켬 → 여전히 없음 (하객이 안 켬)
select set_phone_matching(true, '이지은');
select count(*) as no_request_when_owner_off from get_my_link_requests();
-- 하객도 켬 → 신부에게 요청 (이름만)
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select set_phone_matching(true, '하객김');
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select owner_name, status from get_my_link_requests();
reset role;
select counterpart_profile_id is null as not_linked_before_accept from ledger_entries where id = :'pl_id';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select decide_link_request('22222222-2222-2222-2222-222222222222', true);
reset role;
select counterpart_profile_id = '33333333-3333-3333-3333-333333333333' as linked_after_accept from ledger_entries where id = :'pl_id';
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount)
  values (auth.uid(), '신부', '01055556666', 'received', 1000) returning (counterpart_profile_id is not null)::text as later_linked \gset
select :'later_linked' as later_entry_linked_after_accept;
update ledger_entries set counterpart_phone = '01099998888' where id = :'pl_id';
select counterpart_profile_id is null as unlinked_after_number_fix from ledger_entries where id = :'pl_id';
-- 11…(주최자)은 인증됐지만 끈 상태 → 하객이 번호를 적어도 요청 없음
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount)
  values (auth.uid(), '주최자', '01012345678', 'given', 30000) returning (counterpart_profile_id is null)::text as pend \gset
select :'pend' as not_linked_when_target_off;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) as no_request_target_off from get_my_link_requests();
-- 주최자가 켜면 그때 요청이 생기고, 거절하면 연결 없음
select set_phone_matching(true);
select owner_name, status from get_my_link_requests();
select decide_link_request('22222222-2222-2222-2222-222222222222', false);
-- 하객이 끄면 대기 요청은 지워진다 (거절·허락은 유지)
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) as linked_to_decliner_0 from ledger_entries where counterpart_profile_id = '11111111-1111-1111-1111-111111111111' and counterpart_phone = '01012345678';
do $$ begin
  insert into public.ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), 'x', '010-1234', 'given', 1);
  raise exception 'should fail';
exception when others then raise notice 'bad phone rejected: %', sqlerrm; end $$;
do $$ begin
  perform public.decide_link_request('11111111-1111-1111-1111-111111111111', true);
  raise exception 'should fail';
exception when others then raise notice 'cannot decide others request: %', sqlerrm; end $$;
do $$ begin
  update public.profiles set phone_matching = true where id = auth.uid();
  if not found then raise notice 'direct update affected 0 rows'; end if;
exception when others then raise notice 'direct update of phone_matching blocked: %', sqlerrm; end $$;
reset role;

-- IP 해시 7일 뒤 삭제 (service_role만)
update contributions set created_at = now() - interval '8 days' where id = (select id from contributions where ip_hash is not null limit 1);
set role service_role;
select purge_old_ip_hashes() >= 1 as purged_old;
reset role;
select count(*) as old_ip_hash_left_0 from contributions where ip_hash is not null and created_at < now() - interval '7 days';
set role authenticated;
do $$ begin perform public.purge_old_ip_hashes(); raise exception 'should fail'; exception when insufficient_privilege then raise notice 'user purge blocked ok'; end $$;
reset role;

-- 기억이 흐린 기록: 날짜 정확도·확인 필요
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_date, date_precision, needs_check)
  values (auth.uid(), '정우성', 'given', null, '2019-01-01', 'year', true) returning date_precision, needs_check;
do $$ begin
  insert into public.ledger_entries (owner_id, counterpart_name, direction, date_precision) values (auth.uid(), 'x', 'given', 'week');
  raise exception 'should fail';
exception when check_violation then raise notice 'bad precision rejected ok'; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
do $$ begin
  insert into public.ledger_entries (owner_id, counterpart_name, direction) values (auth.uid(), 'x', 'given');
  raise exception 'should fail';
exception when check_violation then raise notice 'empty amount without needs_check rejected ok'; end $$;
reset role;

-- 받은 기록 확인: 주최 측 메모·지우기(되돌리기). 하객과 다른 측 관리자는 못 본다
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select set_contribution_status(:'cid'::uuid, 'confirmed');
select set_contribution_note(:'cid'::uuid, '통장에 김하객 이름으로 들어옴');
select note as host_note from contribution_reviews where contribution_id = :'cid';
do $$ begin
  insert into public.contribution_reviews (contribution_id, note) values ((select id from public.contributions limit 1), 'x');
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'direct review insert blocked ok'; end $$;
select remove_contribution(:'cid'::uuid, 'duplicate');
select count(*) as host_received_after_remove_0 from ledger_entries where contribution_id = :'cid' and direction = 'received';
do $$ begin
  perform public.set_contribution_status((select contribution_id from public.contribution_reviews where removed_at is not null limit 1), 'confirmed');
  raise exception 'should fail';
exception when invalid_parameter_value then raise notice 'confirm removed blocked ok'; end $$;
do $$ begin
  perform public.remove_contribution((select contribution_id from public.contribution_reviews limit 1), 'whatever');
  raise exception 'should fail';
exception when invalid_parameter_value then raise notice 'bad remove reason blocked ok'; end $$;
reset role;
select count(*) as guest_given_kept_after_remove_1 from ledger_entries where contribution_id = :'cid' and direction = 'given';
-- 하객(가져간 사람)은 메모·지움 표시를 못 읽고 못 쓴다
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) as guest_sees_own_contribution_1 from contributions where id = :'cid';
select count(*) as guest_sees_reviews_0 from contribution_reviews;
do $$ begin
  perform public.set_contribution_note((select id from public.contributions limit 1), 'x');
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'guest note blocked ok'; end $$;
-- 다른 측(신부) 관리자도 못 본다
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as other_side_sees_reviews_0 from contribution_reviews where contribution_id = :'cid';
do $$ begin
  perform public.restore_contribution((select id from public.contributions where guest_name = '김하객'));
  raise exception 'should fail';
exception when others then raise notice 'other side restore blocked: %', sqlerrm; end $$;
-- 되돌리면 확인된 기록은 장부로 돌아온다
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select restore_contribution(:'cid'::uuid);
select count(*) as host_received_after_restore_1 from ledger_entries where contribution_id = :'cid' and direction = 'received';
select removed_at is null as restored, note as note_kept from contribution_reviews where contribution_id = :'cid';
reset role;

-- 알림 설정: 본인만, 허용된 값만
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into reminder_prefs (user_id, dday_offsets, annual_offsets) values (auth.uid(), '{30,1}', '{0}') returning dday_offsets, annual_offsets;
insert into calendar_items (owner_id, title, starts_at) values (auth.uid(), '할머니 기일', '2025-03-01') returning id as rem_item \gset
insert into reminder_overrides (owner_id, target_kind, target_id, annual_offsets) values (auth.uid(), 'item', :'rem_item', '{}');
do $$ begin
  insert into public.reminder_prefs (user_id, dday_offsets) values ('11111111-1111-1111-1111-111111111111', '{7}');
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'other user prefs blocked ok'; end $$;
do $$ begin
  update public.reminder_prefs set dday_offsets = '{5}' where user_id = auth.uid();
  raise exception 'should fail';
exception when check_violation then raise notice 'bad offset rejected ok'; end $$;
-- 음력 매년 알림: 칸은 기본값(null) 그대로 두고 음력만 켤 수 있다. 남의 것은 못 바꾼다
update reminder_overrides set lunar = true, annual_offsets = null where target_id = :'rem_item' returning lunar as lunar_on, annual_offsets is null as lunar_only_offsets_null;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
with u as (update reminder_overrides set lunar = false returning 1) select count(*) as others_update_lunar_0 from u;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as others_see_prefs_0 from reminder_prefs;
select count(*) as others_see_overrides_0 from reminder_overrides;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
delete from calendar_items where id = :'rem_item';
select count(*) as override_cleaned_0 from reminder_overrides;
reset role;

-- 지인 경조사 적기: 일정 + 장부 '냄'을 한 번에
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select add_calendar_item('박지훈님 결혼식', '박지훈', 'wedding', 'celebration', now() - interval '1 day', true, null, '동기', true, 'transfer', null, 100000) as going_paid \gset
select c.ledger_entry_id is not null as linked, l.direction, l.amount, l.method, l.counterpart_name
  from calendar_items c join ledger_entries l on l.id = c.ledger_entry_id where c.id = :'going_paid';
-- 미정: 일정만
select add_calendar_item('최민준님 돌잔치', '최민준', 'first_birthday', 'celebration', now() + interval '10 days', true) as going_plain \gset
select ledger_entry_id is null as not_linked_ok from calendar_items where id = :'going_plain';
-- 미리 이체는 된다
select add_calendar_item('이영희님 결혼식', '이영희', 'wedding', 'celebration', now() + interval '10 days', true, null, null, true, 'transfer', null, 50000) is not null as future_transfer_ok;
-- 기타: 방법은 비우고 메모로
select add_calendar_item('정민님 결혼식', '정민', 'wedding', 'celebration', now() - interval '2 days', true, null, null, true, null, '동생 편에 전달', 50000) as going_other \gset
select l.method is null as other_method_null, l.method_note from calendar_items c join ledger_entries l on l.id = c.ledger_entry_id where c.id = :'going_other';
-- 냈다는데 금액·선물 없음 → 실패, 일정도 남지 않는다
do $$ begin
  perform public.add_calendar_item('금액없음', '금액없음', 'wedding', 'celebration', now(), true, null, null, true, 'transfer', null, null);
  raise exception 'should fail';
exception when invalid_parameter_value then raise notice 'amount required ok'; end $$;
select count(*) as half_saved_0 from calendar_items where title = '금액없음';
-- 앞으로 있을 일정에 직접 전달·기타 → 실패
do $$ begin
  perform public.add_calendar_item('미래직접', '미래직접', 'wedding', 'celebration', now() + interval '10 days', true, null, null, true, 'in_person', null, 50000);
  raise exception 'should fail';
exception when invalid_parameter_value then raise notice 'in_person future blocked ok'; end $$;
do $$ begin
  perform public.add_calendar_item('미래기타', '미래기타', 'wedding', 'celebration', now() + interval '10 days', true, null, null, true, null, '부탁', 50000);
  raise exception 'should fail';
exception when invalid_parameter_value then raise notice 'other future blocked ok'; end $$;
-- 선물은 전한 방법을 남기지 않는다
select add_calendar_item('이영희님 장례식', '이영희', 'funeral', 'condolence', now() - interval '1 day', true, null, null, true, 'transfer', null, null, '근조화환') as going_gift \gset
select l.gift_note, l.method is null as gift_method_null from calendar_items c join ledger_entries l on l.id = c.ledger_entry_id where c.id = :'going_gift';
-- 남의 것은 못 본다
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as others_see_going_0 from calendar_items where id = :'going_paid';
reset role;

-- 지인 목록: 기록이 들어오면 지인이 자동으로 생기고 연결된다
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) as entries_without_contact_0 from ledger_entries where contact_id is null;
insert into ledger_entries (owner_id, counterpart_name, direction, amount, group_label) values (auth.uid(), '한동이', 'given', 50000, '회사');
insert into ledger_entries (owner_id, counterpart_name, direction, amount, group_label) values (auth.uid(), '한동이', 'received', 70000, '회사');
insert into ledger_entries (owner_id, counterpart_name, direction, amount, group_label) values (auth.uid(), '한동이', 'given', 30000, '친척');
-- 번호 없으면 이름·관계가 같아도 묶지 않는다 (합치기는 사용자가)
select count(distinct contact_id) as same_name_no_phone_separate_3 from ledger_entries where counterpart_name = '한동이';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '전화친구', '01033332222', 'given', 50000);
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '전화친구(새이름)', '01033332222', 'given', 50000);
-- 번호가 같은데 이름이 다르면 합치지 않고 따로 + '같은 번호' 표시 (사용자가 정한다)
select count(distinct contact_id) as same_phone_diff_name_2 from ledger_entries where counterpart_phone = '01033332222';
select k.same_phone_as = (select contact_id from ledger_entries where counterpart_name = '전화친구') as flagged_same_phone
  from ledger_entries l join contacts k on k.id = l.contact_id where l.counterpart_name = '전화친구(새이름)';
select same_phone_name as people_shows_same_phone from my_people(p_q => '새이름');
-- 번호도 이름도 같으면 같은 사람 (지인 이름을 고쳐도 그 번호로 적었던 이름이면 이어진다)
update contacts set name = '전화친구 대리' where id = (select contact_id from ledger_entries where counterpart_name = '전화친구');
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '전화친구', '01033332222', 'received', 30000);
select count(distinct contact_id) as same_phone_same_name_joined_1 from ledger_entries where counterpart_name = '전화친구';
-- 같은 번호·다른 이름이 또 오면 표시된 그 지인에게 (지인이 계속 늘지 않는다)
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '전화친구(새이름)', '01033332222', 'received', 10000);
select count(distinct contact_id) as same_phone_still_2 from ledger_entries where counterpart_phone = '01033332222';
-- 합치기 + 메모: 누구를(이름·관계) 언제 왜. 표시는 지워진다
select contact_id as sp_keep from ledger_entries where counterpart_name = '전화친구' limit 1 \gset
select contact_id as sp_other from ledger_entries where counterpart_name = '전화친구(새이름)' limit 1 \gset
select merge_contacts(:'sp_keep', array[:'sp_other'::uuid], '  개명하심  ');
select merged_name, note as merge_note from contact_merges where contact_id = :'sp_keep';
select count(distinct contact_id) as after_merge_1 from ledger_entries where counterpart_phone = '01033332222';
-- 메모 없이도 합칠 수 있다. 합친 기록은 본인만 본다
select count(*) as merge_log_mine_1 from contact_merges;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as others_merge_log_0 from contact_merges;
do $$ begin
  insert into public.contact_merges (owner_id, contact_id, merged_name) values ('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'x');
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'others merge log insert blocked ok'; end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
-- 이름이 같아도 번호가 다르면 다른 사람
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '번호동명', '01044445555', 'given', 50000);
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '번호동명', '01066667777', 'given', 50000);
select count(distinct contact_id) as same_name_diff_phone_2 from ledger_entries where counterpart_name = '번호동명';
-- 지인을 골라 적으면(contact_id) 그 지인으로
insert into ledger_entries (owner_id, counterpart_name, direction, amount, contact_id)
  select auth.uid(), '번호동명', 'received', 30000, contact_id from ledger_entries where counterpart_phone = '01044445555';
select count(*) as picked_contact_kept_2 from ledger_entries where contact_id = (select contact_id from ledger_entries where counterpart_phone = '01044445555');
-- 이름 고치기·알림 제외
update contacts set name = '한동이 과장', notify_excluded = true
 where id = (select contact_id from ledger_entries where counterpart_name = '한동이' and direction = 'received') returning id as c_company \gset
select contact_id as c_company2 from ledger_entries where counterpart_name = '한동이' and group_label = '회사' and direction = 'given' \gset
select contact_id as c_family from ledger_entries where counterpart_name = '한동이' and group_label = '친척' \gset
-- 합치기(사용자가 같은 분이라고 정함): 기록이 옮겨지고, 알림 제외는 유지
select merge_contacts(:'c_family', array[:'c_company', :'c_company2']::uuid[]);
select count(*) as merged_entries_3, bool_and(contact_id = :'c_family') as all_moved from ledger_entries where counterpart_name = '한동이';
select notify_excluded as merged_excluded_kept, count(*) over () as one_left from contacts where id = :'c_family';
select count(*) as merged_gone_0 from contacts where id = :'c_company';
-- 삭제: 기록 남기기 → 연결만 끊김
select id as c_phone from contacts where name = '전화친구 대리' \gset
select delete_contact(:'c_phone', false);
select count(*) as kept_entries_4, bool_and(contact_id is null) as unlinked from ledger_entries where counterpart_phone = '01033332222';
-- 삭제: 기록까지
select delete_contact(:'c_family', true);
select count(*) as deleted_entries_0 from ledger_entries where counterpart_name = '한동이';
-- 남의 지인: 안 보이고, 합치기·삭제·연결 모두 막힌다
insert into ledger_entries (owner_id, counterpart_name, direction, amount) values (auth.uid(), '비밀친구', 'given', 10000) returning contact_id as c_secret \gset
select set_config('test.c_secret', :'c_secret', false);
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select count(*) as others_see_contacts_0 from contacts where owner_id = '22222222-2222-2222-2222-222222222222';
do $$ begin perform public.delete_contact(current_setting('test.c_secret')::uuid, true); raise exception 'should fail'; exception when no_data_found then raise notice 'others delete contact blocked ok'; end $$;
insert into ledger_entries (owner_id, counterpart_name, direction, amount) values (auth.uid(), '내기록', 'given', 1000) returning id as e_mine \gset
do $$ begin update public.ledger_entries set contact_id = current_setting('test.c_secret')::uuid where counterpart_name = '내기록'; raise exception 'should fail'; exception when foreign_key_violation then raise notice 'attach to others contact blocked ok'; end $$;
do $$ begin perform public.merge_contacts((select contact_id from public.ledger_entries where counterpart_name = '내기록'), array[current_setting('test.c_secret')::uuid]); raise exception 'should fail'; exception when no_data_found then raise notice 'others merge blocked ok'; end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) as secret_still_there_1 from contacts where id = :'c_secret';
reset role;

-- 받은 기록은 내 경조사에 속한다 (event_id)
select id as my_event from events where owner_id = '11111111-1111-1111-1111-111111111111' order by created_at limit 1 \gset
select set_config('test.my_event', :'my_event', false);
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_id) values (auth.uid(), '옛하객', 'received', 50000, :'my_event') returning event_id is not null as received_in_event_ok;
do $$ begin
  insert into public.ledger_entries (owner_id, counterpart_name, direction, amount, event_id) values (auth.uid(), '낸기록', 'given', 50000, current_setting('test.my_event')::uuid);
  raise exception 'should fail';
exception when invalid_parameter_value then raise notice 'given with event blocked ok'; end $$;
-- 하객 신고를 확인하면 받은 기록이 그 행사에 자동으로 붙는다
select set_contribution_status(:'cid'::uuid, 'confirmed');
select event_id = :'my_event'::uuid as contribution_event_filled from ledger_entries where contribution_id = :'cid' and direction = 'received';
-- 관리하지 않는 행사에는 못 붙인다
-- 공동 관리자(33…)는 붙일 수 있다 (기록은 자기 장부에만)
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_id) values (auth.uid(), '공동관리 하객', 'received', 30000, :'my_event') returning event_id is not null as cohost_event_ok;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) as owner_cannot_see_cohost_entry_0 from ledger_entries where counterpart_name = '공동관리 하객';
-- 하객(22…)은 관리하지 않으므로 막힌다
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  insert into public.ledger_entries (owner_id, counterpart_name, direction, amount, event_id) values (auth.uid(), '남의행사', 'received', 1000, current_setting('test.my_event')::uuid);
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'others event blocked ok'; end $$;
insert into ledger_entries (owner_id, counterpart_name, direction, amount) values (auth.uid(), '내기록2', 'received', 1000);
do $$ begin
  update public.ledger_entries set event_id = current_setting('test.my_event')::uuid where counterpart_name = '내기록2';
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'others event update blocked ok'; end $$;
reset role;

-- 지인 경조사 적기 = 지인 등록 (calendar_items.contact_id, add_calendar_item의 지인·관계)
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select add_calendar_item('한지인님 결혼식', '한지인', 'wedding', 'celebration', now() + interval '20 days', true, p_group_label => '교회') as gc_item1 \gset
select c.contact_id is not null as going_contact_made, k.group_label from calendar_items c join contacts k on k.id = c.contact_id where c.id = :'gc_item1';
-- 고르지 않고 같은 이름·관계로 또 적으면 새 지인 (이름만으로 묶지 않는다)
select add_calendar_item('한지인님 집들이', '한지인', 'other', 'celebration', now() + interval '100 days', true, p_group_label => '교회') as gc_item_sep \gset
select count(*) as same_name_not_merged_2 from contacts where name = '한지인';
-- 지인 목록에서 골라 적으면(돌잔치) 같은 지인
select contact_id as gc_contact from calendar_items where id = :'gc_item1' \gset
select add_calendar_item('한지인님 돌잔치', '한지인', 'first_birthday', 'celebration', now() + interval '200 days', true, p_contact_id => :'gc_contact', p_group_label => '교회') as gc_item2 \gset
select (select contact_id from calendar_items where id = :'gc_item1') = (select contact_id from calendar_items where id = :'gc_item2') as two_events_one_contact;
-- 목록에서 고르고 관계를 바꾸면 그 지인의 관계가 바뀌고, 마음 전달 장부도 그 지인으로
select add_calendar_item('한지인님 집들이', '한지인', 'other', 'celebration', now() - interval '1 day', true, null, null, true, 'transfer', null, 30000,
  p_contact_id => :'gc_contact', p_group_label => '교회 청년부') as gc_item3 \gset
select group_label as picked_group_changed from contacts where id = :'gc_contact';
select l.contact_id = :'gc_contact'::uuid as gift_on_picked_contact from calendar_items c join ledger_entries l on l.id = c.ledger_entry_id where c.id = :'gc_item3';
-- 일정만 적었던 것에 나중에 마음 적기: 일정의 지인으로
select record_calendar_gift(:'gc_item2'::uuid, 50000) as gc_gift \gset
select contact_id = :'gc_contact'::uuid as later_gift_same_contact from ledger_entries where id = :'gc_gift';
-- 남의 지인은 고를 수 없다
select set_config('test.gc_contact', :'gc_contact', false);
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  perform public.add_calendar_item('남의지인', '한지인', 'wedding', 'celebration', now(), true, p_contact_id => current_setting('test.gc_contact')::uuid);
  raise exception 'should fail';
exception when no_data_found then raise notice 'others contact blocked ok'; end $$;
-- 합치면 일정도 옮겨진다
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select add_calendar_item('한 지인님 회갑', '한 지인', 'other', 'celebration', now() + interval '30 days', true) as gc_item4 \gset
select contact_id as gc_other from calendar_items where id = :'gc_item4' \gset
select merge_contacts(:'gc_contact', array[:'gc_other'::uuid]);
select contact_id = :'gc_contact'::uuid as merged_calendar_moved from calendar_items where id = :'gc_item4';
reset role;

-- 관계 목록: 내 지인의 관계만, 중복 없이
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) filter (where g = '교회 청년부') as my_group_once, count(*) = count(distinct g) as no_dupes from my_contact_groups() g;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) filter (where g = '교회 청년부') as others_group_hidden_0 from my_contact_groups() g;
reset role;

-- 사람별 요약 한 쪽씩 (my_people): 장부 전체를 받지 않고 지인 30명과 요약만
reset role;
insert into auth.users (id, raw_user_meta_data) values ('44444444-4444-4444-4444-444444444444', '{"nickname":"요약"}');
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
-- 요약가는 번호가 있어 한 사람 (번호 없는 같은 이름은 묶지 않으므로)
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount, event_date, group_label) values (auth.uid(), '요약가', '01077770000', 'given', 50000, '2020-03-01', '회사');
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount, event_date, group_label) values (auth.uid(), '요약가', '01077770000', 'given', 100000, '2024-05-01', '회사');
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount, event_date, group_label) values (auth.uid(), '요약가', '01077770000', 'received', 30000, '2023-01-01', '회사');
insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_date, group_label) values (auth.uid(), '요약나', 'received', 70000, '2015-01-01', null);
select name, given_count = 2 and given_sum = 150000 and received_count = 1 and received_sum = 30000 as sums_ok,
       last_given_date = '2024-05-01' and last_amount = 100000 as last_ok
  from my_people() where name = '요약가';
-- 이름순 · 쪽 나누기
select string_agg(name, ',') as page1 from my_people(p_limit => 1);
select string_agg(name, ',') as page2 from my_people(p_offset => 1, p_limit => 1);
-- 검색(이름·관계) · 관계 · 최근 5년(요약나는 2015년이라 빠짐) · 준 사람 먼저
select count(*) as search_by_group_1 from my_people(p_q => '회사');
select count(*) as group_filter_1 from my_people(p_group => '회사');
select string_agg(name, ',') as recent5_only_ga from my_people(p_filter => 'recent5');
select string_agg(name, ',' order by 1) is not null as given_order_ok, (array_agg(name))[1] = '요약가' as given_first from my_people(p_order => 'given');
-- 알림 제외 거르기 · 숫자
update contacts set notify_excluded = true where name = '요약나';
select count(*) as excluded_1 from my_people(p_filter => 'excluded');
select count(*) as notify_1 from my_people(p_filter => 'notify');
select sum(n) as total_2, sum(excluded_n) as excluded_count_1 from my_people_counts();
-- 한 번에 최대 100명
select count(*) <= 100 as limit_capped from my_people(p_limit => 100000);
-- 남의 지인·장부는 보이지 않는다
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) as others_people_hidden_0 from my_people(p_q => '요약');
reset role;

-- 권한 규칙 속도: 모든 정책의 auth.uid()가 (select auth.uid())로 감싸져 있다 (쿼리마다 한 번만 부른다)
select count(*) as unwrapped_uid_policies_0 from pg_policies
 where schemaname = 'public'
   and (replace(coalesce(qual, ''), '( SELECT auth.uid() AS uid)', '') like '%auth.uid()%'
        or replace(coalesce(with_check, ''), '( SELECT auth.uid() AS uid)', '') like '%auth.uid()%');
select count(*) >= 15 as wrapped_policies_many from pg_policies where schemaname = 'public' and (qual like '%SELECT auth.uid()%' or with_check like '%SELECT auth.uid()%');

-- 로그인하지 않은 사용자(anon)는 공개 페이지용 함수만 부를 수 있다 (Supabase는 새 함수에 anon 실행 권한을 자동으로 준다)
select coalesce(string_agg(p.proname, ','), '') as anon_exec_only_public
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'rls_auto_enable' and has_function_privilege('anon', p.oid, 'execute');

-- 알릴 분 고르기: 관계별 + 최종 명단은 서버에서 (장부 전체를 받지 않는다)
reset role;
insert into auth.users (id, raw_user_meta_data) values ('55555555-5555-5555-5555-555555555555', '{"nickname":"알림"}');
set role authenticated; set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount, group_label, event_date) values (auth.uid(), '회사갑', '01055550001', 'given', 50000, '회사', '2025-01-01');
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount, group_label, event_date) values (auth.uid(), '회사갑', '01055550001', 'received', 70000, '회사', '2026-01-01');
insert into ledger_entries (owner_id, counterpart_name, direction, amount, group_label) values (auth.uid(), '회사을', 'given', 30000, '회사');
insert into ledger_entries (owner_id, counterpart_name, direction, amount, group_label) values (auth.uid(), '회사병', 'given', 30000, '회사');
insert into ledger_entries (owner_id, counterpart_name, direction, amount, group_label) values (auth.uid(), '회사제외', 'given', 30000, '회사');
insert into ledger_entries (owner_id, counterpart_name, direction, amount) values (auth.uid(), '무관계갑', 'given', 10000);
insert into ledger_entries (owner_id, counterpart_name, direction, amount) values (auth.uid(), '무관계을', 'given', 10000);
update contacts set notify_excluded = true where name = '회사제외';
-- 관계 없는 분만 ('')
select count(*) as no_group_2 from my_people(p_group => '', p_filter => 'notify');
-- 회사 전체(알림 제외 빠짐) - 회사병 + 무관계갑 = 3명
select contact_id as n_byeong from ledger_entries where counterpart_name = '회사병' \gset
select contact_id as n_mu from ledger_entries where counterpart_name = '무관계갑' \gset
select string_agg(name, ',' order by name) as recipients, max(total) as total_3
  from notify_recipients(array['회사'], array[:'n_mu'::uuid], array[:'n_byeong'::uuid]);
-- 이력 최근 3건까지, 최신 것 먼저 · 번호
select jsonb_array_length(history) as history_2, history->0->>'direction' = 'received' as newest_first, phone as phone_kept
  from notify_recipients(array['회사']) where name = '회사갑';
-- 관계 없음 전체 = 2명 · 1000명씩
select count(*) as all_none_2 from notify_recipients(array['']);
select count(*) as offset_page_1 from notify_recipients(array['회사', ''], p_offset => 4);
-- 지난번 보낸 명단: 번호로 잇고, 번호 없이 보낸 이름은 그 이름이 한 분일 때만
insert into events (owner_id, type, mode, title, starts_at) values (auth.uid(), 'funeral', 'condolence', '지난 부고', '2025-01-01 00:30+09') returning id as n_ev \gset
insert into notifications_sent (event_id, recipient_name, recipient_phone) values (:'n_ev', '이름바뀜', '01055550001');
insert into notifications_sent (event_id, recipient_name) values (:'n_ev', '무관계을');
insert into notifications_sent (event_id, recipient_name) values (:'n_ev', '없는사람');
select string_agg(k.name, ',' order by k.name) as prev_matched from prev_notify_contacts(:'n_ev') p join contacts k on k.id = p.id;
insert into ledger_entries (owner_id, counterpart_name, direction, amount) values (auth.uid(), '무관계을', 'given', 5000);
select count(*) as prev_same_name_skipped_1 from prev_notify_contacts(:'n_ev');
-- 남의 것은 안 보인다
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) as others_recipients_0 from notify_recipients(array['회사', '']) where name like '회사%' or name like '무관계%';
select count(*) as others_prev_0 from prev_notify_contacts(:'n_ev');
reset role;

-- 지인 요약: 마지막 기록의 행사 종류
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount, event_date, event_type) values (auth.uid(), '요약가', '01077770000', 'given', 50000, '2026-11-01', 'funeral');
select last_event_type as last_type_funeral from my_people() where name = '요약가';
reset role;

-- 장부 '기타' 행사 이름: other일 때만, 20자까지
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_type, custom_type) values (auth.uid(), '집들이손님', 'given', 30000, 'other', '집들이');
select custom_type as custom_type_saved from ledger_entries where counterpart_name = '집들이손님';
do $$ begin
  insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_type, custom_type) values (auth.uid(), '잘못', 'given', 1, 'wedding', '집들이');
  raise exception 'custom_type on non-other should fail';
exception when check_violation then raise notice 'blocked ok: custom_type_needs_other'; end $$;
do $$ begin
  insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_type, custom_type) values (auth.uid(), '잘못', 'given', 1, 'other', repeat('가', 21));
  raise exception 'custom_type too long should fail';
exception when check_violation then raise notice 'blocked ok: custom_type_len'; end $$;
reset role;

-- 연동 범위: '모두'면 묻지 않고 연동, 받은 기록으로는 요청이 생기지 않는다, 연동은 두 사람 사이 한 번
insert into auth.users (id, raw_user_meta_data) values ('66666666-6666-6666-6666-666666666666', '{"nickname":"모두"}'), ('77777777-7777-7777-7777-777777777777', '{"nickname":"골라"}');
update auth.users set phone = '821066660000', phone_confirmed_at = now() where id = '66666666-6666-6666-6666-666666666666';
update auth.users set phone = '821077770000', phone_confirmed_at = now() where id = '77777777-7777-7777-7777-777777777777';
set role authenticated; set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select set_link_scope('pick', '골라');
-- 받은 기록(내 경조사 하객)에 번호를 적어도 요청은 생기지 않는다
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '모두', '01066660000', 'received', 10000);
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select set_link_scope('all', '모두');
select count(*) as no_request_from_received_0 from get_my_link_requests();
-- 보낸 기록이면: 받는 쪽이 '모두' → 바로 연동
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '모두', '01066660000', 'given', 50000)
  returning (counterpart_profile_id = '66666666-6666-6666-6666-666666666666')::text as auto_linked \gset
select :'auto_linked' as all_scope_auto_linked;
select count(*) filter (where counterpart_profile_id is not null) as received_row_linked_too from ledger_entries where counterpart_phone = '01066660000';
-- 반대쪽(66이 77 번호를 적음)도 다시 묻지 않고 이어진다
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
insert into ledger_entries (owner_id, counterpart_name, counterpart_phone, direction, amount) values (auth.uid(), '골라', '01077770000', 'given', 30000)
  returning (counterpart_profile_id = '77777777-7777-7777-7777-777777777777')::text as rev \gset
select :'rev' as reverse_linked_without_asking;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select count(*) as pick_no_extra_request_0 from get_my_link_requests() where status = 'pending';
-- 연동 해제(한 번)면 양쪽 모두 끊긴다
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select decide_link_request('77777777-7777-7777-7777-777777777777', false);
reset role;
select count(*) as unlinked_both_ways_0 from ledger_entries
 where (owner_id = '66666666-6666-6666-6666-666666666666' and counterpart_profile_id = '77777777-7777-7777-7777-777777777777')
    or (owner_id = '77777777-7777-7777-7777-777777777777' and counterpart_profile_id = '66666666-6666-6666-6666-666666666666');
set role authenticated; set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$ begin perform public.set_link_scope('maybe'); raise exception 'should fail';
exception when sqlstate '22023' then raise notice 'blocked ok: bad_scope'; end $$;
do $$ begin perform public.set_pair_link(auth.uid(), '77777777-7777-7777-7777-777777777777', true); raise exception 'should fail';
exception when insufficient_privilege then raise notice 'blocked ok: set_pair_link_internal'; end $$;
reset role;

-- 다녀온 곳 금액: 장부는 '알림 보낸 사람'(공동 관리자 포함)과, 연동된 사이일 때만 잇는다
reset role;
insert into auth.users (id, raw_user_meta_data) values
 ('88888888-8888-8888-8888-888888888888', '{"nickname":"등록자"}'),
 ('99999999-9999-9999-9999-999999999999', '{"nickname":"공동관리"}'),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"nickname":"받는분"}');
insert into events (owner_id, type, mode, title, starts_at) values ('88888888-8888-8888-8888-888888888888', 'wedding', 'celebration', '보낸 사람 시험', '2027-01-01 12:00+09') returning id as gs_ev \gset
select set_pair_link('99999999-9999-9999-9999-999999999999', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
insert into notifications_sent (event_id, recipient_name, recipient_profile_id, created_by) values
 (:'gs_ev', '받는분', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '99999999-9999-9999-9999-999999999999') returning id as gs_n1 \gset
insert into notifications_sent (event_id, recipient_name, recipient_profile_id, created_by) values
 (:'gs_ev', '받는분', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '88888888-8888-8888-8888-888888888888') returning id as gs_n2 \gset
insert into calendar_items (owner_id, title, starts_at, notification_id) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '공동관리자가 보낸 알림', '2027-01-01 12:00+09', :'gs_n1') returning id as gs_i1 \gset
insert into calendar_items (owner_id, title, starts_at, notification_id) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '연동 안 된 사람이 보낸 알림', '2027-01-01 12:00+09', :'gs_n2') returning id as gs_i2 \gset
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select record_calendar_gift(:'gs_i1'::uuid, 50000) as gs_l1 \gset
select record_calendar_gift(:'gs_i2'::uuid, 30000) as gs_l2 \gset
select counterpart_profile_id = '99999999-9999-9999-9999-999999999999' as gift_linked_to_sender_cohost from ledger_entries where id = :'gs_l1';
select counterpart_profile_id is null as gift_not_linked_when_unlinked from ledger_entries where id = :'gs_l2';
reset role;

-- 한 해 정리: 내 장부만 요약 (남의 기록은 안 섞임), anon은 못 부른다 / 감사 인사 체크는 내 기록만
reset role;
insert into ledger_entries (owner_id, counterpart_name, direction, amount, event_type, event_date, gift_note) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '해정리', 'given', 70000, 'wedding', '2025-03-01', null),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '해정리', 'given', null, 'wedding', '2025-04-01', '화환'),
 ('99999999-9999-9999-9999-999999999999', '남의기록', 'given', 999999, 'wedding', '2025-03-01', null);
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select amount_sum as yearly_sum_70000, n as yearly_n_2, unknown_n as yearly_unknown_1
  from my_ledger_yearly() where year = 2025 and direction = 'given' and event_type = 'wedding';
update ledger_entries set thanked_at = now() where counterpart_name = '남의기록';
reset role;
select count(*) as thanked_others_blocked_0 from ledger_entries where counterpart_name = '남의기록' and thanked_at is not null;
set role anon;
do $$ begin perform public.my_ledger_yearly(); raise exception 'should fail';
exception when insufficient_privilege then raise notice 'blocked ok: anon_yearly'; end $$;
reset role;

-- 행사 지우기: 주최 측 받은 마음은 지우고, 하객 보낸 마음·일정·메모는 남기고 '주최 측 삭제' 표시. 남의 행사는 못 지운다
reset role;
insert into events (owner_id, type, mode, title, starts_at) values ('88888888-8888-8888-8888-888888888888', 'wedding', 'celebration', '지울 행사', '2026-12-01 12:00+09') returning id as del_ev, public_slug as del_slug \gset
insert into contributions (event_id, guest_name, guest_profile_id, amount) values (:'del_ev', '받는분', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 50000) returning id as del_c \gset
select apply_contribution_to_ledgers(:'del_c');
insert into guest_event_notes (profile_id, event_id, note) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', :'del_ev', '주차 힘듦');
insert into calendar_items (owner_id, title, starts_at, event_slug) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '지울 행사', '2026-12-01 12:00+09', :'del_slug') returning id as del_item \gset
select count(*) as del_received_before_1 from ledger_entries where event_id = :'del_ev' and direction = 'received';
set role authenticated; set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
delete from events where id = :'del_ev';
reset role;
select count(*) as del_others_blocked_1 from events where id = :'del_ev';
set role authenticated; set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
delete from events where id = :'del_ev';
reset role;
select count(*) as del_event_gone_0 from events where id = :'del_ev';
select count(*) as del_received_gone_0 from ledger_entries where owner_id = '88888888-8888-8888-8888-888888888888' and counterpart_name = '받는분' and amount = 50000;
select count(*) as del_guest_kept_1 from ledger_entries where owner_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and direction = 'given' and amount = 50000 and host_deleted_at is not null and memo like '%[행사 메모] 주차 힘듦%';
select count(*) as del_item_marked_1 from calendar_items where id = :'del_item' and host_deleted_at is not null and memo is null;
select count(*) as del_notes_gone_0 from guest_event_notes where event_id = :'del_ev';

-- 기기 기록 옮기기: 기기가 만든 id로 넣고, 다시 넣어도(끊겨서 재시도) 중복이 안 생긴다. 번호 있는 기록은 서버가 지인을 정한다. 남의 id로는 못 넣는다
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
insert into contacts (id, owner_id, name) values ('0e000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '번호없는분') on conflict (id) do nothing;
insert into ledger_entries (id, owner_id, direction, counterpart_name, amount, contact_id) values
 ('0e000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'given', '번호없는분', 30000, '0e000000-0000-4000-8000-000000000001'),
 ('0e000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'given', '번호있는분', 50000, null)
 on conflict (id) do nothing;
update ledger_entries set counterpart_phone = '01077778888' where id = '0e000000-0000-4000-8000-000000000003';
insert into ledger_entries (id, owner_id, direction, counterpart_name, amount, contact_id) values
 ('0e000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'given', '번호없는분', 30000, '0e000000-0000-4000-8000-000000000001')
 on conflict (id) do nothing;
insert into calendar_items (id, owner_id, title, starts_at, ledger_entry_id, contact_id) values
 ('0e000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '번호없는분님 결혼식', '2026-11-01 12:00+09', '0e000000-0000-4000-8000-000000000002', '0e000000-0000-4000-8000-000000000001')
 on conflict (id) do nothing;
select count(*) as move_retry_no_dup_1 from ledger_entries where id = '0e000000-0000-4000-8000-000000000002';
select count(*) as move_contact_kept_1 from ledger_entries where id = '0e000000-0000-4000-8000-000000000002' and contact_id = '0e000000-0000-4000-8000-000000000001';
select (contact_id is not null) as move_phone_contact_set from ledger_entries where id = '0e000000-0000-4000-8000-000000000003';
select count(*) as move_item_linked_1 from calendar_items where id = '0e000000-0000-4000-8000-000000000004' and ledger_entry_id = '0e000000-0000-4000-8000-000000000002';
do $$ begin
  insert into ledger_entries (id, owner_id, direction, counterpart_name, amount) values
   ('0e000000-0000-4000-8000-000000000005', '99999999-9999-9999-9999-999999999999', 'given', '남의장부', 1000);
  raise exception 'should fail';
exception when insufficient_privilege then raise notice 'blocked ok: move_into_others_ledger'; end $$;
reset role;

-- 내 카테고리: 내 것만 보이고·쓰인다, 남의 카테고리를 가리킬 수 없다, 이름 바꾸기·합치기가 기록 표시 이름까지 바꾼다, 한 해 정리는 카테고리별
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
insert into categories (owner_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '생일') returning id as cat_a \gset
insert into categories (owner_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'birthday') returning id as cat_b \gset
insert into ledger_entries (owner_id, direction, counterpart_name, amount, event_type, custom_type, category_id, event_date) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'given', '카테고리분', 30000, 'other', '생일', :'cat_a', '2024-05-01'),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'given', '카테고리분', 20000, 'other', 'birthday', :'cat_b', '2024-06-01');
insert into calendar_items (owner_id, title, counterpart_name, event_type, starts_at, category_id) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '카테고리분님 birthday', '카테고리분', 'other', '2027-06-01 12:00+09', :'cat_b') returning id as cat_item \gset
reset role;
set role authenticated; set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select count(*) as cat_others_hidden_0 from categories where owner_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
reset role;
select set_config('cat.a', :'cat_a', false);
-- 직접 확인: 남의 카테고리 id를 알아도 못 가리킨다
set role authenticated; set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$ begin
  insert into ledger_entries (owner_id, direction, counterpart_name, amount, event_type, category_id) values
   ('99999999-9999-9999-9999-999999999999', 'given', '남의카테고리', 1000, 'other', current_setting('cat.a')::uuid);
  raise exception 'should fail';
exception when no_data_found then raise notice 'blocked ok: cat_known_id_reference'; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select n as cat_yearly_split_1 from my_ledger_yearly() where year = 2024 and event_type = 'other' and custom_type = '생일';
update categories set name = '생신' where id = :'cat_a';
select count(*) as cat_rename_follows_1 from ledger_entries where category_id = :'cat_a' and custom_type = '생신';
select merge_categories(:'cat_a', :'cat_b');
select count(*) as cat_merged_2 from ledger_entries where category_id = :'cat_a' and custom_type = '생신';
select count(*) as cat_item_title_1 from calendar_items where id = :'cat_item' and category_id = :'cat_a' and title = '카테고리분님 생신';
select count(*) as cat_other_gone_0 from categories where id = :'cat_b';
reset role;

-- 계정 삭제(탈퇴): 본인 것만 지워지고, 하객으로 남긴 기록은 주최 측에 남으며 연결만 끊긴다
insert into auth.users (id, raw_user_meta_data) values
 ('d1000000-0000-4000-8000-000000000001', '{"nickname":"탈퇴주최"}'),
 ('d2000000-0000-4000-8000-000000000002', '{"nickname":"탈퇴하객"}');
set role authenticated; set request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000001';
insert into events (owner_id, type, mode, title, starts_at) values (auth.uid(), 'wedding', 'celebration', '탈퇴 시험 결혼식', '2027-05-01 12:00+09') returning id as del_ev, public_slug as del_slug \gset
insert into event_sides (event_id, label) values (:'del_ev', '신랑') returning id as del_side \gset
reset role;
set role service_role;
select submit_contribution(:'del_slug', :'del_side', '탈퇴하객', 50000, null, null, 'iphash-del') as dr \gset
reset role;
select :'dr'::jsonb ->> 'claim_token' as dtok, :'dr'::jsonb ->> 'id' as dcid \gset
set role authenticated; set request.jwt.claim.sub = 'd2000000-0000-4000-8000-000000000002';
select claim_contribution(:'dcid'::uuid, :'dtok');
set request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000001';
select set_contribution_status(:'dcid'::uuid, 'confirmed');
reset role;
select count(*) as before_ledger_others from ledger_entries where owner_id not in ('d1000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000002') \gset
-- 하객 탈퇴
set role authenticated; set request.jwt.claim.sub = 'd2000000-0000-4000-8000-000000000002';
select delete_my_account();
reset role;
select count(*) as del_guest_profile_gone_0 from profiles where id = 'd2000000-0000-4000-8000-000000000002';
select count(*) as del_guest_ledger_gone_0 from ledger_entries where owner_id = 'd2000000-0000-4000-8000-000000000002';
select count(*) as del_contrib_kept_unlinked_1 from contributions where id = :'dcid' and guest_profile_id is null;
select count(*) as del_host_received_kept_1 from ledger_entries where owner_id = 'd1000000-0000-4000-8000-000000000001' and direction = 'received';
-- 주최 탈퇴: 내가 만든 행사와 그 기록이 지워진다
set role authenticated; set request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000001';
select delete_my_account();
reset role;
select count(*) as del_host_event_gone_0 from events where id = :'del_ev';
select count(*) as del_host_contrib_gone_0 from contributions where id = :'dcid';
select count(*) as del_host_ledger_gone_0 from ledger_entries where owner_id = 'd1000000-0000-4000-8000-000000000001';
select (count(*) = :before_ledger_others) as del_others_untouched from ledger_entries where owner_id not in ('d1000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000002');
set role anon;
do $$ begin perform public.delete_my_account(); raise exception 'should fail'; exception when insufficient_privilege then raise notice 'blocked ok: anon_delete_account'; end $$;
reset role;
