import { LedgerSheetTools } from '../../components/LedgerSheetTools';

/**
 * 메뉴 > 엑셀로 옮기기 (장부 탭을 없애며 옮김)
 *  - 올리기: 내가 낸 기록만. 받은 기록(하객 명단)은 그 내 경조사 화면에서 올린다
 *  - 내려받기: 낸·받은 기록 전부 (백업). 누를 때 1000건씩 끝까지 받는다 (화면을 열 때 장부를 받지 않는다)
 */
export function ImportPage() {
  return (
    <main className="page">
      <h1>엑셀로 옮기기</h1>
      <p className="small muted">
        예전에 <b>낸</b> 축의금·조의금을 엑셀로 한 번에 올리거나, 모든 기록을 엑셀로 내려받아요. 내 결혼식 방명록처럼 <b>받은</b> 기록은 경조사 탭에서 그 내 경조사를 열고 올려 주세요.
      </p>
      <LedgerSheetTools onImported={() => {}} />
    </main>
  );
}
