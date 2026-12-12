import { useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';

/** 숫자만 적었으면 천 단위 콤마를 붙인다. '10만'처럼 한글 단위를 섞어 적은 값은 그대로 둔다(parseAmount가 읽는다). */
export function formatAmountText(raw: string): string {
  if (!/^[\d,]*$/.test(raw)) return raw;
  const digits = raw.replace(/,/g, '').replace(/^0+(?=\d)/, '');
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 화면 값에서 콤마를 뺀 값. 한글 단위가 섞였으면 적은 그대로. */
export function stripAmountText(shown: string): string {
  return /^[\d,]*$/.test(shown) ? shown.replace(/,/g, '') : shown;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  /** 콤마 없는 값 (예: '200000' 또는 '10만') */
  value: string;
  onChange: (raw: string) => void;
};

/**
 * 금액 입력칸: 적는 동안 천 단위 콤마를 붙인다.
 * 중간 숫자를 고쳐도 커서가 끝으로 튀지 않게, 커서 앞 숫자 개수를 기준으로 자리를 되돌린다.
 */
export function AmountInput({ value, onChange, className = 'input', ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const digitsBeforeCaret = useRef<number | null>(null);
  const shown = formatAmountText(value);

  useLayoutEffect(() => {
    const el = ref.current;
    const n = digitsBeforeCaret.current;
    digitsBeforeCaret.current = null;
    if (!el || n == null || document.activeElement !== el) return;
    let pos = 0;
    for (let seen = 0; pos < shown.length && seen < n; pos++) if (/\d/.test(shown.charAt(pos))) seen++;
    el.setSelectionRange(pos, pos);
  }, [shown]);

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      className={className}
      value={shown}
      onChange={(e) => {
        const t = e.target.value;
        const caret = e.target.selectionStart ?? t.length;
        digitsBeforeCaret.current = /^[\d,]*$/.test(t) ? t.slice(0, caret).replace(/\D/g, '').replace(/^0+/, '').length : null;
        onChange(stripAmountText(t));
      }}
    />
  );
}
