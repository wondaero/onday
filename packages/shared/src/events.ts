/** 행사 종류와 분위기 모드. DB의 events.type / events.mode 값과 일치해야 한다. */

export const EVENT_MODES = ['celebration', 'condolence'] as const;
export type EventMode = (typeof EVENT_MODES)[number];

export const EVENT_TYPES = [
  'wedding',
  'funeral',
  'first_birthday',
  'seventieth_eightieth',
  'opening',
  'birth',
  'other',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface EventTypeMeta {
  label: string;
  /** 기본 분위기 모드. 'other'는 주최자가 고른다. */
  defaultMode: EventMode;
  /** 하객이 고를 "누구 측" 기본 목록. 주최자가 수정할 수 있다. */
  defaultSides: string[];
}

export const EVENT_TYPE_META: Record<EventType, EventTypeMeta> = {
  wedding: {
    label: '결혼식',
    defaultMode: 'celebration',
    defaultSides: ['신랑', '신부', '신랑 부모', '신부 부모'],
  },
  funeral: { label: '장례식', defaultMode: 'condolence', defaultSides: ['상주'] },
  first_birthday: { label: '돌잔치', defaultMode: 'celebration', defaultSides: ['아이 부모'] },
  seventieth_eightieth: {
    label: '칠순·팔순',
    defaultMode: 'celebration',
    defaultSides: ['자녀'],
  },
  opening: { label: '개업', defaultMode: 'celebration', defaultSides: ['대표'] },
  birth: { label: '출산', defaultMode: 'celebration', defaultSides: ['부모'] },
  other: { label: '기타', defaultMode: 'celebration', defaultSides: ['주최자'] },
};

/** 하객 화면의 외부 링크(모바일 청첩장 등) 버튼 이름 */
export function detailLinkLabel(type: EventType): string {
  if (type === 'wedding') return '모바일 청첩장 보기';
  if (type === 'funeral') return '부고 보기';
  return '초대장 보기';
}

/** 행사 등록 화면의 외부 링크 입력칸 이름 */
export function detailLinkFieldLabel(type: EventType): string {
  if (type === 'wedding') return '모바일 청첩장 링크';
  if (type === 'funeral') return '부고 링크';
  return '초대장·안내 링크';
}

/**
 * '생일' 카테고리를 고르면 보여 주는 안내 (매년 반복 알림은 만들지 않기로 함).
 * 기본 종류 '생일'(DB enum birthday)은 2026-12-20에 빼고 '기타 > 내 카테고리'로 옮겼다. enum 값은 DB에 남아 있지만 쓰지 않는다.
 */
export const BIRTHDAY_NOTE = '생일은 기록용이에요. 해마다 돌아오는 생일 알림은 없어요.';

export function eventTypeLabel(type: EventType, customType?: string | null): string {
  if (type === 'other' && customType?.trim()) return customType.trim();
  return EVENT_TYPE_META[type].label;
}
