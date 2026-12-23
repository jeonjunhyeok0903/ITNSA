# ITNSA(예전 MySW·SIT) 작업 인계 메모 (다른 Claude 세션/계정에서 이어서 하기)

> **2026-12-14 SIT로 통합**: 이름 MySW → SIT(Study IT). 저장소 `jeonjunhyeok0903/mysw` → **`jeonjunhyeok0903/ITNSA`**(공개, 2027_WSC를 `wsc/`에 기록째 합침), 비공개 WSC 자료는 **`ITNSA-private`**. 생성기는 빌드 때 자동으로 준비(`scripts/wsc-generator.mjs`, `npm run sync:wsc`는 없앰). 아래 기록의 mysw 주소·이름은 그때 기준. 환경변수 `MYSW_…`·쿠키 `mysw_…`·localStorage `mysw:`·DB 함수 `mysw_…`는 데이터를 지키려고 그대로.

> **2026-12-15 서비스 이름 SIT → ITNSA**(IT Network Systems Administration, 사이트 https://itnsa.vercel.app). 화면 이름을 바꿈. 같은 날 넣은 N 로고는 주인 지시로 빼고(시안 폴더 `brand/`도 2026-12-15 지움) 예전 MySW의 굽이진 S 길 로고를 그대로 씀(`src/components/Logo.tsx`·`src/app/icon.svg`). GitHub 저장소 이름도 `SIT`·`SIT-private` → `ITNSA`·`ITNSA-private`(예전 주소는 GitHub가 새 주소로 넘겨줌), 토큰 환경변수 `ITNSA_PRIVATE_TOKEN`(없으면 예전 이름 `SIT_PRIVATE_TOKEN`을 읽음).
>
> **2026-12-15 주소 변경**: 배포 주소 **https://itnsa.vercel.app**(Vercel 프로젝트 이름 `mysw` → `sit`, Git 연결 `jeonjunhyeok0903/SIT`). `https://mysw.vercel.app`은 Vercel 도메인 설정에서 308 → itnsa(경로 유지, 실제 응답 확인). Supabase URL Configuration: Site URL `https://itnsa.vercel.app`, Redirect URLs에 `https://itnsa.vercel.app/auth/callback` 추가(예전 mysw 콜백도 남김). `SIT_PRIVATE_TOKEN`(SIT-private Contents 읽기 전용, 이름 `SIT-private-read`, 만료 없음 — 지우거나 바꾸면 Vercel 빌드가 멈춤)은 주인이 Vercel env(Production)에 넣음. SIT Actions secret에도 같은 이름으로 넣으면 CI `test-private`가 돈다. Vercel 대시보드의 Redeploy는 메일 인증 코드를 물으므로 AI는 main 병합으로 배포를 다시 돌린다. claude.ai 커넥터 주소를 예전 주소로 등록했다면 새 주소로 다시 복사.

> **2026-12-21 GitHub 정리 — 저장소는 이제 2개**: 주인 계정의 SIT 관련 저장소는 **`ITNSA`(공개, 사이트 본체)**와 **`ITNSA-private`(비공개 자료, Vercel 빌드가 생성기를 받는 곳)**뿐. CM 저장소는 `cm/`에 기록째 합친 뒤(PR #35, 병합 `f34c107`, 배포 확인) **삭제**, 2027_WSC 저장소도 **삭제**(내용은 `wsc/`·ITNSA-private에 이미 있음, 비공개라 `namjin22/2027_WSC` 포크도 함께 지워짐 — 포크에만 있던 커밋은 없었음). SIT와 무관한 저장소(Yuja-Backend·Yuja-Frontend·test1-github-·desktop-tutorial·My-todo-list-1.0-)도 삭제. 지운 저장소는 https://github.com/settings/deleted_repositories 에서 한동안 복구 가능. **이제 옆 폴더 `../CM`·`2027_WSC`는 쓰지 않는다** — 명령어 훈련은 `cm/`에서 고쳐 커밋 → `npm run sync:cm` 결과도 커밋(아래 "명령어 훈련 메뉴" 항목). 참고: PR의 Vercel 미리보기 배포는 모든 PR에서 실패한다(`ITNSA_PRIVATE_TOKEN`이 Production에만 있어 `scripts/wsc-generator.mjs`가 멈춤) — main 배포는 정상이니 PR에서는 GitHub Actions `test`만 보면 된다.

새 세션에서 첫 메시지로: **"HANDOFF.md 읽고 이어서 진행해줘"**

## 2026-12-23 화면 이름은 `SIT`, `ITNSA`는 주소에만 (주인 결정)

- **주인 지시(2026-12-23): 화면에 보이는 이름은 모두 `SIT`, `ITNSA`는 사이트 주소(itnsa.vercel.app)와 저장소 이름에만.** PR 52에서 바꾼 것을 되돌리고, 설정·커넥터·오류 안내·생성기 제목에 남아 있던 `ITNSA`도 `SIT`으로 바꿈. 다시 바꾸려면 주인에게 먼저 물어볼 것
- 그대로 둔 것: 내려받은 기록 파일의 `app: "ITNSA"`, 커넥터 내부 이름 `itnsa`, 노션 연결의 `clientInfo`, 코드 주석 일부
- (되돌림) PR 52 — 이남진 요청: 탭 제목·왼쪽 메뉴·로그인 화면·설치 앱 이름·오프라인 안내를 `ITNSA`로. 로고(S 길)와 내부 이름(`MYSW_…`·`mysw_…`)은 그대로. 이미 설치한 앱은 지우고 다시 설치해야 이름이 바뀔 수 있음

## 2026-12-23 사이트 전체 점검(코드·화면) — 고친 것

- 확인 방법: `npm run typecheck`·`build`, CM 테스트 263/263, `test:practice` 30/30, 로컬 모드(`MYSW_DATA_DIR`에 임시 데이터)로 띄워 전 화면을 PC·휴대폰 폭에서 열고 동작 시험(Edge DevTools)
- 고침: 말로 답하기가 그사이 입력한 답을 되돌리던 것·연속 탭 녹음 2개 / 설정 읽기 실패 뒤 저장하면 키·노션 연결이 지워질 수 있던 것 / 질문 전송 실패 때 입력·첨부가 사라지던 것 / 노션 정리 날짜가 UTC였던 것 / 기존 주제에서 대화한 날이 기록·연속 학습에서 빠지던 것(`studyDates`) / 로컬 모드에서 올린 HTML이 앱 주소에서 실행되던 것 / 가려진 복습 카드가 단축키에 반응·저장 실패가 조용하던 것 / 퀴즈 카드 추가 중복 / 노션 다시 보내기 확인 창 / 카드·검색의 마크다운 기호 / 검색 제목 잘림 / 404 한국어 / 복습 열 때 AI 없으면 500 / WSC 메뉴 안 제목 두 겹
- **확인 못 한 것**: 클라우드 모드(로그인·Supabase), 실제 AI 답변·받아쓰기·노션 전송, 배포 사이트의 로그인 뒤 화면
- 남은 의심(확인 안 함): `@gsm.hs.kr` 가입의 메일 확인이 꺼져 있다면 학교 제한이 형식뿐(Supabase 설정 확인 필요)
- 같은 날 이어서 고침(로컬 모드 + Edge DevTools로 확인): 학습 화면에서 뒤로 가기 뒤 그새 나눈 대화가 안 보이던 것(수정 전 재현 → 수정 후 보임, `StudyChat`이 들어올 때 새로 받음) / 답변 마크다운의 바깥 이미지를 자동으로 불러오던 것 → "이미지 열기" 링크(`Markdown.tsx`) / 버튼·칩·탭·카드·입력칸·접이식에 눌림·떠오름 애니메이션(`globals.css`, 동작 줄이기 설정이면 꺼짐, 과제 생성기도 같게). `<main>`이 없는 대화 화면은 페이지 등장 효과만 없음. 클라우드 모드에서는 확인 안 함

## 프로젝트
- 한국어 개인 학습 앱: 학습 채팅(웹/위키 자료) + 플래시카드 + 서술형 퀴즈/채점 + 날짜별 기록 + 노션 복사/전송
- Next.js 16 (App Router), TypeScript, Tailwind 4. 사용자는 한국어로 소통, 쉬운 설명 선호
- 두 모드: **로컬**(Supabase 환경변수 없음 → JSON 파일 `data/`, Ollama 가능) / **클라우드**(Supabase 로그인 + 사용자별 저장, 각자 Gemini 키)
- 핵심 파일: `src/lib/context.ts`(사용자 컨텍스트·저장소), `src/lib/ai.ts`(AI 선택·프롬프트), `gemini.ts` `claude.ts` `ollama.ts`, `src/proxy.ts`(로그인 게이트), `DEPLOY.md`, `supabase/schema.sql`
- Figma 디자인: https://www.figma.com/design/xWsQCqr4YuAlhlTCxrpwZr (토큰 = `globals.css`)

## 완료
- 로컬: Ollama(qwen3:8b, RTX 3070) 학습·카드·퀴즈·채점·첨부 테스트 완료
- GitHub: https://github.com/jeonjunhyeok0903/mysw (private, main), Git 설치됨 (`C:\Program Files\Git\cmd\git.exe`)
- Supabase 프로젝트 `mysw` 생성, `schema.sql` 실행 성공
  - URL: `https://jpssickvlojrvccnumxc.supabase.co`
  - publishable key(공개용): `sb_publishable_REMOVED_see_Vercel_env`
- 2026-11-30: 클라우드 모드로 `next build` 로컬 성공 (Vercel 빌드 통과 예상)
- 2026-11-30: Vercel 4.5MB 요청/응답 제한 대응 — 클라우드 모드 첨부는 브라우저가 Supabase Storage
  `<uid>/incoming/<uuid>`에 직접 업로드 → `/api/attachments`에 JSON으로 위치만 전달, 원본 열기는 서명 URL로 리다이렉트
  (`src/lib/supabaseBrowser.ts`). 로컬 모드 업로드/열기 재검증 완료, **클라우드 경로는 배포 후 실제 테스트 필요**

- 2026-11-30: **Vercel 배포 완료 → https://mysw.vercel.app** (Vercel 팀 `junhk0903s-projects`, main push 시 자동 배포)
  - 환경변수 3개 설정됨. 값 원본은 로컬 `.env.vercel.local` (gitignore, 지우지 말 것 — `MYSW_SECRET` 원본)
  - 이 저장소의 git 커밋 이메일을 GitHub noreply(`202598123+jeonjunhyeok0903@users.noreply.github.com`)로 설정함.
    다른 이메일로 커밋하면 Vercel이 "commit email could not be matched" 로 배포를 막음
  - Supabase URL Configuration: Site URL = `https://mysw.vercel.app`, Redirect = `https://mysw.vercel.app/auth/callback`

- 2026-11-30: 클라우드 로그인 확인 (폰: 메일 링크, PC: 비밀번호). Supabase 기본 메일은 시간당 ~2통 한도라
  설정 화면에서 비밀번호를 정하고 다른 기기는 "비밀번호로 로그인하기"로 들어가는 방식 추가
  - 메일 템플릿 수정(숫자 코드 등)은 custom SMTP가 있어야 가능

- 2026-12-01: **클라우드 Gemini 학습·카드·퀴즈 동작 확인** (개인 Gmail로 만든 키)
  - 학교 Workspace 계정 키는 "free tier is not available" 403 → 개인 Gmail 키 필요
  - `gemini-flash-latest` 별칭은 404 → 키로 쓸 수 있는 모델을 `models.list`로 조회해 자동 선택 (`src/lib/gemini.ts` candidateModels)
  - 정식 Flash(3.5~3.8)는 자주 503/무응답 → 순서: 최신 Flash → 최신 Flash-Lite → 나머지, 첫 응답 20초 타임아웃,
    실패 모델은 5분간 뒤로 (cooldown). 웹 검색(googleSearch)은 무료 키에서 자주 429 → 검색 없이 재시도
  - 설정 API `POST /api/settings {test:"gemini"}` 로 후보 모델별 연결 상태 확인 가능 (키는 응답에 안 나옴)
- 2026-12-01: 설정에 Claude 모델 선택(Opus/Sonnet/Haiku 5.5), 학습 화면에 "Claude로 물어보기"
  (claude.ai를 질문이 채워진 채로 열고, 답을 붙여넣어 기록에 저장 — Pro 구독을 API 없이 쓰는 방법)

- 2026-12-01: **클라우드 큰 PDF 첨부 확인** — 8MB PDF(3쪽) 업로드 → "PDF · 3쪽" 인식(약 25초), Gemini가 1·2쪽 내용으로
  정답, 원본 열기는 Supabase 서명 URL로 8MB 그대로 받음, 기록 삭제 시 저장소 파일·임시(incoming) 파일 모두 지워짐

- 2026-12-01: **속도 개선** — Supabase가 도쿄라 `vercel.json` regions를 `hnd1`(도쿄)로 (전엔 미국 iad1 → 클릭마다 1.5~2.6초,
  지금 약 0.2초). 로그인 확인은 `getClaims`(서버 왕복 없음), 설정·데이터 동시 조회.
  Gemini는 후보 모델에 짧은 요청을 동시에 보내 지금 답하는 모델부터 사용(3분 기억), 검색 한도 걸리면 10분간 검색 생략
  → 첫 글자 13~30초 → 약 1~4초
- 2026-12-01: 설정의 Gemini 키: "Google AI Studio 새 창으로 열기"(앱은 그대로), "붙여넣기" = 클립보드 읽기→저장→연결 확인,
  "지금 키로 연결 확인". `POST /api/settings {test:"gemini"}` 빠른 확인, `{test:"gemini-all"}` 모델별 자세한 결과

- 2026-12-01: 대화(학습 주제) 삭제 — 홈 목록·학습 화면 머리·기록 화면 (확인 창, 카드·퀴즈·첨부 함께 삭제)
- 2026-12-01: 임시저장(`src/lib/draft.ts`, 이 기기 localStorage) — 학습 질문 입력, Claude 답 붙여넣기, 퀴즈 답안(채점하면 지움)
- 2026-12-01: 플래시카드 복습을 4지선다로 (`ReviewDeck`). AI 카드는 `distractors` 3개를 같이 만듦,
  없는 카드는 같은 주제 → 다른 주제 카드의 답을 오답 보기로, 보기 2개 미만이면 카드 뒤집기
- 2026-12-01: 카테고리 — 주제에 `category` (새 주제 만들 때 / 학습 화면 머리의 📁 눌러 변경), 홈·복습에서 `?c=` 필터
- 2026-12-01: 퀴즈 "다시 출제" — 채점 전 회차가 있으면 "새 퀴즈" 대신 그 회차 문제를 제자리에서 교체
  (`POST /api/quiz {replaceId}`), 채점 전 회차는 칩의 ×로 삭제 가능. 채점 전 회차는 최대 1개로 유지
- 2026-12-01: 로그인 화면을 **회원가입 → 로그인**(이메일+비밀번호)으로. `POST /api/auth {action:"signup"}`,
  "비밀번호를 잊었어요" = 가입된 이메일에만 로그인 링크(`shouldCreateUser:false`) → 설정에서 비밀번호 바꾸기.
  Supabase "Confirm email"이 켜져 있으면(`/auth/v1/settings`의 `mailer_autoconfirm:false`) 가입 후 확인 메일을 눌러야 하고,
  기본 메일 서버는 프로젝트 팀원 주소로만 보내므로 다른 사람 가입엔 "Confirm email" 끄기 또는 custom SMTP 필요
  → 2026-12-02 사용자가 "Confirm email" 끔 (`mailer_autoconfirm:true`, 가입 즉시 로그인)
- 2026-12-02: "Claude로 물어보기"(`src/lib/openClaude.ts`) — 안드로이드는 intent로 로그인된 Claude 앱(`com.anthropic.claude`)을 열고
  (없으면 브라우저), PC는 새 탭 대신 `mysw-claude` 탭 하나를 재사용. 질문은 항상 클립보드에도 복사. 안드로이드 패널에 "Claude 앱으로 열기" 체크
- 2026-12-02: Claude로 물어볼 때 첨부 파일도 전달 — 첨부가 있으면 질문 + 문서에서 뽑은 글(`GET /api/attachments/:id?format=text`,
  최대 15만 자)을 클립보드에 복사하고 빈 claude.ai 대화를 연다(붙여넣기). 이미지는 패널의 "복사"(PNG로 클립보드)로 따로 붙여넣기,
  "원본" 링크로 끌어다 놓기도 가능. 답을 저장하면 첨부가 그 질문에 붙음(`POST /api/sessions/:id {attachmentIds}`)
  → 실제 사이트에서 PDF+이미지로 확인 완료
- 2026-12-02: 로고/아이콘 — 굽이진 길 "S"(My Study Way — 2026-12-15 ITNSA 로고로 바뀜, `src/components/Logo.tsx` 선 굵기 9). 탭 아이콘 `src/app/icon.svg`(배경 없음, 다크모드 색 따로),
  앱 설치 아이콘 `pwa-icon`(남색 바탕 흰 로고), 사이드바·로그인 화면. layout의 metadata.icons에 icon.svg를 직접 적어야 탭에 보임
- 2026-12-02: 로그인 화면 새 디자인 (카드 없이 가운데 로고·이름·한 줄 소개, 큰 둥근 입력칸/버튼, 두 번째 버튼으로 회원가입 전환)
- 2026-12-02: 설정에서 Claude API(키·모델·선택) 제거. 클라우드에선 Claude API 안 씀(`toAiConfig`), Claude는 "Claude로 물어보기"로만
- 2026-12-02: **노션 = 공식 MCP 로그인** (`src/lib/notionMcp.ts`): `/api/notion/oauth/start` → mcp.notion.com 동적 등록(/register)+PKCE →
  `/api/notion/oauth/callback`에서 토큰(암호화 저장, 자동 갱신). 페이지 고르기 `GET /api/notion/pages?q=`(notion-search),
  정리 방식(설정 notionLayout: daily/topic/append, notionStyle: summary/detailed/qa, notionInclude) → `src/lib/notionExport.ts`가
  AI(`organizeForNotion`)로 노션 마크다운을 만들어 notion-create-pages / notion-update-page로 넣음. 예전 토큰 방식은 로컬용으로만 남김
  → 2026-12-02 실제 확인: 노션 로그인·페이지 검색·날짜별 보내기(약 8초)·다시 보내기(같은 페이지 내용 교체). 굵게는 <b>로 바꾸고(tidy), 플래시카드는 AI 대신 전부 토글로 붙임
  → 주제별·한 페이지에 계속 방식은 아직 실제로 안 보내 봄
  → 2026-12-15: 페이지 고르기 고침 — "바꾸기" 버튼, 이름순 정렬, 노션 링크 붙여넣기, 안내·오류를 노션 칸 안에. 보낸 기록에 `parentId`·`layout`을 적어, 페이지나 방식을 바꾸면 예전 페이지를 고치지 않고 새 페이지 아래에 만든다(예전엔 직접 고른 페이지 본문을 바꿔 버릴 수 있었음). 가짜 노션 서버로만 확인, 실제 노션은 확인 전
- 2026-12-02: 설정에 "Gemini 키는 개인 Gmail로" 경고 상자

- 2026-12-02: **gsm.hs.kr 학교 계정만** 가입·로그인 (`src/lib/allowed.ts`, env `MYSW_ALLOWED_DOMAINS`로 변경 가능).
  앱(/api/auth, proxy, cloudCtx)에서 막고, DB까지 막으려면 `supabase/allow-domain.sql`을 SQL Editor에서 실행(가입 트리거 + RLS에 도메인 조건)
- 2026-12-02: 설정 "내 기록 전체 내려받기" (`GET /api/export`, JSON 백업 — 첨부 원본·키 제외)
- 2026-12-02: 퀴즈 채점 시 틀림/부분 정답 문제를 복습 카드로 자동 추가 (채점 AI가 함정 오답 보기도 같이 만듦)
- 2026-12-02: 객관식 더 어렵게 — 공통 `DISTRACTOR_RULES`(같은 용어로 세부만 틀린 함정 보기), 예전 카드는 복습을 열 때
  `POST /api/flashcards/distractors`로 자동 보강, 보기 없을 때는 정답과 길이가 비슷한 다른 카드 답을 고름
- 2026-12-02: Gemini 한도 — 하루 한도 오류는 "다시 채워지는 시각(한국 시간)" 안내 + 학습 화면에 "Claude로 물어보기로 이어서" 버튼,
  설정에 "Gemini 무료 한도 상태"(모델별 사용 가능/오늘 한도 끝/붐빔, `{test:"gemini-health"}`)
- 2026-12-02: 약점 분석 `/insights` (다시 볼 주제·자주 빠뜨린 개념·자꾸 틀리는 카드·카테고리별). 카드에 `lapses`, `lastReviewed` 기록 시작
- 2026-12-02: 검색 `/search?q=` (주제·대화·카드·퀴즈·첨부 이름), 홈 화면 검색칸 + 데스크톱 메뉴
- 2026-12-02: 임시저장 기기 간 동기화 — `src/lib/draft.ts`가 1.5초 뒤 `/api/drafts`에 올리고, 화면 열 때 더 최신이면 가져옴 (DB `drafts`, 30일 지나면 정리)

- 2026-12-02: `supabase/allow-domain.sql` 실행 완료 (가입 트리거 `mysw_only_school_email` + 정책 6개에 `mysw_is_school_user()`) — 사용자 계정 정상 동작 확인
- 2026-12-02: 폰 화면(375px, 안드로이드 흉내)에서 분석 탭·화면, 임시저장 폰→PC 이어 쓰기·지우기 동기화 확인 (실제 폰은 미확인)
- 2026-12-02: **앱 설치(PWA)** — 서비스 워커 `public/sw.js`(화면 파일만 캐시, 데이터·API는 항상 서버) 추가,
  proxy matcher에서 `sw.js` 제외(전엔 로그인 화면으로 리다이렉트돼서 설치가 안 떴음). `src/components/InstallApp.tsx`:
  크롬·엣지는 "📲 앱 설치" 버튼, 아이폰은 공유→홈 화면에 추가 안내, 카카오톡 등 앱 안 브라우저는 크롬으로 열기 안내 (홈 배너 + 설정 카드)
- 2026-12-02: Claude로 물어보기 개선 — Gemini가 못 답한 질문을 "이어서" 물을 때 그 질문의 첨부(PDF 글·이미지)도 함께,
  답은 그 질문 아래에만 붙임(`continueId`). PC는 Claude를 화면 오른쪽 옆 창으로 열고 패널에 번호 순서(Ctrl+V → 이미지 복사 → 답 가져오기).
  Claude에서 답을 복사하고 MySW로 돌아오면 클립보드에서 답을 자동으로 채움. 안드로이드는 공유로 파일 자체를 Claude 앱에 보내기 버튼
- 2026-12-02: **claude.ai 커넥터(원격 MCP)** — `POST /api/mcp/<비밀토큰>` (Streamable HTTP, JSON 응답, 인증 없음 = 주소 속 토큰).
  도구: `list_topics`, `get_topic`, `save_answer`(주제 id/이름에 질문+답 저장, 답 못 받은 같은 질문이면 답만 붙임), `add_flashcards`.
  설정 "Claude 커넥터"에서 주소 만들기/새 주소/끊기 (토큰은 암호화 보관 + sha256을 `mcpTokenHash`로).
  서버에 service role 키가 없어서 DB 함수 `supabase/mcp-connector.sql`(`mysw_mcp_read/write`, 토큰 해시 + 학교 계정 확인, anon 실행) 사용 — 실행 완료.
  커넥터 주소가 있으면 Claude 프롬프트에 "save_answer로 topic_id …에 저장해줘"를 붙이고, MySW로 돌아오면 저장된 답을 받아 패널을 닫음
- 2026-12-03: Claude 기록이 쌓이는 문제 — claude.ai 대화를 다른 사이트에서 지울 방법(공개 API)이 없어서, 패널에 "👻 시크릿 채팅" 안내를 넣고
  답을 저장하면(직접/커넥터) "Claude 창 닫기" 버튼을 보여 줌(MySW가 띄운 창 핸들로 close, 새로고침하면 핸들 없음 → 버튼 안 나옴).
  시크릿 채팅은 주소로 켜는 공식 방법이 없음. 시크릿 채팅에서 커넥터가 되는지는 미확인
- 2026-12-14: **WSC 메뉴 1단계** (배포됨, `e09b24f`. 실서비스에서 비로그인 차단 확인) — `/wsc`에서 `2027_WSC`의 랜덤 과제 생성기를 iframe으로 그대로 보여 줌
  - 허용: `src/lib/wsc.ts` `canUseWsc`. 메뉴·`/wsc`(404 안내)·`GET /api/wsc/generator`(403) 모두 서버에서 확인, 로컬 모드는 허용.
    이메일·user_settings로 허용하지 말 것(남의 이메일로 가입·자기 행 수정 가능)
  - 생성기 갱신: `npm run sync:wsc` (옆 폴더 `2027_WSC`의 **main 커밋**에서 `git show`로 읽음) → `src/wsc/generator.html` + `generator.json`(원본 커밋·날짜) → 커밋·push.
    지금 들어 있는 것은 PR #1이 합쳐진 뒤의 `242565d`(2026-12-14, MySW 디자인 적용 — `globals.css` 색을 바꾸면 2027_WSC `tools/generator/index.html`의 `:root`도 같이). `src/wsc/generator.html`은 직접 고치지 말고 원본을 고친 뒤 다시 복사
  - 생성기는 인쇄 창·미리보기 때문에 같은 출처 iframe이라 **로그인한 사용자 권한으로 돌아감** → 친구가 바꾼 생성기는 2027_WSC에서 변경 내용을 보고 합친 뒤 복사할 것.
    응답에 CSP를 걸어 생성기 안에서 바깥으로 통신하는 것은 막음(생성기가 외부 주소를 쓰게 되면 `route.ts`의 CSP도 고쳐야 함)
  - 확인함: 로컬 모드 과제 생성·탭·미리보기, 헤드리스 크롬으로 인쇄 창·다운로드·복사, 가짜 인증 서버로 비로그인/비허용/허용, 375px. 실서비스에서 관리자 계정으로 메뉴·생성기 열림. 미확인: 실제 폰
- 2026-12-14: **WSC 멤버 관리** (배포됨 `e0aefbc`, 실제 Supabase에 SQL 실행 완료, `MYSW_WSC_USERS` 등록 완료) — 친구를 추가할 때 Vercel 수정·재배포가 필요 없음
  - 관리자 = 환경변수 `MYSW_WSC_USERS`(Supabase 사용자 id, 쉼표. 비면 클라우드는 아무도 못 씀). 멤버 = 관리자가 설정 → "WSC 멤버"에서 코드+이름으로 추가
    (`src/components/WscMembers.tsx`, `/api/wsc/members`). 추가·삭제는 바로 적용
  - DB: `supabase/wsc-members.sql` — `wsc_admins`(SQL로만 수정, API로는 읽기도 불가), `mysw_is_wsc_admin()`(security definer), `wsc_members`(RLS: 자기 행 읽기, 쓰기는 관리자만).
    관리자 코드는 실행할 때 채우고 커밋하지 말 것
  - 앱과 DB의 관리자가 다르면 닫힘: DB에만 있는 관리자가 넣은 멤버는 `added_by`가 환경변수에 없어서 무시, 환경변수에만 있는 관리자는 본인만 쓰고 멤버는 못 바꿈.
    → 관리자를 환경변수에서 빼면 그 사람이 추가한 멤버도 막힘(삭제 후 다시 추가)
  - 표가 없거나 조회 실패·2초 초과면 관리자만 허용, 다른 화면은 정상. 멤버 조회는 학습 데이터 조회와 동시에 시작
  - 생성기는 관리자가 열면 관리자 권한으로 돌아간다(위 iframe 설명) → 친구가 고친 생성기는 변경 내용을 꼭 보고 복사할 것
  - 확인함: 실제 Postgres(PGlite)에서 SQL 재실행·RLS·자기 추가 시도 거부, 그 DB를 붙인 가짜 Supabase로 관리자/멤버/비멤버/비로그인·삭제 즉시 차단·DB 장애.
    실서비스: 관리자 설정에 "WSC 멤버" 카드(추가 양식, 빈 목록) 표시, 공개 키로 두 표 읽기·멤버 추가는 거부(42501). 미확인: 실제 친구 추가·삭제
- 2026-12-14: **명령어 훈련 메뉴(/cm)** (배포됨 `f8731f4`) — 옆 폴더 `CM` 저장소(Cisco·Linux·Windows 명령어 암기 훈련)를 MySW 화면으로 합침
  - 권한은 WSC 메뉴와 같음(`canUseWsc`): 메뉴·`/cm`(404 안내) 모두 서버에서 확인
  - 코드는 `src/cm` = `cm/src`(2026-12-21부터 이 저장소 `cm/`, 예전 CM 저장소)의 커밋된 내용 복사본(`src/cm/source.json`에 커밋·날짜). **직접 고치지 말고** `cm/`에서 고쳐 커밋한 뒤 `npm run sync:cm` 결과도 커밋. 채점 테스트는 `cm/`에서 `npm install` 후 `npm test`(CI `cm` 잡이 테스트와 src/cm 동기화를 확인)
  - 문제와 시뮬레이터는 브라우저로 내려가는 JS에 들어간다 → 화면은 막혀 있어도 JS 파일 주소를 알면 로그인 없이 받을 수 있음. 공개하면 안 되는 문제는 `src/cm/data`에 넣지 말 것(문제 관리 화면에서 파일로 가져오기)
  - 진도·오답·가져온 문제는 **이 기기(localStorage, `cm:`)에만** 저장. 기기 간 동기화 안 됨, 같은 브라우저를 쓰면 계정이 달라도 공유됨. 서버 저장으로 바꾸려면 CM의 `setStorage`
  - 화면 이동은 `/cm#/…`. 주소의 #만 바꾸면 Next.js 라우터가 몰라서 "뒤로"가 안 먹으므로 `src/lib/cmNavigate.ts`(pushState)로 옮긴다
  - 확인함(로컬 모드 빌드): 실전 입력·채점, 뒤로/앞으로/새로고침, 375px, 허용 안 된 경우 404와 메뉴 숨김. 실서비스에서 새 버전이 올라가고 비로그인은 막히는 것 확인. 미확인: 실제 로그인 계정, 실제 폰 키보드
  - `.gitignore`의 `data/`가 `src/cm/data`까지 빼서 첫 배포가 실패했음 → `/data/`(맨 위 폴더만)로 바꿈. 자세한 인계는 `cm/HANDOFF.md`(예전 CM 저장소의 것)
- 2026-12-15: **학습 화면 "③ 실습" 탭** — 배운 개념을 브라우저 터미널에서 바로 쳐 보고 채점(개념 한 줄 → 구성도 → 할 일 → 채점 → 틀린 까닭). 명령어 메뉴를 쓸 수 있는 사람에게만 보임(`canUseWsc`)
  - 짧은 실습 30개(Cisco 17·Linux 8·Windows 5)는 `src/lib/practiceData.ts`, 주제 → 실습 고르기와 채점은 `src/lib/practice.ts`, 화면은 `src/components/PracticePanel.tsx`. 시뮬레이터·채점은 `src/cm`의 것을 그대로 씀(`src/cm`은 안 고침)
- 2026-12-18: **명령어 메뉴에 "서비스 퀴즈"(`/cm#/quiz`)** — CM `be14e45`를 `sync:cm`으로 가져옴(브랜치 `feat/cm-quiz`). 1과제 Linux 주제별(Template·Basic Configuration·FW & NAT·CA) 랜덤 문제, 유형 5개(작성·객관식·빈칸·순서·예측), 해설 ①~⑤, 기록(`cm:quiz`, 이 기기에만). 문제는 `src/cm/data/quiz.json`(직접 만든 문제라 공개해도 됨). 주제·문제 추가·채점 테스트는 CM 저장소에서(`src/data/quiz.json`, `tests/quiz.test.ts`). 이 동기화에 CM의 PowerShell Tab 수정(`ac629af`, PR #21과 같은 내용)도 함께 들어감
  - 실습을 더하거나 고치면 **`npm run test:practice`**: 정답이 단계마다 통과하는지, 아무것도 안 했을 때 0점인지, 확인 명령이 되는지, 주제 이름으로 알맞은 실습이 골라지는지 본다. `-- --show`는 확인 명령의 출력까지 보여 줌
  - 한계: 장비 한 대만 흉내 내므로 통신·이웃 관계는 확인 못 함. 설정 결과의 글자를 비교하므로 뜻만 같고 적는 방식이 다르면(`--dports 22,80`, 존 파일의 `IN` 생략) 틀렸다고 나올 수 있음. 실습을 고를 때는 주제 이름과 카테고리만 봄(대화 내용은 안 봄)
  - 끝낸 실습은 이 기기(localStorage `mysw:practice-done`)에만 저장
- 2026-12-21: **CM 저장소를 `cm/`에 기록째 합침**(PR #35, 병합 `f34c107`, 배포됨) — 2027_WSC를 `wsc/`에 합친 것과 같은 방식(subtree merge라 CM 커밋 해시 그대로). `sync:cm`은 옆 폴더 `../CM` 대신 이 저장소의 `cm/src`(HEAD에 커밋된 것)를 읽음. `cm/`은 타입 검사(`tsconfig` exclude)·배포(`.vercelignore`)에서 빠짐. CI에 `cm` 잡(`cm/` npm test + `src/cm`이 `cm/src`와 같은지, `source.json` 제외) 추가. 병합 뒤 CM 저장소는 README에 옮김 안내를 남기고 삭제
  - 확인함: `cm/src`에 sync 규칙(`@/`→`@/cm/`, `main.tsx`·`app/app.css` 제외)을 적용한 결과 = 기존 `src/cm` 71개 파일 모두 같음(화면 변화 없음). main `f34c107` 검사 5/5(Vercel "Deployment has completed"), 사이트 응답·비로그인 `/cm` → `/login` 확인
  - 미확인: 그 PC에 Node가 없어 `npm run sync:cm`·`npm test`를 직접 돌리지 않음(CI `cm` 잡으로만 확인). 로그인한 계정으로 `/cm` 화면은 안 열어 봄
  - 같이 일하는 사람에게 알릴 것: CM·2027_WSC 저장소 삭제, `../CM` 필요 없음. 각자 PC의 예전 `CM`·`2027_WSC` 폴더는 지워도 됨(남은 작업이 있으면 먼저 ITNSA로 옮기기)

## 남은 일 (순서대로)
0. WSC: 실제 친구 추가·삭제(설정 → WSC 멤버), 실제 폰에서 생성기 열기 확인.
   다음 단계 — 2단계: PC 채점 결과(`채점요약.txt`) 올리기 + 오답 카드, 3단계: 기출 솔루션 학습
1. claude.ai에 커넥터 추가해서 실제로 써 보기 (설정 → Claude 커넥터 → 주소 복사 → claude.ai 커넥터 설정 → 사용자 지정 커넥터 추가)
1. 실제 폰에서 확인: 앱 설치 버튼, 임시저장 폰↔PC, 안드로이드 Claude 앱 열기·공유로 파일 보내기, 클립보드 답 가져오기
2. 노션 "주제별 페이지"·"한 페이지에 계속" 방식 실제로 보내 보기
3. (선택) 자동 테스트 추가 — 기능이 많아져서 고칠 때 다른 곳이 깨질 위험
4. (선택) 사용자 늘면 Supabase custom SMTP(Resend 등)로 메일 한도 해제 (비밀번호 찾기 링크 메일)
5. (참고) 무료 Supabase는 일주일 넘게 안 쓰면 일시정지 → 대시보드에서 다시 켜기. 설정의 "내 기록 전체 내려받기"로 가끔 백업

## 주의
- 학교 계정(@gsm.hs.kr)만 로그인 가능. 테스트 계정도 학교 도메인이어야 함
- 클라우드에서 Claude API는 쓰지 않음 (설정에서 뺌). AI는 Gemini(각자 개인 Gmail로 만든 무료 키)
- Supabase "Confirm email"은 꺼져 있음 (가입 즉시 로그인)
- 사용자의 키/토큰은 채팅으로 받지 말고 앱 설정 화면에 직접 입력하게 할 것
- 로컬 `.env.local`, `data/`는 커밋 금지(.gitignore 처리됨)
