# ITNSA 웹 배포 가이드 (다른 사람도 쓰게 하기)

> 2026-12-14: 이름이 MySW → **SIT(Study IT)**로 바뀌고, 저장소는 `jeonjunhyeok0903/ITNSA`(공개) + `ITNSA-private`(비공개 WSC 자료)로 나뉘었다. 아래 화면 이름·주소는 새 이름 기준. 환경변수 이름(`MYSW_…`)·쿠키·DB 함수 이름은 기존 데이터를 지키려고 그대로 둔다.
> 2026-12-15: 배포 주소는 **https://itnsa.vercel.app** (Vercel 프로젝트 `sit`). 예전 주소 `https://mysw.vercel.app`은 308로 새 주소에 넘어간다(경로 유지). Supabase URL Configuration(4단계)도 새 주소로 맞춘다.
> 2026-12-15: 서비스·저장소 이름 SIT → **ITNSA**(`jeonjunhyeok0903/ITNSA`, 비공개 `ITNSA-private`). 토큰 환경변수는 `ITNSA_PRIVATE_TOKEN`(없으면 예전 이름 `SIT_PRIVATE_TOKEN`을 읽음).

배포하면 누구나 **이메일로 로그인**해서 각자 기록을 따로 쓰고, AI는 **각자 자기 무료 Gemini 키**를 설정에 넣어서 씁니다.
운영자(나)에게 드는 비용: **0원** (Vercel · Supabase · Gemini 모두 무료 등급)

```
사용자 휴대폰/PC ──▶ Vercel (ITNSA 웹앱) ──▶ Supabase (로그인 · DB · 첨부 파일)
                                         └─▶ Gemini API (사용자 본인 키)
```

## 0. 준비물 (가입은 모두 무료)

| 서비스 | 용도 | 링크 |
|---|---|---|
| Git | 코드를 GitHub에 올리기 | `winget install Git.Git` |
| GitHub | 코드 저장소 | https://github.com/signup |
| Supabase | 로그인 · DB · 파일 저장 | https://supabase.com |
| Vercel | 웹앱 서버 | https://vercel.com (GitHub 계정으로 가입) |

## 1. Supabase 프로젝트 만들기

1. Supabase → **New project** → 이름 `sit`, 지역 **Northeast Asia (Seoul)**, DB 비밀번호는 아무거나(어딘가 적어두기)
2. 왼쪽 **SQL Editor** → 이 저장소의 `supabase/schema.sql` 내용을 전부 붙여넣고 **Run**
3. **Project Settings → API** 에서 두 값을 복사해 둡니다
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` 키 (또는 publishable 키) → `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## 2. GitHub에 코드 올리기

```powershell
cd "C:\Users\sysop\Desktop\개인 프로젝트\ITNSA"
git init
git add .
git commit -m "ITNSA"
```

GitHub에서 **New repository** (`ITNSA`) → 안내에 나오는 `git remote add origin ...` / `git push -u origin main` 실행

> `.env.local`, `data/` 폴더(개인 기록·키)는 `.gitignore`에 있어서 올라가지 않습니다.

## 3. Vercel에 배포

1. Vercel → **Add New → Project** → GitHub의 `ITNSA` 저장소 **Import**
2. **Environment Variables** 에 추가

| 이름 | 값 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 1단계에서 복사한 URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` (또는 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) | 1단계에서 복사한 키 (둘 중 하나만 넣으면 됨) |
| `MYSW_SECRET` | 아무 긴 무작위 문자열 (예: 비밀번호 생성기로 40자). **한 번 정하면 바꾸지 마세요** — 바꾸면 사용자들이 키를 다시 입력해야 함 |

3. **Deploy** → 몇 분 뒤 `https://sit-xxxx.vercel.app` 같은 주소가 생깁니다

## 4. 로그인 링크 주소 등록 (중요)

Supabase → **Authentication → URL Configuration**
- **Site URL**: Vercel 주소 (예: `https://sit-xxxx.vercel.app`)
- **Redirect URLs**: `https://sit-xxxx.vercel.app/auth/callback` 추가

이걸 안 하면 이메일의 로그인 링크를 눌러도 로그인이 안 됩니다.

## 5. 사용하기

