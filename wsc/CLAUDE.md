# 2027 WSC (2027 WorldSkills Create) — 프로젝트 규칙

2027년 전국기능경기대회 **IT네트워크시스템** 직종 과제 출제를 위한 작업 공간.

> 이 폴더는 공개 저장소 **ITNSA**(https://github.com/jeonjunhyeok0903/ITNSA)의 `wsc/`다(예전 `2027_WSC`는 읽기 전용). 기출 원본·그대로 옮긴 자료(`corpus/`·`data/`·`기출솔루션/`·`analysis/`·`tasks/`·`solutions/`·`기록/`·빌드된 생성기)는 비공개 저장소 **ITNSA-private**에 있고, 루트에서 `npm run private -- setup`으로 같은 자리에 받는다. 명령의 `tools/`는 `wsc/tools/`다.
> 저장소·폴더·주소 이름은 ITNSA(https://itnsa.vercel.app), **화면에 보이는 이름은 모두 SIT**(2026-12-23 결정). 토큰 환경변수 `ITNSA_PRIVATE_TOKEN`.
기출(2020~2025 23개(2020-4 제외) + 2018·2019 7개)을 분석하고, 사용자가 지정한 기출 요소를 섞어 새 과제·채점기준표·채점스크립트·모범답안을 만들고, 리뷰하고, 사용자가 직접 풀어본 결과를 채점·오답 리뷰한다.

## ⚠ 작업 시작 전 꼭 읽기 (사람·AI 모두, 2026-12-14)
1. `인수인계.md` 0~3절 — 이어받는 순서, 열린 브랜치·PR, 이번 주 계획, 작업 카드. 일을 마치면 그 표를 고친다.
2. `CONTRIBUTING.md` — 브랜치·PR·커밋 머리말·올리기 전 확인 명령.
3. **main에 직접 push하지 않는다(저장소 주인 포함)** — ITNSA가 공개된 뒤에는 GitHub 규칙(Rulesets: PR 필수·`test` 검사 필수·force push·삭제 금지)이 막는다. 브랜치 → PR(`gh pr create --repo jeonjunhyeok0903/ITNSA`) → GitHub Actions `test` 통과 확인 → 병합(merge commit). 병합은 쓰기 권한이 있는 사람(주인·협업자 이남진) 또는 그 사람이 허락한 AI. 급한 화면 수정도 PR로 — 2026-12-14에 두 사람이 같은 버그(미리보기 버튼 줄)를 서로 모르고 따로 고쳤다.
4. 시작할 때 `git fetch --all` 후 상대방의 열린 PR·브랜치를 먼저 본다 — 같은 곳을 고치고 있지 않은지. push·PR·병합은 그 AI의 사람이 허락한 만큼(이남진 쪽 Claude는 2026-12-14부터 셋 다 상시 허락), 파일 삭제는 사람이 OK한 뒤에만. force push 금지.
5. **범위 기준(2026-12-14)**: 학교 VM(GSM SV, Ubuntu 22.04 + 중첩 KVM) = 1과제 리눅스 랩 서버 + Debian 13.2 검증. 2·3·4과제 랩은 PC(VMware·CML·PT). VM 수는 사용자가 고름(생성기 VM 수·`--vms N`). 사용자는 우리 둘 — 여러 학생 동시 랩은 만들지 않음. 자세히 `인수인계.md` 2절 범위 기준·카드 2·7.

## 필수 규칙
- 사용자에게는 **항상 한국어**로 설명한다.
- **모든 작업은 무료 도구만** 사용한다 (유료 API/서비스/라이선스 금지). 문서 추출은 Node(`tools/`) + pdftotext.
- **2020-4(4과제 인천/강원/대구)는 프로젝트에서 완전 제외** (사용자 요청, 2026-12-03). 카탈로그·corpus·생성기 모듈·분석 카드·솔루션·노션 DB 행 모두 없음. `tools/extract.js`도 `2020 전국/4과제`를 건너뛴다. 출제·분석에 쓰지 않는다.
- **2018·2019 기출(7개)도 생성기에 있다**: 연도 칩을 켜거나 CLI `--years 2018,2019`. 처음 선택·CLI 기본값은 2020~2025 그대로 둔다(run.js 2b가 검사). 모듈은 `modules_manual.js`, 채점은 `grading_manual.js`에 손으로 적었고(2019-4는 지역별 4개, 전부 역설계), 다시 만들 때는 그 기출만 `--only`로. 자세히 `tools/GENERATOR_NOTES.md` 3절.
- **2026년도 자료는 사용하지 않는다** (사용자 요청, 2026-12-03). `Desktop/전국기능경기대회/2026 전국`은 읽지도 인용하지도 않는다.
- 기출 원본(`Desktop/전국기능경기대회/20xx ...`)은 **읽기 전용**. 절대 수정·이동·삭제하지 않는다.
- **기출 파일의 적색(빨간 글씨) 표시는 무시한다** (사용자 지시, 2026-12-03). 적색은 대부분 나중에 추가·변경된 요구사항/0.10점 세부 항목이며, 빼면 과제지↔채점지가 일치한다(2024-2로 확인).
  - `corpus/<경로>.txt` = 적색 제외본(기본으로 이것만 사용), `.red.txt` = 제외된 적색 텍스트, `.full.txt` = 적색 포함 원문.
  - 예외 주의: 2025-3 채점기준표의 적색은 기대 출력(HSRP standby 표 등) 강조로 보인다 → 그 과제를 채점 기준으로 쓸 때는 `.full.txt`도 함께 보고 사용자에게 알린다. PDF 원본(2023 전체, 2025-1/2/4)은 색 정보를 추출하지 못한다.
- **출력 형식**: 과제지·채점기준표 → **PDF** (`node tools/render.js <출제안 폴더>`), 채점스크립트 → **.txt**. Markdown은 편집용 원본으로 유지.
- **검증 환경**: VMware + vmrun watcher(1·2과제), CML(3과제), Packet Tracer(4과제) 모두 사용 가능 — 출제안의 모범답안은 실검증을 기본으로 한다. 학교 서버 KVM의 Debian 13.2 VM(`deb13-test`, 클라우드 이미지 — 인수인계 카드 2)은 1과제 검증용.
- 2022년은 채점지가 없다 → 2022 요소를 쓸 때는 과제지에서 채점 항목을 역설계한다.
- 2025년 폴더는 `2025년 전국/샘플`이며 파일명이 "2026 지방 ..."이어도 내용은 **2025 전국 샘플 과제**다 (data/catalog.json 참고).
- 기본 암호 관례: `Skill39**` (기출 관례). 관리자 root/Administrator, 기본 사용자 sysop.

## 협업 (2026-12-14 — 두 사람이 같이 고침, 자세히 CONTRIBUTING.md)
- GitHub Flow: main 직접 push 금지 → 브랜치(`feat/`·`fix/`·`docs/`·`chore/`·`data/`) → PR → CI 통과 뒤 병합(merge commit, 쓰기 권한 있는 사람 또는 허락받은 AI). 커밋 머리말 과제 내용 개선·화면 개선·점검 도구·측정 보정·풀이 랩·문서
- 올리기 전 `cd tools && npm test`(회귀 테스트·블록 점검·화면=CLI). 생성기·블록·복합·data를 바꾸면 `npm run build` 결과를 같이 커밋 — 빌드 파일은 손으로 고치지 않고, 충돌 나면 main을 받은 뒤 다시 빌드(빌드는 결정적: 날짜 대신 데이터 버전 해시)
- 랜덤 패키지에 영향이 있을 수 있으면 `node tools/test/snapshot.js` 전·후 → `node tools/test/compare.js`(출력이 안 바뀌어야 하면 `--strict`). PR마다 GitHub Actions가 npm test와 빌드 일치를 봄
- 생성기는 ITNSA 사이트(https://itnsa.vercel.app, 예전 SIT·MySW) "WSC" 메뉴에 배포됨(2026-12-14부터 자동 — Vercel 빌드가 ITNSA-private의 `랜덤과제생성기.html`을 받음, 주인이 손으로 복사하지 않음. 생성기를 다시 빌드했으면 `npm run private -- add/commit/push`로 ITNSA-private에 올려야 배포에 반영): HTML 하나, 외부 스크립트·폰트·이미지·API 금지, 4.4MB 이하, 로그인 정보·쿠키·저장소·바깥 페이지 접근 금지
- 풀이 랩 PC별 경로는 `tools/vmlab/config.local.json`(커밋 안 함, 예시 config.local.example.json)
- **이어받기**: 다른 사람·AI가 이어받을 때는 `인수인계.md` 0절(순서) → 1절(열린 브랜치) → 2절(이번 주 계획) 첫 ⏳ 항목의 작업 카드. 일을 마치면 그 표를 고친다

## 섹션
| 과제 | 이름 | 플랫폼 | 시간 | 배점 관례 |
|---|---|---|---|---|
| 1 | Linux Environments | Debian (VMware) | 4h | 30점 내외 |
| 2 | Windows Environments | Windows Server/11 (VMware) | 4h | 30점 내외 |
| 3 | Network Environments | Cisco IOS / CML(yaml 토폴로지) + 서버 | 4h | 33~35점 |
| 4 | Secret Challenges | Cisco Packet Tracer (.pka 자동채점 + 채점지) | 1~4h | 과제별 상이 |

## 폴더와 도구
이력·수치·이유는 옮겨 두었다: 생성기·채점·블록 → `tools/GENERATOR_NOTES.md`, 풀이 랩 → `tools/vmlab/LAB_NOTES.md`. **그 부분을 고치기 전에 해당 절을 읽고, 고친 뒤 날짜와 함께 한 줄 더한다**(이 파일에는 규칙만).

| 자리 | 내용 |
|---|---|
| `랜덤과제생성기.html` | 기출 요구사항 랜덤 조합 + 과제별 요약·학습용 실습·서비스 블록 탭 (빌드 결과 — 손으로 고치지 않음) |
| `data/catalog.json` | 기출 30개 목록. **기출 참조는 항상 여기서 경로를 찾는다** |
| `data/modules.json` · `modules_manual.js` | 기출 요구사항 모듈 / 원문 줄 범위를 손으로 정한 기출(2018·2019, 2021~2025년 4과제) |
| `data/spec/<기출>.js` | 연결표(1~3과제) — 형식은 `data/spec/README.md` |
| `기출솔루션/<연도-과제>/솔루션.md` | 기출 솔루션 (현황·형식은 `기출솔루션/README.md`) |
| `corpus/` | 기출 글 추출본 (`node tools/extract.js --corpus "<원본 폴더>" corpus`) |
| `analysis/` | `topic_matrix.md`(연도×기술) · `cards/<연도-과제>.md` · 섹션 분석 |
| `tasks/<N>과제/<NN>-<슬러그>/` | 출제안: 과제지·채점기준표(md+PDF) · 채점스크립트.txt · 토폴로지(.md + .yaml/.pkt) · 모범답안.md · 출처.md · 리뷰.md |
| `solutions/<과제ID>/` | 사용자 풀이: `시도-<NN>/` + `채점결과-<NN>.md` |
| `templates/` | 과제지·채점기준표·모범답안·리뷰·풀이채점 틀 |
| 기록 폴더 `전국기능경기대회\2027 WSC\` | 진행일지 · 출제 이력 · 확정본 `확정본/N과제/<출제안명>/` · 기출PDF 모음 · 과제 풀이 |

### 생성기
- 패키지 만들기: `node tools/random_task.js --section N --seed S --package [--years 2023,2024] [--vms N] [--focus 메일,DNS] [--skip <모듈>] [--verified]` → `tasks/<N>과제/R-<seed>-v<VM>/`. 화면과 CLI는 같은 seed면 같은 결과여야 한다
- 재빌드: `node tools/modules.js && node tools/random_task.js --build` (한 기출만: `node tools/modules.js --only 2024-4`, grading.js·hosts.js도 같음)
- 코드: 뽑기 `gen-core.js` · 패키지 `package-core.js` · 연결표 `spec-core.js` · 3과제 배선 `net-core.js` · 충돌 검사 `conflict-core.js` · 실습 `practice-core.js`. **고치면 `node tools/test/run.js`를 돌린다**
- **1~3과제는 연결표로 뽑는다**(고른 연도에 표가 모두 있을 때): 채점 항목은 쓰는 요구사항이 모두 뽑혔을 때만 넣고, 장비는 합치지 않는다. 표나 솔루션을 고치면 `node tools/answer_check.js --task <기출>` → `node tools/solutions.js` → `npm test` → `--build` → 되도록 랩에서 답안 적용·채점. 답안·채점을 고친 요구사항은 다시 확인할 때까지 `verified`에서 뺀다. 만드는 중인 표는 `<기출>.draft.js`
- 4과제는 연결표가 없다: 기준 기출의 원본 구성도·주소를 그대로 쓰고, 채점 번호는 `module_grading.json`의 `exact`로 정한다
- 기본값(바꾸면 같은 seed의 결과가 달라지므로 함부로 바꾸지 않는다): 연도 2020~2025 · 고정 IP 대역 · VM 수 = 기출 최대, 같은 역할끼리만 합침 · 예상 소요 80~95%
- 새 충돌 검사는 `conflict-core.js`의 `check()`에 더한다. `--no-gate`(검사 끔)로 만든 과제는 쓰지 않는다
- 모범답안은 자동으로 만든 초안이다 — 빈 VM에서 처음부터 통해야 하고(이름 설정·패킷 전달·DHCP가 없을 때의 고정 주소 포함), 확인한 뒤에만 확정한다
- 화면 디자인은 사이트 `src/app/globals.css` 값과 같게, 색은 `:root` 변수로만 쓴다. **과제지·채점기준표의 모양은 기출 양식을 따른다 — 임의 디자인 금지**
- 학습용 실습의 요구값은 IOS 기본값이 아닌 값으로 정한다(기본값은 running-config에 안 나와 채점할 수 없음)

### 채점 데이터
- 순서: `node tools/grading.js` 뒤 **꼭** `node tools/grading_fill.js`. 원본 추출값 `grading.json`은 손으로 고치지 않고 덮어쓰는 파일에 적는다 — 채점지가 그림인 명령 `grading_cmds_manual.js`, 2022 역설계 `grading_2022_reverse.js`, Debian 13 대체 `grading_deb13.js`(원본 명령이 바뀌면 일부러 오류를 냄)
- `module_grading.json`: `links` 자동 연결이 비었을 때 / `exact` 이 번호만 / `addr` 과제지에 없는데 채점이 쓰는 주소를 밝히는 문장 / `graders` 채점에만 쓰는 장비 / `ungradable` 채점 항목이 없는 모듈
- `exact`는 그 번호를 가질 모듈 쪽에 적는다(다른 모듈의 연결에서 빠진다). `module_hosts.json`에 장비를 새로 넣기 전에는 연결이 어떻게 바뀌는지 전후를 비교한다
- `node tools/module_defs.js`는 `addr`의 자동 항목(`auto: true`)만 바꾼다 — 손으로 쓴 항목은 그대로 둔다
- `hosts.manual.json`: 주소 없는 L2 스위치는 `uplink`·`mgmt`, 끝 장비는 `via`를 적어야 구성도에 나온다. 다른 VM 안의 VM은 `nested`
- 완성도 측정 `node tools/quality_report.js`: 경로 판정이 불확실하면 항상 "미확인". 단계마다 `--vm-target none`으로 비교해, 뽑힘이 안 바뀐 seed의 판정이 하나라도 나빠지거나 테스트·VM 수·충돌·빈칸이 나빠지면 되돌린다. 정해 둔 기본값은 `analysis/결정목록_기본값.md`

### 블록과 복합 과제 (1과제 짧은 과제)
- 안내 `tools/BLOCKS_GUIDE.md`. 만들기 `node tools/random_task.js --block dns|web|pki|mail --level 하|중|상 [--seed N]`, 복합은 `--compose`
- 고치면 `node tools/blocks_check.js`(100%여야 함) → `--build`. 랜덤 패키지와 따로 돌고 패키지 결과를 바꾸지 않아야 한다. 화면 배지의 검증 수준은 실제로 확인한 만큼만 적는다

### PDF · 기출 파일
- PDF 만드는 명령은 **PowerShell에서** 실행한다(Edge 헤드리스가 Bash 샌드박스에서 실패). 기출PDF 모음은 기출마다 `과제지.pdf`·`채점기준표.pdf`·`채점스크립트.txt` 세 개만 두고, 다시 만드는 순서는 GENERATOR_NOTES 3절
- 원본 폴더는 `tools/originals.js`가 찾는다(환경변수 `WSC_ORIGINALS` → 위로 올라가며 `전국기능경기대회` → 바탕화면)
- Packet Tracer 파일 해독 `tools/ptdecode.js`, 설정 정리 `tools/iosclean.js`

### 풀이 랩 (`tools/vmlab/`)
- 폴더에서 `과제풀이.bat`(→ `run.ps1`) 또는 직접: `plan.js` → `lab.ps1 -Level 0~3` → `apply.ps1` → `grade.ps1`. 3과제 `cml.js`, 4과제 `pt.js`·`pka.js`, 학교 서버 `kvm.js`
- **사용자의 기존 랩 VM(`문서/Virtual Machines/` 바로 아래)과 CML 랩은 건드리지 않는다.** 만든 VM만 `-Destroy`로 지운다
- `과제풀이.bat`에는 한글을 넣지 않는다(cmd가 깨뜨림)
- 채점 규칙은 `grade.ps1`과 `kvm.js`가 같아야 한다 — 한쪽을 고치면 같이 고친다. 채점 정규식에 `(?i)`·`(?s)` 같은 앞머리 표시를 쓰지 않는다(JS와 .NET이 같이 읽음)
- 한 랩에 `grade.ps1`을 두 개 같이 돌리지 않는다. 채점이 상태를 바꾸는 과제는 재채점 전에 풀이 시작 상태로 되돌린다
- 랩을 확인할 때는 명령 결과만 보지 말고 화면(`captureScreen`)도 본다
- 답안 스크립트에서 `/dev/sdb` 같은 디스크 이름을 고정하지 않는다(빈 디스크를 찾는다)
- 윈도우에 VBS(메모리 무결성)가 켜져 있으면 VM 안의 KVM·CML이 멈춘다. 보안 설정은 사용자가 직접 바꾼다
- PT에 넣는 설정은 `interface Port-channelN`이 `channel-group`보다 앞이어야 한다

## 워크플로 (스킬)
- `/wsc-create` — 출제: 섹션 + 섞을 기출 요소 → 출제안 일체 생성 + 자체 리뷰
- `/wsc-review` — 출제안 품질·난이도 리뷰 (templates/리뷰.md 기준)
- `/wsc-grade` — 사용자 풀이 채점 + 오답 리뷰 (templates/풀이채점.md 기준)
- 작업이 끝날 때마다 기록 폴더의 `진행일지.md`에 한 줄 추가하고, 노션 페이지를 갱신한다.

## 노션
- 루트 페이지 "2027 WSC" 아래: 기출 과제 DB / 출제 과제 DB / 풀이 기록 DB. ID는 `data/notion.json`에 저장되어 있다.
- 과제지·채점지·토폴로지·솔루션 본문은 노션에 기록, 로컬 md가 원본(source of truth)이다. 노션 갱신 시 로컬 md 기준으로 덮어쓴다.

## 기준 버전 (사용자 지시, 2026-12-03) — 솔루션·출제안 모두 적용
- **Linux: Debian 13.2** (bind9 9.20, Dovecot 2.4, Postfix 3.10, OpenSSL 3.5, Kea DHCP — isc-dhcp-server 없음)
- **Windows: Server 2025, Client Windows 11** (기출의 2016/2019/2022 기능 중 2025에서 제거·변경된 것은 대체 방법을 명시)
- **2과제(Windows) 솔루션은 같은 작업을 GUI 절차와 CLI(PowerShell) 절차로 둘 다** 적는다. 형식: 항목마다 `GUI` 단계 목록 → `CLI` 코드 블록.
- **솔루션은 따라 치는 사람 기준으로 쓴다** (사용자 지시, 2026-12-16): 선배 솔루션처럼 장비 → 할 일 → 명령·파일 → 바로 **확인**(기대 출력) 순서. 자세한 형식은 `기출솔루션/README.md` "단계별 형식", 본보기 2025년 네 과제(1 Linux · 2 Windows · 3 CML · 4 Packet Tracer).
- 기출 솔루션 위치: `기출솔루션/<연도-과제>/솔루션.md` (+ 필요 시 configs/). 기출 과제지의 IP·이름은 그대로 사용.
- **기본 계정 통일**: 관리자 `Administrator`(Windows) / `root`(Linux), 기본 사용자 `sysop`, **비밀번호는 전부 `Skill39**`**. 기출에 다른 암호(Passw0rd$, Skills2022**, Skill39!@# 등)가 있어도 솔루션·출제안은 Skill39**로 통일하고 솔루션 머리말에 원본 암호를 한 줄 메모.

## 출제 변경 범위 (사용자 지시, 2026-12-03)
- 과제지·채점기준표는 **기출 양식 그대로**(표지 표, "1. 과제 소개 / 2. 과제 요구사항 / 3. 부록", 채점지 "1. 배점 항목 표 → 채점 상세" 구조, 문체·용어·주의 사항 문구).
- 요구사항 문구와 채점 명령은 **원본에서 거의 바꾸지 않는다**. 섞기 = 기출 요구사항 블록을 골라 재조합.
- **바꿔도 되는 것: 토폴로지 유형(호스트 배치·구간 구성), IP 할당 대역**(+ 그에 따라 바뀌는 호스트명/도메인/주소 값).
- **섞을 때 도메인·암호·유저명은 하나로 통일** (사용자 지시, 2026-12-07): `data/identity.json` — 기출별 역할 도메인(main/internal/isp/other)을 기준 기출(가장 많이 뽑힌 기출) 쪽으로, 시험용 번호 사용자 → `userNN`, 장비 관리 계정 → `admin`, 기출 암호 → `Skill39**`. 하위 도메인·LDAP DN·대문자 표기 유지. 새 기출 도메인/계정이 생기면 이 표에 추가. 4과제는 .pka 자동채점 때문에 바꾸지 않음. 섞는 기출 수는 기본 최대 3개(3과제 2개, 생성기 "섞을 기출 수"·CLI `--max-tasks`). 그 외 변경은 정합성을 위해 꼭 필요한 최소한만 하고 출처.md에 기록.
- 적색 예외(.full.txt 참고)는 Claude가 판단해 꼭 필요한 경우에만.

## 출제 품질 기준 (요약)
1. 요구사항 1개 ↔ 채점 항목 1개 이상, 모든 채점 항목에 명령어 + 기대 출력 + 판정 기준
2. 과제지·채점지·스크립트·토폴로지의 값(IP/도메인/계정/포트) 완전 일치 — 생성 후 반드시 교차 검증
3. 예상 소요 합계가 경기시간의 80~95%, 난이도 L1:L2:L3 ≈ 4:4:2
4. 기출을 섞을 때 요구사항 문구·채점 명령은 유지하고(위 "출제 변경 범위"), 토폴로지·주소·조합을 바꿔 변형한다 (출처.md에 어디서 무엇을 가져와 어떻게 바꿨는지 기록)
5. 버전 고정: Debian 13.2, Windows Server 2025 + Windows 11, Packet Tracer 8.2.x 등 — 기능 존재 여부를 버전 기준으로 확인
