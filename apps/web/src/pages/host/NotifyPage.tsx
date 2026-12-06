import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { describeHistoryForRecipient, formatPhone, formatWonShort, normalizePhone, type OndayEvent, type PublicEvent } from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { useEventMode } from '../../lib/theme';
import { useDebounced } from '../../lib/useDebounced';
import { usePaged } from '../../lib/usePaged';
import { PagedStatus } from '../../components/PagedStatus';
import { EventInfo } from '../../components/EventInfo';
import { appUrl } from '../../lib/url';
import { KakaoShareButton } from '../../components/KakaoShareButton';
import { formatEventDate } from '../../components/EventInfo';
import { DEMO_EVENTS } from '../../lib/demo';
import {
  NOTIFY_PAGE,
  emptySelection,
  fetchGroupPeople,
  fetchNotifyGroups,
  groupKey,
  groupPicked,
  isPicked,
  pickedCount,
  prevNotifySelection,
  resolveRecipients,
  searchNotifyPeople,
  setGroup,
  togglePerson,
  type NotifyGroup,
  type PersonRow,
  type Recipient,
  type Selection,
} from '../../lib/notify';

type Step = 'select' | 'confirm' | 'sent';
interface Sent {
  name: string;
  phone: string | null;
  url: string;
}

/** 예시 화면: 예시 행사 */
function demoEvent() {
  const d = DEMO_EVENTS.demo!;
  return { ...d, id: 'demo', owner_id: 'demo-owner', public_slug: d.slug, join_token: 'demo', cover_photo_path: null, thanks_message: null, created_at: '' } as unknown as OndayEvent;
}

/** 한 번에 넣는 알림 수 (요청 하나를 너무 크게 만들지 않게) */
const INSERT_CHUNK = 500;

/**
 * 알릴 분 고르기 → 미리보기·인원 재확인 → 공유 링크 발송.
 * 관계(그룹)별로 묶어 보여 준다: 그룹 이름·인원만 먼저 받고, 펼친 그룹만 100명씩 (장부 전체를 받지 않는다).
 * 그룹 전체 선택 + 몇 분 빼기가 되고, 보내기 전에 서버가 최종 명단을 확정한다 (안 펼친 분까지 정확히).
 * 기본은 아무도 안 고름. 지인에서 '알림 제외'한 분은 나오지 않는다. 관계 없는 분은 맨 아래.
 * ?first=1: 행사를 막 만든 뒤 이어서 온 경우. '나중에 보내기'로 행사 화면으로 간다.
 */
