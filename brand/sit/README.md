# SIT (Study IT) 아이콘·로고

> **2026-12-15: 서비스 이름이 ITNSA로 바뀌어 새 아이콘은 `brand/itnsa/`.** 이 폴더는 예전 시안으로만 남김.
>
> **2026-12-15: 사이트에서 쓰지 않음.** 주인 요청으로 로고를 예전 MySW의 굽이진 S 길(`src/components/Logo.tsx`·`src/app/icon.svg`·`src/app/pwa-icon`)로 되돌렸다. 이 폴더는 시안으로만 남김.

서비스 이름 **SIT — Study IT** (IT네트워크시스템 기능반)의 아이콘. 기존 MySW 아이콘을 대신한다(2026-12-14). 같은 날 잠깐 정했던 이름 MIT(My IT)의 `brand/mit/`(M 모양)는 이것으로 바뀜.

- 모양: 네트워크 구성도처럼 장비(점) 다섯 개를 선으로 이은 **S**(회로 배선처럼 꺾인 선, 양 끝 점 + 가운데 링 모양 점).
- 색: MySW 강조색 `#4f46e5` 계열 그라데이션(`#6366f1` → `#4338ca`) + 흰색. 다른 학교·기관 로고와 닮지 않게 글자 대신 모양만.
- 외부 글꼴·이미지 없음. 로고 글자는 시스템 글꼴(Pretendard → 맑은 고딕 → Segoe UI 순). PNG는 Edge 헤드리스로 SVG를 그대로 찍은 것(투명 배경).

| 파일 | 크기 | 쓰는 곳 |
|---|---|---|
| `sit-icon.svg` | 512 기준 벡터 | 원본. 아이콘이 필요한 곳 어디나 |
| `favicon.ico` | 16·32·48 | 브라우저 탭 아이콘 |
| `sit-icon-32.png`·`sit-icon-16.png`·`sit-icon-48.png` | | 작은 아이콘 |
| `sit-icon-180.png` | 180 | iPhone 홈 화면(apple-touch-icon) |
| `sit-icon-192.png`·`sit-icon-512.png` | 192·512 | 안드로이드·PWA 아이콘, 서비스 등록 아이콘(512 권장) |
| `sit-logo.svg`·`sit-logo.png` | 1200×400 | 밝은 배경용 가로 로고 |
| `sit-logo-dark.svg`·`sit-logo-dark.png` | 1200×400 | 어두운 배경용 가로 로고 |

## 사이트에 들어간 곳 (2026-12-14 적용 — SIT 통합 때)

아래처럼 넣었다. 이 폴더 파일을 바꾸면 같이 바꾼다. 헤더·로그인 로고는 `src/components/Logo.tsx`(같은 모양을 코드로 그림), 앱 설치 PNG는 `src/app/pwa-icon/[size]/route.tsx`가 같은 모양으로 만든다:
1. `favicon.ico` → `src/app/favicon.ico`(기존 파일 덮어쓰기)
2. `sit-icon.svg` → `src/app/icon.svg`, `sit-icon-180.png` → `src/app/apple-icon.png`
3. 그 밖에 예전 아이콘을 직접 가리키는 곳(`public/` 이미지, `metadata.icons`, 헤더 로고 `<img>`)은 `sit-logo.svg` / `sit-logo-dark.svg`(어두운 화면)로 바꾸기

이 폴더 파일을 고치면 PNG·ICO도 같이 다시 만든다(SVG가 원본).
