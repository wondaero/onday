import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { serverClient as supabase } from '../lib/supabase';
import { isDemoSlug } from '../lib/demo';

const KEY = (slug: string) => `onday.note.${slug}`;
const MAX = 500;

/**
 * 하객 본인만 보는 메모 (예: "예식장 주차장 불편, 지하철 추천").
 * 주최 측에는 절대 보이지 않는다. 로그인하면 계정에 저장되어 내 장부의 그 기록 옆에 붙고,
 * 로그인하지 않으면 이 기기에만 저장된다 (나중에 이 화면에서 로그인하면 계정으로 옮겨진다).
 */
export function GuestNoteCard({ slug }: { slug: string }) {
  const { session } = useAuth();
  const server = !!(supabase && session && !isDemoSlug(slug));
  const [note, setNote] = useState(() => localStorage.getItem(KEY(slug)) ?? '');
  const [saved, setSaved] = useState(note);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [open, setOpen] = useState(!!note);

  // 로그인 상태: 서버 메모를 불러오고, 기기에만 있던 메모는 계정으로 옮긴다
  useEffect(() => {
    if (!server) return;
    let alive = true;
    void (async () => {
      const local = localStorage.getItem(KEY(slug));
      const { data } = await supabase!.rpc('get_my_event_note', { p_slug: slug });
      let value = (data as string | null) ?? '';
      if (local && local !== value) {
        value = value ? `${value}\n${local}`.slice(0, MAX) : local;
        const { error } = await supabase!.rpc('set_my_event_note', { p_slug: slug, p_note: value });
        if (!error) localStorage.removeItem(KEY(slug));
      }
      if (!alive) return;
      setNote(value);
      setSaved(value);
      if (value) setOpen(true);
    })();
    return () => {
      alive = false;
    };
  }, [server, slug]);

  async function save() {
    setStatus('saving');
    const value = note.trim();
    if (server) {
      const { error } = await supabase!.rpc('set_my_event_note', { p_slug: slug, p_note: value });
      if (error) return setStatus('error');
    } else if (value) localStorage.setItem(KEY(slug), value);
    else localStorage.removeItem(KEY(slug));
    setSaved(value);
    setStatus('saved');
  }

  if (!open)
    return (
      <button type="button" className="btn btn-block" style={{ marginBottom: 'var(--space-4)' }} onClick={() => setOpen(true)}>
        나만 보는 메모 남기기
      </button>
    );

  return (
    <section className="card stack">
      <div>
        <h2 style={{ marginBottom: 'var(--space-1)' }}>나만 보는 메모</h2>
        <p className="small muted" style={{ margin: 0 }}>
          주최 측에는 보이지 않아요.{' '}
          {server ? '내 장부의 이 기록 옆에 함께 남아요.' : '로그인하지 않으면 이 휴대폰에만 저장돼요.'}
        </p>
      </div>
      <textarea
        className="input"
        value={note}
        maxLength={MAX}
        onChange={(e) => {
          setNote(e.target.value);
          setStatus('idle');
        }}
        placeholder="예: 주차장 좁음, 지하철 2번 출구가 가까움 / 식사 맛있었음"
        aria-label="나만 보는 메모"
      />
      <button type="button" className="btn btn-primary btn-block" disabled={status === 'saving' || note.trim() === saved} onClick={() => void save()}>
        {status === 'saving' ? '저장 중…' : status === 'saved' && note.trim() === saved ? '저장했어요' : '메모 저장'}
      </button>
      {status === 'error' && (
        <p role="alert" className="small" style={{ color: 'var(--danger)', margin: 0 }}>
          저장하지 못했습니다. 다시 시도해 주세요.
        </p>
      )}
    </section>
  );
}
