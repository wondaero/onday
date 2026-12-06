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
  /** 기록 버튼이 송금이 아니라는 안내 (반드시 기록 영역에 노출) */
  notTransferNotice: string;
  /** 봉투로 직접 낸 경우 */
  inPersonNotice: string;
  inPersonLabel: string;
  recordSection: string;
}

export const TERMS: Record<EventMode, Terms> = {
  celebration: {
    money: '축의금',
    message: '축하 메시지',
    messagePlaceholder: '축하의 마음을 남겨 주세요 (선택)',
    guest: '하객',
    accountSection: '계좌 안내',
    sendCta: '마음 보내기',
    reportedCta: '보낸 마음 남기기',
    thanks: '기록을 남겼어요. 감사합니다.',
    notTransferNotice: '이 버튼을 눌러도 돈은 보내지지 않아요. 송금은 위 계좌로 은행 앱·토스·카카오페이에서 따로 해 주세요. 기록을 남기면 주최 측이 누가 보냈는지 쉽게 확인할 수 있어요.',
    recordSection: '보낸 마음 남기기 (선택)',
    inPersonNotice: '봉투는 축의대에 직접 내 주세요. 여기 기록을 남기면 주최 측이 방명록과 맞춰 보기 쉽고, 로그인하셨다면 내 장부에도 남아요.',
    inPersonLabel: '봉투로 직접 냈어요',
  },
  condolence: {
    money: '조의금',
    message: '위로의 말씀',
    messagePlaceholder: '위로의 말씀을 남겨 주세요 (선택)',
    guest: '조문객',
    accountSection: '마음 전하실 곳',
    sendCta: '마음 전하기',
    reportedCta: '전한 마음 남기기',
    thanks: '기록을 남겼습니다. 감사합니다.',
    notTransferNotice: '이 버튼을 눌러도 조의금은 보내지지 않습니다. 송금은 위 계좌로 은행 앱·토스·카카오페이에서 따로 해 주십시오. 기록을 남기시면 상주 측이 누가 마음을 전했는지 확인하기 쉽습니다.',
    recordSection: '전한 마음 남기기 (선택)',
    inPersonNotice: '부의 봉투는 접수대에 직접 전해 주십시오. 여기 기록을 남기시면 상주 측이 방명록과 맞춰 보기 쉽고, 로그인하셨다면 내 장부에도 남습니다.',
    inPersonLabel: '봉투로 직접 전했어요',
  },
};

export const BRAND = {
  name: '온데이',
  nameEn: 'Onday',
  slogan: '온데이: 마음을 기억하다',
  subtitle: '경조사 장부 · 모바일 청첩장',
} as const;
