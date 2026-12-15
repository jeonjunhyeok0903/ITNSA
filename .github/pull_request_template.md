## 무엇을 · 왜
<!-- 한두 줄. 관련 이슈·앞 PR이 있으면 "#번 다음에 병합" -->

## 바꾼 것
-

## 확인
<!-- 실행해서 확인한 것과 못 한 것을 나눠 적기. 실행하지 않은 것을 "검증됨"이라고 쓰지 않기 -->
- [ ] WSC를 바꿨으면 `cd wsc/tools && npm test` 통과(비공개 자료를 받아 둔 PC면 화면=CLI 다름 0까지)
- [ ] 생성기·블록·복합·data를 바꿨으면 `npm run build`(wsc/tools) 결과를 ITNSA-private에 올림(`npm run private -- add` → commit → push, 빌드 파일 손으로 안 고침)
- [ ] 랜덤 패키지에 영향이 있을 수 있으면 `test/snapshot.js` 전·후 `test/compare.js` 결과를 아래에 붙임(의도한 차이만)
- [ ] 생성기 크기 4.4MB 이하, 외부 요청·로그인 정보 접근 없음
- [ ] 사이트를 바꿨으면 `npm run typecheck`(루트) 통과
- [ ] 비밀번호·토큰·PC 경로를 넣지 않음, 기출 원본·그대로 옮긴 글(corpus·data 등)을 공개 쪽에 넣지 않음

실행해서 확인한 것:
-

확인 못 한 것(실제 VM·배포 화면·Docker 등):
-
