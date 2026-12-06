import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { describeHistoryForOwner, formatPhone, formatWon, type Contact, type LedgerEntry } from '@onday/shared';
import { MaybeKnownCard } from '../../components/MaybeKnownCard';
import { Sheet } from '../../components/Sheet';
import { groupCounterparts, personSummary, type Counterpart } from '../../lib/counterparts';
import { DEMO_LEDGER } from '../../lib/demo';
import { requireSupabase, supabase } from '../../lib/supabase';
import { useQuery } from '../../lib/useQuery';

interface Store {
  entries: LedgerEntry[];
  contacts: Contact[];
}

/** 예시: 장부를 사람 단위로 묶어 지인으로 (화면 안에서만 바뀌고 저장되지 않는다) */
function demoStore(): Store {
  const people = groupCounterparts(DEMO_LEDGER);
  const contacts: Contact[] = people.map((p, i) => ({
    id: `demo-c${i}`, owner_id: 'demo-owner', name: p.name, group_label: p.group, notify_excluded: false, created_at: '', updated_at: '',
  }));
  const idOf = new Map(people.flatMap((p, i) => p.entries.map((e) => [e.id, `demo-c${i}`] as const)));
  return { contacts, entries: DEMO_LEDGER.map((e) => ({ ...e, contact_id: idOf.get(e.id) ?? null })) };
}

type Filter = { kind: 'all' } | { kind: 'excluded' } | { kind: 'group'; group: string };

/**
 * 지인 목록 (하단 탭). 장부 기록이 사람 단위로 묶여 자동으로 생긴다.
 * 여기서 이름·관계를 고치고, 알림 보낼 사람에서 빼고, 같은 사람을 합치고, 지운다.
 * 본인만 본다 (공동 관리자에게도 안 보임).
 */