export function NotifyPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const first = params.get('first') === '1';
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { data } = useQuery(async () => {
    if (!supabase) return { event: demoEvent() };
    const ev = await supabase.from('events').select('*').eq('id', id).single();
    if (ev.error) throw ev.error;
    return { event: ev.data as OndayEvent };
  }, [id]);
  const groupsQ = useQuery(fetchNotifyGroups, []);
  useEventMode(data?.event.mode);

  const [sel, setSel] = useState<Selection>(emptySelection);
  const [extra, setExtra] = useState<Recipient[]>([]); // 장부에 없는 분 직접 추가
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim());
  const [step, setStep] = useState<Step>('select');
  const [list, setList] = useState<Recipient[]>([]); // 서버가 확정한 최종 명단
  const [sent, setSent] = useState<Sent[]>([]);
  const [busy, setBusy] = useState(false);

  const groups = groupsQ.data?.groups ?? [];
  const count = pickedCount(sel, groups) + extra.length;

  if (!data || !groupsQ.data) return <p className="page muted">불러오는 중…</p>;
  const condolence = data.event.mode === 'condolence';

  async function selectPreviousList() {
    if (!supabase) return alert('예시 화면에서는 지난 명단이 없어요.');
    try {
      const prev = await prevNotifySelection(id);
      if (!prev || prev.include.size === 0) return alert('이전에 알림을 보낸 기록이 없어요.');
      setSel(prev);
    } catch {
      alert('지난 명단을 불러오지 못했어요.');
    }
  }

  async function preview() {
    setBusy(true);
    try {
      const rs = await resolveRecipients(sel);
      setList([...extra, ...rs]);
      setStep('confirm');
    } catch {
      alert('명단을 확인하지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!supabase) {
      alert('예시 화면이라 실제로 보내지 않아요.');
      setSent(list.map((p) => ({ name: p.name, phone: p.phone, url: appUrl('/i/demo') })));
      return setStep('sent');
    }
    setBusy(true);
    const out: Sent[] = [];
    try {
      for (let i = 0; i < list.length; i += INSERT_CHUNK) {
        const rows = list.slice(i, i + INSERT_CHUNK).map((p) => ({
          event_id: id,
          recipient_name: p.name,
          recipient_phone: p.phone,
          recipient_profile_id: p.profile_id,
          channel: 'share_link' as const,
          history: p.history,
        }));
        const { data: inserted, error } = await requireSupabase().from('notifications_sent').insert(rows).select('recipient_name, recipient_phone, token');
        if (error || !inserted) throw error;
        out.push(...inserted.map((r) => ({ name: r.recipient_name as string, phone: r.recipient_phone as string | null, url: appUrl(`/i/${r.token}`) })));
      }
    } catch {
      setBusy(false);
      if (out.length) {
        // 일부만 준비됐으면 그만큼은 보여 준다 (다시 누르면 같은 분께 링크가 또 생기므로)
        alert(`${out.length}명까지만 준비했어요. 나머지는 잠시 뒤 '명단 고치기'에서 다시 골라 주세요.`);
        setSent(out);
        return setStep('sent');
      }
      return alert('발송 준비에 실패했습니다.');
    }
    setBusy(false);
    setSent(out);
    setStep('sent');
  }

  const senderName = profile?.name ?? '나';
  const previewEvent: PublicEvent = { ...data.event, slug: data.event.public_slug, sides: [] };
  const sample = list.find((r) => r.history.length > 0) ?? list[0];

  if (step === 'confirm')
    return (
      <main className="page">
        <h1>보내기 전 확인</h1>
        <p>
          <b>{list.length}명</b>에게 보냅니다.
        </p>
        {list.length !== count && <p className="small muted">고르는 사이 지인 목록이 바뀌어 {list.length}명으로 확정했어요.</p>}
        <details className="card notify-final">
          <summary>받는 분 {list.length}명 보기</summary>
          <p className="small">{list.map((r) => r.name).join(', ')}</p>
        </details>
        <h2>받는 분이 보게 될 화면</h2>
        <div style={{ border: '2px dashed var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-3)' }}>
          <p className="muted">{senderName}님이 소식을 전합니다.</p>
          <EventInfo event={previewEvent} />
          {sample && sample.history.length > 0 && (
            <div className="card">
              {condolence && <p className="small muted">(조의 모드: 받는 분이 눌러야 보입니다)</p>}
              <ul>
                {sample.history.map((h, i) => (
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
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={send} disabled={busy || list.length === 0}>
            {busy ? '준비하는 중…' : `${list.length}명에게 보내기`}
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

  const toggle = (p: PersonRow) => setSel((s) => togglePerson(s, p.id, groupKey(p.group_label)));
  const picked = (p: PersonRow) => isPicked(sel, p.id, groupKey(p.group_label));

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
      <p className="muted small">관계별로 한꺼번에 고르거나, 펼쳐서 한 분씩 고르세요. 내가 마음을 보냈던 분이 먼저 보여요.</p>
      {groupsQ.data.excluded > 0 && (
        <p className="muted small">
          알림 제외한 지인 {groupsQ.data.excluded}명은 빠져 있어요. <Link to="/host/people">지인에서 바꾸기</Link>
        </p>
      )}

      {condolence && (
        <button className="btn btn-block" onClick={() => void selectPreviousList()} style={{ marginBottom: 'var(--space-4)' }}>
          지난번 보낸 명단 그대로 선택
        </button>
      )}

      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·관계 찾기" aria-label="알릴 분 찾기" />

      {dq ? (
        <SearchResults q={dq} picked={picked} toggle={toggle} />
      ) : groups.length === 0 ? (
        <p className="muted">아직 지인이 없어요. 아래에서 직접 추가할 수 있어요.</p>
      ) : (
        <ul className="notify-groups">
          {groups.map((g) => (
            <GroupSection
              key={g.key}
              g={g}
              sel={sel}
              open={opened.has(g.key)}
              onOpen={() =>
                setOpened((o) => {
                  const n = new Set(o);
                  if (n.has(g.key)) n.delete(g.key);
                  else n.add(g.key);
                  return n;
                })
              }
              onAll={(on) => setSel((s) => setGroup(s, g.key, on))}
              picked={picked}
              toggle={toggle}
            />
          ))}
        </ul>
      )}

      {extra.length > 0 && (
        <ul className="list">
          {extra.map((p) => (
            <li key={p.id}>
              <span style={{ flex: 1 }}>
                <b>{p.name}</b> <span className="badge">직접 추가</span>
                {p.phone && <div className="small muted">{formatPhone(p.phone)}</div>}
              </span>
              <button type="button" className="btn btn-ghost" onClick={() => setExtra((xs) => xs.filter((x) => x.id !== p.id))}>
                빼기
              </button>
            </li>
          ))}
        </ul>
      )}
      <AddPerson onAdd={(r) => setExtra((prev) => [r, ...prev])} />

      <div className="sticky-cta">
        <button className="btn btn-primary btn-block" disabled={count === 0 || busy} onClick={() => void preview()}>
          {busy ? '명단 확인하는 중…' : `${count}명 선택 · 미리보기`}
        </button>
      </div>
    </main>
  );
}

/** 그룹 한 줄: 전체 선택 체크 + 펼치기. 펼치면 그 그룹만 100명씩 */
function GroupSection({
  g, sel, open, onOpen, onAll, picked, toggle,
}: {
  g: NotifyGroup; sel: Selection; open: boolean; onOpen: () => void; onAll: (on: boolean) => void;
  picked: (p: PersonRow) => boolean; toggle: (p: PersonRow) => void;
}) {
  const n = groupPicked(sel, g);
  const all = n === g.n;
  return (
    <li className="notify-group">
      <div className="notify-group-head">
        <label className="notify-group-check">
          <input
            type="checkbox"
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = n > 0 && !all;
            }}
            onChange={() => onAll(!all)}
          />
          <span>
            <b>{g.label}</b> <span className="muted small">{g.n}명</span>
            {n > 0 && !all && <span className="small notify-group-n"> · {n}명 고름</span>}
          </span>
        </label>
        <button type="button" className="btn btn-ghost notify-group-open" aria-expanded={open} onClick={onOpen}>
          {open ? '접기' : '펼치기'}
        </button>
      </div>
      {open && <PeopleList load={(from) => fetchGroupPeople(g.key, from)} deps={[g.key]} picked={picked} toggle={toggle} />}
    </li>
  );
}

function SearchResults({ q, picked, toggle }: { q: string; picked: (p: PersonRow) => boolean; toggle: (p: PersonRow) => void }) {
  return <PeopleList load={(from) => searchNotifyPeople(q, from)} deps={[q]} picked={picked} toggle={toggle} showGroup empty="찾는 분이 없어요." />;
}

function PeopleList({
  load, deps, picked, toggle, showGroup, empty,
}: {
  load: (from: number) => Promise<PersonRow[]>; deps: unknown[]; picked: (p: PersonRow) => boolean; toggle: (p: PersonRow) => void; showGroup?: boolean; empty?: string;
}) {
  const list = usePaged(load, deps, { pageSize: NOTIFY_PAGE });
  return (
    <>
      <ul className="list notify-people">
        {list.items.map((p) => (
          <li key={p.id}>
            <input type="checkbox" id={`np-${p.id}`} checked={picked(p)} onChange={() => toggle(p)} />
            <label htmlFor={`np-${p.id}`} style={{ flex: 1, cursor: 'pointer' }}>
              <b>{p.name}</b> {showGroup && p.group_label && <span className="badge">{p.group_label}</span>} {isStale(p) && <span className="status-warn small">⚠ 5년 넘음</span>}
              <div className="small muted">{summaryLine(p)}</div>
            </label>
          </li>
        ))}
        <li ref={list.endRef} aria-hidden="true" className="list-end" />
      </ul>
      {empty && !list.busy && !list.failed && list.items.length === 0 && <p className="small muted">{empty}</p>}
      <PagedStatus busy={list.busy} failed={list.failed} retry={list.retry} />
    </>
  );
}

const fiveYearsAgo = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 5);
  return d.toISOString().slice(0, 10);
};
const isStale = (p: PersonRow) => !!p.last_date && p.last_date < fiveYearsAgo();

function summaryLine(p: PersonRow): string {
  if (!p.last_direction) return '기록 없음';
  const what = p.last_amount != null ? formatWonShort(p.last_amount) : (p.last_gift_note ?? '');
  const when = p.last_event_date ? p.last_event_date.slice(0, 7).replace('-', '.') : '';
  return [`${p.last_direction === 'given' ? '내가' : '나에게'} ${what}`.trim(), when].filter(Boolean).join(' · ');
}

function AddPerson({ onAdd }: { onAdd: (r: Recipient) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  return (
    <details className="card" style={{ marginTop: 'var(--space-4)' }}>
      <summary style={{ minHeight: 'var(--touch-min)', cursor: 'pointer', fontWeight: 'var(--weight-strong)' }}>장부에 없는 분 추가</summary>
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
          onAdd({ id: `x:${name.trim()}:${ph ?? Date.now()}`, name: name.trim(), phone: ph, profile_id: null, group_label: null, history: [] });
          setName('');
          setPhone('');
        }}
      >
        추가
      </button>
    </details>
  );
}
