import type { ReconcileData, Review } from '../pages/host/ReconcilePage';
import { kstDateKey, type CalendarItem, type Contribution, type EventSide, type Invitation, type LedgerEntry, type PublicEvent } from '@onday/shared';

/**
 * 미리보기용 예시 데이터. Supabase가 연결되지 않은 배포(GitHub Pages 등)에서
 * /e/demo, /e/demo-funeral, /i/demo, /i/demo-funeral 로 화면 흐름을 볼 수 있게 한다.
 * 실제 저장은 일어나지 않는다.
 */
const wedding: PublicEvent = {
  slug: 'demo',
  type: 'wedding',
  custom_type: null,
  mode: 'celebration',
  title: '김민수 ♥ 이지은 결혼식',
  starts_at: '2027-05-01T03:30:00Z',
  venue_name: '예시웨딩홀 3층 그랜드홀',
  venue_address: '서울 강남구 테헤란로 1',
  map_url: null,
  detail_url: 'https://example.com/',  // 예시: 실제로는 주최자가 넣은 모바일 청첩장 주소
  sides: [
    { id: 'd1', code: 'gr', label: '신랑', bank_name: '예시은행', account_number: '000-0000-0000', account_holder: '김민수', toss_link: null, kakaopay_link: null },
    { id: 'd2', code: 'br', label: '신부', bank_name: '예시은행', account_number: '111-1111-1111', account_holder: '이지은', toss_link: null, kakaopay_link: null },
    { id: 'd3', code: 'grp', label: '신랑 부모', bank_name: '예시은행', account_number: '222-2222-2222', account_holder: '김철수', toss_link: null, kakaopay_link: null },
    { id: 'd4', code: 'brp', label: '신부 부모', bank_name: '예시은행', account_number: '333-3333-3333', account_holder: '이영희', toss_link: null, kakaopay_link: null },
  ],
};

const funeral: PublicEvent = {
  slug: 'demo-funeral',
  type: 'funeral',
  custom_type: null,
  mode: 'condolence',
  title: '故 김영수님 빈소',
  starts_at: '2027-05-01T03:30:00Z',
  venue_name: '예시병원 장례식장 3호실',
  venue_address: '서울 종로구 예시로 1',
  map_url: null,
  detail_url: 'https://example.com/',
  sides: [{ id: 'd5', code: 'sj', label: '상주', bank_name: '예시은행', account_number: '444-4444-4444', account_holder: '김철수', toss_link: null, kakaopay_link: null }],
};

/** 행사가 끝난 뒤의 하객 화면 (대표 사진 + 감사 인사) */
const weddingAfter: PublicEvent = {
  ...wedding,
  slug: 'demo-after',
  starts_at: new Date(Date.now() - 2 * 86400000).toISOString(),
  cover_photo_path: 'demo/wedding-cover.svg',
  thanks_message: '바쁘신 중에도 함께해 주셔서 감사합니다. 보내 주신 마음 잊지 않고 잘 살겠습니다.',
};

export const DEMO_EVENTS: Record<string, PublicEvent> = { demo: wedding, 'demo-funeral': funeral, 'demo-after': weddingAfter };

export const DEMO_INVITATIONS: Record<string, Invitation> = {
  demo: {
    event: wedding,
    sender_name: '김민수',
    recipient_name: '박지훈',
    history: [
      { direction: 'received', amount: 100000, gift_note: null, event_type: 'wedding', event_date: '2023-05-01' },
      { direction: 'given', amount: 50000, gift_note: null, event_type: 'first_birthday', event_date: '2021-03-01' },
    ],
  },
  'demo-funeral': {
    event: funeral,
    sender_name: '김철수',
    recipient_name: '박지훈',
    history: [{ direction: 'received', amount: 50000, gift_note: null, event_type: 'funeral', event_date: '2022-09-10' }],
  },
};

export const isDemoSlug = (slug: string) => slug in DEMO_EVENTS;

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
const L = (id: string, name: string, group: string | null, direction: 'given' | 'received', amount: number, type: LedgerEntry['event_type'], years: number): LedgerEntry => ({
  id, owner_id: 'demo-owner', counterpart_name: name, counterpart_phone: null, counterpart_profile_id: null, direction, amount, gift_note: null,
  event_type: type, event_date: kstDateKey(daysAgo(years * 365)), date_precision: 'day', needs_check: false, memo: null, contribution_id: null, group_label: group, method: null, method_note: null, contact_id: null, event_id: null, created_at: '',
});

