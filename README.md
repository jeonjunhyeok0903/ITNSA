# ITNSA — IT Network Systems Administration

<img src="src/app/icon.svg" width="64" alt="ITNSA 아이콘">

IT네트워크시스템 기능반의 학습 공간. AI와 함께 공부하고 → 플래시카드로 외우고 → 서술형 퀴즈로 확인하고 → 날짜별로 기록해서 노션에 정리하고, **WSC 과제 생성기**로 기능경기대회 과제를 만들고 풀어 본다.
(2026-12-14 MySW에서 이름을 바꾸고 2027_WSC 저장소를 `wsc/`에 기록째 합쳤다. 2026-12-15 서비스 이름 SIT → **ITNSA**, 사이트 https://itnsa.vercel.app — GitHub 저장소 이름도 `ITNSA`(예전 `SIT`).)

## 저장소 구성

| 폴더 | 내용 | 안내 |
|---|---|---|
| `src/`·`public/`·`scripts/`·`supabase/` | 웹 사이트(Next.js, Vercel 배포) | 이 README, `DEPLOY.md` |
| `wsc/` | 기능경기대회 과제 생성기·출제 도구·풀이 랩(예전 `2027_WSC`) | `wsc/README.md`, `wsc/CLAUDE.md`, `wsc/CONTRIBUTING.md` |
| `brand/itnsa/` | 쓰지 않는 N 로고 시안(사이트 로고는 예전 MySW의 S 길 — `src/components/Logo.tsx`·`src/app/icon.svg`) | `brand/itnsa/README.md` |
| `brand/sit/` | 쓰지 않는 예전 SIT 아이콘 시안 | `brand/sit/README.md` |

### 비공개 자료 (ITNSA-private)
이 저장소는 공개다. 기출 원본과 그것을 그대로 옮긴 자료(공단 저작물일 수 있음), 2027 출제안, 풀이 기록, 빌드된 생성기는 **비공개 저장소 `jeonjunhyeok0903/ITNSA-private`**에 같은 경로로 들어 있고, 이 저장소의 `.gitignore`가 그 경로를 무시한다(목록: `scripts/private-paths.mjs` — `wsc/corpus`, `wsc/data`, `wsc/기출솔루션`, `wsc/analysis`, `wsc/tasks`, `wsc/solutions`, `wsc/기록`, `wsc/랜덤과제생성기.html`, `wsc/tools/generator/data.js`).

ITNSA-private 협업자는 ITNSA 폴더에서 한 번 받아 두면 제자리(`wsc/corpus/…`)에 풀린다:
```
npm run private -- setup      # 처음 한 번 (GitHub 로그인 창이 뜨면 본인이 로그인)
npm run private -- pull       # 최신 받기
npm run private -- status     # 바뀐·새 파일
npm run private -- add        # 바뀐·새 파일 담기 (새 파일은 꼭 이걸로 — git add로는 안 담김)
npm run private -- commit -m "과제 내용 개선: …"
npm run private -- push
```
- 기록은 `.private.git` 폴더에 따로 있다(ITNSA의 `.git`과 섞이지 않음). 그래서 `git status`(ITNSA)에는 비공개 파일이 안 보인다.
- 받지 않아도 사이트 개발·`wsc/tools`의 `npm test`(공개 자료로 도는 검사)는 된다. 생성기 메뉴는 "생성기 없음" 안내 페이지가 된다.
- 토큰·비밀번호를 이 저장소·스크립트에 적지 않는다. 배포(Vercel)는 환경변수 `ITNSA_PRIVATE_TOKEN`(ITNSA-private 읽기 전용)으로 생성기를 받는다 — `DEPLOY.md`.

## 기능

| 화면 | 하는 일 |
|---|---|
| **① 학습** (`/s/[id]`) | 주제를 정하고 AI에게 질문. 웹 자료(위키백과 또는 Claude 웹 검색)를 찾아 출처와 함께 설명 |
| **파일 첨부** | 입력창의 📎 버튼, 끌어다 놓기, 붙여넣기로 **PDF · Word(.docx) · 텍스트/코드 · 이미지** 첨부 (최대 40MB). AI가 첨부한 교재·노트를 근거로 설명. 이미지는 Claude 모드에서만 읽음 |
| **플래시카드** (학습 화면 오른쪽) | 학습 대화로 AI가 카드 자동 생성 / 직접 추가 / 뒤집어 보며 복습 |
| **② 퀴즈** | 공부한 내용으로 **서술형** 문제 출제 → 답 작성 → AI 채점 (점수, 잘한 점, **왜 틀렸는지**, 모범 답안). 틀린 문제는 버튼 한 번으로 카드로 추가 |
| **복습** (`/review`) | 간격 반복(Leitner): 알았던 카드는 1→3→7→14→30일 뒤 다시 등장 |
| **기록** (`/history`) | 날짜별 학습 주제·카드·퀴즈 점수, 연속 학습일. **노션으로 보내기** 버튼 |

휴대폰에서는 PWA로 "홈 화면에 추가"하면 앱처럼 쓸 수 있습니다.

## 처음 설정 (한 번만)

AI는 두 가지 중 하나를 씁니다. `.env.local`의 `MYSW_PROVIDER`로 고릅니다.

| | 무료: 내 PC (Ollama) | 유료: Claude API |
|---|---|---|
| 비용 | 0원 | 쓴 만큼 (학습 질문 1번에 몇~십몇 센트) |
| 필요한 것 | 그래픽카드 (RTX 3070 8GB면 8B 모델 OK) | API 키 + 크레딧 충전 |
| 웹 자료 | 위키백과에서 자동 검색 | Claude가 직접 웹 검색 |
| 품질 | 쓸 만함 (가끔 부정확) | 가장 정확함 |

### 1-A. 무료: Ollama 설치 (기본값)
1. PowerShell에서 Ollama 설치 (또는 https://ollama.com 에서 다운로드)
   ```powershell
   winget install Ollama.Ollama
   ```
2. 모델 받기 (약 5GB, 한 번만)
   ```powershell
   ollama pull qwen3:8b
   ```
3. `.env.local`에 `MYSW_PROVIDER=ollama` (기본 템플릿에 이미 들어 있음)

> 다른 모델을 쓰려면 `MYSW_OLLAMA_MODEL`을 바꾸고 그 모델을 `ollama pull` 하세요. 한국어 품질을 비교해 보고 싶다면 `exaone3.5:7.8b`(LG, 한국어 특화)도 8GB에 들어갑니다.

### 1-B. 유료: Claude API 키
1. https://platform.claude.com 로그인 → **API Keys** → 키 생성
2. **Billing**에서 크레딧 충전 (Claude Pro/Max 구독과는 별개로, 쓴 만큼 과금)
3. 프로젝트 폴더에서 `.env.example`을 복사해 `.env.local`을 만들고 키를 붙여넣기

```powershell
Copy-Item .env.example .env.local
```

```
MYSW_PROVIDER=claude
ANTHROPIC_API_KEY=(발급받은 키)
```

> 기본 모델은 `claude-opus-5-5`(가장 정확함). 비용을 줄이고 싶으면 `.env.local`에 `MYSW_MODEL=claude-sonnet-5-5` 또는 `claude-haiku-5-5`.

### 2. 노션 연동 (선택)
1. https://www.notion.so/profile/integrations → **새 통합 만들기**(내부) → **내부 통합 시크릿** 복사 → `NOTION_TOKEN`
2. 노션에 학습 기록을 모아둘 페이지(예: "ITNSA 학습 기록")를 하나 만들기
3. 그 페이지 오른쪽 위 `···` → **연결(Connections)** → 방금 만든 통합 추가
4. 페이지 링크를 복사해서 `NOTION_PARENT_PAGE_ID`에 붙여넣기 (URL 그대로 넣어도 됨)

이후 **기록** 화면에서 날짜별 "노션으로 보내기"를 누르면 그날의 요약·핵심 개념·카드·퀴즈 결과가 하위 페이지로 생성됩니다.

## 실행

```powershell
npm install
```

```powershell
npm run dev
```

브라우저에서 http://localhost:3000 접속. `.env.local`을 바꾸면 서버를 다시 시작해야 합니다.

## 디자인

Figma 파일 **MySW Design** (https://www.figma.com/design/xWsQCqr4YuAlhlTCxrpwZr) 에 화면(학습 공간, 홈, 퀴즈 결과), 컴포넌트, 색상 토큰이 있습니다. 코드의 색상 값(`src/app/globals.css`)은 Figma의 `MySW Color/Light`, `MySW Color/Dark` 변수와 같습니다. (Figma에는 Pretendard 글꼴이 없어 Noto Sans KR로 대신 표시)

## 데이터

- 모든 기록은 `data/mysw.json`, 첨부한 원본 파일은 `data/uploads/`에 저장됩니다 (백업하려면 `data` 폴더만 복사).
- `.env.local`과 `data/`는 `.gitignore`에 포함되어 깃에 올라가지 않습니다.

## 웹 배포 (나중에)

지금 구조는 **내 PC에서 실행**하는 형태입니다. 휴대폰/외부에서 접속하려면:

- **간단한 방법**: PC에서 `npm run build; npm start`로 켜두고 [Tailscale](https://tailscale.com) 등으로 휴대폰에서 접속
- **완전한 웹 서비스**: Vercel 등에 배포 + 저장소를 클라우드 DB(Supabase/Turso 등)로 교체 (`src/lib/db.ts` 한 파일만 바꾸면 됨)
- 외부에 공개할 때는 반드시 `.env.local`에 `APP_PASSWORD`를 설정하세요 (남이 내 API 키로 쓰는 것 방지).

## 구조

```
src/
  app/
    page.tsx              홈 (주제 시작, 최근 학습)
    s/[id]/               학습 공간 (학습 · 카드 · 퀴즈 탭)
    review/  history/     복습, 날짜별 기록
    api/
      study/              Claude 스트리밍 + 웹 검색
      flashcards/         카드 생성/복습
      quiz/               서술형 출제 · 채점
      notion/             노션 내보내기
  components/             StudyChat, FlashcardPanel, ReviewDeck, QuizPanel
  lib/
    ai.ts                 프롬프트와 AI 선택 (출제/채점 기준은 여기서 수정)
    claude.ts ollama.ts   Claude API / 로컬 Ollama 호출
    wiki.ts               무료 위키백과 검색 (로컬 모델용 웹 자료)
    notion.ts             노션 페이지 구성
    db.ts                 JSON 파일 저장소
```
