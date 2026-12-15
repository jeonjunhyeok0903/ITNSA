# ITNSA 아이콘·로고

> **2026-12-15: 사이트에서 쓰지 않음.** 주인 지시로 로고는 예전 MySW 때부터 쓰던 굽이진 S 길(`src/components/Logo.tsx`·`src/app/icon.svg`·`src/app/pwa-icon`)을 그대로 쓴다. 이 폴더는 시안으로만 남김.

서비스 이름 **ITNSA — IT Network Systems Administration**(IT네트워크시스템 기능반, https://itnsa.vercel.app)의 아이콘. 2026-12-15 이름이 SIT → ITNSA로 바뀌면서 새로 그렸다(예전 MySW의 굽이진 S 길·`brand/sit/`의 S 시안 대신).

- 모양: 네트워크 구성도처럼 장비(점) 네 개를 선으로 이은 **N**(Network). 16px에서도 점과 선이 보이게 굵게.
- 색: 사이트 강조색 `#4f46e5` 계열 그라데이션(`#6366f1` → `#4338ca`) + 흰색. 사이트 안에서는 글자색(currentColor)을 따른다.
- 외부 글꼴·이미지 없음. 로고 글자는 시스템 글꼴(Pretendard → 맑은 고딕 → Segoe UI 순). PNG는 Edge 헤드리스로 SVG를 그대로 찍은 것(아이콘은 투명 배경, `-dark` 로고는 어두운 바탕 `#121211` 포함).

| 파일 | 크기 | 쓰는 곳 |
|---|---|---|
| `itnsa-icon.svg` | 512 기준 벡터 | 원본. 아이콘이 필요한 곳 어디나 |
| `favicon.ico` | 16·32·48 | 브라우저 탭 아이콘이 따로 필요할 때 |
| `itnsa-icon-16.png`·`itnsa-icon-32.png`·`itnsa-icon-48.png` | | 작은 아이콘 |
| `itnsa-icon-180.png` | 180 | iPhone 홈 화면(apple-touch-icon) |
| `itnsa-icon-192.png`·`itnsa-icon-512.png` | 192·512 | 안드로이드·PWA 아이콘, 서비스 등록 아이콘(512 권장) |
| `itnsa-logo.svg`·`itnsa-logo.png` | 1200×400 | 밝은 배경용 가로 로고 |
| `itnsa-logo-dark.svg`·`itnsa-logo-dark.png` | 1200×400 | 어두운 배경용 가로 로고 |

## 사이트에 들어간 곳

모양의 원본 좌표는 `src/components/Logo.tsx`(64 격자: 선 `M16 50V14l32 36V14` 굵기 7, 점 반지름 8). 바꿀 때는 아래를 같이 바꾼다.
1. `src/components/Logo.tsx` — 사이드바·로그인 화면 로고(글자색을 따름)
2. `src/app/pwa-icon/[size]/route.tsx` — 앱 설치 PNG(남색 바탕 흰 로고, Logo.tsx 값을 가져다 씀)
3. `src/app/icon.svg` — 탭 아이콘(같은 좌표를 따로 적음, 어두운 화면 색 `#8b86ff`)
4. `public/sw.js`의 `CACHE` 이름을 올려 예전 아이콘 캐시를 지운다
5. 이 폴더 SVG(64 격자를 5배 + `translate(96 96)`) → PNG·ICO를 다시 만든다(SVG가 원본)
