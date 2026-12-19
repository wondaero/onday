import { LOCAL } from '../../lib/mode';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { describeHistoryForOwner, formatPhone, formatWon, formatWonShort, type Contact, type LedgerEntry } from '@onday/shared';
import { GroupSelect } from '../../components/GroupSelect';
import { MaybeKnownCard } from '../../components/MaybeKnownCard';
import { Sheet } from '../../components/Sheet';
import {
  MERGE_NOTE_MAX,
  MERGE_NOTE_SAME_PHONE,
  PERSON_ENTRIES,
  fetchMerges,
  fetchPeople,
  fetchPeopleCounts,
  fetchPersonEntries,
  mergePeople,
  personRowSummary,
  removePerson,
  updatePerson,
  type PersonRow,
} from '../../lib/people';
import { usePaged } from '../../lib/usePaged';
import { useDebounced } from '../../lib/useDebounced';
import { PagedStatus } from '../../components/PagedStatus';
import { useQuery } from '../../lib/useQuery';

type Filter = { kind: 'all' } | { kind: 'excluded' } | { kind: 'group'; group: string };

/**
 * 지인 목록 (하단 탭). 장부 기록이 사람 단위로 묶여 자동으로 생긴다.
 * 여기서 이름·관계를 고치고, 알림 보낼 사람에서 빼고, 같은 사람을 합치고, 지운다.
 * 본인만 본다 (공동 관리자에게도 안 보임).
 * 불러오기: 30명씩(무한 스크롤) + 사람별 요약은 서버(my_people)에서. 장부 전체를 받지 않는다.
 */
export function PeoplePage() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim());
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [open, setOpen] = useState<PersonRow | null>(null); // 목록을 다시 불러와도 시트는 그대로
  const counts = useQuery(fetchPeopleCounts, []);
  const list = usePaged(
    (from) => fetchPeople({ q: dq, group: filter.kind === 'group' ? filter.group : null, filter: filter.kind === 'excluded' ? 'excluded' : 'all' }, from),
    [dq, filter.kind, filter.kind === 'group' ? filter.group : ''],
  );
  const c = counts.data;

  /** 고친 뒤: 목록·숫자를 다시 */
  const refresh = () => {
    list.reset();
    void counts.reload();
  };

  return (
    <main className="page">
      <div className="page-head">
        <h1>지인</h1>
        {c && <span className="muted small">{c.total}명</span>}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        장부에 적은 분이 자동으로 모여요. 나만 볼 수 있어요. <Link to="/host/stats">한 해 정리 보기</Link>
      </p>
      {!LOCAL && <MaybeKnownCard />}

      <select
        className="input events-filter people-filter"
        aria-label="지인 거르기"
        value={filter.kind === 'group' ? `g:${filter.group}` : filter.kind}
        onChange={(e) => {
          const v = e.target.value;
          setFilter(v === 'all' || v === 'excluded' ? { kind: v } : { kind: 'group', group: v.slice(2) });
        }}
      >
        <option value="all">전체{c ? ` (${c.total})` : ''}</option>
        {c?.groups.map((g) => (
          <option key={g.group} value={`g:${g.group}`}>
            {g.group} ({g.n})
          </option>
        ))}
        {!!c?.excluded && <option value="excluded">알림 제외 ({c.excluded})</option>}
      </select>
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·관계 찾기" aria-label="지인 찾기" />

      {list.items.length === 0 && !list.busy && !list.failed && (
        <p className="muted">{c?.total === 0 ? '아직 지인이 없어요. 장부에 기록을 남기면 여기에 모여요.' : '찾는 분이 없어요.'}</p>
      )}
      <ul className="list">
        {list.items.map((p) => (
          <li key={p.id}>
            <button type="button" className="row-main" onClick={() => setOpen(p)} aria-label={`${p.name} 관리`}>
              <span className="row-title">
                <b>{p.name}</b>
                {p.group_label && <span className="badge">{p.group_label}</span>}
                {p.notify_excluded && <span className="badge badge-muted">알림 제외</span>}
                {p.same_phone_as && <span className="badge badge-warn">같은 번호 확인</span>}
              </span>
              <span className="small">{personRowSummary(p)}</span>
            </button>
            <span className="row-chevron" aria-hidden="true">›</span>
          </li>
        ))}
        <li ref={list.endRef} aria-hidden="true" className="list-end" />
      </ul>
      <PagedStatus busy={list.busy} failed={list.failed} retry={list.retry} />

      {open && c && <ContactSheet key={open.id} person={open} groups={c.groups.map((g) => g.group)} onPerson={setOpen} onChanged={refresh} onClose={() => setOpen(null)} />}
    </main>
  );
}

