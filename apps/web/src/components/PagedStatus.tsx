/** 목록 아래: 불러오는 중 · 실패하면 다시 시도 */
export function PagedStatus({ busy, failed, retry }: { busy: boolean; failed: boolean; retry: () => void }) {
  if (failed)
    return (
      <p className="small" role="alert">
        불러오지 못했어요.{' '}
        <button type="button" className="link-btn small" onClick={retry}>
          다시 시도
        </button>
      </p>
    );
  return busy ? <p className="small muted">불러오는 중…</p> : null;
}
