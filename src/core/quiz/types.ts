/** 서비스 퀴즈(1과제 Linux 등): 주제별 랜덤 문제의 형식. React에 의존하지 않는다. */

export type QuizType = "write" | "choice" | "blank" | "order" | "predict";
export type Difficulty = "basic" | "real";

export const TYPE_LABEL: Record<QuizType, string> = { write: "직접 작성", choice: "객관식", blank: "빈칸 채우기", order: "순서 맞추기", predict: "결과 예측" };
export const DIFF_LABEL: Record<Difficulty, string> = { basic: "기초", real: "실전" };

export interface QuizTopic {
  id: string;
  label: string;
  /** 메뉴 순서 (작을수록 앞) */
  order?: number;
  summary?: string;
}

/** 해설: ① 모범 답안 ② 줄·옵션의 뜻 ③ 자주 틀리는 점 ④ 확인 명령과 기대 결과 ⑤ 장비 안에서 찾는 법 */
export interface Explanation {
  model?: string;
  lines?: string[];
  pitfalls?: string[];
  verify?: string[];
  help?: string[];
}

/** 결과 예측: 규칙과 패킷이 주어지면 chain·걸리는 규칙·통과/차단을 고른다 */
export interface PredictPart {
  /** 물음 (예: "지나는 chain") */
  label: string;
  choices: string[];
  /** 정답 보기 (choices 중 하나) */
  answer: string;
}

export interface QuizQuestion {
  id: string;
  topic: string;
  type: QuizType;
  difficulty: Difficulty;
  prompt: string;
  /** 문제와 함께 보여 줄 규칙·설정 (예측 문제의 규칙 파일 등) */
  context?: string;
  /**
   * 이 문제의 변수 → 기본값. 글에서는 {{이름}}으로 쓴다.
   * 같은 이름이 토폴로지에 있으면 토폴로지 값(값 바꾸기면 바뀐 값)을 쓴다.
   * 배열이면 첫 값이 기본값, 값 바꾸기에서는 그중 하나를 고른다(예: 포트).
   */
  variables?: Record<string, string | string[]>;
  /** write: 동등 답안 목록. 여러 줄이면 줄바꿈(\n)으로 구분 */
  answers?: string[];
  /**
   * write: 줄마다 인정하는 표현 (여러 줄 답에서 줄마다 동등 표현이 있을 때).
   * 예: [["iif ens38 … tcp dport 53 accept", "iifname \"ens38\" … tcp dport 53 accept"], [… udp …]]
   * answers와 함께 써도 되고, 둘 중 하나에 맞으면 정답
   */
  lines?: string[][];
  /** write: 오답으로 확정할 답(흔한 실수). 핵심어가 다 있어도 "확인 필요"가 아니라 오답 */
  wrong?: { answer: string; why: string }[];
  /** write: 핵심어. 정답 목록에 없는 답이 핵심어를 모두 담고 있으면 "확인 필요" */
  keywords?: string[];
  /** write: 여러 줄 답에서 줄 순서도 검사할지 (policy, ct state 위치 등) */
  ordered?: boolean;
  /** choice·order: 보기. order는 정답 순서대로 적고 화면에서 섞는다 */
  choices?: string[];
  /** choice: 정답 보기 */
  answer?: string;
  /** blank: 빈칸(___)마다 인정하는 답 */
  blanks?: string[][];
  /** predict: 물음 여러 개 */
  predict?: PredictPart[];
  explanation: Explanation;
  tags?: string[];
  /** iptables 등 변형 문제 */
  variant?: string;
  /** 정답을 실제 장비에서 확인하지 못한 문제: "확인 필요" */
  check?: string;
}

export interface QuizFile {
  format: "cm-quiz";
  version: 1;
  topics: QuizTopic[];
  /** 문제 변수의 값. default = 기본 토폴로지, variants = 값 바꾸기에서 고를 다른 값들 */
  topology?: Topology;
  questions: QuizQuestion[];
}

export interface Topology {
  default: Record<string, string>;
  /** 함께 바뀌어야 하는 값 묶음 (예: NIC 이름 세트). 묶음 하나를 통째로 고른다 */
  variants?: Record<string, string>[][];
}

/** 채점 결과. review = 확실히 판정할 수 없음(확인 필요) */
export type Verdict = "right" | "wrong" | "review";

export interface QuizResult {
  verdict: Verdict;
  /** 사용자에게 보여 줄 짧은 까닭 */
  reason?: string;
  /** predict·blank: 칸마다 맞았는지 */
  parts?: boolean[];
}
