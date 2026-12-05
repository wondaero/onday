import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import {
  BRAND,
  accountCopyText,
  formatWon,
  parseAmount,
  sanitizeRemitLink,
  type PublicEvent,
} from '@onday/shared';
import { fetchPublicEvent, savePendingClaim, submitContribution, trackMetric } from '../../lib/api';
import { useEventMode } from '../../lib/theme';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { EventInfo } from '../../components/EventInfo';

type Step = 'form' | 'send' | 'done';

/**
 * 하객 페이지 /e/:slug — 설치·로그인 없이 끝까지.
 * 입력 → 송금(토스/카카오페이 링크 또는 계좌 복사) → "보냈어요" → (선택) 가입 권유.
 * 송금 전에는 절대 가입을 요구하지 않는다.
 */
export function GuestEventPage() {
  const { slug = '' } = useParams();
  const [event, setEvent] = useState<PublicEvent | null | undefined>(undefined);
  const terms = useEventMode(event?.mode);

  useEffect(() => {
    if (!supabase) return setEvent(null);
    fetchPublicEvent(slug).then(setEvent, () => setEvent(null));
  }, [slug]);

  const [step, setStep] = useState<Step>('form');
  const [sideId, setSideId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [memo, setMemo] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const amount = parseAmount(amountText);
  const side = useMemo(() => event?.sides.find((s) => s.id === sideId) ?? null, [event, sideId]);
  const isCondolence = event?.mode === 'condolence';

  // 측이 하나뿐이면 자동 선택
  useEffect(() => {
    if (event && event.sides.length === 1) setSideId(event.sides[0]!.id);
  }, [event]);

  if (event === undefined) return <p className="page muted">불러오는 중…</p>;
  if (event === null)
    return (
      <main className="page">
        <h1>행사를 찾을 수 없습니다</h1>
        <p className="muted">링크가 정확한지 확인해 주세요.</p>
      </main>
    );

  function goSend(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    if (event!.sides.length > 0 && !sideId) return setError('누구 측인지 선택해 주세요.');
    if (!amount) return setError('금액을 숫자로 입력해 주세요.');
    setError(null);
    setStep('send');
    window.scrollTo(0, 0);
  }

  async function copyAccount() {
    if (!side) return;
    await navigator.clipboard.writeText(side.account_number ?? '');
    setCopied(true);
    trackMetric(slug, 'account_copy');
  }

  async function report() {
    setSubmitting(true);
    const res = await submitContribution({ slug, sideId, guestName: name, amount: amount!, memo, message });
    setSubmitting(false);
    if (res.ok) {
      savePendingClaim(res.id, res.claimToken);
      setStep('done');
      window.scrollTo(0, 0);
    } else {
      setError(
        res.error === 'rate_limited'
          ? '잠시 후 다시 시도해 주세요.'
          : res.error === 'network'
            ? '인터넷 연결을 확인해 주세요.'
            : '전달하지 못했습니다. 다시 시도해 주세요.',
      );
    }
  }

  const toss = sanitizeRemitLink(side?.toss_link, 'toss');
  const kakaopay = sanitizeRemitLink(side?.kakaopay_link, 'kakaopay');

  return (
    <main className="page">
      <EventInfo event={event} />

      {step === 'form' && (
        <form className="card" onSubmit={goSend} noValidate>
          <h2>{terms.money} 전하기</h2>

          <label className="field">
            <span>
              이름<b className="req">*</b>
            </span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} />
          </label>

          {event.sides.length > 1 && (
            <fieldset className="field" style={{ border: 0, padding: 0, margin: '0 0 var(--space-4)' }}>
              <span style={{ display: 'block', fontWeight: 700, marginBottom: 'var(--space-2)' }}>
                누구 측<b className="req">*</b>
              </span>
              <div className="chips">
                {event.sides.map((s) => (
                  <button type="button" key={s.id} className="chip" aria-pressed={sideId === s.id} onClick={() => setSideId(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <label className="field">
            <span>
              금액<b className="req">*</b>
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
          <button className="btn btn-primary btn-block" type="submit">
            다음
          </button>
        </form>
      )}

      {step === 'send' && (
        <section className="card stack">
          <h2>{terms.accountSection}</h2>
          <p>
            <b>{side?.label}</b> · {formatWon(amount!)}
          </p>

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
          {(toss || kakaopay) && <p className="small muted">송금 앱에서 금액을 직접 입력해 주세요.</p>}

          {side?.account_number && (
            <div className="notice">
              <p style={{ margin: 0 }}>{accountCopyText(side.bank_name, side.account_number, side.account_holder)}</p>
              <button type="button" className="btn btn-block" style={{ marginTop: 'var(--space-3)' }} onClick={copyAccount}>
                {copied ? '복사했어요' : '계좌번호 복사'}
              </button>
              <p className="small muted" style={{ margin: 'var(--space-2) 0 0' }}>
                복사한 뒤 사용하시는 은행 앱에서 보내 주세요.
              </p>
            </div>
          )}

          <hr style={{ border: 0, borderTop: '1px solid var(--color-border)' }} />
          <p>보내신 뒤 아래 버튼을 눌러 주세요. 주최 측 명단에 기록됩니다.</p>
          {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
          <button className="btn btn-primary btn-block" onClick={report} disabled={submitting}>
            {submitting ? '전달 중…' : terms.reportedCta}
          </button>
          <button className="btn btn-ghost btn-block" onClick={() => setStep('form')}>
            입력 내용 고치기
          </button>
        </section>
      )}

      {step === 'done' && <DoneStep thanks={terms.thanks} slug={slug} condolence={isCondolence} />}

      {/* 수요 검증: 화환 버튼 자리만. 조의 모드에서는 상업적 요소를 두지 않는다. */}
      {!isCondolence && step !== 'send' && (
        <WreathPlaceholder slug={slug} />
      )}

      <p className="footer-brand">{isCondolence ? BRAND.name : BRAND.slogan}</p>
    </main>
  );
}

function DoneStep({ thanks, slug, condolence }: { thanks: string; slug: string; condolence: boolean }) {
  const { signInWithKakao } = useAuth();
  return (
    <section className="card stack">
      <h2>{thanks}</h2>
      <div className="notice">
        <p style={{ fontWeight: 700 }}>보낸 기록 저장하기</p>
        <p className="small">
          가입하면 오늘 보낸 기록이 내 장부에 남아, 다음 경조사 때 이력을 바로 확인할 수 있어요. 가입하지 않아도 전달은 이미 끝났습니다.
        </p>
        <button
          className="btn btn-kakao btn-block"
          onClick={() => {
            trackMetric(slug, 'signup_prompt_click');
            void signInWithKakao('/me/claim');
          }}
        >
          카카오로 1초 가입
        </button>
      </div>
      {!condolence && <p className="small muted">창을 닫으셔도 됩니다.</p>}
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