/** 예시 장부: 이름 고르기·동명이인 구분을 보여 주기 위한 데이터 */
// 같은 사람은 번호로 이어진다 (번호가 같으면 이름이 달라도 같은 사람). 번호는 예시용 가짜
const P = (e: LedgerEntry, phone: string): LedgerEntry => ({ ...e, counterpart_phone: phone });
export const DEMO_LEDGER: LedgerEntry[] = [
  P(L('l1', '김민수', '회사', 'given', 100000, 'wedding', 2), '01000000001'),
  L('l2', '김민수', '대학 동기', 'received', 50000, 'first_birthday', 4),
  P(L('l3', '박지훈', '회사', 'given', 50000, 'wedding', 1), '01000000002'),
  P(L('l4', '최수진', '친척', 'received', 100000, 'wedding', 6), '01000000003'),
  // 주고받은 흐름 (사람별 보기 예시)
  P(L('l6', '김민수', '회사', 'received', 50000, 'first_birthday', 5), '01000000001'),
  P(L('l7', '박지훈', '회사', 'received', 100000, 'wedding', 3), '01000000002'),
  { ...P(L('l8', '박지훈', '회사', 'given', 100000, 'funeral', 0.5), '01000000002'), memo: '부친상, 회사 조의금과 별도' },
  P(L('l9', '최수진', '친척', 'given', 100000, 'first_birthday', 2), '01000000003'),
  // 번호는 같은데 이름이 다름 (개명했을 수도, 다른 분일 수도) → 자동으로 합치지 않고 지인 탭에서 확인
  P(L('l10', '최슬기', '친척', 'given', 50000, 'first_birthday', 0.3), '01000000003'),
  // 기억이 흐린 기록: 결혼식 다녀온 것만 기억남
  { ...L('l5', '정우성', '고등학교 동창', 'given', 0, 'wedding', 7), amount: null, event_date: `${new Date().getFullYear() - 7}-01-01`, date_precision: 'year', needs_check: true },
];

/**
 * 예시: 내 결혼식(demo) 하객 1000명. 나눠 받기(30건씩)·서버 요약이 실제로 보이게 일부러 많이 넣는다.
 * 파일에 1000줄을 쓰지 않고 실행할 때 만든다 (번들 크기 거의 그대로). 매번 같은 결과.
 * 이름 800가지 × 관계 6가지로 1000명이 모두 다른 사람 (같은 이름은 관계가 달라 동명이인)
 */
const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const GIVEN = ['민준', '서연', '도윤', '하은', '시우', '지우', '주원', '서윤', '예준', '지민', '현우', '수빈', '지호', '채원', '건우', '다은', '우진', '소윤', '선우', '예린', '연우', '지아', '유준', '하린', '정우', '수아', '승현', '은서', '준혁', '가은', '태윤', '나연', '동현', '유나', '재원', '서현', '민재', '윤서', '성민', '혜원'];
const GUEST_GROUPS = ['신랑 회사', '신랑 친구', '신부 회사', '신부 친구', '친척', null];
const GUEST_AMOUNTS = [50000, 50000, 100000, 100000, 100000, 150000, 200000, 300000];
export const DEMO_GUESTS: LedgerEntry[] = Array.from({ length: 1000 }, (_, i) => ({
  ...L(`g${i}`, SURNAMES[i % SURNAMES.length]! + GIVEN[Math.floor(i / SURNAMES.length) % GIVEN.length]!, GUEST_GROUPS[i % GUEST_GROUPS.length]!, 'received', GUEST_AMOUNTS[(i * 5) % GUEST_AMOUNTS.length]!, 'wedding', 0),
  event_date: '2027-05-01',
  event_id: 'demo',
  created_at: new Date(Date.UTC(2027, 4, 1, 3) + i * 1000).toISOString(),
}));
/**
 * 동명다인: 이름도 관계도 같고 번호도 없는 서로 다른 하객 (실제 방명록에 흔하다).
 * 번호가 없으면 프로그램은 묶지 않는다 → 지인 탭에 따로 나오고, 같은 분이면 사용자가 합친다.
 */
