import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { BRAND, formatWon, parseAmount, sanitizeRemitLink, type PublicEvent, type Terms } from '@onday/shared';
import { GuestNoteCard } from '../../components/GuestNoteCard';
import { fetchPublicEvent, savePendingClaim, submitContribution, trackMetric } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { useEventMode } from '../../lib/theme';
import { useAuth } from '../../lib/auth';
import { EventInfo } from '../../components/EventInfo';
import { photoUrl } from '../../lib/photo';

type Side = PublicEvent['sides'][number];

/**
 * 하객 페이지 /e/:slug (QR로 들어오는 곳) — 설치·로그인 없이 끝까지.
 *
 *  1) 계좌가 먼저: 측을 고르면 바로 계좌·송금 버튼이 보인다.
 *     측별 QR(/e/:slug?s=:code)로 들어오면 그 측 계좌가 바로 보이고, 다른 측은 접어 둔다.
 *  2) 기록 남기기는 선택: 이름·금액을 적고 버튼을 누르면 주최 측 명단에 기록된다.
 *     이 버튼은 송금이 아니다 → 기록 영역 위와 버튼 바로 위, 두 곳에 반드시 안내한다.
 *  3) 로그인도 선택:
 *     - 로그인 상태로 기록 → 그 기록을 바로 내 계정에 연결 (claim_contribution)
 *     - 비로그인 → 기록은 주최자에게 전달되지만 내 계정과 연결되지 않는다.
 *       (이 기기에 claim 토큰을 보관해 두었다가 나중에 가입하면 연결할 수 있다)
 */
