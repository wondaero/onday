import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  describeHistoryForRecipient,
  formatPhone,
  formatWonShort,
  normalizePhone,
  type Contact,
  type LedgerEntry,
  type OndayEvent,
  type PublicEvent,
} from '@onday/shared';
import { groupCounterparts, historySnapshot, type Counterpart } from '../../lib/counterparts';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { useEventMode } from '../../lib/theme';
import { EventInfo } from '../../components/EventInfo';
import { appUrl } from '../../lib/url';
import { KakaoShareButton } from '../../components/KakaoShareButton';
import { formatEventDate } from '../../components/EventInfo';
import { DEMO_EVENTS, DEMO_LEDGER } from '../../lib/demo';

type Filter = { kind: 'all' } | { kind: 'recent5' } | { kind: 'group'; group: string };
type Step = 'select' | 'confirm' | 'sent';
interface Sent {
  name: string;
  phone: string | null;
  url: string;
}

/** 예시 화면: 예시 행사 + 예시 장부 */
function demoData() {
  const d = DEMO_EVENTS.demo!;
  const event = { ...d, id: 'demo', owner_id: 'demo-owner', public_slug: d.slug, join_token: 'demo', cover_photo_path: null, thanks_message: null, created_at: '' } as unknown as OndayEvent;
  return { event, people: groupCounterparts(DEMO_LEDGER), prevSent: [] as Array<{ event_id: string; recipient_name: string; recipient_phone: string | null }> };
}

/**
 * 알림 보낼 명단 선택 → 미리보기·인원 재확인 → 공유 링크 발송
 * 기본은 전부 체크 해제. MVP 발송 수단은 공유 링크(카카오톡/문자 공유)뿐.
 * 지인 목록에서 '알림 제외'한 분은 명단에 나오지 않는다.
 * ?first=1: 행사를 막 만든 뒤 이어서 온 경우. '나중에 보내기'로 행사 화면으로 간다.
 */
