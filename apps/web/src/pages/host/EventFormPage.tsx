import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { EVENT_TYPES, EVENT_TYPE_META, detailLinkFieldLabel, kstDateKey, sanitizeRemitLink, type EventMode, type EventType } from '@onday/shared';
import { useAuth } from '../../lib/auth';
import { requireSupabase, supabase } from '../../lib/supabase';

interface SideDraft {
  label: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  toss_link: string;
  kakaopay_link: string;
}

const emptySide = (label: string): SideDraft => ({
  label,
  bank_name: '',
  account_number: '',
  account_holder: '',
  toss_link: '',
  kakaopay_link: '',
});

/**
 * 행사 등록: 종류, 일시, 장소, 링크, 측별 계좌·송금 링크
 * 지난 날짜면 '기록용': 하객 링크·계좌 없이 행사만 만들고, 받은 기록(하객 명단)을 그 안에 넣는다.
 * 예) 온데이를 쓰기 전에 치른 2015년 결혼식
 */
export function EventFormPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [type, setType] = useState<EventType>('wedding');
  const [customType, setCustomType] = useState('');
  const [mode, setMode] = useState<EventMode>('celebration');
  const [title, setTitle] = useState('');
  // 달력에서 날짜를 골라 들어오면 그 날 낮 12시로 채워 둔다
  const [params] = useSearchParams();
  const preDate = params.get('date');
  const [startsAt, setStartsAt] = useState(preDate && /^\d{4}-\d{2}-\d{2}$/.test(preDate) ? `${preDate}T12:00` : '');
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [detailUrl, setDetailUrl] = useState('');
  // 처음엔 계좌 1개만. 필요하면 '계좌 추가'로 늘린다 (이름은 행사 종류별 추천 순서대로 채움)
  const [sides, setSides] = useState<SideDraft[]>([emptySide(EVENT_TYPE_META.wedding.defaultSides[0]!)]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const past = !!startsAt && startsAt.slice(0, 10) < kstDateKey(new Date());

  function changeType(t: EventType) {
    setType(t);
    setMode(EVENT_TYPE_META[t].defaultMode);
    setSides([emptySide(EVENT_TYPE_META[t].defaultSides[0] ?? '')]);
  }

  function updateSide(i: number, patch: Partial<SideDraft>) {
    setSides((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startsAt) return setError('행사 이름과 일시를 입력해 주세요.');
    if (type === 'other' && !customType.trim()) return setError('행사 종류를 입력해 주세요.');
    for (const s of past ? [] : sides) {
      if (s.toss_link && !sanitizeRemitLink(s.toss_link, 'toss')) return setError(`${s.label}: 토스 링크 형식을 확인해 주세요.`);
      if (s.kakaopay_link && !sanitizeRemitLink(s.kakaopay_link, 'kakaopay')) return setError(`${s.label}: 카카오페이 링크 형식을 확인해 주세요.`);
    }
    // 미리보기(Supabase 미연결): 저장하지 않고 예시 행사의 QR 화면으로 이동
    if (!supabase) return navigate(past ? '/host/events/demo' : '/host/events/demo/notify?first=1');
    if (!session) return setError('로그인이 필요합니다.');
    setBusy(true);
    setError(null);
    const sb = requireSupabase();
    const { data: ev, error: evErr } = await sb
      .from('events')
      .insert({
        owner_id: session.user.id,
        type,
        custom_type: type === 'other' ? customType.trim() : null,
        mode,
        title: title.trim(),
        // datetime-local 값은 한국 시간으로 해석한다
        starts_at: new Date(`${startsAt}:00+09:00`).toISOString(),
        venue_name: venueName || null,
        venue_address: venueAddress || null,
        map_url: past ? null : mapUrl || null,
        detail_url: past ? null : detailUrl || null,
      })
      .select('id')
      .single();
    if (evErr || !ev) {
      setBusy(false);
      return setError('저장하지 못했습니다. 입력값을 확인해 주세요.');
    }
    // 기록용(지난 행사): 계좌 없이 행사 화면으로. 받은 기록은 그 화면에서 넣는다
    if (past) {
      setBusy(false);
      return navigate(`/host/events/${ev.id}`, { replace: true });
    }
    const rows = sides
      .filter((s) => s.label.trim())
      .map((s, i) => ({
        event_id: ev.id,
        label: s.label.trim(),
        sort_order: i,
        bank_name: s.bank_name || null,
        account_number: s.account_number || null,
        account_holder: s.account_holder || null,
        toss_link: sanitizeRemitLink(s.toss_link, 'toss'),
        kakaopay_link: sanitizeRemitLink(s.kakaopay_link, 'kakaopay'),
      }));
    const { error: sideErr } = await sb.from('event_sides').insert(rows);
    setBusy(false);
    if (sideErr) return setError('계좌 정보를 저장하지 못했습니다.');
    // 저장하면 바로 알릴 분 고르기로 ('나중에 보내기'를 누르면 행사 화면). 뒤로 가기로 빈 등록 화면에 돌아오지 않게 replace
    navigate(`/host/events/${ev.id}/notify?first=1`, { replace: true });
  }

  return (
    <main className="page">
      <h1>내 경조사 등록</h1>
      {!supabase && <p className="notice small">미리보기: 입력해도 저장되지 않습니다. 등록 버튼을 누르면 예시 화면으로 이동합니다.</p>}
      <form onSubmit={submit} noValidate>
        <h2>행사 정보</h2>
        <section className="card">
          <label className="field">
            <span>
              행사 종류<b className="req">*</b>
            </span>
            <select className="input" value={type} onChange={(e) => changeType(e.target.value as EventType)}>
              {EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {EVENT_TYPE_META[t].label}
                </option>
              ))}
            </select>
          </label>
          {type === 'other' && (
            <>
              <label className="field">
                <span>
                  행사 종류 직접 입력<b className="req">*</b>
                </span>
                <input className="input" value={customType} onChange={(e) => setCustomType(e.target.value)} />
              </label>
              <fieldset className="field" style={{ border: 0, padding: 0 }}>
                <span style={{ fontWeight: 'var(--weight-strong)' }}>분위기</span>
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={mode === 'celebration'} onClick={() => setMode('celebration')}>
                    축하
                  </button>
                  <button type="button" className="chip" aria-pressed={mode === 'condolence'} onClick={() => setMode('condolence')}>
                    조의
                  </button>
                </div>
              </fieldset>
            </>
          )}
          <label className="field">
            <span>
              행사 이름<b className="req">*</b>
            </span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 김민수 ♥ 이지은 결혼식" />
          </label>
          <label className="field">
            <span>
              일시<b className="req">*</b>
            </span>
            <input className="input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </label>
          <label className="field">
            <span>장소 이름</span>
            <input className="input" value={venueName} onChange={(e) => setVenueName(e.target.value)} />
          </label>
          <label className="field">
            <span>주소</span>
            <input className="input" value={venueAddress} onChange={(e) => setVenueAddress(e.target.value)} />
          </label>
          {!past && (
            <>
              <label className="field">
                <span>지도 링크 (선택)</span>
                <input className="input" type="url" value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://" />
              </label>
              <label className="field">
                <span>{detailLinkFieldLabel(type)} (선택)</span>
                <input className="input" type="url" value={detailUrl} onChange={(e) => setDetailUrl(e.target.value)} placeholder="https://" />
              </label>
            </>
          )}
        </section>

        {past ? (
          <p className="notice small">
            지난 행사예요. 하객 링크·계좌 없이 <b>기록용</b>으로 만들어요. 등록한 뒤 그 행사 화면에서 받은 마음(하객 명단)을 한 명씩 넣거나 엑셀로 올릴 수 있어요.
          </p>
        ) : (
          <>
            <h2>받는 곳 (측별 계좌)</h2>
            <p className="small muted">
              계좌마다 QR이 따로 만들어집니다. 신부·혼주 계좌가 필요하면 아래 '계좌 추가'를 눌러 주세요. 그 QR을 찍은 하객에게는 해당 측 계좌가 바로 보입니다. 토스·카카오페이
              링크는 각 앱에서 만든 본인 송금 링크를 붙여 넣어 주세요.
            </p>
            {sides.map((s, i) => (
              <section className="card" key={i}>
                <label className="field">
                  <span>측 이름</span>
                  <input className="input" value={s.label} onChange={(e) => updateSide(i, { label: e.target.value })} />
                </label>
                <div className="row">
                  <label className="field" style={{ flex: 1 }}>
                    <span>은행</span>
                    <input className="input" value={s.bank_name} onChange={(e) => updateSide(i, { bank_name: e.target.value })} />
                  </label>
                  <label className="field" style={{ flex: 1 }}>
                    <span>예금주</span>
                    <input className="input" value={s.account_holder} onChange={(e) => updateSide(i, { account_holder: e.target.value })} />
                  </label>
                </div>
                <label className="field">
                  <span>계좌번호</span>
                  <input className="input" inputMode="numeric" value={s.account_number} onChange={(e) => updateSide(i, { account_number: e.target.value })} />
                </label>
                <label className="field">
                  <span>토스 송금 링크 (선택)</span>
                  <input className="input" type="url" value={s.toss_link} onChange={(e) => updateSide(i, { toss_link: e.target.value })} placeholder="https://" />
                </label>
                <label className="field">
                  <span>카카오페이 송금 링크 (선택)</span>
                  <input
                    className="input"
                    type="url"
                    value={s.kakaopay_link}
                    onChange={(e) => updateSide(i, { kakaopay_link: e.target.value })}
                    placeholder="https://qr.kakaopay.com/…"
                  />
                </label>
                {sides.length > 1 && (
                  <button type="button" className="btn btn-ghost" onClick={() => setSides((p) => p.filter((_, idx) => idx !== i))}>
                    이 계좌 삭제
                  </button>
                )}
              </section>
            ))}
            <button
              type="button"
              className="btn btn-block"
              onClick={() =>
                setSides((p) => {
                  // 아직 안 쓴 추천 이름 (결혼식: 신랑 → 신부 → 신랑 부모 → 신부 부모)
                  const used = new Set(p.map((x) => x.label.trim()));
                  const next = EVENT_TYPE_META[type].defaultSides.find((l) => !used.has(l)) ?? '';
                  return [...p, emptySide(next)];
                })
              }
            >
              + 계좌 추가
            </button>
          </>
        )}

        {error && (
          <p role="alert" style={{ color: 'var(--danger)', marginTop: 'var(--space-4)' }}>
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-block" style={{ marginTop: 'var(--space-4)' }} disabled={busy}>
          {busy ? '저장 중…' : past ? '기록용으로 등록' : '등록하고 하객 링크 만들기'}
        </button>
      </form>
    </main>
  );
}