const dateOf = (e: { event_date: string | null; created_at: string }) => e.event_date ?? e.created_at;

/**
 * 이분과 주고받은 합계를 나란히, 차이는 사실로만 ("받은 마음이 5만 원 더 많아요").
 * '갚아야 함' 같은 판정은 하지 않는다: 화환·금액 모름 기록도 있고, 관계마다 기준이 다르다.
 * 합계는 서버 요약(person), 금액 모름 건수는 불러온 기록(최근 PERSON_ENTRIES건)으로 센다.
 */
function GiveTakeSummary({ person, entries }: { person: PersonRow; entries?: Pick<LedgerEntry, 'direction' | 'amount'>[] | null }) {
  const g = person.given_sum;
  const r = person.received_sum;
  if (!person.given_count && !person.received_count) return <p className="small muted">아직 기록이 없어요.</p>;
  const unknown = entries?.filter((e) => e.amount == null).length ?? 0;
  const diff = Math.abs(g - r);
  const line = !person.given_count
    ? '아직 보낸 마음은 없어요.'
    : !person.received_count
      ? '아직 받은 마음은 없어요.'
      : g === r
        ? '주고받은 금액이 같아요.'
        : `${r > g ? '받은' : '보낸'} 마음이 ${formatWonShort(diff)} 더 많아요.`;
  return (
    <div className="card give-take">
      <div className="stat-pair">
        <div>
          <span className="small muted">보낸 마음 · {person.given_count}번</span>
          <strong>{g ? formatWon(g) : '-'}</strong>
        </div>
        <div>
          <span className="small muted">받은 마음 · {person.received_count}번</span>
          <strong>{r ? formatWon(r) : '-'}</strong>
        </div>
        <p className="small">{line}</p>
        {unknown > 0 && <p className="small muted">금액 모름·선물 {unknown}건은 합계에서 빠져 있어요.</p>}
      </div>
    </div>
  );
}

/**
 * 한 지인 관리: 이름·관계 고치기, 알림 받기 켜고 끄기, 합치기, 삭제.
 * 요약 숫자는 서버 요약(person), 기록 목록은 이분 것만 따로 (최근 200건).
 */
