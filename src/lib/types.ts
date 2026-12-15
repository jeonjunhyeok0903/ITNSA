export type Source = { url: string; title: string };

export type AttachmentKind = "pdf" | "docx" | "text" | "image";

/** 학습 화면에 첨부한 파일. 원본은 data/uploads, 추출한 글은 text에 저장 */
export type Attachment = {
  id: string;
  sessionId: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  /** 추출한 본문 (이미지는 없음) */
  text?: string;
  pages?: number;
  /** 원본 파일 이름 (data/uploads 안) */
  storedAs: string;
  createdAt: string;
};

/** 화면에 보여줄 때 쓰는 가벼운 정보 */
export type AttachmentInfo = Pick<Attachment, "id" | "name" | "kind" | "size" | "pages">;

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  attachments?: AttachmentInfo[];
  /** claude.ai(Claude Pro)에서 받은 답을 붙여넣어 가져온 메시지 */
  via?: "claude.ai";
  createdAt: string;
};

export type StudySession = {
  id: string;
  date: string; // YYYY-MM-DD (학습한 날짜, 로컬 기준)
  topic: string;
  /** 사용자가 정한 분류 (예: 네트워크, 보안). 없으면 미분류 */
  category?: string;
  messages: ChatMessage[];
  summary?: { text: string; keyPoints: string[]; updatedAt: string };
  createdAt: string;
  updatedAt: string;
};

export type Flashcard = {
  id: string;
  sessionId: string;
  date: string;
  front: string;
  back: string;
  /** 객관식 복습용 오답 보기 (AI가 만든 카드만. 없으면 같은 주제의 다른 카드 답을 보기로 씀) */
  distractors?: string[];
  /** Leitner 상자 1~5. 높을수록 잘 아는 카드 */
  box: number;
  /** 다음 복습 날짜 YYYY-MM-DD */
  nextReview: string;
  reviewCount: number;
  /** 복습에서 틀린 횟수 (약점 분석용) */
  lapses?: number;
  /** 마지막 복습 날짜 YYYY-MM-DD */
  lastReviewed?: string;
  source: "ai" | "manual" | "quiz";
  createdAt: string;
};

export type Verdict = "correct" | "partial" | "incorrect";

export type QuizQuestion = {
  id: string;
  question: string;
  /** 채점 기준(핵심 포인트) — 채점 전에는 화면에 보여주지 않음 */
  rubric: string[];
  modelAnswer: string;
  userAnswer?: string;
  grading?: {
    score: number; // 0~100
    verdict: Verdict;
    feedback: string; // 잘한 점
    whyWrong: string; // 틀린 이유 / 부족한 점
    missingPoints: string[];
  };
};

export type Quiz = {
  id: string;
  sessionId: string;
  date: string;
  questions: QuizQuestion[];
  overallFeedback?: string;
  score?: number; // 평균 점수
  gradedAt?: string;
  createdAt: string;
};

export type NotionExport = {
  date: string;
  pageId: string;
  url: string;
  exportedAt: string;
  /** 보낼 때 골라 둔 상위 페이지와 방식. 2026-12-15 전 기록에는 없다 */
  parentId?: string;
  layout?: "daily" | "topic" | "append";
};

export type DB = {
  sessions: StudySession[];
  flashcards: Flashcard[];
  quizzes: Quiz[];
  notionExports: NotionExport[];
  attachments: Attachment[];
  /** 기기 사이에 이어 쓰는 임시저장 (키 → 값과 저장 시각 ms). 값이 null이면 지운 기록 */
  drafts?: Record<string, { v: unknown; at: number }>;
};

/** /api/study 스트림이 보내는 NDJSON 이벤트 */
export type StudyStreamEvent =
  | { type: "text"; text: string }
  | { type: "status"; text: string }
  | { type: "sources"; sources: Source[] }
  | { type: "done"; message: ChatMessage }
  | { type: "error"; error: string };
