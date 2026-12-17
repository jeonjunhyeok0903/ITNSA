# CM 작업 인계 메모

기능경기대회 1~4과제 명령어 암기 훈련 도구. 실행법·문제 형식·구조는 [README.md](README.md)에 있다.

## 지금 상태 (2026-12-14)

- Cisco(CML·PT), Linux, Windows 훈련과 모의 과제 5개까지 완성. 테스트 237개 통과. PowerShell 터미널은 Tab = 첫 후보부터 하나씩(Shift+Tab 거꾸로), Ctrl+Space = 후보 목록(2026-12-15).
- 원격 저장소: https://github.com/jeonjunhyeok0903/CM (비공개). `main`에 푸시한다.
- MySW의 "명령어" 메뉴(`/cm`)로 합쳐서 배포했다: https://mysw.vercel.app/cm (WSC 메뉴와 같은 사람만)

- 2026-12-18: "서비스 퀴즈"(`#/quiz`) 추가 — 1과제 주제별(Template·Basic Configuration·FW & NAT·CA) 랜덤 문제, 유형 5개(작성·객관식·빈칸·순서·예측), 해설 ①~⑤, 기록. 코드 `src/core/quiz`, 문제 `src/data/quiz.json`, 테스트 `tests/quiz.test.ts`. 주제를 늘릴 때는 quiz.json에 topics·questions만 넣는다(문제 형식은 `src/core/quiz/types.ts` 주석). 새 문제는 `checkQuizFile` 테스트가 "모범 답안이 정답으로 채점되는지"까지 검사한다. 실제 장비에서 확인 못 한 정답은 `"check": "확인 필요"`.

## 고치고 배포하는 순서

1. CM에서 고치고 `npm test`, `npm run build` 확인 후 `main`에 커밋
2. MySW 폴더에서 `npm run sync:cm` → `git status`로 `src/cm/data`까지 들어갔는지 확인 → `npm run build`
3. MySW에 커밋. push하면 바로 배포되므로 사용자가 배포하라고 했을 때만 push

MySW의 `src/cm`은 복사본이니 직접 고치지 않는다.

## 주의

- 시뮬레이터용 명령을 Bash heredoc으로 파일에 쓰지 말 것. 안에 `EOF` 줄이 있으면 나머지가 실제 PC에서 실행된다 (2026-12-14에 실제로 일어남, 피해 없음). 파일 쓰기 도구를 쓴다.
- 큰 TypeScript 파일도 같은 이유로 파일 쓰기 도구나 node 스크립트로 고친다.
- MySW에 들어가는 문제(`src/data`)는 로그인 없이도 JS 파일 주소를 알면 받을 수 있다. 공개하면 안 되는 문제는 넣지 않는다.

## 남은 일

1. 실제 로그인 계정과 폰에서 `/cm` 확인 (폰 키보드 입력 포함)
2. 사용자가 주는 기출 자료를 문제 JSON으로 바꿔 넣기
3. (선택) 진도·오답을 MySW 서버에 저장해 기기끼리 맞추기. `src/core/storage.ts`의 `setStorage`를 쓰면 된다
4. (알려진 차이) 실제 `isc-dhcp-server`는 인터페이스 IP가 배포 대역에 없으면 시작에 실패하지만 시뮬레이터는 시작된다
