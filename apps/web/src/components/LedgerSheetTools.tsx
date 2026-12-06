import { useState } from 'react';
import {
  LEDGER_SHEET_COLUMNS,
  decodeCsvBytes,
  parseCsv,
  ledgerSheetTemplate,
  describeHistoryForOwner,
  kstDateKey,
  ledgerDupKey,
  ledgerToSheetRows,
  parseLedgerSheet,
  type LedgerDirection,
  type LedgerDraft,
  type ParsedSheet,
  type SheetCell,
} from '@onday/shared';
import { requireSupabase, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { fetchAllLedger } from '../lib/ledgerAll';
import { useQuery } from '../lib/useQuery';
import type { RecordEvent } from './EntryForm';

const WIDTHS = [8, 14, 12, 10, 12, 12, 15, 14, 20];

/** 엑셀 쓰기 (라이브러리는 누를 때만 불러온다) */
async function writeSheet(rows: Array<Array<string | number | null>>, fileName: string, columns: readonly string[] = LEDGER_SHEET_COLUMNS, widths = WIDTHS) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const header = columns.map((c) => ({ value: c, fontWeight: 'bold' as const, backgroundColor: '#F0EADE' }));
  const body = rows.map((r) => r.map((v) => (v === null || v === '' ? null : { value: v, type: typeof v === 'number' ? Number : String })));
  await writeXlsxFile([header, ...body], { sheet: '장부', columns: widths.map((width) => ({ width })) }).toFile(fileName);
}

/**
 * 장부 엑셀 내려받기 · 양식 받기 · 올리기.
 * 올리기는 미리보기 → 확인 후 저장. 같은 파일을 두 번 올려도 이미 있는 기록(구분·이름·금액·날짜가 같음)은 건너뛴다.
 */
