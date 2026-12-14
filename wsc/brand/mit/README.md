# MIT (My IT) 아이콘·로고

> 이 아이콘은 쓰지 않음 — 서비스 이름이 **SIT(Study IT)**로 바뀌어 `brand/sit/`를 쓴다(2026-12-14). 이 폴더는 지울 예정.

서비스 이름 **MIT — My IT** (IT네트워크시스템 기능반)의 새 아이콘. 기존 MySW 아이콘을 대신한다(2026-12-14).

- 모양: 네트워크 구성도처럼 장비(점) 다섯 개를 선으로 이은 **M**. 가운데 점은 링 모양.
- 색: MySW 강조색 `#4f46e5` 계열 그라데이션(`#6366f1` → `#4338ca`) + 흰색. 미국 MIT 대학 로고(막대 글자)·대학 색(빨강·회색)은 쓰지 않음.
- 외부 글꼴·이미지 없음. 로고 글자는 시스템 글꼴(Pretendard → 맑은 고딕 → Segoe UI 순). PNG는 Edge 헤드리스로 SVG를 그대로 찍은 것(투명 배경).

| 파일 | 크기 | 쓰는 곳 |
|---|---|---|
| `mit-icon.svg` | 512 기준 벡터 | 원본. 아이콘이 필요한 곳 어디나 |
| `favicon.ico` | 16·32·48 | 브라우저 탭 아이콘 |
| `mit-icon-32.png`·`mit-icon-16.png`·`mit-icon-48.png` | | 작은 아이콘 |
| `mit-icon-180.png` | 180 | iPhone 홈 화면(apple-touch-icon) |
| `mit-icon-192.png`·`mit-icon-512.png` | 192·512 | 안드로이드·PWA 아이콘, 서비스 등록 아이콘(512 권장) |
| `mit-logo.svg`·`mit-logo.png` | 1200×400 | 밝은 배경용 가로 로고 |
| `mit-logo-dark.svg`·`mit-logo-dark.png` | 1200×400 | 어두운 배경용 가로 로고 |

## MySW에 넣는 법 (저장소 주인)

MySW가 Next.js App Router면(`src/app/`):
1. `favicon.ico` → `src/app/favicon.ico`(기존 파일 덮어쓰기)
2. `mit-icon.svg` → `src/app/icon.svg`, `mit-icon-180.png` → `src/app/apple-icon.png`
3. 그 밖에 예전 아이콘을 직접 가리키는 곳(`public/` 이미지, `metadata.icons`, 헤더 로고 `<img>`)은 `mit-logo.svg` / `mit-logo-dark.svg`(어두운 화면)로 바꾸기

이 폴더 파일을 고치면 PNG·ICO도 같이 다시 만든다(SVG가 원본).
