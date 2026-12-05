import type { Invitation, PublicEvent } from '@onday/shared';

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

export const DEMO_EVENTS: Record<string, PublicEvent> = { demo: wedding, 'demo-funeral': funeral };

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
