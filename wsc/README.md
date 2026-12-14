# 2027 WSC — 사용 안내

2027 전국기능경기대회 IT네트워크시스템 과제 출제 작업 공간입니다. 자세한 규칙은 `CLAUDE.md`를 보세요.

## Claude에게 이렇게 요청하세요
| 하고 싶은 것 | 예시 |
|---|---|
| 과제 만들기 | `/wsc-create 1과제 — 2023-1 DNSSEC + 2024-1 OpenVPN + 2025-1 LDAP/Samba, 난이도 중상` |
| 출제안 리뷰 | `/wsc-review tasks/1과제/01-xxx` |
| 내 풀이 채점 | `/wsc-grade 2024-1` + 채점 출력/설정 붙여넣기 (또는 solutions/2024-1/시도-01/ 에 파일 넣기) |
| 기출 찾아보기 | "3과제에서 BGP 나온 해 보여줘" → analysis/topic_matrix.md, analysis/cards/ |

## 서비스 × 난이도 과제 (현재 DNS만)
```
node tools/blocks.js --service dns --level 중
```
난이도 `하`·`중`·`상`. 만들어진 폴더에 `tools/vmlab/과제풀이.bat`을 넣고 실행하면 풀이 랩 형식으로 읽힙니다.

## 폴더
- `analysis/` 기출 분석 (기술 매트릭스, 과제 카드 23개(2020-4 제외), 섹션별 경향)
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