const SAME = (id: string, name: string, group: string | null, amount: number, sec: number): LedgerEntry => ({
  ...L(id, name, group, 'received', amount, 'wedding', 0),
  event_date: '2027-05-01',
  event_id: 'demo',
  created_at: new Date(Date.UTC(2027, 4, 1, 4) + sec * 1000).toISOString(),
});
DEMO_GUESTS.push(
  SAME('s1', '김민준', '신랑 친구', 50000, 1),
  SAME('s2', '김민준', '신랑 친구', 50000, 2),
  SAME('s3', '김민준', '신랑 친구', 100000, 3),
  SAME('s4', '이서연', null, 100000, 4),
  SAME('s5', '이서연', null, 100000, 5),
  SAME('s6', '박지호', '친척', 50000, 6),
  SAME('s7', '박지호', '친척', 50000, 7),
);
DEMO_LEDGER.push(...DEMO_GUESTS);
/** 예시: 받은 기록 (내 경조사 화면) */
export const DEMO_RECEIVED: LedgerEntry[] = DEMO_LEDGER.filter((e) => e.direction === 'received');

const C = (id: string, title: string, name: string, type: CalendarItem['event_type'], mode: CalendarItem['mode'], days: number): CalendarItem => ({
  id, owner_id: 'demo-owner', title, event_type: type, mode, starts_at: daysAgo(days).toISOString(), all_day: false, venue_name: null,
  counterpart_name: name, memo: null, notification_id: null, event_slug: null, ledger_entry_id: null, followup_dismissed: false, contact_id: null, created_at: '',
});

/** 예시: 지난 지인 경조사 중 마음 기록이 없는 일정 (id는 알림 예시 lib/reminders의 일정과 같게) */
export const DEMO_FOLLOWUPS: CalendarItem[] = [
  C('f6', '최수진님 결혼식', '최수진', 'wedding', 'celebration', 1),
  C('f2', '이영희님 부친상', '이영희', 'funeral', 'condolence', 3),
];

/** 예시: 내가 낸 결혼식(박지훈)에 주최 측이 올린 대표 사진 */
export const DEMO_LEDGER_PHOTOS: Record<string, string> = { l3: 'demo/wedding-cover.svg' };
/** 하객 본인만 보는 메모 (그 행사 화면에서 남긴 것) */
export const DEMO_LEDGER_NOTES: Record<string, string> = { l3: '주차장 좁음. 다음엔 지하철 2번 출구로' };

/** 받은 기록 확인 화면 예시: 신랑 계좌 관리자로 본 화면 (중복·안 들어옴 사례 포함) */
export function demoReconcile(id: string): ReconcileData {
  const pub = DEMO_EVENTS[id] ?? wedding;
  const sides: EventSide[] = pub.sides.map((s, i) => ({ ...s, event_id: id, sort_order: i, owner_profile_id: i === 0 ? 'demo-owner' : null }));
  const side = sides[0]!;
  const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
  const C = (cid: string, name: string, amount: number, min: number, extra: Partial<Contribution> = {}): Contribution => ({
    id: cid, event_id: id, side_id: side.id, guest_name: name, guest_profile_id: null, amount, memo: null, message: null,
    status: 'reported', source: 'qr', method: 'transfer', created_at: ago(min), confirmed_at: null, ...extra,
  });
  const list: Contribution[] = [
    C('c1', '박지훈', 100000, 30, { message: '결혼 진심으로 축하해!' }),
    C('c2', '최수진', 50000, 95),
    C('c3', '최수진', 50000, 92, { memo: '회사 동기' }),
    C('c4', '김영자', 300000, 200, { method: 'in_person', memo: '이모' }),
    C('c5', '정다은', 100000, 600, { status: 'confirmed', confirmed_at: ago(500) }),
    C('c6', '김*호', 50000, 700, { status: 'unmatched', source: 'manual', confirmed_at: ago(700), memo: '입금자명만 보임' }),
    C('c7', '홍길동', 30000, 800),
  ];
  const reviews: Record<string, Review> = {
    c5: { note: '12/3 통장 확인', removed_reason: null },
    c7: { note: '통장에 없음. 나중에 물어보기', removed_reason: 'not_received' },
  };
  const event = { ...pub, id, owner_id: 'demo-owner', public_slug: pub.slug, join_token: 'demo', cover_photo_path: null, thanks_message: null, created_at: ago(10000) };
  return { event, sides, list, reviews, mySides: [side] };
}
