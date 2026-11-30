import type { z } from "zod";
import type { Attachment, ChatMessage, Source } from "./types";

export type Provider = "ollama" | "claude" | "gemini";

/** 요청마다 쓰는 AI 설정 (사용자별 키) */
export type AiConfig = {
  /** 비어 있으면 키가 있는 것 중에서 자동 선택 */
  provider: Provider | "";
  anthropicKey: string;
  claudeModel: string;
  geminiKey: string;
  geminiModel: string;
  ollamaModel: string;
  /** 이 서버에서 내 PC AI(Ollama)를 쓸 수 있는지 (클라우드 배포에서는 false) */
  allowOllama: boolean;
};

export type StudyEvent =
  | { type: "text"; text: string }
  | { type: "status"; text: string }
  | { type: "sources"; sources: Source[] };

/** AI 백엔드 공통 인터페이스 (Claude API / Gemini API / 로컬 Ollama) */
export type Backend = {
  name: Provider;
  model: string;
  /** 카드/퀴즈 생성 때 넘길 학습 대화 최대 글자 수 (로컬 모델은 컨텍스트가 작음) */
  transcriptChars: number;
  /** 모델이 스스로 웹 검색을 할 수 있는지 */
  hasWebSearch: boolean;
  /** 모델이 첨부 파일(PDF/이미지)을 직접 읽을 수 있는지. 아니면 추출한 글에서 필요한 부분만 넣어준다 */
  readsFiles: boolean;
  structured<S extends z.ZodType>(opts: {
    schema: S;
    system: string;
    prompt: string;
    effort?: "low" | "medium" | "high";
  }): Promise<z.infer<S>>;
  stream(opts: {
    system: string;
    messages: ChatMessage[];
    attachments: Map<string, Attachment>;
    readFile: (a: Attachment) => Promise<Buffer>;
    signal: AbortSignal;
  }): AsyncGenerator<StudyEvent>;
};
