# 온데이 로고 (onDay)

확정안: 첫 원형 반전안 (참고 이미지 `onday-wordmark-reference.png`, 커밋 0a0ae99).
표기는 `onDay` — 딥 포레스트(#183E32) 원 안에 한지색(#FAF7F0) `on`, 원 오른쪽에 숲색 `Day`.

| 파일 | 쓰임 |
| --- | --- |
| `onday-wordmark.svg` | 워드마크 원본 (배경 투명). 앱에서는 `apps/web/src/components/Logo.tsx`가 같은 패스를 쓴다 |
| `onday-mark.svg` | 원 + on만 (배경 투명) |
| `onday-icon-maskable.svg` | 앱 아이콘(maskable) 원본: 숲색 꽉 찬 바탕, 원 지름 = 한 변의 80% (안전 영역) |
| `onday-icon-apple.svg` | 홈 화면(iOS) 아이콘 원본: 숲색 꽉 찬 바탕, 원 지름 86% |

- 패스는 참고 PNG를 윤곽 추적해 만든 것이다. 손으로 고치지 말고 원본에서 다시 뽑는다.
- 앱 안의 색은 토큰 `--logo-mark` · `--logo-on` · `--logo-text` (`tokens.css`). 조의 모드는 회색(gray-700 + 흰색).
- `apps/web/public/icons/`: `icon.svg`(파비콘, 원이 꽉 참), `icon-192/512.png`(투명 바탕, 원 지름 92%),
  `icon-512-maskable.png`, `apple-touch-icon.png`. PNG는 위 SVG를 브라우저로 그려 저장했다.
- 16px 파비콘에서 on은 읽히지만 획이 뭉개지는 편이다. 32px 이상은 또렷하다.
