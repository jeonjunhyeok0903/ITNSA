# CM (Command Memorization)

기능경기대회 IT네트워크시스템 1~4과제 명령어를 외우는 훈련 도구. 브라우저 하나로, 인터넷 없이 동작한다.

| 과제 | 트랙 | 내용 |
| --- | --- | --- |
| 1과제 | `linux` | Debian 13 셸, vim/nano, 패키지·서비스·디스크 |
| 2과제 | `windows` | PowerShell(Server 2025), GUI 클릭 순서 퀴즈 |
| 3과제 | `cisco-cml` | IOSv·IOSvL2 |
| 4과제 | `cisco-pt` | Packet Tracer 2911·2960 (ZBFW 등 CML 전용 명령은 막음) |

## 실행

- 쓰기만 할 때: `dist/index.html`을 더블클릭한다. 다른 사람에게는 이 파일 하나만 주면 된다.
- 고칠 때: `npm install` 후 `npm run dev`
- 빌드: `npm run build` → `dist/index.html`
- 테스트: `npm test` (샘플 문제의 정답이 만점인지도 함께 검사한다)

진도·오답·가져온 문제는 그 브라우저의 localStorage에만 저장된다.

## 훈련 방식

- **따라치기**: 정답을 보고 한 줄씩 입력
- **빈칸**: 가려진 단어를 기억해서 입력
- **실전**: 설명만 보고 설정한 뒤 채점. 빠진 줄과 틀린 줄을 보여 준다
- **오답 노트**: 자주 틀린 줄부터 다시 나오고, 3번 연속 맞히면 빠진다

채점은 정답을 새 장비에 실행한 결과와 내 장비의 상태를 비교한다. 약어를 쓰거나 순서를 바꿔도, 결과가 같으면 정답이다. 순서가 중요한 ACL 등은 순서도 본다.

## 문제 형식

문제 관리 화면에서 JSON 파일을 가져오고 내보낸다. 같은 `id`를 가져오면 덮어쓴다. 실제 예시는 `src/data/*.json`에 있다.

```json
{
  "format": "cm-problems",
  "version": 1,
  "problems": [
    {
      "id": "2025-3-vlan",
      "track": "cisco-cml",
      "title": "VLAN 만들기",
      "category": "스위칭",
      "set": "2025 전국 3과제",
      "level": 1,
      "timeLimit": 120,
      "description": "VLAN 10을 만들고 이름을 `SALES`로 하세요.",
      "hints": ["vlan 명령은 설정 모드에서 씁니다."],
      "device": "switch",
      "answer": ["enable", "configure terminal", "vlan 10", " name SALES", "end"]
    }
  ]
}
```

| 항목 | 필수 | 설명 |
| --- | --- | --- |
| `id` `title` `category` `description` | O | `description`에는 `- 목록`과 `` `코드` ``를 쓸 수 있다 |
| `track` | O | `cisco-cml` `cisco-pt` `linux` `windows` |
| `answer` | O (GUI 제외) | 정답 스크립트. 한 항목이 한 줄 |
| `set` `level` `timeLimit` `hints` | | 묶음 이름, 난이도 1~3, 제한 시간(초), 힌트 |
| `device` | | Cisco 장비: `router` `switch` `l3switch` |
| `env` | | 시작 환경: `hostname`, `disks`(예: `["20G"]`), `interfaces` |
| `setup` | | 시작 전에 미리 실행할 명령. 채점하지 않는다 |

**설정 파일**(Linux)은 `answer` 안에 이렇게 적는다. `append`가 `true`면 파일 끝에 덧붙인다. vim, nano, echo 중 무엇으로 작성해도 내용이 같으면 정답이다.

```json
{ "file": "/etc/hosts", "content": ["10.1.10.10 int-srv"], "append": true }
```

**GUI 순서 문제**는 `"type": "gui"`로 두고 `answer` 대신 `gui`를 쓴다. 단계마다 `click`(누를 항목)이나 `field`+`input`(입력할 값)을 적는다. `choices`는 오답 보기이고, 없으면 다른 단계에서 자동으로 채운다.

```json
"gui": [
  { "screen": "서버 관리자", "click": "도구", "choices": ["관리", "보기"] },
  { "screen": "새 범위 마법사", "field": "이름", "input": "CLIENT", "note": "정답과 함께 보여 줄 설명" }
]
```

시뮬레이터가 모르는 명령도 정답에 적혀 있으면 그대로 인정한다.

## 구조

```
src/core      훈련·채점 엔진, 저장소, 터미널 화면 (시뮬레이터 공통)
src/modules   cisco, linux, windows 시뮬레이터. index.ts에 트랙을 등록한다
src/data      샘플 문제와 모의 과제(mock.json)
src/app       화면
tests         vitest
```

각 시뮬레이터는 `src/core/types.ts`의 `Simulator`만 구현하며 React를 쓰지 않는다. Windows cmdlet은 `src/modules/windows/cmdlets.ts`에 한 줄을 더하면 늘어난다.

## ITNSA와 통합

2026-12-21부터 이 폴더는 ITNSA 저장소의 `cm/`이다(예전 CM 저장소를 기록째 합침). ITNSA의 `/cm` 화면이 이 코드를 그대로 쓴다. **고치는 곳은 항상 여기(`cm/`)**이고, ITNSA의 `src/cm`은 복사본이다.

1. 여기서 고치고 커밋한다.
2. ITNSA 루트에서 `npm run sync:cm`을 실행하면 커밋된 `cm/src`가 `src/cm`으로 복사된다 (`@/` 경로는 `@/cm/`으로 바뀐다). 그 결과도 커밋한다.

- `<App embedded />`는 메뉴를 위쪽 한 줄로 보여 준다. 화면 이동은 `setNavigator`로 바꿔 끼운다.
- ITNSA에는 `src/app/train.css`만 들어간다. 색과 버튼 같은 공통 스타일은 ITNSA 것을 쓴다.
- 진도는 여는 주소마다 따로 저장된다. `dist/index.html`에서 푼 기록은 ITNSA 사이트에 나오지 않는다.

## 한계

- 실제 장비가 아니라 흉내다. 상대 장비가 없어서 ping이나 curl은 자기 자신에게만 응답한다.
- Linux는 파일 권한 검사를 하지 않는다.
- Windows는 많이 쓰는 대상만 상태를 흉내 내고, 나머지 명령은 "실행했다"는 기록으로 채점한다.
- GUI는 클릭 순서만 묻는다.
