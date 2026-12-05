import type { EventMode } from './events.ts';

/**
 * 모드별 용어. 화면 문구는 반드시 이 사전을 거친다.
 * 조의 모드에는 이모지·광고성 문구를 넣지 않는다.
 */
export interface Terms {
  money: string; // 축의금 / 조의금
  message: string; // 축하 메시지 / 위로의 말씀
  messagePlaceholder: string;
  guest: string; // 하객 / 조문객
  accountSection: string; // 계좌 안내 / 마음 전하실 곳
  sendCta: string;
  reportedCta: string;
  thanks: string;
}

export const TERMS: Record<EventMode, Terms> = {
  celebration: {
    money: '축의금',
    message: '축하 메시지',
    messagePlaceholder: '축하의 마음을 남겨 주세요 (선택)',
    guest: '하객',
    accountSection: '계좌 안내',
    sendCta: '마음 보내기',
    reportedCta: '보냈어요',
    thanks: '보내 주신 마음이 전달되었어요.',
  },
  condolence: {
    money: '조의금',
    message: '위로의 말씀',
    messagePlaceholder: '위로의 말씀을 남겨 주세요 (선택)',
    guest: '조문객',
    accountSection: '마음 전하실 곳',
    sendCta: '마음 전하기',
    reportedCta: '전했습니다',
    thanks: '전해 주신 마음이 전달되었습니다.',
  },
};

export const BRAND = {
  name: '온데이',
  nameEn: 'Onday',
  slogan: '온데이: 마음을 기억하다',
  subtitle: '경조사 장부 · 모바일 청첩장',
} as const;
