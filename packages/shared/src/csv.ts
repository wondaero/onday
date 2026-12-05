/**
 * CSV → 표. 따옴표("a,b"), 따옴표 안 줄바꿈, "" 이스케이프를 처리한다.
 * 인코딩: UTF-8(BOM 포함)로 읽어 보고 깨지면 EUC-KR(엑셀 한글판 기본 CSV)로 읽는다.
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  // 잘못된 UTF-8 바이트는 U+FFFD로 바뀐다 → 하나라도 있으면 EUC-KR로 다시 읽는다
  const utf8 = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  return utf8.includes('\uFFFD') ? new TextDecoder('euc-kr').decode(bytes) : utf8;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
