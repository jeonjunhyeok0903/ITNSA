# MySW 작업 인계 메모 (다른 Claude 세션/계정에서 이어서 하기)

새 세션에서 첫 메시지로: **"HANDOFF.md 읽고 이어서 진행해줘"**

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

## 남은 일 (순서대로)
1. Vercel: 사용자가 GitHub로 가입 중 → `mysw` Import
2. Vercel 환경변수: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`(위 값), `MYSW_SECRET`(무작위 40자, 바꾸지 말 것) → Deploy
3. Supabase → Authentication → URL Configuration: Site URL = Vercel 주소, Redirect URL = `<주소>/auth/callback`
4. 배포 주소에서 이메일 로그인 → 설정에 Gemini 키(aistudio.google.com/apikey) → 학습/카드/퀴즈/첨부 테스트
5. 아직 미검증: Gemini 백엔드 실제 호출, 클라우드 로그인·저장, 클라우드 첨부(5MB 넘는 PDF 포함)

## 주의
- 사용자의 키/토큰은 채팅으로 받지 말고 앱 설정 화면에 직접 입력하게 할 것
- 로컬 `.env.local`, `data/`는 커밋 금지(.gitignore 처리됨)
