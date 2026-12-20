/**
 * DB 행 타입. supabase/migrations 의 스키마와 손으로 맞춘다.
 * 스키마가 커지면 `supabase gen types typescript`로 생성한 타입으로 바꾼다.
 */
import type { EventMode, EventType } from './events.ts';

export type ContributionStatus = 'reported' | 'confirmed' | 'unmatched';
export type ContributionSource = 'qr' | 'manual' | 'reception';
export type LedgerDirection = 'given' | 'received';
export type NotifyChannel = 'share_link' | 'push' | 'alimtalk' | 'sms';

export interface Profile {
  id: string;
  name: string | null;
  phone: string | null;
  phone_verified: boolean;
  /** 번호로 서로 찾기. null = 아직 안 정함(꺼짐과 같음). 양쪽 모두 true일 때만 연결 요청이 생긴다 */
  phone_matching: boolean | null;
  /** 번호로 연동: none 알리지 않음 · all 모두 · pick 골라서. null = 아직 안 정함 */
  link_scope?: 'none' | 'all' | 'pick' | null;
  created_at: string;
}

export interface OndayEvent {
  id: string;
  owner_id: string;
  type: EventType;
  custom_type: string | null;
  mode: EventMode;
  title: string;
  starts_at: string;
  venue_name: string | null;
  venue_address: string | null;
  map_url: string | null;
  detail_url: string | null;
  public_slug: string;
  /** 공동 관리자 초대 링크 토큰 (/host/join/:token) */
  join_token: string;
  /** 대표 사진 (Storage event-photos 버킷 경로). 행사 뒤 하객 페이지에 보인다 */
  cover_photo_path: string | null;
  /** 대표 사진과 함께 보이는 감사 인사 */
  thanks_message: string | null;
  created_at: string;
}

export interface EventSide {
  id: string;
  event_id: string;
  /** 측별 QR용 짧은 코드 (/e/:slug?s=:code) */
  code: string;
  label: string;
  sort_order: number;
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  toss_link: string | null;
  kakaopay_link: string | null;
  owner_profile_id: string | null;
}

export interface Contribution {
  id: string;
  event_id: string;
  side_id: string | null;
  guest_name: string;
  guest_profile_id: string | null;
  amount: number;
  memo: string | null;
  message: string | null;
  status: ContributionStatus;
  source: ContributionSource;
  /** 계좌이체 / 봉투 직접 전달 */
  method: ContributionMethod;
  created_at: string;
  confirmed_at: string | null;
}

export type ContributionMethod = 'transfer' | 'in_person';

export interface LedgerEntry {
  id: string;
  owner_id: string;
  counterpart_name: string;
  counterpart_phone: string | null;
  counterpart_profile_id: string | null;
  direction: LedgerDirection;
  amount: number | null;
  gift_note: string | null;
  event_type: EventType | null;
  /** event_type이 other일 때 적은 행사 이름 (예: 집들이). 카테고리를 고르면 그 이름 */
  custom_type?: string | null;
  /** 내 카테고리 (기타일 때) */
  category_id?: string | null;
  event_date: string | null;
  /** event_date를 어디까지 믿을 수 있는지. month·year면 그달 1일·그해 1월 1일로 저장 */
  date_precision: DatePrecision;
  /** 기억이 흐려 나중에 확인할 기록 */
  needs_check: boolean;
  memo: string | null;
  contribution_id: string | null;
  group_label: string | null;
  /** 전한 방법 (계좌 이체 / 직접 전달). null = 모름·해당 없음·기타(method_note) */
  method: ContributionMethod | null;
  /** 전한 방법 '기타'일 때 적은 말 (예: 동생 편에 전달) */
  method_note: string | null;
  /** 지인 목록의 사람 (contacts). 새 기록은 DB가 자동으로 연결한다. null = 지인을 지우고 기록만 남김 */
  contact_id: string | null;
  /** 받은 기록이 속한 내 경조사. 낸 기록은 null (사람이 단위) */
  event_id: string | null;
  /** 받은 기록에 감사 인사를 한 때. null = 아직 (내 장부라 나만 본다) */
  thanked_at?: string | null;
  /** 주최 측이 행사를 지운 때 (하객 쪽 기록은 남고 표시만) */
  host_deleted_at?: string | null;
  created_at: string;
}