export function PeoplePage() {
  const { data, reload, setData } = useQuery(async (): Promise<Store> => {
    if (!supabase) return demoStore();
    const [entries, contacts] = await Promise.all([supabase.from('ledger_entries').select('*'), supabase.from('contacts').select('*')]);
    if (entries.error) throw entries.error;
    if (contacts.error) throw contacts.error;
    return { entries: entries.data as LedgerEntry[], contacts: contacts.data as Contact[] };
  }, []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [openId, setOpenId] = useState<string | null>(null);

  const people = useMemo(() => {
    if (!data) return [];
    return groupCounterparts(data.entries, { contacts: data.contacts })
      .filter((p) => p.contactId) // 지인을 지우고 기록만 남긴 것은 장부 '기록별'에만
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [data]);
  const groups = useMemo(() => [...new Set(people.map((p) => p.group).filter(Boolean))].sort((a, b) => a!.localeCompare(b!, 'ko')) as string[], [people]);
  const excludedCount = people.filter((p) => p.excluded).length;
  const shown = people.filter(
    (p) =>
      (filter.kind === 'all' || (filter.kind === 'excluded' ? p.excluded : p.group === filter.group)) &&
      (!q.trim() || `${p.name} ${p.group ?? ''}`.includes(q.trim())),
  );
  const open = people.find((p) => p.contactId === openId) ?? null;

  /** 바꾸기: 서버면 저장 후 다시 불러오고, 예시면 화면 안에서만 */
  const actions = {
    async update(id: string, patch: Partial<Pick<Contact, 'name' | 'group_label' | 'notify_excluded'>>) {
      if (!supabase) return setData((s) => s && { ...s, contacts: s.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
      const { error } = await requireSupabase().from('contacts').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
      await reload();
    },
    async merge(keep: string, other: string) {
      if (!supabase)
        return setData((s) => {
          if (!s) return s;
          const o = s.contacts.find((c) => c.id === other);
          return {
            entries: s.entries.map((e) => (e.contact_id === other ? { ...e, contact_id: keep } : e)),
            contacts: s.contacts
              .filter((c) => c.id !== other)
              .map((c) => (c.id === keep ? { ...c, notify_excluded: c.notify_excluded || !!o?.notify_excluded, group_label: c.group_label ?? o?.group_label ?? null } : c)),
          };
        });
      const { error } = await requireSupabase().rpc('merge_contacts', { p_keep: keep, p_others: [other] });
      if (error) throw error;
      await reload();
    },
    async remove(id: string, withEntries: boolean) {
      if (!supabase)
        return setData((s) =>
          s && {
            contacts: s.contacts.filter((c) => c.id !== id),
            entries: withEntries ? s.entries.filter((e) => e.contact_id !== id) : s.entries.map((e) => (e.contact_id === id ? { ...e, contact_id: null } : e)),
          },
        );
      const { error } = await requireSupabase().rpc('delete_contact', { p_id: id, p_with_entries: withEntries });
      if (error) throw error;
      await reload();
    },
  };

  return (
    <main className="page">
      <div className="page-head">
        <h1>지인</h1>
        {data && <span className="muted small">{people.length}명</span>}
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
        <option value="all">전체 ({people.length})</option>
        {groups.map((g) => (
          <option key={g} value={`g:${g}`}>
            {g} ({people.filter((p) => p.group === g).length})
          </option>
        ))}
        {excludedCount > 0 && <option value="excluded">알림 제외 ({excludedCount})</option>}
      </select>
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·관계 찾기" aria-label="지인 찾기" />

      {!data ? (
        <p className="muted">불러오는 중…</p>
      ) : shown.length === 0 ? (
        <p className="muted">{people.length === 0 ? '아직 지인이 없어요. 장부에 기록을 남기면 여기에 모여요.' : '찾는 분이 없어요.'}</p>
      ) : (
        <ul className="list">
          {shown.map((p) => (
            <li key={p.key}>
              <button type="button" className="row-main" onClick={() => setOpenId(p.contactId)} aria-label={`${p.name} 관리`}>
                <span className="row-title">
                  <b>{p.name}</b>
                  {p.group && <span className="badge">{p.group}</span>}
                  {p.excluded && <span className="badge badge-muted">알림 제외</span>}
                </span>
                <span className="small">{personSummary(p.entries)}</span>
              </button>
              <span className="row-chevron" aria-hidden="true">›</span>
            </li>
          ))}
        </ul>
      )}

      {open && <ContactSheet key={open.contactId} person={open} people={people} groups={groups} actions={actions} onClose={() => setOpenId(null)} />}
    </main>
  );
}

type Actions = {
  update: (id: string, patch: Partial<Pick<Contact, 'name' | 'group_label' | 'notify_excluded'>>) => Promise<unknown>;
  merge: (keep: string, other: string) => Promise<unknown>;
  remove: (id: string, withEntries: boolean) => Promise<unknown>;
};

const dateOf = (e: LedgerEntry) => e.event_date ?? e.created_at;

/** 한 지인 관리: 이름·관계 고치기, 알림 받기 켜고 끄기, 합치기, 삭제 */
/** 관계 고르기의 '+ 직접 입력' (실제 관계 이름과 겹치지 않는 값) */
const NEW_GROUP = '__new__';

function ContactSheet({ person, people, groups, actions, onClose }: { person: Counterpart; people: Counterpart[]; groups: string[]; actions: Actions; onClose: () => void }) {
  const id = person.contactId!;
  const [name, setName] = useState(person.name);
  const [group, setGroup] = useState(person.group ?? '');
  const [typing, setTyping] = useState(false); // 관계 '+ 직접 입력'을 골랐는지
  const [step, setStep] = useState<'edit' | 'merge' | 'delete'>('edit');
  const [mq, setMq] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = name.trim() !== person.name || (group.trim() || null) !== (person.group ?? null);
  const sorted = [...person.entries].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
    } catch {
      setError('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  function save(ev: FormEvent) {
    ev.preventDefault();
    if (!name.trim()) return setError('이름을 적어 주세요.');
    void run(() => actions.update(id, { name: name.trim(), group_label: group.trim() || null }));
  }

  if (step === 'merge') {
    const others = people.filter((p) => p.contactId !== id && (!mq.trim() || `${p.name} ${p.group ?? ''}`.includes(mq.trim())));
    return (
      <Sheet title="같은 분과 합치기" onClose={onClose}>
        <p className="small" style={{ marginTop: 0 }}>
          <b>{person.name}</b>님과 같은 분을 고르세요. 고른 분의 기록이 이쪽으로 옮겨지고 이름은 <b>{person.name}</b>으로 남아요.
        </p>
        <input className="input" type="search" value={mq} onChange={(e) => setMq(e.target.value)} placeholder="이름·관계 찾기" aria-label="합칠 지인 찾기" autoFocus />
        <ul className="list merge-list">
          {others.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                className="row-main"
                disabled={busy}
                onClick={() => {
                  const n = p.entries.length;
                  if (!window.confirm(`${p.name}${p.group ? `(${p.group})` : ''}님을 ${person.name}님으로 합칠까요?\n기록 ${n}건이 옮겨지고, 되돌릴 수 없어요.`)) return;
                  void run(() => actions.merge(id, p.contactId!), () => setStep('edit'));
                }}
              >
                <span className="row-title">
                  <b>{p.name}</b>
                  {p.group && <span className="badge">{p.group}</span>}
                </span>
                <span className="small">{personSummary(p.entries)}</span>
              </button>
            </li>
          ))}
        </ul>
        {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
        <button type="button" className="btn btn-block" onClick={() => setStep('edit')}>
          돌아가기
        </button>
      </Sheet>
    );
  }

  if (step === 'delete') {
    const n = person.entries.length;
    return (
      <Sheet title={`${person.name}님 지우기`} onClose={onClose}>
        <p style={{ marginTop: 0 }}>장부 기록은 어떻게 할까요?</p>
        <div className="stack">
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void run(() => actions.remove(id, false), onClose)}>
            지인에서만 지우기{n > 0 && ' (장부 기록은 남김)'}
          </button>
          {n > 0 && (
            <button
              type="button"
              className="btn btn-block btn-danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`${person.name}님의 장부 기록 ${n}건도 함께 지울까요? 되돌릴 수 없어요.`)) return;
                void run(() => actions.remove(id, true), onClose);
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
  }

  return (
    <Sheet title={person.name} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <label className="field">
          <span>이름</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
        </label>
        <label className="field">
          <span>관계 (선택)</span>
          <select
            className="input"
            value={typing ? NEW_GROUP : group}
            onChange={(e) => {
              if (e.target.value === NEW_GROUP) return (setTyping(true), setGroup(''));
              setTyping(false);
              setGroup(e.target.value);
            }}
          >
            <option value="">관계 없음</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
            <option value={NEW_GROUP}>+ 직접 입력</option>
          </select>
        </label>
        {typing && (
          <label className="field">
            <span>새 관계 이름</span>
            <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} maxLength={20} placeholder="예: 회사, 대학 동기, 친척" autoComplete="off" autoFocus />
          </label>
        )}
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
            aria-checked={!person.excluded}
            disabled={busy}
            onClick={() => void run(() => actions.update(id, { notify_excluded: !person.excluded }))}
          >
            <span>
              알림 보낼 사람에 넣기
              <small>{person.excluded ? '내 경조사 알림을 보낼 때 명단에 나오지 않아요' : '내 경조사 알림을 보낼 때 명단에 나와요'}</small>
            </span>
            <span className="switch" aria-hidden="true" />
          </button>
        </li>
      </ul>

      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}

      <h3 className="people-sub">주고받은 기록</h3>
      <p className="small" style={{ margin: '0 0 var(--space-2)' }}>
        {personSummary(person.entries)}
        {person.phone && <span className="muted"> · {formatPhone(person.phone)}</span>}
      </p>
      {sorted.length > 0 && (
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
      )}

      <div className="people-actions">
        <button type="button" className="btn btn-block" onClick={() => setStep('merge')} disabled={people.length < 2}>
          같은 분과 합치기
        </button>
        <button type="button" className="btn btn-ghost btn-block people-delete" onClick={() => setStep('delete')}>
          지인 지우기
        </button>
      </div>
    </Sheet>
  );
}
