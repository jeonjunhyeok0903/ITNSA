# ITNSA — 저장소 규칙

서비스 이름은 **ITNSA**(IT Network Systems Administration, 사이트 https://itnsa.vercel.app — 2026-12-15 SIT에서 바꿈). GitHub 저장소·폴더 이름도 ITNSA(공개 `jeonjunhyeok0903/ITNSA`, 비공개 `ITNSA-private`, 예전 이름 SIT·SIT-private). 토큰 환경변수는 `ITNSA_PRIVATE_TOKEN`(없으면 예전 이름 `SIT_PRIVATE_TOKEN`을 읽음).

공개 저장소 하나에 세 가지가 있다(2026-12-21부터 SIT 관련 저장소는 이 저장소와 비공개 `ITNSA-private` 둘뿐 — CM·2027_WSC 저장소는 합친 뒤 삭제).
- **사이트**(루트 `src/`·`public/`·`scripts/`·`supabase/`): Next.js 16 + Tailwind 4 + Supabase, Vercel 배포. 인계 메모 `HANDOFF.md`, 배포 `DEPLOY.md`.
- **WSC**(`wsc/`): 기능경기대회 과제 생성기·출제 도구·풀이 랩. 그 안에서 일할 때는 **`wsc/CLAUDE.md`·`wsc/CONTRIBUTING.md`·`wsc/인수인계.md`를 먼저 읽는다**(스킬은 `wsc/.claude/skills`).
- **CM**(`cm/`, 예전 CM 저장소): 명령어 암기 훈련(Vite·vitest, 사이트 `/cm` 메뉴의 원본). `cm/`에서 고쳐 커밋 → 루트에서 `npm run sync:cm` 결과(`src/cm`)도 커밋. `src/cm`은 직접 고치지 않는다. 테스트 `cd cm && npm install && npm test`, 인계 `cm/HANDOFF.md`.

## 공통 규칙
- 사용자에게는 한국어로 설명한다. 무료 도구만 쓴다.
- main에 직접 push하지 않는다. 브랜치 → PR(`gh pr create --repo jeonjunhyeok0903/ITNSA`) → GitHub Actions `test` 통과 → 병합(merge commit). force push 금지. main에는 GitHub Rulesets(PR 필수·`test` 필수·force push·삭제 금지)가 걸린다(공개 뒤).
- push·PR·병합은 그 AI의 사람이 허락한 만큼. 파일 삭제는 사람 OK 뒤. 로그인·토큰은 사람이 직접 다룬다 — 비밀번호·토큰·API 키를 코드·PR·커밋에 넣지 않는다.
- **공개 저장소다.** 기출 원본·그것을 그대로 옮긴 글/그림·2027 출제안·풀이 기록·개인 노션 ID는 비공개 저장소 ITNSA-private에만 둔다(경로 목록 `scripts/private-paths.mjs` = `.gitignore`, 받기·올리기 `npm run private -- …`, README "비공개 자료"). 새 파일을 만들 때 공개 쪽에 넣어도 되는지 먼저 본다.
- 2026년도 자료는 쓰지 않는다. 기출 원본은 읽기 전용.
- **작업이 끝날 때마다 인수인계 파일에 저장한다**(2026-12-16 주인 지시, 묻지 않고 한다). 지금 상태·다음 할 일·확인한 것/못 한 것. WSC 일은 `wsc/인수인계.md`의 표 1·2, 사이트 일은 `HANDOFF.md`, 주인 PC에서는 그 PC의 `개인 프로젝트\인수인계-<날짜>.md`도 고친다.
- 실행해서 확인한 것과 확인 못 한 것을 나눠 보고한다. 실행하지 않은 것을 "됨·검증됨"이라고 쓰지 않는다.

## 사이트 쪽 메모
- **화면에 보이는 이름(로고 옆 글자·브라우저 탭·앱 설치 이름)은 `ITNSA`만 쓰고 뒤에 설명을 붙이지 않는다**(2026-12-23 이남진 요청 — 2026-12-15의 `SIT` 표기를 바꿈). 사이트 주소는 itnsa.vercel.app.
- 이름은 MySW → SIT → ITNSA로 바꿨지만 환경변수 `MYSW_…`, 쿠키 `mysw_…`, localStorage `mysw:`, DB 함수 `mysw_…`, `data/mysw.json`은 기존 데이터·로그인을 지키려고 그대로 둔다(바꾸면 로그인·기록이 끊김).
- WSC 메뉴: `src/app/wsc/`(iframe) + `src/app/api/wsc/generator/route.ts`(허용된 사람만, CSP). 생성기 HTML은 `npm run build`의 prebuild `scripts/wsc-generator.mjs`가 준비(로컬 `wsc/랜덤과제생성기.html` → 없으면 `ITNSA_PRIVATE_TOKEN`(없으면 예전 이름 `SIT_PRIVATE_TOKEN`)으로 ITNSA-private에서 → 없으면 Vercel은 실패, 로컬은 안내 페이지). `src/wsc/generator.*`는 만들어지는 파일(커밋 안 함).
- 확인: `npm run typecheck`, `npm run build`. **로고는 예전 MySW 때부터 쓰던 굽이진 S 길 그대로**(주인 지시 — 이름이 바뀌어도 로고는 바꾸지 않는다). `src/components/Logo.tsx` 한 곳에서 `src/app/pwa-icon`이 가져다 쓰고, 탭 아이콘 `src/app/icon.svg`는 같은 모양을 따로 적음. 쓰지 않던 아이콘 시안 폴더(`brand/itnsa/` N, `brand/sit/` 점·선 S, `wsc/brand/mit/` M)는 2026-12-15 지움.
