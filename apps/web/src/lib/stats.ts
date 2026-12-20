import type { EventType, LedgerDirection } from '@onday/shared';
import { DEMO_LEDGER } from './demo';
import { supabase } from './supabase';

/** 내 장부 한 해 정리: 해·보냄/받음·종류별 건수와 합 (서버 my_ledger_yearly, 본인 것만) */
export interface YearlyRow {
  /** null = 날짜 모름 */
  year: number | null;
  direction: LedgerDirection;
  /** null = 종류 모름 */
  event_type: EventType | null;
  /** 기타일 때 이름(내 카테고리). 기타가 아니면 null */
  custom_type: string | null;
  n: number;
  amount_sum: number;
  /** 금액 모름·선물만 */
  unknown_n: number;
}

export async function fetchYearly(): Promise<YearlyRow[]> {
  if (!supabase) {
    const map = new Map<string, YearlyRow>();
    for (const l of DEMO_LEDGER) {
      const year = l.event_date ? Number(l.event_date.slice(0, 4)) : null;
      const custom = l.event_type === 'other' ? l.custom_type?.trim() || null : null;
      const key = `${year}|${l.direction}|${l.event_type}|${custom}`;
      const row = map.get(key) ?? { year, direction: l.direction, event_type: l.event_type, custom_type: custom, n: 0, amount_sum: 0, unknown_n: 0 };
      row.n += 1;
      if (l.amount == null) row.unknown_n += 1;
      else row.amount_sum += l.amount;
      map.set(key, row);
    }
    return [...map.values()];
  }
  const { data, error } = await supabase.rpc('my_ledger_yearly');
  if (error) throw error;
  // bigint는 문자열로 올 수 있다
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    year: r.year == null ? null : Number(r.year),
    direction: r.direction as LedgerDirection,
    event_type: (r.event_type ?? null) as EventType | null,
    custom_type: (r.custom_type ?? null) as string | null,
    n: Number(r.n),
    amount_sum: Number(r.amount_sum),
    unknown_n: Number(r.unknown_n),
  }));
}