/** event를 주면 그 내 경조사의 하객 명단 올리기: 모두 받은 기록, 행사·날짜는 그 행사 것으로 채운다 */
export function LedgerSheetTools({ onImported, event }: { onImported: () => void; event?: RecordEvent }) {
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // 내려받기: 누를 때 1000건씩 끝까지 받아서 (화면을 열 때 장부 전체를 받지 않는다)
  async function download() {
    setDownloading(true);
    try {
      const all = await fetchAllLedger(event?.id);
      if (!all.length) return alert('내려받을 기록이 없어요.');
      await writeSheet(ledgerToSheetRows(all), `onday_${event ? 'guests' : 'ledger'}_${kstDateKey(new Date())}.xlsx`);
    } catch {
      alert('내려받지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setDownloading(false);
    }
  }
  const downloadTemplate = () => {
    const t = ledgerSheetTemplate(event ? 'received' : 'given');
    // 파일 이름은 영문만: 한글 이름은 일부 브라우저에서 'download'로 바뀐다
    void writeSheet(t.rows, event ? 'onday_template_guests.xlsx' : 'onday_template_given.xlsx', t.columns, t.widths);
  };
  return (
    <section style={{ marginBottom: 'var(--space-4)' }}>
      <p className="small muted" style={{ margin: 0 }}>
        {event
          ? '양식에는 이름·금액·관계·전화번호·선물·메모 칸이 있어요. 행사·날짜는 이 행사로 채워져요.'
          : '양식에는 이름·금액·행사·날짜·관계·전화번호·선물·메모 칸이 있어요. 날짜는 2024.5처럼 달까지만 적어도 돼요.'}{' '}
        (예시) 줄은 올릴 때 빠져요.
      </p>
      <button type="button" className="link-btn small" style={{ marginBottom: 'var(--space-2)' }} onClick={downloadTemplate}>
        엑셀 양식 받기
      </button>
      <div className="row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }}>
        <button type="button" className="btn" style={{ flex: 1 }} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {event ? '하객 명단 엑셀 올리기' : '엑셀 올리기'}
        </button>
        <button
          type="button"
          className="btn"
          style={{ flex: 1 }}
          disabled={downloading}
          onClick={() => void download()}
        >
          {downloading ? '준비하는 중…' : '엑셀 내려받기'}
        </button>
      </div>
      {open && <ImportPanel event={event} onDone={() => { setOpen(false); onImported(); }} />}
    </section>
  );
}

function ImportPanel({ onDone, event }: { onDone: () => void; event?: RecordEvent }) {
  const { session } = useAuth();
  // 중복 확인용 기존 기록: 올리기를 열 때만 1000건씩 끝까지
  const { data: entries, error: loadError } = useQuery(() => fetchAllLedger(event?.id), [event?.id]);
  const [raw, setRaw] = useState<SheetCell[][] | null>(null);
  const [fileName, setFileName] = useState('');
  // 내 경조사 안: 받은 기록만 / 그 밖(메뉴): 낸 기록만 (받은 기록은 경조사가 단위)
  const onlyDir: LedgerDirection = event ? 'received' : 'given';
  const defaultDir = onlyDir; // '구분' 열이 없으면 모두 이 방향
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phonesChecked, setPhonesChecked] = useState(false);

  async function readFile(f: File) {
    setError(null);
    setRaw(null);
    const isCsv = /\.csv$/i.test(f.name);
    if (!isCsv && !/\.xlsx$/i.test(f.name))
      return setError('엑셀(.xlsx)이나 CSV 파일을 올려 주세요. 예전 엑셀(.xls)은 엑셀에서 [다른 이름으로 저장 → Excel 통합 문서]로 저장한 뒤 올려 주세요.');
    try {
      if (isCsv) setRaw(parseCsv(decodeCsvBytes(new Uint8Array(await f.arrayBuffer()))));
      else {
        const { readSheet } = await import('read-excel-file/browser');
        setRaw((await readSheet(f)) as SheetCell[][]);
      }
      setFileName(f.name);
    } catch {
      setError('파일을 읽지 못했어요. 엑셀에서 연 뒤 다시 저장해서 올려 주세요.');
    }
  }

  const parsed: ParsedSheet | { error: string } | null = raw ? parseLedgerSheet(raw, defaultDir) : null;
  const existing = new Set((entries ?? []).map(ledgerDupKey));
  const ok = parsed && !('error' in parsed) ? parsed.rows.filter((r) => r.draft) : [];
  // 내 경조사 안에서 올리면: 받은 기록만, 행사·날짜는 그 행사 것으로
  const drafts = ok
    .map((r) => r.draft!)
    .filter((d) => d.direction === onlyDir)
    .map((d) => (event ? { ...d, event_type: d.event_type ?? event.type, event_date: d.event_date ?? event.date, event_id: event.id } : d));
  const otherSkipped = ok.length - drafts.length;
  const fresh: Array<LedgerDraft & { event_id?: string }> = [];
  const seen = new Set<string>();
  let dupCount = 0;
  for (const d of drafts) {
    const k = ledgerDupKey(d);
    if (existing.has(k) || seen.has(k)) dupCount++;
    else {
      seen.add(k);
      fresh.push(d);
    }
  }
  const bad = parsed && !('error' in parsed) ? parsed.rows.filter((r) => !r.draft) : [];
  const warned = parsed && !('error' in parsed) ? parsed.rows.filter((r) => r.draft && r.warnings.length) : [];
  const needDirection = parsed && !('error' in parsed) && !parsed.hasDirectionColumn && !defaultDir;

  const withPhone = fresh.filter((d) => d.counterpart_phone).length;

  async function save() {
    if (!fresh.length || !entries) return;
    if (withPhone && !phonesChecked) return setError('전화번호를 확인했다고 표시해 주세요.');
    if (!supabase) {
      alert(`예시 화면이라 저장되지 않아요.\n실제로는 ${fresh.length}건이 장부에 추가됩니다.`);
      return onDone();
    }
    setBusy(true);
    const sb = requireSupabase();
    for (let i = 0; i < fresh.length; i += 200) {
      const { error } = await sb.from('ledger_entries').insert(fresh.slice(i, i + 200).map((d) => ({ ...d, owner_id: session!.user.id })));
      if (error) {
        setBusy(false);
        return setError(`${i}건까지 저장하고 멈췄어요. 다시 올리면 저장된 기록은 건너뜁니다.`);
      }
    }
    setBusy(false);
    alert(`${fresh.length}건을 장부에 추가했어요.`);
    onDone();
  }

  return (
    <div className="card stack" style={{ marginTop: 'var(--space-3)' }}>
      <p className="small" style={{ margin: 0 }}>
        {event ? (
          <>방명록이나 엑셀로 정리해 둔 하객 명단을 한 번에 올려요. 제목 줄에 <b>이름·금액</b>이 있으면 되고, 관계·전화번호·선물·메모는 있으면 같이 읽어요. 모두 이 행사에서 받은 기록으로 들어가요.</>
        ) : (
          <>종이 장부나 엑셀로 정리해 둔 <b>낸 기록</b>을 한 번에 올려요. 엑셀(.xlsx)이나 CSV, 제목 줄에 <b>이름·금액</b>이 있으면 되고, 행사·날짜·관계·전화번호·선물·메모는 있으면 같이 읽어요.</>
        )}
      </p>
      <label className="btn btn-primary btn-block" style={{ cursor: 'pointer' }}>
        {fileName ? `다른 파일 고르기 (지금: ${fileName})` : '엑셀 파일 고르기'}
        <input
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void readFile(f);
          }}
        />
      </label>
      {error && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}
      {parsed && 'error' in parsed && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{parsed.error}</p>}

      {parsed && !('error' in parsed) && (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            읽은 열: {parsed.columns.filter((c) => c.field).map((c) => c.header).join(', ')}
            {parsed.columns.some((c) => c.header && !c.field) && ` · 무시한 열: ${parsed.columns.filter((c) => c.header && !c.field).map((c) => c.header).join(', ')}`}
          </p>
          {!needDirection && (
            <>
              <div className="notice small" style={{ margin: 0 }}>
                추가할 기록 <b>{fresh.length}건</b>
                {dupCount > 0 && <> · 이미 있는 기록 {dupCount}건은 건너뜀</>}
                {otherSkipped > 0 && (event ? <> · '냄' 기록 {otherSkipped}건은 뺌 (낸 기록은 메뉴의 엑셀로 옮기기에서)</> : <> · '받음' 기록 {otherSkipped}건은 뺌 (그 내 경조사 화면에서 올려 주세요)</>)}
                {bad.length > 0 && <> · 고쳐야 할 줄 <b>{bad.length}건</b> (빼고 올림)</>}
              </div>
              {bad.length > 0 && (
                <details>
                  <summary className="small">고쳐야 할 줄 보기</summary>
                  <ul className="small" style={{ paddingLeft: '1.25rem' }}>
                    {bad.slice(0, 50).map((r) => (
                      <li key={r.rowNumber}>{r.rowNumber}번째 줄: {r.errors.join(', ')}</li>
                    ))}
                  </ul>
                </details>
              )}
              {warned.length > 0 && (
                <details>
                  <summary className="small">참고할 줄 {warned.length}건</summary>
                  <ul className="small" style={{ paddingLeft: '1.25rem' }}>
                    {warned.slice(0, 50).map((r) => (
                      <li key={r.rowNumber}>{r.rowNumber}번째 줄: {r.warnings.join(', ')}</li>
                    ))}
                  </ul>
                </details>
              )}
              {fresh.length > 0 && (
                <ul className="list">
                  {fresh.slice(0, 5).map((d, i) => (
                    <li key={i}>
                      <div style={{ flex: 1 }}>
                        <b>{d.counterpart_name}</b> {d.group_label && <span className="badge">{d.group_label}</span>}
                        <div className="small">{describeHistoryForOwner(d)}</div>
                      </div>
                    </li>
                  ))}
                  {fresh.length > 5 && <li className="small muted">… 외 {fresh.length - 5}건</li>}
                </ul>
              )}
              {withPhone > 0 && (
                <label className="notice small row" style={{ margin: 0, gap: 'var(--space-2)', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                  <input type="checkbox" checked={phonesChecked} onChange={(e) => setPhonesChecked(e.target.checked)} style={{ width: 24, height: 24, flex: 'none' }} />
                  <span>
                    전화번호가 있는 기록 <b>{withPhone}건</b>. '번호로 서로 찾기'를 켜 두었고 그분도 켰다면 내 이름으로 '연동할까요?' 요청이 가요. 번호가 틀리면 <b>모르는 사람에게 내 이름이 보일 수 있어요.</b> 엑셀의 번호를 확인했어요.
                  </span>
                </label>
              )}
              {!entries && (
                <p className="small muted" role="status">
                  {loadError ? '이미 있는 기록을 확인하지 못했어요. 닫았다가 다시 열어 주세요.' : '이미 있는 기록과 겹치는지 확인하는 중…'}
                </p>
              )}
              <button type="button" className="btn btn-primary btn-block" disabled={!entries || !fresh.length || busy || (withPhone > 0 && !phonesChecked)} onClick={save}>
                {busy ? '저장 중…' : `${fresh.length}건 ${event ? '받은 기록에' : '장부에'} 추가`}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
