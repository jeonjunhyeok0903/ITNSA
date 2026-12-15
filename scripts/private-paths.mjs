/**
 * 비공개 저장소(ITNSA-private)에 있는 경로 — ITNSA 폴더 기준. 한 곳에서만 정한다.
 * 이 목록을 바꾸면 .gitignore(공개 ITNSA가 무시하는 경로)도 같이 고친다.
 * 이유: 기출 원본·그대로 옮긴 글/그림(공단 저작물일 수 있음), 2027 출제안, 풀이 기록, 개인 노션 ID
 */
export const PRIVATE_PATHS = [
  "wsc/corpus", // 기출 원본에서 뽑은 글·그림
  "wsc/data", // 기출 요구사항·채점 명령·구성표·4과제 원본 구성도, 노션 ID
  "wsc/기출솔루션", // 기출 과제를 따라가는 풀이
  "wsc/analysis", // 기출 요약 카드·분석
  "wsc/tasks", // 2027 출제안·출제 패키지
  "wsc/solutions", // 풀이 기록
  "wsc/기록", // 기출PDF·확정본·과제 풀이 출력·진행일지 (예전 PR #8)
  "wsc/랜덤과제생성기.html", // 빌드된 생성기(기출 데이터가 들어 있음)
  "wsc/tools/generator/data.js", // 위 HTML에 들어가는 데이터
  "wsc/노션재구성_진행상황.md",
];

/** 비공개 쪽에서도 올리지 않는 것(풀이 랩 실행 상태) */
export const PRIVATE_SKIP = [":(exclude,glob)wsc/tasks/**/랩/**"];

export const PRIVATE_REPO = "jeonjunhyeok0903/ITNSA-private";
export const GENERATOR_PATH = "wsc/랜덤과제생성기.html";