export function NotifyPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const first = params.get('first') === '1';
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { data } = useQuery(async () => {
    if (!supabase) return demoData();
    const [ev, ledger, contacts, prevSent] = await Promise.all([
      supabase.from('events').select('*').eq('id', id).single(),
      supabase.from('ledger_entries').select('*'),
      supabase.from('contacts').select('*'),
      // 조의 모드 빠른 선택용: 다른 행사에서 보낸 명단 중 가장 최근 행사
      supabase.from('notifications_sent').select('event_id, recipient_name, recipient_phone, sent_at').neq('event_id', id).order('sent_at', { ascending: false }).limit(500),
    ]);
    return {
      event: ev.data as OndayEvent,
      people: groupCounterparts((ledger.data ?? []) as LedgerEntry[], { contacts: (contacts.data ?? []) as Contact[] }),
      prevSent: (prevSent.data ?? []) as Array<{ event_id: string; recipient_name: string; recipient_phone: string | null }>,
    };
  }, [id]);
  useEventMode(data?.event.mode);

  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [extra, setExtra] = useState<Counterpart[]>([]); // 장부에 없는 사람 직접 추가
  const [step, setStep] = useState<Step>('select');
  const [sent, setSent] = useState<Sent[]>([]);
  const [busy, setBusy] = useState(false);

  const people = useMemo(() => [...extra, ...(data?.people ?? []).filter((p) => !p.excluded)], [extra, data]);
  const excludedCount = data?.people.filter((p) => p.excluded).length ?? 0;
  const groups = useMemo(() => [...new Set(people.map((p) => p.group).filter(Boolean))] as string[], [people]);
  const visible = people.filter((p) =>
    filter.kind === 'all' ? true : filter.kind === 'recent5' ? !p.stale : p.group === filter.group,
  );
  const selected = people.filter((p) => checked.has(p.key));

  if (!data) return <p className="page muted">불러오는 중…</p>;
  const condolence = data.event.mode === 'condolence';

  const toggle = (k: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const setMany = (keys: string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
      return next;
    });

  function selectPreviousList() {
    const lastEventId = data!.prevSent[0]?.event_id;
    if (!lastEventId) return alert('이전에 알림을 보낸 기록이 없습니다.');
    const prev = data!.prevSent.filter((s) => s.event_id === lastEventId);
    const phones = new Set(prev.map((s) => s.recipient_phone && normalizePhone(s.recipient_phone)).filter(Boolean));
    const names = new Set(prev.map((s) => s.recipient_name));
    setChecked(new Set(people.filter((p) => (p.phone && phones.has(normalizePhone(p.phone))) || names.has(p.name)).map((p) => p.key)));
  }

  async function send() {
    if (!supabase) {
      alert('예시 화면이라 실제로 보내지 않아요.');
      setSent(selected.map((p) => ({ name: p.name, phone: p.phone, url: appUrl('/i/demo') })));
      return setStep('sent');
    }
    setBusy(true);
    const rows = selected.map((p) => ({
      event_id: id,
      recipient_name: p.name,
      recipient_phone: p.phone,
      recipient_profile_id: p.profileId,
      channel: 'share_link' as const,
      history: historySnapshot(p),
    }));
    const { data: inserted, error } = await requireSupabase().from('notifications_sent').insert(rows).select('recipient_name, recipient_phone, token');
    setBusy(false);
    if (error || !inserted) return alert('발송 준비에 실패했습니다.');
    setSent(inserted.map((r) => ({ name: r.recipient_name, phone: r.recipient_phone, url: appUrl(`/i/${r.token}`) })));
    setStep('sent');
  }

  const senderName = profile?.name ?? '나';
  const previewEvent: PublicEvent = { ...data.event, slug: data.event.public_slug, sides: [] };
  const sample = selected[0];

  if (step === 'confirm')
    return (
      <main className="page">
        <h1>보내기 전 확인</h1>
        <p>
          <b>{selected.length}명</b>에게 보냅니다.
        </p>
        <h2>받는 분이 보게 될 화면</h2>
        <div style={{ border: '2px dashed var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-3)' }}>
          <p className="muted">{senderName}님이 소식을 전합니다.</p>
          <EventInfo event={previewEvent} />
          {sample && historySnapshot(sample).length > 0 && (
            <div className="card">
              {condolence && <p className="small muted">(조의 모드: 받는 분이 눌러야 보입니다)</p>}
              <ul>
                {historySnapshot(sample).map((h, i) => (
                  <li key={i}>{describeHistoryForRecipient(h, senderName)}</li>
                ))}
              </ul>
              <p className="small muted">예시: {sample.name}님 화면</p>
            </div>
          )}
        </div>
        <div className="row" style={{ marginTop: 'var(--space-4)' }}>
          <button className="btn" onClick={() => setStep('select')}>
            명단 고치기
          </button>
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={send} disabled={busy || selected.length === 0}>
            {selected.length}명에게 보내기
          </button>
        </div>
      </main>
    );

  if (step === 'sent')
    return (
      <main className="page">
        <h1>링크가 준비되었습니다</h1>
        <p className="muted">한 분씩 눌러 카카오톡이나 문자로 보내 주세요.</p>
        <ul className="list">
          {sent.map((s) => (
            <li key={s.url}>
              <div style={{ flex: 1 }}>
                <b>{s.name}</b>
                {s.phone && <div className="small muted">{formatPhone(s.phone)}</div>}
              </div>
              <KakaoShareButton
                label="카카오톡"
                title={data.event.title}
                description={[formatEventDate(data.event.starts_at), data.event.venue_name].filter(Boolean).join(' · ')}
                url={s.url}
                buttonTitle={data.event.type === 'funeral' ? '부고 보기' : data.event.type === 'wedding' ? '청첩장 보기' : '초대장 보기'}
              />
              {'share' in navigator && (
                <button className="btn" onClick={() => void navigator.share({ title: data.event.title, url: s.url }).catch(() => {})}>
                  공유
                </button>
              )}
              {s.phone && (
                <a className="btn" href={`sms:${normalizePhone(s.phone)}?&body=${encodeURIComponent(`${data.event.title} 안내드립니다.\n${s.url}`)}`}>
                  문자
                </a>
              )}
            </li>
          ))}
        </ul>
      </main>
    );

  return (
    <main className="page">
      {first && (
        <div className="notice small notify-first">
          <p>행사를 만들었어요. 이어서 알릴 분을 골라 주세요. 문구·계좌를 더 다듬고 싶다면 나중에 보내도 돼요.</p>
          <button type="button" className="btn btn-block" onClick={() => navigate(`/host/events/${id}`, { replace: true })}>
            나중에 보내기
          </button>
        </div>
      )}
      <h1>알릴 분 고르기</h1>
      <p className="muted small">내가 마음을 보냈던 분이 먼저 보입니다.</p>
      {excludedCount > 0 && (
        <p className="muted small">
          알림 제외한 지인 {excludedCount}명은 빠져 있어요. <Link to="/host/people">지인에서 바꾸기</Link>
        </p>
      )}

      {condolence && (
        <button className="btn btn-block" onClick={selectPreviousList} style={{ marginBottom: 'var(--space-4)' }}>
          지난번 보낸 명단 그대로 선택
        </button>
      )}

      <div className="chips" style={{ marginBottom: 'var(--space-3)' }}>
        <button className="chip" aria-pressed={filter.kind === 'all'} onClick={() => setFilter({ kind: 'all' })}>
          전체
        </button>
        <button className="chip" aria-pressed={filter.kind === 'recent5'} onClick={() => setFilter({ kind: 'recent5' })}>
          최근 5년
        </button>
        {groups.map((g) => (
          <button key={g} className="chip" aria-pressed={filter.kind === 'group' && filter.group === g} onClick={() => setFilter({ kind: 'group', group: g })}>
            {g}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginBottom: 'var(--space-2)' }}>
        <button className="btn btn-ghost" onClick={() => setMany(visible.map((p) => p.key), true)}>
          {filter.kind === 'group' ? `${filter.group} 전체 선택` : '보이는 사람 전체 선택'}
        </button>
        <button className="btn btn-ghost" onClick={() => setMany(visible.map((p) => p.key), false)}>
          선택 해제
        </button>
      </div>

      <ul className="list">
        {visible.map((p) => (
          <li key={p.key}>
            <input type="checkbox" id={`cp-${p.key}`} checked={checked.has(p.key)} onChange={() => toggle(p.key)} />
            <label htmlFor={`cp-${p.key}`} style={{ flex: 1, cursor: 'pointer' }}>
              <b>{p.name}</b> {p.group && <span className="badge">{p.group}</span>} {p.stale && <span className="status-warn small">⚠ 5년 넘음</span>}
              <div className="small muted">{summaryLine(p)}</div>
            </label>
          </li>
        ))}
      </ul>

      <AddPerson onAdd={(cp) => {
        setExtra((prev) => [cp, ...prev]);
        setMany([cp.key], true);
      }} />

      <div className="sticky-cta">
        <button className="btn btn-primary btn-block" disabled={selected.length === 0} onClick={() => setStep('confirm')}>
          {selected.length}명 선택 · 미리보기
        </button>
      </div>
    </main>
  );
}

