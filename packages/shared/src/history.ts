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

/** 주최자(장부 주인) 시점: "2023년 결혼식 · 10만 원 받음", 기억이 흐리면 "2019년쯤 결혼식 · 금액 모름 · 냄" */
export function describeHistoryForOwner(line: HistoryLine): string {
  const when = describeWhen(line);
  const ev = line.event_type ? EVENT_TYPE_META[line.event_type].label : '경조사';
  const dir = line.direction === 'given' ? '보냄' : '받음';
  const head = `${when ? `${when} ` : ''}${ev}`;
  if (line.amount == null && !line.gift_note) return `${head} · ${dir} (금액 모름)`;
  const what = line.amount != null ? formatWonShort(line.amount) : line.gift_note;
  return `${head} · ${what} ${dir}`;
}

/** 날짜를 정확도에 맞춰: 정확 "2023년", 그달쯤 "2023년 5월쯤", 그해쯤 "2019년쯤", 모름 "" */
export function describeWhen(line: Pick<HistoryLine, 'event_date' | 'date_precision'>): string {
  if (!line.event_date) return '';
  const [y, m] = line.event_date.split('-').map(Number);
  if (line.date_precision === 'year') return `${y}년쯤`;
  if (line.date_precision === 'month') return `${y}년 ${m}월쯤`;
  return `${y}년`;
}

/** 장부의 전한 방법 표시: 계좌 이체 / 직접 전달 / 기타 메모 */
export function giveMethodLabel(line: { method: 'transfer' | 'in_person' | null; method_note?: string | null }): string | null {
  if (line.method === 'transfer') return '계좌 이체';
  if (line.method === 'in_person') return '직접 전달';
  return line.method_note?.trim() || null;
}
