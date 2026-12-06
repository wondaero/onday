import { useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { kstDateKey, type CalendarItem, type Contact, type EventType, type LedgerEntry } from '@onday/shared';
import { EntryForm, type RecordEvent, type RecordItem } from '../../components/EntryForm';
import { groupCounterparts } from '../../lib/counterparts';
import { demoCalendarItem } from './CalendarPage';
import { DEMO_EVENTS, DEMO_FOLLOWUPS, DEMO_LEDGER_NOTES, DEMO_LEDGER_PHOTOS } from '../../lib/demo';
import { demoStore } from '../../lib/people';
import { photoUrl } from '../../lib/photo';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';

/**
 * 기록 적기·고치기 (장부 탭을 없애며 따로 뺀 화면)
 *  /host/records/new            낸 기록 (내가 하객 → 사람이 단위)
 *  /host/records/new?fuzzy=1    날짜·금액 몰라도 기억나는 것만
 *  /host/records/new?event=ID   그 내 경조사에서 받은 기록 (내가 주최 → 경조사가 단위)
 *  /host/records/new?item=ID    알림의 '마음 적기': 그 지인 경조사 일정에서 미리 채우고, 저장하면 일정과 연결 ('안 했어요'도 여기서)
 *  /host/records/:id            고치기·지우기
 * 이름 고르기(같은 사람 찾기)에 장부·지인 목록이 필요해 같이 불러온다.
 */
export function RecordPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const eventId = params.get('event');
  const fuzzy = params.get('fuzzy') === '1';
  const itemId = params.get('item');

  const { data } = useQuery(async () => {
    if (!supabase) {
      const d = DEMO_EVENTS.demo!;
      const event: RecordEvent | null = eventId ? { id: 'demo', type: d.type as EventType, date: kstDateKey(d.starts_at), title: d.title } : null;
      // 예시: 지인 탭과 같은 예시 지인을 쓰고, 일정은 같은 이름의 지인에 연결된 것으로 (실제로는 적을 때 연결된다)
      const store = demoStore();
      const c = itemId ? (DEMO_FOLLOWUPS.find((x) => x.id === itemId) ?? demoCalendarItem(itemId) ?? undefined) : undefined;
      const item = c ? toItem({ ...c, contact_id: store.contacts.find((k) => k.name === c.counterpart_name)?.id ?? null }) : null;
      return { entries: store.entries, contacts: store.contacts, event, item };
    }
    const [ledger, contacts, ev, it] = await Promise.all([
      supabase.from('ledger_entries').select('*'),
      supabase.from('contacts').select('*'),
      eventId ? supabase.from('events').select('id, type, starts_at, title').eq('id', eventId).maybeSingle() : Promise.resolve({ data: null }),
      itemId ? supabase.from('calendar_items').select('*').eq('id', itemId).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const e = ev.data as { id: string; type: EventType; starts_at: string; title: string } | null;
    return {
      entries: (ledger.data ?? []) as LedgerEntry[],
      contacts: (contacts.data ?? []) as Contact[],
      event: e ? { id: e.id, type: e.type, date: kstDateKey(e.starts_at), title: e.title } : null,
      item: it.data ? toItem(it.data as CalendarItem) : null,
    };
  }, [eventId, itemId]);
  // 고치는 기록에 딸린 것: 내가 낸 행사의 대표 사진(주최 측이 올림) · 그 행사 화면에서 남긴 '나만 보는 메모'
  const { data: extra } = useQuery(async (): Promise<{ photo?: string; note?: string }> => {
    if (!id) return {};
    if (!supabase) return { photo: DEMO_LEDGER_PHOTOS[id], note: DEMO_LEDGER_NOTES[id] };
    const [p, n] = await Promise.all([supabase.rpc('get_my_ledger_photos'), supabase.rpc('get_my_ledger_notes')]);
    return {
      photo: ((p.data ?? []) as Array<{ entry_id: string; cover_photo_path: string }>).find((r) => r.entry_id === id)?.cover_photo_path,
      note: ((n.data ?? []) as Array<{ entry_id: string; note: string }>).find((r) => r.entry_id === id)?.note,
    };
  }, [id]);
  const counterparts = useMemo(() => (data ? groupCounterparts(data.entries, { contacts: data.contacts }) : []), [data]);

  // 열어 준 화면으로 돌아가기 (주소로 바로 들어왔으면 경조사 탭)
  const leave = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/host/events', { replace: true });
  };

  if (!data) return <p className="page muted">불러오는 중…</p>;
  const entry = id ? (data.entries.find((e) => e.id === id) ?? null) : null;
  if (id && !entry) return <p className="page muted">기록을 찾지 못했어요.</p>;

  // 일정에서 연 마음 적기의 '안 했어요': 알림의 '마음 적기'를 끈다
  async function dismiss(itemId: string) {
    if (supabase) {
      const { error } = await requireSupabase().from('calendar_items').update({ followup_dismissed: true }).eq('id', itemId);
      if (error) return alert('처리하지 못했습니다. 다시 시도해 주세요.');
    }
    leave();
  }

  async function remove(e: LedgerEntry) {
    if (!supabase) return alert('예시 화면이라 지워지지 않아요.');
    if (!confirm(`${e.counterpart_name} 기록을 삭제할까요?`)) return;
    const { error } = await requireSupabase().from('ledger_entries').delete().eq('id', e.id);
    if (error) return alert('삭제하지 못했습니다. 다시 시도해 주세요.');
    leave();
  }

  const item = !entry ? (data.item ?? undefined) : undefined;
  const title = entry ? '기록 고치기' : data.event ? '받은 기록 적기' : item ? '마음 적기' : fuzzy ? '기억나는 것만 적기' : '낸 기록 적기';
  return (
    <main className="page">
      <h1>{title}</h1>
      {extra?.photo && <img className="record-photo" src={photoUrl(extra.photo)!} alt={`${entry?.counterpart_name ?? ''} 행사 대표 사진`} />}
      {extra?.note && <p className="small private-note">나만 보는 메모 · {extra.note}</p>}
      {item && <p className="small muted">{data.item ? `${item.date.slice(5).replace('-', '/')} 일정에서 이어서 적어요.` : ''}</p>}
      <EntryForm
        entry={entry}
        counterparts={counterparts}
        fuzzy={fuzzy}
        event={entry ? undefined : (data.event ?? undefined)}
        item={item}
        onDone={leave}
        onDismiss={item ? () => void dismiss(item.id) : undefined}
        onDelete={entry ? () => void remove(entry) : undefined}
      />
    </main>
  );
}

function toItem(c: CalendarItem): RecordItem {
  return { id: c.id, name: c.counterpart_name ?? c.title, eventType: c.event_type, date: kstDateKey(c.starts_at), contactId: c.contact_id ?? null };
}