1. 배포 주소 접속 → 이메일 입력 → 메일의 **로그인 링크** 클릭
2. **설정** → [Google AI Studio](https://aistudio.google.com/apikey)에서 만든 **Gemini API 키** 붙여넣기 → 저장
3. 휴대폰: 배포 주소를 열고 **홈 화면에 추가** (아이폰: 공유 → 홈 화면에 추가 / 안드로이드: ⋮ → 앱 설치)

## 6. WSC 메뉴 (기능경기대회 과제 생성기, 허용된 사람만)

학교 계정이면 누구나 가입할 수 있어서, WSC 메뉴는 **관리자**와 관리자가 추가한 **멤버**에게만 보입니다.

**관리자 등록 (처음 한 번)** — 내 코드는 ITNSA **설정 → 내 사용자 코드 → 복사**
1. Vercel → 프로젝트 `sit` → **Settings → Environment Variables** → `MYSW_WSC_USERS` (Production)에 내 코드 → **Deployments** → 맨 위 배포의 ⋯ → **Redeploy**
2. `supabase/wsc-members.sql`을 열어 `여기에_관리자_사용자_코드`를 **같은 코드**로 바꾼 뒤, Supabase → **SQL Editor**에 전부 붙여넣고 **Run**
   → 결과에 내 이메일이 나오면 성공 (코드를 넣은 파일은 커밋하지 마세요. SQL Editor에서만 바꾸면 됩니다)

두 곳의 관리자가 다르면 안전하게 막히는 쪽으로 동작합니다. 관리자를 바꿀 때는 두 곳을 같이 바꾸세요.

**친구 추가·삭제 (다시 배포할 필요 없음)**
1. 친구가 ITNSA에 가입하고 로그인 → **설정 → 내 사용자 코드 → 복사** → 나에게 보내기 (비밀번호가 아니라 보내도 괜찮아요)
   - 꼭 **본인에게 직접** 받으세요. 남의 학교 이메일로 먼저 가입할 수 있어서 이메일만 보고 믿으면 안 됩니다
2. 내 ITNSA **설정 → WSC 멤버**에 코드와 이름을 넣고 **추가** → 친구가 새로고침하면 WSC 메뉴가 보여요
3. 빼려면 목록에서 **삭제** → 바로 못 쓰게 됩니다

**생성기 반영 (자동, 2026-12-14)** — `npm run build`의 prebuild(`scripts/wsc-generator.mjs`)가 생성기 HTML을 준비합니다.
- Vercel: 환경변수 **`ITNSA_PRIVATE_TOKEN`**(비공개 저장소 ITNSA-private의 Contents 읽기 전용 fine-grained 토큰 — 저장소 주인이 GitHub에서 만들어 Vercel 프로젝트 Settings → Environment Variables에 직접 넣음)으로 ITNSA-private main의 `wsc/랜덤과제생성기.html`을 받습니다. 토큰이 없으면 배포 빌드가 멈춥니다(생성기 없이 배포되지 않게).
- 내 PC: `npm run private -- setup`으로 비공개 자료를 받아 두면 그 파일을 씁니다. 안 받았으면 "생성기 없음" 안내 페이지로 빌드됩니다.
- 4.4MB를 넘거나 생성기 HTML이 아니면 빌드가 실패합니다. 생성기만 바꿨으면(ITNSA-private에만 올림) Vercel에서 Redeploy.

그다음 `src/wsc/`나 `src/cm/`의 바뀐 파일을 커밋하고 push하면 배포됩니다. VM·CML·Packet Tracer 랩과 자동 채점은 PC에서만 합니다.

## 알아두기

- **로그인 메일 한도**: Supabase 기본 메일 발송은 시간당 몇 통으로 제한돼요. 사용자가 많아지면 Supabase → Authentication → SMTP Settings 에서 Resend 같은 무료 메일 서비스를 연결하세요.
- **Gemini 무료 한도**: 사용자마다 자기 키를 쓰므로 한도도 각자 따로입니다. 무료 등급은 입력 내용이 구글 서비스 개선에 쓰일 수 있어요.
- **내 PC AI(Ollama)** 는 클라우드에서 쓸 수 없어요 (설정에서 자동으로 숨겨짐). 내 PC 버전은 지금처럼 `ITNSA 시작.cmd`로 계속 쓸 수 있습니다.
- **업데이트**: 코드를 고친 뒤 `git add . ; git commit -m "..." ; git push` 하면 Vercel이 자동으로 다시 배포합니다.
