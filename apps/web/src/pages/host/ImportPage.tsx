import type { LedgerEntry } from '@onday/shared';
import { LedgerSheetTools } from '../../components/LedgerSheetTools';
import { DEMO_LEDGER } from '../../lib/demo';
import { supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';

/**
 * 메뉴 > 엑셀로 옮기기 (장부 탭을 없애며 옮김)
 *  - 올리기: 내가 낸 기록만. 받은 기록(하객 명단)은 그 내 경조사 화면에서 올린다
 *  - 내려받기: 낸·받은 기록 전부 (백업)
 */
export function ImportPage() {
  const { data: entries, reload } = useQuery(async (): Promise<LedgerEntry[]> => {
    if (!supabase) return DEMO_LEDGER;
    const { data, error } = await supabase.from('ledger_entries').select('*').order('event_date', { ascending: false, nullsFirst: false });
    if (error) throw error;
    return data as LedgerEntry[];
  }, []);
  return (
    <main className="page">
      <h1>엑셀로 옮기기</h1>
      <p className="small muted">
        예전에 <b>낸</b> 축의금·조의금을 엑셀로 한 번에 올리거나, 모든 기록을 엑셀로 내려받아요. 내 결혼식 방명록처럼 <b>받은</b> 기록은 경조사 탭에서 그 내 경조사를 열고 올려 주세요.
      </p>
      <LedgerSheetTools entries={entries ?? []} onImported={() => void reload()} />
    </main>
  );
}
