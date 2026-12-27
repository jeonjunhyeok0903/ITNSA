# 2027 WSC — 사용 안내

2027 전국기능경기대회 IT네트워크시스템 과제를 만들고, 연습하고, 채점하는 도구입니다.

- 과제·채점 규칙: `CLAUDE.md` (이유·이력·수치는 `tools/GENERATOR_NOTES.md`, 풀이 랩은 `tools/vmlab/LAB_NOTES.md`)
- 같이 작업하는 법(브랜치·PR·확인 명령): `CONTRIBUTING.md`
- 이어받을 때 지금 상태·다음 할 일: `인수인계.md`

## 처음 받았을 때
```
cd tools
npm install        # PDF·문서 추출 도구용 (테스트·생성기 빌드에는 필요 없음)
npm test           # 회귀 테스트 + 블록 점검 + 화면=CLI 비교 (약 20초)
npm run build      # 랜덤과제생성기.html 다시 만들기
```
풀이 랩(VM)을 쓸 PC는 `tools/vmlab/config.local.example.json`을 `config.local.json`으로 복사해 이 PC의 경로를 적습니다(커밋하지 않음).

## Claude에게 이렇게 요청하세요
| 하고 싶은 것 | 예시 |
|---|---|
| 과제 만들기 | `/wsc-create 1과제 — 2023-1 DNSSEC + 2024-1 OpenVPN + 2025-1 LDAP/Samba, 난이도 중상` |
| 출제안 리뷰 | `/wsc-review tasks/1과제/01-xxx` |
| 내 풀이 채점 | `/wsc-grade 2024-1` + 채점 출력/설정 붙여넣기 (또는 solutions/2024-1/시도-01/ 에 파일 넣기) |
| 기출 찾아보기 | "3과제에서 BGP 나온 해 보여줘" → analysis/topic_matrix.md, analysis/cards/ |

## 생성기 (랜덤과제생성기.html)
파일 하나를 브라우저로 열면 됩니다(파일은 비공개 저장소 ITNSA-private에 있음). ITNSA 사이트(https://itnsa.vercel.app)의 "WSC" 메뉴에도 들어가 있습니다. 탭은 다음 네 가지입니다.

| 탭 | 내용 |
|---|---|
| 대회 과제 | 기출을 섞은 4시간 과제 한 벌. "가볍게"를 켜면 2시간짜리(1·2과제는 VM 5대 안팎) |
| 학습용 실습 | 주제별 짧은 연습 |
| 서비스 블록 | dns·web·pki·mail을 하·중·상으로, 또는 dns·pki·web을 묶은 복합 과제 |
| 과제별 요약 | 기출 과제 요약 |

공부할 때 쓰는 순서: 과제지 PDF로 풀기 → **자가 채점 파일**(1과제 `check.sh`, 2과제 `check.ps1` — 2과제에 리눅스 장비가 있으면 그 장비용 `check.sh`도)을 장비마다 복사해 돌리기 → "단계로"라고 나온 번호는 적힌 순서대로 하나씩 돌리기(`bash check.sh 12-1`) → 끝에 나온 `번호 장비 O/X` 줄을 **채점 기록**에 붙여 넣고 저장(나눠 붙여도 모임) → **약점 위주로 새 과제 뽑기**. 기록은 그 브라우저에만 남습니다.

생성기는 `tools/`의 원본을 고친 뒤 `npm run build`로 다시 만듭니다. HTML을 직접 고치지 않습니다(CONTRIBUTING.md 4절).

## 서비스 × 난이도 블록 · 복합 과제
```
node tools/random_task.js --block dns|web|pki|mail --level 하|중|상 --seed 7
node tools/random_task.js --compose --level 하|중|상 --seed 7
```
- 1과제(리눅스)는 학교 서버 KVM에서도 풀 수 있습니다: `node tools/vmlab/kvm.js up <과제 폴더>` (인수인계.md 카드 7).
- 만들어진 폴더에 `tools/vmlab/과제풀이.bat`을 넣고 실행하면 풀이 랩 형식으로 읽힙니다.
- 사용법·의존 표시·검증 수준: `tools/BLOCKS_GUIDE.md`

## 폴더
- `analysis/` 기출 분석 (기술 매트릭스, 과제 카드 30개(2018~2025, 2020-4 제외), 섹션별 경향)
- `corpus/` 기출 원문 텍스트 추출본
- `tasks/` 출제안 · `solutions/` 내 풀이 · `templates/` 문서 양식 · `tools/` 추출/분석 스크립트
- 기록: `C:\Users\sysop\Desktop\전국기능경기대회\2027 WSC\`
- 노션: 2027 WSC Project (data/notion.json)

## 기출 다시 추출하기 (원본이 바뀌었을 때)
```
node tools/extract.js --corpus "../../전국기능경기대회" corpus
node tools/topics.js
node tools/cards.js
```