export function GuestEventPage() {
  const { slug = '' } = useParams();
  const [event, setEvent] = useState<PublicEvent | null | undefined>(undefined);
  const terms = useEventMode(event?.mode);
  const [sideId, setSideId] = useState<string | null>(null);
  const [params] = useSearchParams();
  const presetCode = params.get('s');
  const [showAllSides, setShowAllSides] = useState(false);

  useEffect(() => {
    fetchPublicEvent(slug).then(setEvent, () => setEvent(null));
  }, [slug]);

  // 측별 QR로 들어왔으면 그 측, 측이 하나뿐이면 그 측을 자동 선택
  useEffect(() => {
    if (!event) return;
    const preset = presetCode ? event.sides.find((s) => s.code === presetCode) : undefined;
    if (preset) setSideId(preset.id);
    else if (event.sides.length === 1) setSideId(event.sides[0]!.id);
  }, [event, presetCode]);

  if (event === undefined) return <p className="page muted">불러오는 중…</p>;
  if (event === null)
    return (
      <main className="page">
        <h1>행사를 찾을 수 없습니다</h1>
        <p className="muted">링크가 정확한지 확인해 주세요.</p>
      </main>
    );

  const isCondolence = event.mode === 'condolence';
  const side = event.sides.find((s) => s.id === sideId) ?? null;
  const cameByPreset = !!presetCode && side?.code === presetCode;
  const showChips = event.sides.length > 1 && (!cameByPreset || showAllSides);

  return (
    <main className="page">
      <ThanksCard event={event} />
      <EventInfo event={event} />

      {/* 1) 계좌 먼저 */}
      <section className="card stack">
        <h2>{terms.accountSection}</h2>
        {cameByPreset && !showAllSides && <p style={{ margin: 0, fontWeight: 'var(--weight-strong)' }}>{side!.label}</p>}
        {showChips && (
          <div className="chips" role="group" aria-label="누구 측">
            {event.sides.map((s) => (
              <button type="button" key={s.id} className="chip" aria-pressed={sideId === s.id} onClick={() => setSideId(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
        )}
        {side ? <AccountBox side={side} slug={slug} /> : <p className="muted">누구 측인지 고르시면 계좌가 보입니다.</p>}
        {cameByPreset && !showAllSides && event.sides.length > 1 && (
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setShowAllSides(true)}>
            다른 분 계좌 보기
          </button>
        )}
      </section>

      {/* 2) 기록 남기기 (선택) */}
      <RecordSection event={event} slug={slug} side={side} terms={terms} />

      {/* 3) 하객 본인만 보는 메모 (주차·교통·식사 등) */}
      <GuestNoteCard slug={slug} />

      {/* 수요 검증: 화환 버튼 자리만. 조의 모드에서는 상업적 요소를 두지 않는다. */}
      {!isCondolence && <WreathPlaceholder slug={slug} />}

      <p className="footer-brand">
        {isCondolence ? BRAND.name : BRAND.slogan}
        <br />
        <Link to="/privacy" style={{ color: 'inherit' }}>
          개인정보 처리방침
        </Link>
      </p>
    </main>
  );
}

function AccountBox({ side, slug }: { side: Side; slug: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [side.id]);
  const toss = sanitizeRemitLink(side.toss_link, 'toss');
  const kakaopay = sanitizeRemitLink(side.kakaopay_link, 'kakaopay');

  async function copy() {
    await navigator.clipboard.writeText(side.account_number ?? '');
    setCopied(true);
    trackMetric(slug, 'account_copy');
  }

  return (
    <div className="stack">
      {side.account_number ? (
        <div className="notice" style={{ margin: 0 }}>
          <p style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-strong)' }}>{side.account_number}</p>
          <p style={{ margin: 0 }}>
            {side.bank_name} {side.account_holder && `· 예금주 ${side.account_holder}`}
          </p>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 'var(--space-3)' }} onClick={copy}>
            {copied ? '복사했어요' : '계좌번호 복사'}
          </button>
        </div>
      ) : (
        <p className="muted">등록된 계좌가 없습니다.</p>
      )}
      {toss && (
        <a className="btn btn-block" href={toss} target="_blank" rel="noopener noreferrer" onClick={() => trackMetric(slug, 'toss_click')}>
          토스로 보내기
        </a>
      )}
      {kakaopay && (
        <a className="btn btn-block" href={kakaopay} target="_blank" rel="noopener noreferrer" onClick={() => trackMetric(slug, 'kakaopay_click')}>
          카카오페이로 보내기
        </a>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        송금은 사용하시는 은행 앱{toss || kakaopay ? '이나 위 버튼' : ''}에서 직접 해 주세요. 금액은 송금 앱에서 입력합니다.
      </p>
    </div>
  );
}

/** 이 버튼은 송금이 아니라는 안내. 눈에 띄게, 조의 모드에서는 이모지 없이 */
function NotTransferNotice({ text, condolence }: { text: string; condolence: boolean }) {
  return (
    <div role="note" className="notice" style={{ margin: 0 }}>
      <b>{condolence ? '안내' : '꼭 읽어 주세요'}</b>
      <p style={{ margin: 'var(--space-1) 0 0' }}>{text}</p>
    </div>
  );
}

function RecordSection({ event, slug, side, terms }: { event: PublicEvent; slug: string; side: Side | null; terms: Terms }) {
  const { session, profile } = useAuth();
  const condolence = event.mode === 'condolence';

  // 로그인하러 카카오에 다녀와도 입력값이 남도록 sessionStorage에 임시 보관
  const draftKey = `onday.draft.${slug}`;
  const draft = useMemo(() => {
    try {
      return JSON.parse(sessionStorage.getItem(draftKey) ?? '{}') as Partial<Record<'name' | 'amountText' | 'memo' | 'message', string>>;
    } catch {
      return {};
    }
  }, [draftKey]);
  const [name, setName] = useState(draft.name ?? '');
  const [amountText, setAmountText] = useState(draft.amountText ?? '');
  const [memo, setMemo] = useState(draft.memo ?? '');
  const [message, setMessage] = useState(draft.message ?? '');
  const [method, setMethod] = useState<'transfer' | 'in_person' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<null | { linked: boolean }>(null);
  const amount = parseAmount(amountText);

  useEffect(() => {
    sessionStorage.setItem(draftKey, JSON.stringify({ name, amountText, memo, message }));
  }, [draftKey, name, amountText, memo, message]);

  // 로그인한 경우 이름 미리 채우기
  useEffect(() => {
    if (profile?.name && !name) setName(profile.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (event.sides.length > 0 && !side) return setError('위에서 누구 측인지 먼저 골라 주세요.');
    if (!method) return setError('어떻게 전하셨는지 골라 주세요.');
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    if (!amount) return setError('보내신 금액을 숫자로 입력해 주세요.');
    setError(null);
    setSubmitting(true);
    const res = await submitContribution({ slug, sideId: side?.id ?? null, guestName: name, amount, memo, message, method });
    if (!res.ok) {
      setSubmitting(false);
      return setError(
        res.error === 'rate_limited'
          ? '잠시 후 다시 시도해 주세요.'
          : res.error === 'network'
            ? '인터넷 연결을 확인해 주세요.'
            : '기록하지 못했습니다. 다시 시도해 주세요.',
      );
    }
    sessionStorage.removeItem(draftKey);
    let linked = false;
    if (res.id !== 'demo') {
      // 로그인 상태면 바로 내 계정에 연결, 아니면 나중에 가입할 때 연결하도록 보관
      linked = !!(session && supabase) && !(await supabase.rpc('claim_contribution', { p_id: res.id, p_token: res.claimToken })).error;
      if (!linked) savePendingClaim(res.id, res.claimToken);
    }
    setSubmitting(false);
    setDone({ linked });
  }

  if (done) return <DoneCard terms={terms} slug={slug} linked={done.linked} loggedIn={!!session} />;

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>{terms.recordSection}</h2>
      <div className="field">
        <span>
          어떻게 전하셨어요?<b className="req">*</b>
        </span>
        <div className="chips" role="group" aria-label="전한 방법">
          <button type="button" className="chip" aria-pressed={method === 'transfer'} onClick={() => setMethod('transfer')}>
            계좌로 보냈어요
          </button>
          <button type="button" className="chip" aria-pressed={method === 'in_person'} onClick={() => setMethod('in_person')}>
            {terms.inPersonLabel}
          </button>
        </div>
      </div>
      <NotTransferNotice text={method === 'in_person' ? terms.inPersonNotice : terms.notTransferNotice} condolence={condolence} />
      <div style={{ marginTop: 'var(--space-4)' }}>
        <LoginBar slug={slug} />
      </div>

      <label className="field">
        <span>
          이름<b className="req">*</b>
        </span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} />
      </label>
      <label className="field">
        <span>
          {method === 'in_person' ? '봉투에 넣은 금액' : '보내신 금액'}<b className="req">*</b>
        </span>
        <input
          className="input"
          inputMode="numeric"
          value={amount ? amount.toLocaleString('ko-KR') : ''}
          onChange={(e) => setAmountText(e.target.value)}
          placeholder="예: 100,000"
        />
        {amount ? <small className="muted">{formatWon(amount)}</small> : null}
      </label>
      <label className="field">
        <span>메모 (선택)</span>
        <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={100} placeholder="예: ○○팀 일동, 부모님 대신" />
      </label>
      <label className="field">
        <span>{terms.message} (선택)</span>
        <textarea className="input" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} placeholder={terms.messagePlaceholder} />
      </label>

      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <p className="small" style={{ fontWeight: 'var(--weight-strong)', marginBottom: 'var(--space-2)' }}>
        {method === 'in_person' ? '※ 기록만 남습니다.' : '※ 기록만 남습니다. 돈은 이체되지 않습니다.'}
      </p>
      <button className="btn btn-primary btn-block" disabled={submitting}>
        {submitting ? '기록 중…' : terms.reportedCta}
      </button>
      <p className="small muted" style={{ margin: 'var(--space-2) 0 0', textAlign: 'center' }}>
        남긴 기록은 <Link to="/privacy">개인정보 처리방침</Link>에 따라 주최 측에 전달됩니다.
      </p>
    </form>
  );
}

/** 선택 로그인: 로그인하면 남긴 기록이 내 계정(장부)에 연결된다. 송금·기록을 막지 않는다. */
function LoginBar({ slug }: { slug: string }) {
  const { session, profile, signInWithKakao } = useAuth();
  const [demoNote, setDemoNote] = useState(false);
  if (session)
    return (
      <p className="small muted">
        <b>{profile?.name ?? '내 계정'}</b>으로 로그인됨 · 남기신 기록이 내 장부에 연결됩니다.
      </p>
    );
  return (
    <div className="stack" style={{ marginBottom: 'var(--space-4)' }}>
      <p className="small muted" style={{ margin: 0 }}>로그인하고 남기면 내 장부에도 저장돼요. 로그인하지 않아도 기록은 전달됩니다.</p>
      <button
        type="button"
        className="btn btn-kakao btn-block"
        onClick={() => (supabase ? void signInWithKakao(`/e/${slug}`) : setDemoNote(true))}
      >
        카카오 로그인
      </button>
      {demoNote && <p className="small muted" style={{ margin: 0 }}>예시 화면에서는 로그인할 수 없습니다.</p>}
    </div>
  );
}

function DoneCard({ terms, slug, linked, loggedIn }: { terms: Terms; slug: string; linked: boolean; loggedIn: boolean }) {
  const { signInWithKakao } = useAuth();
  return (
    <section className="card stack">
      <h2>{terms.thanks}</h2>
      <p className="small muted" style={{ margin: 0 }}>
        아직 송금하지 않으셨다면 위 계좌로 보내 주세요. 기록만으로는 돈이 보내지지 않습니다.
      </p>
      {linked ? (
        <p className="notice" style={{ margin: 0 }}>
          내 장부에 "보낸 기록"으로 남겼어요. 다음에 내 경조사 때 참고하세요.
        </p>
      ) : (
        <div className="notice" style={{ margin: 0 }}>
          {loggedIn && <p className="small" style={{ color: 'var(--danger)' }}>내 계정 연결에 실패했습니다. 기록은 정상적으로 전달되었습니다.</p>}
          <p style={{ fontWeight: 'var(--weight-strong)' }}>내 장부에도 저장하기</p>
          <p className="small">가입하면 이 기록이 내 장부에 남아, 다음 경조사 때 이력을 바로 확인할 수 있어요.</p>
          <button
            className="btn btn-kakao btn-block"
            onClick={() => {
              trackMetric(slug, 'signup_prompt_click');
              if (supabase) void signInWithKakao('/me/claim');
            }}
          >
            카카오로 1초 가입
          </button>
        </div>
      )}
    </section>
  );
}

function WreathPlaceholder({ slug }: { slug: string }) {
  const [clicked, setClicked] = useState(false);
  return (
    <div className="card">
      <button
        className="btn btn-block"
        onClick={() => {
          if (!clicked) trackMetric(slug, 'wreath_click');
          setClicked(true);
        }}
      >
        화환 보내기
      </button>
      {clicked && <p className="small muted" style={{ marginTop: 'var(--space-2)' }}>준비 중인 기능이에요. 관심 가져 주셔서 감사합니다.</p>}
    </div>
  );
}

/** 행사가 끝난 뒤: 주최 측이 올린 대표 사진 1장 + 감사 인사 (get_public_event가 행사 시작 뒤에만 준다) */
function ThanksCard({ event }: { event: PublicEvent }) {
  const src = photoUrl(event.cover_photo_path);
  if (!src && !event.thanks_message) return null;
  return (
    <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
      {src && (
        <img
          src={src}
          alt={`${event.title} 대표 사진`}
          style={{ display: 'block', width: '100%', maxHeight: '55vh', objectFit: 'cover' }}
        />
      )}
      {event.thanks_message && <p style={{ margin: 0, padding: 'var(--space-4)', whiteSpace: 'pre-line' }}>{event.thanks_message}</p>}
    </section>
  );
}
