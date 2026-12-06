import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { eventTypeLabel, type JoinInfo } from '@onday/shared';
import { requireSupabase, supabase } from '../../lib/supabase';
import { formatEventDate } from '../../components/EventInfo';

/**
 * 공동 관리자 초대 링크 /host/join/:token
 * 최초 등록자(예: 신랑)가 보낸 링크를 신부·혼주가 연다 → 로그인·전화 인증(RequireHost) → 참여 → 행사 수정 화면에서 내 계좌 추가.
 * 같은 결혼식을 두 번 등록하지 않게 하는 장치다.
 */
export function JoinEventPage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<JoinInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      // 미리보기: 신랑 김민수가 신부를 초대한 상황
      setInfo({ event_id: 'demo', title: '김민수 ♥ 이지은 결혼식', type: 'wedding', custom_type: null, mode: 'celebration', starts_at: '2027-05-01T03:30:00Z', owner_name: '김민수', already_member: false });
      return;
    }
    requireSupabase()
      .rpc('get_join_info', { p_token: token })
      .then(({ data }) => setInfo((data as JoinInfo | null) ?? null));
  }, [token]);

  async function join() {
    if (!supabase) return navigate('/host/events/demo/edit?as=cohost');
    setBusy(true);
    const { data, error } = await requireSupabase().rpc('join_event', { p_token: token });
    setBusy(false);
    if (error) return setError('참여하지 못했습니다. 링크가 바뀌었을 수 있어요. 등록자에게 새 링크를 받아 주세요.');
    navigate(`/host/events/${data as string}/edit`);
  }

  if (info === undefined) return <p className="page muted">불러오는 중…</p>;
  if (info === null)
    return (
      <main className="page">
        <h1>초대 링크가 올바르지 않습니다</h1>
        <p className="muted">링크가 바뀌었을 수 있어요. 등록하신 분께 새 링크를 받아 주세요.</p>
      </main>
    );

  return (
    <main className="page">
      <h1>행사 공동 관리 초대</h1>
      <section className="card">
        <p className="small muted" style={{ marginBottom: 'var(--space-1)' }}>{eventTypeLabel(info.type, info.custom_type)}</p>
        <p style={{ fontWeight: 'var(--weight-strong)', fontSize: 'var(--text-lg)', margin: 0 }}>{info.title}</p>
        <p className="small">{formatEventDate(info.starts_at)}</p>
        <p style={{ margin: 0 }}>
          <b>{info.owner_name ?? '등록하신 분'}</b>님이 이 행사를 함께 관리하자고 초대했어요.
        </p>
      </section>
      <section className="card">
        <p style={{ fontWeight: 'var(--weight-strong)' }}>참여하면</p>
        <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
          <li>행사 정보와 모든 계좌를 <b>함께 고칠 수</b> 있어요. 계좌를 추가하면 그 계좌용 QR도 따로 만들어집니다.</li>
          <li>받은 내역과 장부는 <b>각자 관리하는 계좌 것만</b> 보여요. 상대 측 내역은 서로 볼 수 없어요.</li>
          <li>{info.owner_name ?? '등록하신 분'}님이 내 계좌까지 먼저 등록해 두었다면, 그 계좌의 관리자를 나에게 넘겨받을 수 있어요.</li>
        </ul>
        <p className="small muted" style={{ marginTop: 'var(--space-3)' }}>같은 행사를 따로 새로 등록하지 마세요. 하객용 QR·링크가 둘로 나뉩니다.</p>
      </section>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {info.already_member ? (
        <button className="btn btn-primary btn-block" onClick={() => navigate(`/host/events/${info.event_id}/edit`)}>
          이미 참여 중 · 행사로 이동
        </button>
      ) : (
        <button className="btn btn-primary btn-block" onClick={join} disabled={busy}>
          {busy ? '참여 중…' : '참여하기'}
        </button>
      )}
    </main>
  );
}
