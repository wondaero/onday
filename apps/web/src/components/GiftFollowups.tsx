import { useState } from 'react';
import type { CalendarItem } from '@onday/shared';
import { supabase } from '../lib/supabase';
import { useQuery } from '../lib/useQuery';
import { DEMO_FOLLOWUPS } from '../lib/demo';
import { LOCAL } from '../lib/mode';
import { localFollowups } from '../lib/local';

const DAY = 86_400_000;

/** 행사 시작 2시간 뒤부터 30일까지 묻는다 */
async function loadFollowups(): Promise<CalendarItem[]> {
  if (!supabase) return LOCAL ? localFollowups() : DEMO_FOLLOWUPS;
  const now = Date.now();
  const { data } = await supabase
    .from('calendar_items')
    .select('*')
    .is('ledger_entry_id', null)
    .eq('followup_dismissed', false)
    .lt('starts_at', new Date(now - 2 * 3_600_000).toISOString())
    .gt('starts_at', new Date(now - 30 * DAY).toISOString())
    .order('starts_at', { ascending: false });
  return (data ?? []) as CalendarItem[];
}

/**
 * 지난 지인 경조사 중 마음 기록이 없는 일정 (행사 2시간 뒤 ~ 30일, '안 했어요'를 누르지 않은 것).
 * 알림 목록에서 '마음 적기' 배지로 표시하고, 그 줄을 누르면 기록 화면(/host/records/new?item=ID)으로.
 * 이름·행사 종류·날짜·지인은 일정에서 채운다.
 */
export function useFollowups() {
  const { data, reload } = useQuery(loadFollowups, []);
  const [hidden, setHidden] = useState<string[]>([]);
  const items = (data ?? []).filter((c) => !hidden.includes(c.id));
  const done = (id: string) => {
    setHidden((h) => [...h, id]);
    if (supabase) void reload();
  };
  return { items, done };
}
export type FollowupsState = ReturnType<typeof useFollowups>;