function ContactSheet({
  person,
  groups,
  onPerson,
  onChanged,
  onClose,
}: {
  person: PersonRow;
  groups: string[];
  onPerson: (p: PersonRow) => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const id = person.id;
  const [name, setName] = useState(person.name);
  const [group, setGroup] = useState(person.group_label ?? '');
  const [step, setStep] = useState<'edit' | 'merge' | 'confirm' | 'delete'>('edit');
  // 합칠 분 (고른 뒤 확인·메모 단계)
  const [target, setTarget] = useState<PersonRow | null>(null);
  const merges = useQuery(() => fetchMerges(id), [id]);
  // 같은 번호인 지인 (번호는 같은데 이름이 달라 따로 둔 경우만 한 번 불러온다)
  const samePhone = useQuery(
    async () => (person.same_phone_as && person.same_phone_name ? ((await fetchPeople({ q: person.same_phone_name }, 0, 100)).find((p) => p.id === person.same_phone_as) ?? null) : null),
    [person.same_phone_as],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const history = useQuery(() => fetchPersonEntries(id), [id]);
  const changed = name.trim() !== person.name || (group.trim() || null) !== (person.group_label ?? null);
  const n = person.given_count + person.received_count;

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
      after?.();
    } catch {
      setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };
  const patch = (p: Partial<Pick<Contact, 'name' | 'group_label' | 'notify_excluded' | 'same_phone_as'>>) =>
    run(
      () => updatePerson(id, p),
      () => onPerson({ ...person, ...p }),
    );

  function save(ev: FormEvent) {
    ev.preventDefault();
    if (!name.trim()) return setError('이름을 적어 주세요.');
    void patch({ name: name.trim(), group_label: group.trim() || null });
  }

  // 단계마다 같은 <Sheet>를 쓴다: 다른 컴포넌트로 바꾸면 창이 닫혔다 열리며 '뒤로 가기' 기록이 꼬여 새 창이 바로 닫힌다
  if (step === 'merge')
    return (
      <Sheet title="같은 분과 합치기" onClose={onClose}>
        <MergeBody
          person={person}
          onBack={() => setStep('edit')}
          onPick={(o) => {
            setTarget(o);
            setStep('confirm');
          }}
        />
      </Sheet>
    );

  if (step === 'confirm' && target)
    return (
      <Sheet title="같은 분과 합치기" onClose={onClose}>
        <ConfirmMerge
          person={person}
          other={target}
          busy={busy}
          error={error}
          onBack={() => setStep(person.same_phone_as === target.id ? 'edit' : 'merge')}
          onMerge={(note, keepName) =>
            void run(
              async () => {
                await mergePeople(id, target.id, note);
                if (keepName !== person.name) await updatePerson(id, { name: keepName });
              },
              () => {
                const o = target;
                // 합친 분의 숫자를 더해 두고, 기록·합친 기록은 다시 불러온다
                onPerson({
                  ...person,
                  name: keepName,
                  notify_excluded: person.notify_excluded || o.notify_excluded,
                  group_label: person.group_label ?? o.group_label,
                  given_count: person.given_count + o.given_count,
                  given_sum: person.given_sum + o.given_sum,
                  received_count: person.received_count + o.received_count,
                  received_sum: person.received_sum + o.received_sum,
                  phone: person.phone ?? o.phone,
                  same_phone_as: person.same_phone_as === o.id ? null : person.same_phone_as,
                  same_phone_name: person.same_phone_as === o.id ? null : person.same_phone_name,
                });
                setName(keepName);
                setTarget(null);
                void history.reload();
                void merges.reload();
                setStep('edit');
              },
            )
          }
        />
      </Sheet>
    );

  if (step === 'delete')
    return (
      <Sheet title={`${person.name}님 지우기`} onClose={onClose}>
        <p style={{ marginTop: 0 }}>장부 기록은 어떻게 할까요?</p>
        <div className="stack">
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void run(() => removePerson(id, false), onClose)}>
            지인에서만 지우기{n > 0 && ' (장부 기록은 남김)'}
          </button>
          {n > 0 && (
            <button
              type="button"
              className="btn btn-block btn-danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`${person.name}님의 장부 기록 ${n}건도 함께 지울까요? 되돌릴 수 없어요.`)) return;
                void run(() => removePerson(id, true), onClose);
              }}
            >
              장부 기록 {n}건까지 지우기
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setStep('edit')}>
            취소
          </button>
        </div>
        {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      </Sheet>
    );

  const sorted = [...(history.data ?? [])].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const sp = samePhone.data;
  return (
    <Sheet title={person.name} onClose={onClose}>
      {person.same_phone_as && (
        <div className="notice same-phone">
          <p style={{ margin: 0 }}>
            <b>{person.same_phone_name}</b>
            {sp?.group_label ? `(${sp.group_label})` : ''}님과 번호가 같아요{person.phone ? ` (${formatPhone(person.phone)})` : ''}. 같은 분인가요?
          </p>
          <p className="small muted" style={{ margin: 'var(--space-1) 0 var(--space-3)' }}>
            번호가 같아도 이름이 달라 따로 두었어요. 개명·별명이면 합치고, 가족이 같이 쓰는 번호면 다른 분으로 두세요.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              disabled={busy || !sp}
              onClick={() => {
                if (!sp) return;
                setTarget(sp);
                setStep('confirm');
              }}
            >
              같은 분 · 합치기
            </button>
            <button type="button" className="btn" style={{ flex: 1 }} disabled={busy} onClick={() => void patch({ same_phone_as: null })}>
              다른 분이에요
            </button>
          </div>
        </div>
      )}
      <form onSubmit={save} noValidate>
        <label className="field">
          <span>이름</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
        </label>
        <GroupSelect value={group} onChange={setGroup} groups={groups} />
        {changed && (
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? '저장하는 중…' : '저장'}
          </button>
        )}
      </form>

      <ul className="link-list people-settings">
        <li>
          <button
            type="button"
            className="switch-row"
            role="switch"
            aria-checked={!person.notify_excluded}
            disabled={busy}
            onClick={() => void patch({ notify_excluded: !person.notify_excluded })}
          >
            <span>
              알림 보낼 사람에 넣기
              <small>{person.notify_excluded ? '내 경조사 알림을 보낼 때 명단에 나오지 않아요' : '내 경조사 알림을 보낼 때 명단에 나와요'}</small>
            </span>
            <span className="switch" aria-hidden="true" />
          </button>
        </li>
      </ul>

      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}

      <h3 className="people-sub">주고받은 마음</h3>
      <GiveTakeSummary person={person} entries={history.data} />
      {person.phone && <p className="small muted" style={{ margin: '0 0 var(--space-2)' }}>{formatPhone(person.phone)}</p>}
      {!history.data ? (
        <p className="small muted">불러오는 중…</p>
      ) : (
        sorted.length > 0 && (
          <ul className="list person-history">
            {sorted.map((e) => (
              <li key={e.id} data-mode={e.event_type === 'funeral' ? 'condolence' : undefined}>
                <Link className="row-main" to={`/host/records/${e.id}`} aria-label={`${describeHistoryForOwner(e)} 기록 고치기`}>
                  <span className="row-title">
                    <span className={`badge ${e.direction === 'given' ? 'badge-brand' : ''}`}>{e.direction === 'given' ? '보냄' : '받음'}</span>
                    <b>{describeHistoryForOwner(e).replace(/ · .*$/, '')}</b>
                  </span>
                  <span className="small">{e.amount != null ? formatWon(e.amount) : (e.gift_note ?? '금액 모름')}</span>
                </Link>
                <span className="row-chevron" aria-hidden="true">›</span>
              </li>
            ))}
          </ul>
        )
      )}
      {sorted.length >= PERSON_ENTRIES && <p className="small muted">최근 {PERSON_ENTRIES}건까지 보여요.</p>}

      {!!merges.data?.length && (
        <>
          <h3 className="people-sub">합친 기록</h3>
          <ul className="merge-log">
            {merges.data.map((m) => (
              <li key={m.id}>
                <span>
                  <b>{m.merged_name}</b>
                  {m.merged_group && <span className="muted"> ({m.merged_group})</span>}님을 합침
                  <span className="muted small"> · {m.created_at.slice(0, 10).replace(/-/g, '.')}</span>
                </span>
                {m.note && <span className="small">{m.note}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="people-actions">
        <button type="button" className="btn btn-block" onClick={() => setStep('merge')}>
          같은 분과 합치기
        </button>
        <button type="button" className="btn btn-ghost btn-block people-delete" onClick={() => setStep('delete')}>
          지인 지우기
        </button>
      </div>
    </Sheet>
  );
}

/** 같은 분과 합치기: 이름·관계로 찾고 30명씩 (지인 전체를 받지 않는다) */
function MergeBody({ person, onPick, onBack }: { person: PersonRow; onPick: (o: PersonRow) => void; onBack: () => void }) {
  const [mq, setMq] = useState('');
  const dq = useDebounced(mq.trim());
  const box = useRef<HTMLUListElement>(null);
  const list = usePaged((from) => fetchPeople({ q: dq }, from), [dq], { root: box });
  const others = list.items.filter((p) => p.id !== person.id);
  return (
    <>
      <p className="small" style={{ marginTop: 0 }}>
        <b>{person.name}</b>님과 같은 분을 고르세요. 다음 단계에서 남길 이름과 합치는 이유를 적어요.
      </p>
      <input className="input" type="search" value={mq} onChange={(e) => setMq(e.target.value)} placeholder="이름·관계 찾기" aria-label="합칠 지인 찾기" autoFocus />
      <ul ref={box} className="list merge-list">
        {others.map((p) => (
          <li key={p.id}>
            <button type="button" className="row-main" onClick={() => onPick(p)}>
              <span className="row-title">
                <b>{p.name}</b>
                {p.group_label && <span className="badge">{p.group_label}</span>}
              </span>
              <span className="small">{personRowSummary(p)}</span>
            </button>
          </li>
        ))}
        <li ref={list.endRef} aria-hidden="true" className="list-end" />
      </ul>
      {!list.busy && !list.failed && others.length === 0 && <p className="small muted">{dq ? '찾는 분이 없어요.' : '합칠 다른 지인이 없어요.'}</p>}
      <PagedStatus busy={list.busy} failed={list.failed} retry={list.retry} />
      <button type="button" className="btn btn-block" onClick={onBack}>
        돌아가기
      </button>
    </>
  );
}

/**
 * 합치기 확인: 누구를 합치는지 다시 보여 주고, 남길 이름과 합치는 이유(메모)를 받는다.
 * 번호가 같으면 메모를 '번호가 같아 합침'으로 미리 채운다. 메모는 '합친 기록'에 남고 나만 본다.
 */
function ConfirmMerge({
  person,
  other,
  busy,
  error,
  onMerge,
  onBack,
}: {
  person: PersonRow;
  other: PersonRow;
  busy: boolean;
  error: string | null;
  onMerge: (note: string, keepName: string) => void;
  onBack: () => void;
}) {
  const samePhone = !!person.phone && person.phone === other.phone;
  const [note, setNote] = useState(samePhone ? MERGE_NOTE_SAME_PHONE : '');
  const [keepName, setKeepName] = useState(person.name);
  const k = other.given_count + other.received_count;
  const label = (p: PersonRow) => `${p.name}${p.group_label ? `(${p.group_label})` : ''}`;
  return (
    <>
      <p style={{ marginTop: 0 }}>
        <b>{label(other)}</b>님을 <b>{label(person)}</b>님과 같은 분으로 합칠까요?
      </p>
      <ul className="merge-compare">
        {[person, other].map((p) => (
          <li key={p.id}>
            <b>{label(p)}</b>
            <span className="small">
              {personRowSummary(p)}
              {p.phone && <span className="muted"> · {formatPhone(p.phone)}</span>}
            </span>
          </li>
        ))}
      </ul>
      {person.name !== other.name && (
        <fieldset className="field merge-name">
          <legend>남길 이름</legend>
          <div className="chips">
            {[person.name, other.name].map((n) => (
              <button key={n} type="button" className="chip" aria-pressed={keepName === n} onClick={() => setKeepName(n)}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <label className="field">
        <span>합치는 이유 (선택)</span>
        <input className="input" value={note} maxLength={MERGE_NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="예: 개명하심, 같은 회사 김 과장" />
        <small className="muted">'합친 기록'에 {other.name}님 이름·관계와 함께 남아요. 나만 봐요.</small>
      </label>
      <p className="small" style={{ color: 'var(--status-warn)' }}>
        기록 {k}건이 {keepName}님 쪽으로 옮겨지고, 되돌릴 수 없어요.
      </p>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="stack">
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => onMerge(note, keepName)}>
          {busy ? '합치는 중…' : '합치기'}
        </button>
        <button type="button" className="btn btn-block" disabled={busy} onClick={onBack}>
          돌아가기
        </button>
      </div>
    </>
  );
}