/** 지인 목록: 장부 기록을 사람 단위로 묶은 것. 본인만 본다 */
export interface Contact {
  id: string;
  owner_id: string;
  name: string;
  group_label: string | null;
  /** 알림 보낼 사람 고르기에서 빼기 */
  notify_excluded: boolean;
  /** 번호는 같은데 이름이 달라 자동으로 합치지 않은 지인: 같은 번호인 지인 id (사용자가 합치거나 '다른 분'으로 정하면 null) */
  same_phone_as?: string | null;
  created_at: string;
  updated_at: string;
}

/** 합친 기록: 누구를(이름·관계) 언제 왜 합쳤는지. 본인만 본다 */
export interface ContactMerge {
  id: string;
  contact_id: string;
  merged_name: string;
  merged_group: string | null;
  note: string | null;
  created_at: string;
}

/** 하객 공개 페이지용: get_public_event(slug) RPC 응답. 계좌 외 개인정보는 없다. */
export interface PublicEvent {
  slug: string;
  type: EventType;
  custom_type: string | null;
  mode: EventMode;
  title: string;
  starts_at: string;
  venue_name: string | null;
  venue_address: string | null;
  map_url: string | null;
  detail_url: string | null;
  sides: Array<
    Pick<
      EventSide,
      | 'id'
      | 'code'
      | 'label'
      | 'bank_name'
      | 'account_number'
      | 'account_holder'
      | 'toss_link'
      | 'kakaopay_link'
    >
  >;
  /** 행사 시작 이후에만 채워진다 */
  cover_photo_path?: string | null;
  thanks_message?: string | null;
}

/** 알림 받는 사람 화면용: get_invitation(token) RPC 응답 */
export interface Invitation {
  event: PublicEvent;
  sender_name: string | null;
  recipient_name: string;
  /** 발송 시점에 고정한 과거 이력 (예: "2023년 내 결혼식 때 10만 원 받음") */
  history: HistoryLine[];
}

export type DatePrecision = 'day' | 'month' | 'year';

export interface HistoryLine {
  direction: LedgerDirection;
  amount: number | null;
  gift_note: string | null;
  event_type: EventType | null;
  event_date: string | null;
  date_precision?: DatePrecision;
}

/** 달력의 "갈 곳" 일정 (받은 알림에서 저장 또는 직접 입력) */
export interface CalendarItem {
  id: string;
  owner_id: string;
  title: string;
  event_type: EventType | null;
  mode: EventMode;
  starts_at: string;
  all_day: boolean;
  venue_name: string | null;
  counterpart_name: string | null;
  memo: string | null;
  notification_id: string | null;
  event_slug: string | null;
  /** 주최 측이 행사를 지운 때 */
  host_deleted_at?: string | null;
  /** 이 일정에 대해 남긴 마음 기록 (알림의 '마음 적기'로 적거나, 적을 때 같이 적음) */
  ledger_entry_id: string | null;
  /** 마음 적기에서 "안 했어요" */
  followup_dismissed: boolean;
  /** 누구의 경조사인지 (지인 목록). 본인 지인만 */
  contact_id: string | null;
  /** 내 카테고리 (기타일 때) */
  category_id?: string | null;
  created_at: string;
}

/** 내 카테고리: '기타' 경조사를 묶는 이름 (생일·집들이 …). 본인만 본다 */
export interface Category {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
}

/** 초대 링크 미리보기: get_join_info(token) */
export interface JoinInfo {
  event_id: string;
  title: string;
  type: EventType;
  custom_type: string | null;
  mode: EventMode;
  starts_at: string;
  owner_name: string | null;
  already_member: boolean;
  /** 참여를 요청하고 수락을 기다리는 중 */
  pending?: boolean;
  /** 초대 링크 기간(7일)이 지남 */
  expired?: boolean;
}
