import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { formatPhone, formatWonShort, normalizePhone, type OndayEvent } from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';
import { useEventMode } from '../../lib/theme';
import { useDebounced } from '../../lib/useDebounced';
import { usePaged } from '../../lib/usePaged';
import { PagedStatus } from '../../components/PagedStatus';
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
interface SideOpt {
  id: string;
  code: string;
  label: string;
  account_holder: string | null;
}

/** 예시 화면: 예시 행사 */
function demoEvent() {
  const d = DEMO_EVENTS.demo!;
  return { ...d, id: 'demo', owner_id: 'demo-owner', public_slug: d.slug, join_token: 'demo', cover_photo_path: null, thanks_message: null, created_at: '' } as unknown as OndayEvent;
}

/** 한 번에 넣는 알림 수 (요청 하나를 너무 크게 만들지 않게) */
const INSERT_CHUNK = 500;

/**
 * 알릴 분 고르기 → 계좌 고르기·인원 재확인 → 보내기.
 * 보내기 = 연동된 회원에게 앱 알림(알림함). 연동 안 된 분은 행사 공유 링크(공통 또는 고른 계좌)로 직접 알린다.
 * 사람마다 다른 링크는 만들지 않는다(링크가 새면 이력이 보이던 문제). 알림에 금액 이력은 싣지 않는다.
 * 계좌: 기본은 [공통](받는 분이 고름). 이름이 같아 보여도 자동으로 고르지 않고 확인 문구를 띄운다.
 *   고른 계좌가 받는 분 화면에서 먼저 골라져 있고, 받는 분이 다른 계좌로 바꿀 수 있다.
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
    if (!supabase) return { event: demoEvent(), sides: DEMO_EVENTS.demo!.sides.map((s) => ({ id: s.id, code: s.code, label: s.label, account_holder: s.account_holder })) };
    const [ev, sd] = await Promise.all([
      supabase.from('events').select('*').eq('id', id).single(),
      supabase.from('event_sides').select('id, code, label, account_holder').eq('event_id', id).order('sort_order'),
    ]);
    if (ev.error) throw ev.error;
    return { event: ev.data as OndayEvent, sides: (sd.data ?? []) as SideOpt[] };
  }, [id]);
  const groupsQ = useQuery(fetchNotifyGroups, []);
  // 알림 보내기 권한: 최초 등록자는 늘, 공동 관리자는 수락 때 받은 경우만 (DB도 같은 함수로 막는다). 예시는 ?perm=none으로 권한 없는 화면
  const permQ = useQuery(async () => {
    if (!supabase) return params.get('perm') !== 'none';
    const { data: ok, error } = await supabase.rpc('member_can', { p_event_id: id, p_perm: 'notify' });
    return error ? true : !!ok; // 확인하지 못하면 막지 않는다 (보낼 때 DB가 막는다)
  }, [id]);
  useEventMode(data?.event.mode);

  const [sel, setSel] = useState<Selection>(emptySelection);
  const [extra, setExtra] = useState<Recipient[]>([]); // 장부에 없는 분 직접 추가
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim());
  const [step, setStep] = useState<Step>('select');
  const [list, setList] = useState<Recipient[]>([]); // 서버가 확정한 최종 명단
  const [sideId, setSideId] = useState<string>(''); // '' = 공통
  const [sentN, setSentN] = useState(0);
  const [busy, setBusy] = useState(false);

  const groups = groupsQ.data?.groups ?? [];
  const count = pickedCount(sel, groups) + extra.length;

  if (!data || !groupsQ.data || permQ.data === undefined) return <p className="page muted">불러오는 중…</p>;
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

  const sides = data.sides;
  const linked = list.filter((r) => r.profile_id);
  const unlinked = list.filter((r) => !r.profile_id);
  const side = sides.find((s) => s.id === sideId) ?? null;
  const shareUrl = side ? appUrl(`/e/${data.event.public_slug}?s=${side.code}`) : appUrl(`/e/${data.event.public_slug}`);
  // 내 이름과 같은 예금주 계좌가 있으면 그쪽인지 한 번 더 확인하게 (자동으로 고르지는 않는다)
  const myName = profile?.name?.replace(/\s/g, '') ?? (supabase ? '' : '이지은');
  const sameNameSide = myName ? sides.find((s) => s.account_holder?.replace(/\s/g, '') === myName) : undefined;

  /** 보낸 기록은 모두 남긴다(지난번 명단용). 앱 알림은 연동된 분만 받는다(DB가 다시 확인) */
  async function send() {
    if (!supabase) {
      alert('예시 화면이라 실제로 보내지 않아요.');
      setSentN(linked.length);
      return setStep('sent');
    }
    setBusy(true);
    let done = 0;
    try {
      for (let i = 0; i < list.length; i += INSERT_CHUNK) {
        const chunk = list.slice(i, i + INSERT_CHUNK);
        const rows = chunk.map((p) => ({
          event_id: id,
          recipient_name: p.name,
          recipient_phone: p.phone,
          recipient_profile_id: p.profile_id,
          side_id: sideId || null,
          channel: (p.profile_id ? 'in_app' : 'share_link') as 'in_app' | 'share_link',
        }));
        const { error } = await requireSupabase().from('notifications_sent').insert(rows);
        if (error) throw error;
        done += chunk.filter((p) => p.profile_id).length;
      }
    } catch {
      setBusy(false);
      if (done) {
        alert(`${done}명까지만 보냈어요. 나머지는 잠시 뒤 '명단 고치기'에서 다시 골라 주세요.`);
        setSentN(done);
        return setStep('sent');
      }
      return alert('보내지 못했어요. 잠시 뒤 다시 해 주세요.');
    }
    setBusy(false);
    setSentN(done);
    setStep('sent');
  }

  const shareBox = (
    <ShareLinkBox
      url={shareUrl}
      title={data.event.title}
      description={[formatEventDate(data.event.starts_at), data.event.venue_name].filter(Boolean).join(' · ')}
      buttonTitle={data.event.type === 'funeral' ? '부고 보기' : data.event.type === 'wedding' ? '청첩장 보기' : '초대장 보기'}
      sideLabel={side?.label ?? null}
      people={unlinked}
    />
  );

  if (!permQ.data)
    return (
      <main className="page">
        <h1>알리기</h1>
        <p className="notice">
          이 행사의 <b>알림 보내기 권한</b>이 없어요. 앱 알림은 최초 등록자나 권한을 받은 분만 보낼 수 있어요. 필요하면 최초 등록자께 권한을 부탁해 주세요.
        </p>
        <p className="small muted">아래 링크는 누구나 보낼 수 있어요. 카카오톡 단체방이나 문자로 보내 주세요.</p>
        {shareBox}
      </main>
    );

  if (step === 'confirm')
    return (
      <main className="page">
        <h1>보내기 전 확인</h1>
        {list.length !== count && <p className="small muted">고르는 사이 지인 목록이 바뀌어 {list.length}명으로 확정했어요.</p>}

        {sides.length > 0 && (
          <section className="card stack">
            <b>어느 계좌로 안내할까요?</b>
            <div className="chips" role="group" aria-label="안내할 계좌">
              <button type="button" className="chip chip-sm" aria-pressed={sideId === ''} onClick={() => setSideId('')}>
                공통
              </button>
              {sides.map((s) => (
                <button type="button" key={s.id} className="chip chip-sm" aria-pressed={sideId === s.id} onClick={() => setSideId(s.id)}>
                  {s.label}
                </button>
              ))}
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              {side ? `받는 분 화면에 ${side.label} 계좌가 먼저 보여요. 받는 분이 다른 계좌로 바꿀 수 있어요.` : '공통: 받는 분이 어느 계좌로 보낼지 직접 골라요.'}
            </p>
            <p className="small status-warn" style={{ margin: 0 }}>
              ⚠ 보내기 전에 계좌를 확인해 주세요. 내 지인이 마음을 보낼 곳이 맞나요?
              {sameNameSide && sideId !== sameNameSide.id && ` (예금주가 내 이름과 같은 계좌: ${sameNameSide.label})`}
            </p>
          </section>
        )}

        <section className="card stack">
          <p style={{ margin: 0 }}>
            <b>앱 알림 {linked.length}명</b> <span className="small muted">· 나와 연동된 분</span>
          </p>
          {linked.length > 0 && (
            <details className="notify-final">
              <summary className="small">이름 보기</summary>
              <p className="small">{linked.map((r) => r.name).join(', ')}</p>
            </details>
          )}
          <p style={{ margin: 0 }}>
            <b>링크로 알릴 분 {unlinked.length}명</b> <span className="small muted">· 연동 안 됐거나 가입 전</span>
          </p>
          {unlinked.length > 0 && (
            <details className="notify-final">
              <summary className="small">이름 보기</summary>
              <p className="small">{unlinked.map((r) => r.name).join(', ')}</p>
            </details>
          )}
          <p className="small muted" style={{ margin: 0 }}>앱 알림에는 행사 안내와 계좌만 가요. 주고받은 금액은 보이지 않아요.</p>
        </section>

        <div className="row" style={{ marginTop: 'var(--space-4)' }}>
          <button className="btn" onClick={() => setStep('select')}>
            명단 고치기
          </button>
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => void send()} disabled={busy || list.length === 0}>
            {busy ? '보내는 중…' : linked.length ? `${linked.length}명에게 앱 알림 보내기` : '링크로 알리기'}
          </button>
        </div>
      </main>
    );

  if (step === 'sent')
    return (
      <main className="page">
        <h1>{sentN ? `${sentN}명에게 알림을 보냈어요` : '링크로 알려 주세요'}</h1>
        {sentN > 0 && <p className="muted">연동된 분의 앱 알림함에 들어갔어요.</p>}
        {unlinked.length > 0 ? (
          <>
            <h2>링크로 알릴 분 {unlinked.length}명</h2>
            <p className="small muted">아래 링크를 카카오톡 단체방이나 문자로 보내 주세요. 모두 같은 링크예요.</p>
            {shareBox}
          </>
        ) : (
          <Link className="btn btn-block" to={`/host/events/${id}`}>
            행사로 돌아가기
          </Link>
        )}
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

/** 연동 안 된 분께: 행사 공유 링크 하나(공통 또는 고른 계좌). 문자는 번호가 있는 분만 한 분씩 */
function ShareLinkBox({ url, title, description, buttonTitle, sideLabel, people }: {
  url: string; title: string; description: string; buttonTitle: string; sideLabel: string | null; people: Recipient[];
}) {
  const [copied, setCopied] = useState(false);
  const text = `${title} 안내드립니다.`;
  const withPhone = people.filter((p) => p.phone);
  return (
    <section className="card stack">
      <div className="small">
        <b>{sideLabel ? `${sideLabel} 계좌 링크` : '공통 링크'}</b>
        <div style={{ wordBreak: 'break-all' }}>{url}</div>
      </div>
      <KakaoShareButton className="btn btn-block" title={title} description={description} url={url} buttonTitle={buttonTitle} />
      <div className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        <button
          type="button"
          className="btn"
          style={{ flex: 1 }}
          onClick={async () => {
            await navigator.clipboard.writeText(`${text}\n${url}`);
            setCopied(true);
          }}
        >
          {copied ? '복사했어요' : '링크 복사'}
        </button>
        {'share' in navigator && (
          <button type="button" className="btn" style={{ flex: 1 }} onClick={() => void navigator.share({ title, text, url }).catch(() => {})}>
            공유하기
          </button>
        )}
      </div>
      {withPhone.length > 0 && (
        <details>
          <summary className="small">문자로 한 분씩 ({withPhone.length}명)</summary>
          <ul className="list">
            {withPhone.map((p) => (
              <li key={p.id}>
                <span style={{ flex: 1 }}>
                  <b>{p.name}</b>
                  <div className="small muted">{formatPhone(p.phone!)}</div>
                </span>
                <a className="btn" href={`sms:${normalizePhone(p.phone!)}?&body=${encodeURIComponent(`${text}\n${url}`)}`}>
                  문자
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
