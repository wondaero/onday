import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { describeHistoryForOwner, formatPhone, formatWon, type Contact } from '@onday/shared';
import { GroupSelect } from '../../components/GroupSelect';
import { MaybeKnownCard } from '../../components/MaybeKnownCard';
import { Sheet } from '../../components/Sheet';
import {
  PERSON_ENTRIES,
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
        장부에 적은 분이 자동으로 모여요. 나만 볼 수 있어요.
      </p>
      <MaybeKnownCard />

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
  const [step, setStep] = useState<'edit' | 'merge' | 'delete'>('edit');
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
  const patch = (p: Partial<Pick<Contact, 'name' | 'group_label' | 'notify_excluded'>>) =>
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
        busy={busy}
        error={error}
        onBack={() => setStep('edit')}
        onPick={(o) =>
          void run(
            () => mergePeople(id, o.id),
            () => {
              // 합친 분의 숫자를 더해 두고, 기록은 다시 불러온다
              onPerson({
                ...person,
                notify_excluded: person.notify_excluded || o.notify_excluded,
                group_label: person.group_label ?? o.group_label,
                given_count: person.given_count + o.given_count,
                given_sum: person.given_sum + o.given_sum,
                received_count: person.received_count + o.received_count,
                received_sum: person.received_sum + o.received_sum,
                phone: person.phone ?? o.phone,
              });
              void history.reload();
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
  return (
    <Sheet title={person.name} onClose={onClose}>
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

      <h3 className="people-sub">주고받은 기록</h3>
      <p className="small" style={{ margin: '0 0 var(--space-2)' }}>
        {personRowSummary(person)}
        {person.phone && <span className="muted"> · {formatPhone(person.phone)}</span>}
      </p>
      {!history.data ? (
        <p className="small muted">불러오는 중…</p>
      ) : (
        sorted.length > 0 && (
          <ul className="list person-history">
            {sorted.map((e) => (
              <li key={e.id} data-mode={e.event_type === 'funeral' ? 'condolence' : undefined}>
                <Link className="row-main" to={`/host/records/${e.id}`} aria-label={`${describeHistoryForOwner(e)} 기록 고치기`}>
                  <span className="row-title">
                    <span className={`badge ${e.direction === 'given' ? 'badge-brand' : ''}`}>{e.direction === 'given' ? '냄' : '받음'}</span>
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
function MergeBody({
  person,
  busy,
  error,
  onPick,
  onBack,
}: {
  person: PersonRow;
  busy: boolean;
  error: string | null;
  onPick: (o: PersonRow) => void;
  onBack: () => void;
}) {
  const [mq, setMq] = useState('');
  const dq = useDebounced(mq.trim());
  const box = useRef<HTMLUListElement>(null);
  const list = usePaged((from) => fetchPeople({ q: dq }, from), [dq], { root: box });
  const others = list.items.filter((p) => p.id !== person.id);
  return (
    <>
      <p className="small" style={{ marginTop: 0 }}>
        <b>{person.name}</b>님과 같은 분을 고르세요. 고른 분의 기록이 이쪽으로 옮겨지고 이름은 <b>{person.name}</b>으로 남아요.
      </p>
      <input className="input" type="search" value={mq} onChange={(e) => setMq(e.target.value)} placeholder="이름·관계 찾기" aria-label="합칠 지인 찾기" autoFocus />
      <ul ref={box} className="list merge-list">
        {others.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="row-main"
              disabled={busy}
              onClick={() => {
                const k = p.given_count + p.received_count;
                if (!window.confirm(`${p.name}${p.group_label ? `(${p.group_label})` : ''}님을 ${person.name}님으로 합칠까요?\n기록 ${k}건이 옮겨지고, 되돌릴 수 없어요.`)) return;
                onPick(p);
              }}
            >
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
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <button type="button" className="btn btn-block" onClick={onBack}>
        돌아가기
      </button>
    </>
  );
}
