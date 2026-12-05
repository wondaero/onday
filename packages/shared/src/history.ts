import { EVENT_TYPE_META } from './events.ts';
import { formatWonShort } from './format.ts';
import type { HistoryLine } from './db.ts';

/**
 * 알림 받는 사람 시점의 문장으로 만든다. history는 "보낸 사람(주최자)의 장부" 기준이다.
 *  - 주최자가 received → 받는 사람이 예전에 보낸 것: "2023년 ○○님 결혼식 때 10만 원 보내셨어요"
 *  - 주최자가 given → 받는 사람이 예전에 받은 것: "2021년 돌잔치 때 ○○님께 5만 원 받으셨어요"
 */
export function describeHistoryForRecipient(line: HistoryLine, senderName: string): string {
  const year = line.event_date ? `${new Date(line.event_date).getFullYear()}년 ` : '';
  const what = line.amount != null ? formatWonShort(line.amount) : (line.gift_note ?? '마음');
  if (line.direction === 'received') {
    const ev = line.event_type ? EVENT_TYPE_META[line.event_type].label : '경조사';
    return `${year}${senderName}님 ${ev} 때 ${what} 보내셨어요`;
  }
  const ev = line.event_type ? EVENT_TYPE_META[line.event_type].label : '경조사';
  return `${year}${ev} 때 ${senderName}님께 ${what} 받으셨어요`;
}

/** 주최자(장부 주인) 시점: "2023년 결혼식 · 10만 원 받음" */
export function describeHistoryForOwner(line: HistoryLine): string {
  const year = line.event_date ? `${new Date(line.event_date).getFullYear()}년 ` : '';
  const ev = line.event_type ? EVENT_TYPE_META[line.event_type].label : '경조사';
  const what = line.amount != null ? formatWonShort(line.amount) : (line.gift_note ?? '');
  return `${year}${ev} · ${what} ${line.direction === 'given' ? '줌' : '받음'}`.trim();
}
