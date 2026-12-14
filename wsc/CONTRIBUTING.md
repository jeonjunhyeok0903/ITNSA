# 같이 작업하는 법 (2027_WSC)

두 사람(과 각자의 AI)이 함께 고친다. 규칙은 짧게 두고, 확인은 명령으로 한다. 과제·채점 규칙 자체는 `CLAUDE.md`를 따른다.

## 1. 흐름 — GitHub Flow
```
main(언제나 배포 가능) ──┬──────────────── merge ──┬── merge ──▶
                          └─ feat/블록-메일 ─ PR ────┘
                                     └─ fix/미리보기 ─ PR ────┘
```
1. **main에서 브랜치를 딴다.** main에 직접 push하지 않는다.
   - 이름: `feat/…`(기능), `fix/…`(버그), `docs/…`(문서), `chore/…`(도구·설정), `data/…`(기출 데이터·결정 목록)
   - 예: `feat/block-mail`, `fix/preview-bar`
2. **작게 커밋한다.** 한 커밋에 한 가지만 넣는다. 머리말(아래 2절)을 붙인다.
3. **올리기 전에 확인한다**(3절). 생성기를 건드렸으면 `npm run build` 결과도 같이 커밋한다.
4. **PR을 올린다.** PR 양식(`.github/pull_request_template.md`)의 체크 칸을 채운다. 한 PR에는 한 주제만 넣는다.
   - **브랜치는 주인 저장소에 바로 올린다**(협업자 포함 — `git push upstream <브랜치>` → `gh pr create --repo jeonjunhyeok0903/2027_WSC --base main --head <브랜치>`). 저장소가 비공개라 fork에서 온 PR에는 GitHub Actions가 돌지 않는다(2026-12-14 PR #6에서 확인 — 그래서 #7로 다시 엶).
   - AI가 작업했으면: 사람이 허락한 만큼 AI가 push와 PR 생성을 한다. gh 로그인은 사람이 직접(`gh auth login`, 브라우저 방식) — AI는 로그인·토큰을 다루지 않는다.
5. **병합한다.** GitHub Actions `test`가 통과하고 충돌이 없을 때 "Create a merge commit"으로 해서 커밋을 그대로 남긴다. 병합은 저장소에 쓰기 권한이 있는 사람(주인·협업자)이 하고, 그 사람이 허락했으면 그 사람의 AI가 해도 된다(`gh pr merge <번호> --merge`). 상대방의 열린 PR과 같은 곳을 고쳤으면 병합 전에 알린다. 병합한 브랜치는 지운다.
   - 저장소가 무료 비공개라 GitHub 보호 규칙(필수 검사·force push 막기)과 자동 병합을 켤 수 없다(주인이 GitHub Pro — 학생은 Student Pack으로 무료 — 를 받으면 가능). 그때까지 "main 직접 push 금지·force push 금지"는 약속으로 지킨다.
6. **생성기가 바뀌었으면 저장소 주인이 MySW에 복사해 배포한다.** 자동으로 반영되지 않는다(4절).

- 브랜치는 오래 두지 않는다. 며칠 넘게 걸리면 main을 자주 받아서(`git merge main` 또는 `git rebase main`) 충돌을 작게 유지한다.
- 앞 PR 위에 이어서 작업하면(쌓인 브랜치) PR 본문에 "#번 다음에 병합"이라고 적는다. 앞 PR이 병합되면 GitHub이 뒤 PR의 차이를 알아서 줄여 준다.

## 2. 커밋 메시지
`<머리말>: <무엇을 — 왜>` 한 줄 + 빈 줄 + 본문(바꾼 것·확인한 것·확인 못 한 것).

| 머리말 | 쓰는 곳 |
|---|---|
| 과제 내용 개선 | 과제지·채점·모범답안 내용, 블록·복합 과제, 기출 데이터(`data/`) |
| 화면 개선 | 생성기 화면(`tools/generator/`) |
| 점검 도구 | 테스트·점검·빌드·설정 도구 |
| 측정 보정 | `quality_report`·`path-rules` 같은 측정 규칙 |
| 풀이 랩 | `tools/vmlab/`(VM·CML·Packet Tracer 풀이·채점) |
| 문서 | README·CONTRIBUTING·인수인계·가이드 |

- 본문에는 **실행해서 확인한 것**과 **확인 못 한 것**을 나눠 적는다. 실행하지 않은 것을 "검증됨"이라고 쓰지 않는다.
- AI가 쓴 커밋이면 꼬리말 `Co-Authored-By:`를 남긴다.

## 3. 올리기 전에 확인 (명령)
`tools` 폴더에서 실행한다.

| 바꾼 것 | 명령 | 통과 기준 |
|---|---|---|
| 무엇이든 | `npm test` | "모두 통과", 화면=CLI 다름 0 |
| 생성기 화면·블록·복합 | `npm run build` 후 결과 커밋 | 빌드를 두 번 해도 파일이 바뀌지 않음(빌드는 결정적) |
| 랜덤 패키지에 영향이 있을 수 있는 것<br>(gen-core·package-core·practice-core·data/) | 아래 "고치기 전·후 비교" | 의도하지 않은 차이 0 |

### 고치기 전·후 비교 (스냅숏)
```
node test/snapshot.js ../../snap-before --root <main 작업 트리>   # 또는 고치기 전에 그냥 찍기
node test/snapshot.js ../../snap-after
node test/compare.js ../../snap-before ../../snap-after          # 출력이 안 바뀌어야 하는 작업이면 --strict
```
- **스냅숏 내용**:
  - 랜덤 패키지: 1~3과제 × seed 1~150 × 기본·none
  - 서비스 블록·복합 과제 출력 1200개
  - 모듈 × 채점 연결
  - 이 PC에서 약 30초 걸린다.
- **compare가 보여 주는 것**:
  - 해시·뽑힘이 다른 패키지 수
  - 뽑힘이 같은 seed 중 판정이 나빠진 수
  - 바뀐 보고서 지표
  - 블록·복합 출력 차이
  - 채점 연결이 바뀐 모듈
- **이번 작업이 데이터를 일부러 바꾼 거라면**: 뽑힘이 바뀐 seed는 "뽑힘 변화"로 따로 적는다. 판정이 나빠진 게 있으면 되돌릴지 PR에서 정한다.
- **main을 따로 받아 둔 작업 트리를 만드는 법**: `git worktree add ../wsc-main main`. 다 쓰면 `git worktree remove ../wsc-main`으로 지운다.

### 실제 장비로 확인 (사람·VM이 있는 PC)
- 서비스 블록·복합: `tools/blocks_test.js`. Debian 13.2 VM 한 대에서 돌린다. 방법은 `tools/blocks_docker_README.md`.
- 출제안·풀이 랩: `tools/vmlab/`. 각 PC의 경로는 `tools/vmlab/config.local.json`에 적는다(예시 `config.local.example.json`, 커밋하지 않음).
- 결과는 PR 본문과 해당 문서(BLOCKS_GUIDE 등)에 적는다. **날짜·커밋·환경·점수**를 함께 쓴다.

## 4. 생성기(랜덤과제생성기.html) 규칙 — MySW에 들어간다
- **원본만 고친다.** `랜덤과제생성기.html`과 `tools/generator/*.js` 사본은 손으로 고치지 않는다.
  - 원본: `tools/generator/index.html`, `tools/*-core.js`, `tools/blocks*`, `tools/compose.js`, `data/`
  - `npm run build`로 다시 만든다.
- **빌드 파일에서 충돌이 나면 손으로 합치지 않는다.** main 쪽 파일을 받은 뒤 `npm run build`를 다시 하고 그 결과를 커밋한다.
- **HTML 파일 하나로 동작해야 한다.** 외부 스크립트·폰트·이미지·API 요청은 MySW에서 막힌다.
- **크기는 4.4MB 이하.** 지금 약 2.3MB.
- **바깥에 접근하지 않는다.** 로그인한 사용자 화면 안에서 돌기 때문에, 로그인 정보·쿠키·저장소·바깥 페이지(`window.top`·`parent`)에 접근하는 코드를 넣지 않는다.
- **MySW 반영은 저장소 주인이 한다.** main에 병합된 뒤 직접 복사한다. MySW 저장소와 메뉴 쪽 개발은 그쪽에서 맡는다.

## 5. 하지 않는 것
- main에 직접 push, force push(남이 받은 브랜치), 남의 브랜치 덮어쓰기
- 비밀번호·토큰·API 키를 코드·PR·커밋에 넣기
  - 과제용 공통 암호(`Skill39**`)는 과제 규칙이라 예외다(CLAUDE.md).
  - PC 경로·계정은 `config.local.json`에 적는다.
- 2026년도 자료, 2020-4 과제 쓰기, 기출 원본 수정(CLAUDE.md)
- 실행하지 않은 확인을 "검증됨"·"통과"로 적기