function summaryLine(p: Counterpart): string {
  const e = p.lastGiven ?? p.lastReceived;
  if (!e) return '직접 추가';
  const what = e.amount != null ? formatWonShort(e.amount) : (e.gift_note ?? '');
  const when = e.event_date ? e.event_date.slice(0, 7).replace('-', '.') : '';
  return `${e.direction === 'given' ? '내가' : '나에게'} ${what} · ${when}`;
}

function AddPerson({ onAdd }: { onAdd: (c: Counterpart) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  return (
    <details className="card" style={{ marginTop: 'var(--space-4)' }}>
      <summary style={{ minHeight: 'var(--touch-min)', cursor: 'pointer', fontWeight: 700 }}>장부에 없는 분 추가</summary>
      <label className="field">
        <span>이름</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>전화번호</span>
        <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <button
        className="btn btn-block"
        type="button"
        onClick={() => {
          if (!name.trim()) return;
          const ph = phone ? normalizePhone(phone) : null;
          onAdd({ key: `x:${name}:${ph ?? Date.now()}`, contactId: null, name: name.trim(), phone: ph, profileId: null, group: null, lastGiven: null, lastReceived: null, lastDate: null, stale: false, excluded: false, entries: [] });
          setName('');
          setPhone('');
        }}
      >
        추가
      </button>
    </details>
  );
}
