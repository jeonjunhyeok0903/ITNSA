/** 모든 모듈(cisco·linux·windows)이 공유하는 타입. React에 의존하지 않는다. */

export type Track = "cisco-cml" | "cisco-pt" | "linux" | "windows";
export type Mode = "follow" | "blank" | "exam";

/** 정답 스크립트 한 단계: 명령 한 줄, 또는 편집기로 작성하는 설정 파일 */
export type Step = string | FileStep;
export interface FileStep {
  file: string;
  content: string | string[];
  /** true면 파일 끝에 덧붙이기, 아니면 전체 작성 */
  append?: boolean;
}

/** GUI 클릭 경로 한 단계 */
export interface GuiStep {
  /** 지금 보고 있는 창/화면 이름 */
  screen?: string;
  /** 클릭해야 하는 항목 (click 또는 input 중 하나) */
  click?: string;
  /** 입력해야 하는 값 */
  input?: string;
  /** input일 때 입력 칸 이름 */
  field?: string;
  /** 같이 보여줄 오답 보기 (없으면 자동 생성) */
  choices?: string[];
  note?: string;
}

export interface Problem {
  id: string;
  track: Track;
  /** 기본 cli. gui는 windows 트랙의 클릭 경로 퀴즈 */
  type?: "cli" | "gui";
  title: string;
  category: string;
  /** 묶음 이름 (예: "2025 전국 3과제") */
  set?: string;
  level?: 1 | 2 | 3;
  /** 실전 모드 제한 시간(초) */
  timeLimit?: number;
  description: string;
  hints?: string[];
  /** 장비 종류. cisco: router | switch | l3switch 또는 모델 이름 */
  device?: string;
  /** 시작 환경 */
  env?: { hostname?: string; disks?: string[]; interfaces?: string[] };
  /** 시작 전에 미리 실행해 두는 설정 (채점 안 함) */
  setup?: Step[];
  /** 정답 스크립트 */
  answer?: Step[];
  gui?: GuiStep[];
  /** 가져온 문제인지 (저장 파일에는 쓰지 않음) */
  custom?: boolean;
}

/**
 * 채점 단위. 시뮬레이터 상태를 "사실" 목록으로 펼친 것.
 * 같은 상태면 입력 방법(약어·순서)이 달라도 같은 key가 나와야 한다.
 */
export interface Fact {
  key: string;
  /** 묶음 (예: "interface GigabitEthernet0/0", "/etc/bind/named.conf.local") */
  group: string;
  text: string;
  /** 순서가 중요한 항목(ACL). 같은 group 안에서 cls가 다른 줄끼리 순서가 뒤집히면 오답 */
  order?: { n: number; cls: string };
}

export interface KeyInput {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

/** vim·nano 같은 전체 화면 프로그램 */
export interface ScreenApp {
  key(k: KeyInput): void;
  paste(text: string): void;
  render(rows: number, cols: number): ScreenFrame;
  readonly done: boolean;
}
export interface ScreenLine {
  text: string;
  /** 강조: 상태줄(반전), 주석, 없는 줄(~) */
  style?: "status" | "dim" | "comment" | "bar";
}
export interface ScreenFrame {
  lines: ScreenLine[];
  cursor: { row: number; col: number };
}

export interface Simulator {
  prompt(): string;
  /** 처음 켰을 때 한 번 보여줄 안내 */
  banner?(): string;
  exec(line: string): string;
  /** Tab 자동완성. 바뀐 줄과 (후보가 여럿이면) 목록 출력 */
  complete?(line: string): { line: string; output?: string };
  /** 있으면 complete 대신 PowerShell 방식: Tab은 후보를 하나씩 채우고 Ctrl+Space는 목록에서 고른다. head = 바뀌지 않는 앞부분 */
  candidates?(line: string): { head: string; list: string[] };
  /** '?' 키를 눌렀을 때 (cisco). null이면 그냥 글자로 입력 */
  help?(line: string): string | null;
  /** Ctrl+Z (cisco). 처리했으면 출력, 아니면 null */
  ctrlZ?(line: string): string | null;
  interrupt?(): void;
  /** 지금 상태에서 이 줄의 "의미". 의미가 같으면 같은 문자열 */
  canonical(line: string): string;
  /** 상태를 바꾸지 않는 조회 명령인지 (따라치기 중에도 자유롭게 허용) */
  isQuery(line: string): boolean;
  facts(): Fact[];
  /** 정답 스크립트에만 나오는, 시뮬레이터가 모르는 명령을 그대로 인정하게 등록 */
  learn(lines: string[]): void;
  /** 직전 exec가 오류였는지 */
  readonly failed: boolean;
  /** 대화형 질문이 떠 있을 때, 다음 정답 줄이 그 답이 아니면 기본값으로 넘긴다 */
  settle(next: string | null): void;
  /** 여러 줄 명령이나 질문이 아직 끝나지 않았는지 */
  readonly pending?: boolean;
  /** 전체 화면 프로그램을 닫은 뒤 이어서 실행된 명령의 출력 */
  resume?(): string;
  /** Ctrl+D. 처리했으면 출력, 아니면 null */
  eof?(): string | null;
  readFile?(path: string): string | null;
  writeFile?(path: string, content: string, append?: boolean): void;
  readonly screen?: ScreenApp | null;
  /** 비밀번호를 묻는 중이라 입력을 숨겨야 하는지 */
  readonly hideInput?: boolean;
}
