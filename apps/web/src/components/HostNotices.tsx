import { Link } from 'react-router';
import { useAuth } from '../lib/auth';
import { useQuery } from '../lib/useQuery';
import { fetchLinkRequests } from '../pages/LinkRequestsPage';

/** 첫 화면(달력) 위 알림: 전화번호 등록 권유, 나를 장부에 적어 둔 분 확인 */
export function HostNotices() {
  const { profile } = useAuth();
  const { data: linkReqs } = useQuery(fetchLinkRequests, []);
  const pendingLinks = (linkReqs ?? []).filter((r) => r.status === 'pending').length;
  return (
    <>
      {profile && !profile.phone_verified && (
        <div className="notice small">
          전화번호를 등록하면 지인이 내 번호로 남긴 기록이 내 장부에 이어져요. <Link to="/phone">등록하기</Link>
        </div>
      )}
      {pendingLinks > 0 && (
        <Link className="notice small" to="/me/links" style={{ display: 'block', color: 'inherit' }}>
          회원님을 장부에 적어 둔 분이 <b>{pendingLinks}명</b> 있어요. 아는 분인지 확인해 주세요 →
        </Link>
      )}
    </>
  );
}
