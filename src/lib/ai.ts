import "server-only";
import { z } from "zod";
import type { AiConfig, Backend, Provider, StudyEvent } from "./ai-types";
import { claudeBackend, isClaudeKey } from "./claude";
import { geminiBackend, isGeminiKey } from "./gemini";
import { ollamaBackend, ollamaStatus } from "./ollama";
import { wikiLookup } from "./wiki";
import { relevantExcerpts } from "./attachments";
import type { Attachment, ChatMessage, Source, StudySession } from "./types";

/**
 * 어떤 AI를 쓸지 결정.
 * 설정에서 고른 것이 있으면 그것, 없으면 키가 있는 것 순서(Gemini → Claude) → 내 PC(Ollama)
 */
export function resolveProvider(cfg: AiConfig): Provider {
  if (cfg.provider === "ollama" && cfg.allowOllama) return "ollama";
  if (cfg.provider === "claude" || cfg.provider === "gemini") return cfg.provider;
  if (isGeminiKey(cfg.geminiKey)) return "gemini";
  if (isClaudeKey(cfg.anthropicKey)) return "claude";
  return cfg.allowOllama ? "ollama" : "gemini";
}

export function backend(cfg: AiConfig): Backend {
  const p = resolveProvider(cfg);
  if (p === "claude") return claudeBackend(cfg);
  if (p === "gemini") return geminiBackend(cfg);
  return ollamaBackend(cfg);
}

export type AiStatus = { provider: Provider; model: string; ready: boolean; detail: "" | "no-key" | "not-running" | "no-model" };

export async function aiStatus(cfg: AiConfig): Promise<AiStatus> {
  const b = backend(cfg);
  if (b.name === "claude") return { provider: "claude", model: b.model, ready: isClaudeKey(cfg.anthropicKey), detail: isClaudeKey(cfg.anthropicKey) ? "" : "no-key" };
  if (b.name === "gemini") return { provider: "gemini", model: b.model, ready: isGeminiKey(cfg.geminiKey), detail: isGeminiKey(cfg.geminiKey) ? "" : "no-key" };
  const s = await ollamaStatus(b.model);
  return {
    provider: "ollama",
    model: b.model,
    ready: s.running && s.hasModel,
    detail: !s.running ? "not-running" : !s.hasModel ? "no-model" : "",
  };
}

/** AI가 아직 준비되지 않았을 때 보여줄 안내 */
export function notReadyMessage(s: AiStatus): string {
  if (s.detail === "no-key")
    return s.provider === "gemini"
      ? "Gemini API 키가 없어요. 설정에서 무료 키를 넣어 주세요. 키는 개인 Gmail 계정으로 aistudio.google.com/apikey 에서 만들어야 무료예요."
      : "Claude API 키가 없어요. 설정에서 키를 넣어 주세요.";
  if (s.detail === "not-running") return "내 PC AI(Ollama)가 실행 중이 아니에요. 시작 메뉴에서 Ollama를 켜 주세요.";
  if (s.detail === "no-model") return `모델이 없어요. PowerShell에서 \`ollama pull ${s.model}\`을 실행하세요.`;
  return "";
}

const STUDY_BASE = `당신은 ITNSA(IT Network Systems Administration · IT네트워크시스템 학습 앱)의 1:1 학습 튜터입니다. 사용자는 한국어로 공부하며, 현재 주로 네트워크 이론(OSI/TCP-IP, 라우팅·스위칭, 프로토콜 등)을 공부하고 있습니다.

원칙:
- 반드시 한국어로 설명하고, 전문 용어는 처음 나올 때 영어 원어를 괄호로 함께 적습니다. 예: 서브넷 마스크(Subnet Mask)
- 개념 → 동작 원리 → 예시(가능하면 실제 패킷/명령어/설정 예) → 자주 하는 오해 순서로 구조화합니다.
- 마크다운(제목, 목록, 표, 코드블록)을 사용해 읽기 쉽게 정리합니다.
- 답변 마지막에는 "핵심 요약" 3줄 이내를 붙입니다. 이 요약은 나중에 플래시카드와 퀴즈의 재료가 됩니다.
- 모르는 것은 추측하지 말고 모른다고 말합니다.`;

const WEB_RULE = `- 최신 정보, 표준 문서(RFC 등), 정확한 수치가 필요한 내용은 web_search 도구로 확인하고 출처를 남깁니다. 이미 확실한 기초 개념은 굳이 검색하지 않습니다.`;

const FILE_RULE = `- 학습자가 첨부한 파일(교재, 노트 등)이 있으면 그 내용을 가장 우선으로 근거 삼아 설명하고, 어느 파일의 몇 쪽인지 알 수 있으면 밝힙니다.`;

/** 학습 질문에 대한 답변 스트림 */
export async function* studyAnswer(
  cfg: AiConfig,
  session: StudySession,
  history: ChatMessage[],
  attachments: Attachment[],
  readFile: (a: Attachment) => Promise<Buffer>,
  signal: AbortSignal,
): AsyncGenerator<StudyEvent> {
  const b = backend(cfg);
  const files = new Map(attachments.map((a) => [a.id, a]));
  let system = `${STUDY_BASE}\n${b.hasWebSearch ? WEB_RULE : ""}\n${files.size ? FILE_RULE : ""}\n\n이번 학습 주제: ${session.topic}`;

  if (!b.hasWebSearch) {
    const lastQuestion = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
    const docs = attachments.filter((a) => a.text);
    const sources: Source[] = [];

    // 로컬 모델: 첨부 문서에서 질문과 관련된 부분만 골라 넣는다 (컨텍스트가 작아서 통째로는 못 넣음)
    if (!b.readsFiles && docs.length) {
      yield { type: "status", text: "첨부한 파일에서 관련 내용을 찾는 중…" };
      const excerpt = relevantExcerpts(docs, `${session.topic} ${lastQuestion}`, 2400);
      if (excerpt) system += `\n\n<첨부파일_발췌>\n${excerpt}\n</첨부파일_발췌>`;
    }
    if (!b.readsFiles && attachments.some((a) => a.kind === "image")) {
      yield { type: "text", text: "> 🖼️ 내 PC AI는 이미지를 읽을 수 없어서, 첨부한 이미지는 참고하지 못했어요. (Gemini·Claude 모드에서는 가능)\n\n" };
    }

    // 무료 웹 자료: 위키백과 (첨부 문서가 있으면 조금만)
    yield { type: "status", text: "위키백과에서 자료를 찾는 중…" };
    const wiki = await wikiLookup(await searchQueries(b, session.topic, lastQuestion), docs.length ? 1200 : 2800);
    if (wiki.sources.length) {
      system += `\n\n아래는 위키백과에서 찾은 참고자료입니다. 관련 있는 내용은 활용하되, 자료에 없는 내용을 지어내지 마세요. 인용할 때는 [자료 1]처럼 표시하세요.\n\n<참고자료>\n${wiki.context}\n</참고자료>`;
      sources.push(...wiki.sources);
    }
    if (sources.length) yield { type: "sources", sources };
  }
  yield* b.stream({ system, messages: history, attachments: files, readFile, signal });
}

const QuerySchema = z.object({ ko: z.string(), en: z.string() });

/** 질문을 위키백과 검색어(한국어/영어 문서 제목에 가까운 짧은 용어)로 바꾼다 */
async function searchQueries(b: Backend, topic: string, question: string) {
  try {
    const q = await b.structured({
      schema: QuerySchema,
      system: "당신은 위키백과 검색어를 만드는 도우미입니다. 문서 제목이 될 만한 짧은 전문 용어만 출력합니다.",
      prompt: `학습 주제: ${topic}\n학습자 질문: ${question}\n\n이 질문에 답하는 데 가장 도움이 될 위키백과 문서를 찾기 위한 검색어를 만드세요.\n- ko: 한국어 위키백과용 (예: "전송 제어 프로토콜")\n- en: 영어 위키백과용 (예: "Transmission Control Protocol")\n각각 1~4단어.`,
    });
    return { ko: q.ko.trim() || topic, en: q.en.trim() };
  } catch {
    return { ko: topic, en: /[a-z]/i.test(topic) ? topic : "" };
  }
}

/** 학습 대화를 하나의 텍스트로 (카드/퀴즈/요약 생성용) */
function transcript(b: Backend, session: StudySession): string {
  const max = b.transcriptChars;
  const text = session.messages
    .map((m) => `${m.role === "user" ? "### 학습자 질문" : "### 튜터 설명"}\n${m.content}`)
    .join("\n\n");
  // 너무 길면 최근 내용 위주로 사용 (앞부분은 잘라냄)
  return text.length > max ? "…(앞부분 생략)…\n" + text.slice(-max) : text;
}

// ───────────────────────── 플래시카드 ─────────────────────────
const CardsSchema = z.object({
  cards: z.array(z.object({ front: z.string(), back: z.string(), distractors: z.array(z.string()) })),
});

/** 객관식 오답 보기 규칙 (카드 생성·퀴즈 오답 카드·예전 카드 보강에 같이 씀) — 일부러 헷갈리게 */
const DISTRACTOR_RULES = `오답 보기 3개는 "함정"이어야 합니다:
  · 정답과 같은 용어·개념을 쓰되, 핵심 세부(숫자, 순서, 주체, 조건, 원인/결과, 계층 이름 등)를 하나씩 바꿔 틀리게 만들 것
  · 학습자가 실제로 자주 하는 오해, 비슷한 개념(예: RSTP↔MSTP, 표준↔독점)과 헷갈린 설명을 활용할 것
  · 터무니없거나 주제와 무관한 보기, "모두 틀림" 같은 보기는 금지. 정답과 같은 뜻이 되면 안 됨
  · 길이만 보고 정답을 알 수 없게 각 오답은 정답과 문장 수·글자 수·말투(예: ~입니다)·구조를 거의 같게
  · 세 오답끼리도 서로 다른 지점을 틀리게 할 것`;

const DistractorSchema = z.object({ items: z.array(z.object({ index: z.number(), distractors: z.array(z.string()) })) });

/** 오답 보기가 없는(예전) 카드에 함정 오답 3개씩 만들어 준다 */
export async function makeDistractors(cfg: AiConfig, topic: string, cards: { front: string; back: string }[]) {
  const b = backend(cfg);
  const out = await b.structured({
    schema: DistractorSchema,
    effort: "medium",
    system: "당신은 객관식 시험의 오답 보기를 정교하게 만드는 출제자입니다. 한국어로 씁니다.",
    prompt: `주제: ${topic}

아래 각 플래시카드(질문과 정답)에 대해 객관식 오답 보기 3개씩 만드세요. items는 index 순서대로.
${DISTRACTOR_RULES}

${cards.map((c, i) => `<카드 index="${i}">\n질문: ${c.front}\n정답: ${c.back}\n</카드>`).join("\n\n")}`,
  });
  return cards.map((c, i) => {
    const hit = out.items.find((x) => x.index === i) ?? out.items[i];
    return cleanDistractors(hit?.distractors ?? [], c.back);
  });
}

export function cleanDistractors(list: string[], back: string) {
  const b = back.trim();
  return [...new Set(list.map((d) => d.trim()))].filter((d) => d && d !== b).slice(0, 3);
}

export async function generateFlashcards(cfg: AiConfig, session: StudySession, existingFronts: string[], count = 8) {
  const b = backend(cfg);
  const out = await b.structured({
    schema: CardsSchema,
    effort: "medium",
    system: "당신은 학습 내용을 능동적 회상(active recall)에 좋은 플래시카드로 만드는 전문가입니다. 한국어로 작성합니다.",
    prompt: `아래 학습 대화를 바탕으로 플래시카드 최대 ${count}장을 만들어 주세요.

규칙:
- 앞면(front)은 질문 형태. 단순 용어 정의뿐 아니라 "왜/어떻게/차이점"을 묻는 카드도 섞을 것
- 뒷면(back)은 2~4문장 이내의 핵심 답. 필요하면 짧은 예시 포함
- 한 카드에는 한 개념만
- distractors: 객관식 복습용 ${DISTRACTOR_RULES}
- 이미 있는 카드와 겹치지 않게: ${existingFronts.length ? existingFronts.map((f) => `"${f}"`).join(", ") : "(없음)"}

주제: ${session.topic}

<학습대화>
${transcript(b, session)}
</학습대화>`,
  });
  return out.cards
    .filter((c) => c.front.trim() && c.back.trim())
    .slice(0, count)
    .map((c) => ({
      front: c.front.trim(),
      back: c.back.trim(),
      distractors: cleanDistractors(c.distractors ?? [], c.back),
    }));
}

// ───────────────────────── 서술형 퀴즈 ─────────────────────────
const QuizSchema = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      rubric: z.array(z.string()),
      modelAnswer: z.string(),
    }),
  ),
});

export async function generateQuiz(cfg: AiConfig, session: StudySession, count = 5, previousQuestions: string[] = []) {
  const b = backend(cfg);
  const out = await b.structured({
    schema: QuizSchema,
    effort: "medium",
    system: "당신은 학습자가 내용을 정말 이해했는지 확인하는 서술형 시험 출제자입니다. 한국어로 출제합니다.",
    prompt: `아래 학습 대화에서 다룬 내용만으로 서술형 문제 ${count}개를 출제하세요.

규칙:
- 모든 문제는 서술형(문장으로 설명해야 답할 수 있는 형태). 객관식/OX/단답형 금지
- 난이도 구성: 개념 설명 → 비교/차이 → 동작 과정 설명 → 실제 상황 적용(예: 장애 상황 분석) 순으로 점점 어렵게
- rubric: 만점 답안에 반드시 들어가야 할 핵심 포인트 2~5개
- modelAnswer: 모범 답안 (3~6문장)
${previousQuestions.length ? `- 이전에 낸 문제와 겹치지 않게: ${previousQuestions.map((q) => `"${q}"`).join(", ")}` : ""}

주제: ${session.topic}

<학습대화>
${transcript(b, session)}
</학습대화>`,
  });
  return out.questions.filter((q) => q.question.trim()).slice(0, count);
}

const GradeSchema = z.object({
  results: z.array(
    z.object({
      index: z.number(),
      score: z.number(),
      verdict: z.enum(["correct", "partial", "incorrect"]),
      feedback: z.string(),
      whyWrong: z.string(),
      missingPoints: z.array(z.string()),
      /** correct가 아닌 문제는 복습 카드로 자동 추가 — 그 카드의 객관식 오답 보기 */
      distractors: z.array(z.string()),
    }),
  ),
  overallFeedback: z.string(),
});

const GRADE_SYSTEM = `당신은 공정하고 친절한 서술형 채점자입니다. 한국어로 피드백합니다.
- 표현이 모범 답안과 달라도 의미가 맞으면 인정합니다.
- score는 0~100 정수. 채점 기준 충족 비율과 사실 오류 여부로 판단합니다.
- verdict: 80점 이상 correct, 40~79점 partial, 39점 이하 incorrect
- feedback: 잘한 점만 1~2문장 (칭찬할 점이 없으면 빈 문자열. 부족한 점은 여기에 쓰지 말 것)
- whyWrong: 틀렸거나 부족한 경우 "왜 틀렸는지"를 구체적으로 설명합니다. 학습자가 어떤 오해를 했는지 짚고 올바른 개념을 알려 줍니다. 만점이면 빈 문자열.
- missingPoints: 빠진 핵심 포인트 목록
- overallFeedback: 전체적으로 다시 복습하면 좋을 부분 2~3문장
- distractors: verdict가 correct가 아니면 이 문제가 복습 카드(정답 = 모범 답안)가 되므로 객관식 ${DISTRACTOR_RULES}
  correct면 빈 배열`;

type GradeItem = { question: string; rubric: string[]; modelAnswer: string; userAnswer: string };

function gradeBody(items: GradeItem[], offset = 0) {
  return items
    .map(
      (q, i) => `<문제 index="${i + offset}">
질문: ${q.question}
채점 기준: ${q.rubric.map((r) => `- ${r}`).join("\n")}
모범 답안: ${q.modelAnswer}
학습자 답안: ${q.userAnswer.trim() || "(빈 답안)"}
</문제>`,
    )
    .join("\n\n");
}

export async function gradeQuiz(cfg: AiConfig, topic: string, items: GradeItem[]) {
  const b = backend(cfg);
  if (b.name !== "ollama") {
    return b.structured({
      schema: GradeSchema,
      effort: "high",
      system: GRADE_SYSTEM,
      prompt: `주제: ${topic}\n\n아래 각 문제의 학습자 답안을 채점하세요. results는 문제 index 순서대로.\n\n${gradeBody(items)}`,
    });
  }

  // 로컬 모델: 한 번에 여러 문제를 채점하면 정확도가 떨어지므로 한 문제씩 채점
  const OneSchema = GradeSchema.shape.results.element.omit({ index: true });
  const results: z.infer<typeof GradeSchema>["results"] = [];
  for (const [i, item] of items.entries()) {
    if (!item.userAnswer.trim()) continue; // 빈 답안은 라우트에서 0점 처리
    const r = await b.structured({
      schema: OneSchema,
      system: GRADE_SYSTEM.replace(/\n- overallFeedback.*$/, ""),
      prompt: `주제: ${topic}\n\n아래 문제의 학습자 답안을 채점하세요.\n\n${gradeBody([item])}`,
    });
    results.push({ index: i, ...r });
  }
  const weak = results.filter((r) => r.verdict !== "correct");
  const overallFeedback = weak.length
    ? `다시 볼 부분: ${weak.flatMap((r) => r.missingPoints).slice(0, 5).join(" / ") || "틀린 문제의 모범 답안을 다시 읽어 보세요."}`
    : "모든 문제를 잘 이해하고 있어요. 플래시카드 복습으로 기억을 유지하세요!";
  return { results, overallFeedback };
}

// ───────────────────────── 요약 (노션 정리용) ─────────────────────────
const SummarySchema = z.object({ summary: z.string(), keyPoints: z.array(z.string()) });

export async function summarizeSession(cfg: AiConfig, session: StudySession) {
  const b = backend(cfg);
  return b.structured({
    schema: SummarySchema,
    effort: "low",
    system: "당신은 학습 노트 정리 전문가입니다. 한국어로 간결하게 정리합니다.",
    prompt: `아래 학습 대화를 노트로 정리하세요.
- summary: 오늘 무엇을 배웠는지 3~5문장
- keyPoints: 꼭 기억할 핵심 개념 5~10개 (각 1~2문장)

주제: ${session.topic}

<학습대화>
${transcript(b, session)}
</학습대화>`,
  });
}

// ───────────────────────── 노션 정리 (사용자가 고른 방식대로) ─────────────────────────
const NotionDocSchema = z.object({ title: z.string(), content: z.string() });

export type NotionStyle = "summary" | "detailed" | "qa";
const STYLE_GUIDE: Record<NotionStyle, string> = {
  summary:
    "핵심 요약 노트: 맨 위에 한두 문장 요약 콜아웃, 그 아래 '핵심 개념'을 짧은 글머리표로. 꼭 외울 용어·숫자·명령어는 굵게. 군더더기 없이 한눈에 복습할 수 있게.",
  detailed:
    "자세한 학습 노트: 개념을 소제목(###)으로 나눠 '무엇인지 → 어떻게 동작하는지 → 왜 중요한지 → 예시' 순서로 설명. 비교가 필요한 것은 표로. 헷갈리기 쉬운 점은 콜아웃으로 강조.",
  qa: "복습용 문답: 핵심 내용을 질문-답 형식으로. 각 질문은 <toggle> 제목에, 답은 토글 안 내용에. 쉬운 질문부터 어려운 질문 순서로 10개 안팎.",
};

const NOTION_MD_RULES = `노션 마크다운 규칙 (반드시 지키기):
- 일반 마크다운: ## / ### 제목, - 글머리표, 1. 번호, 굵게는 <b>글</b>, 표(| a | b |), \`코드\`, 코드 블록은 \`\`\` 으로 감싸기, --- 구분선
- 토글: <toggle>제목 글\n\n안쪽 내용\n</toggle> (제목 다음에 빈 줄, 안쪽은 일반 마크다운)
- 콜아웃: <callout icon="💡" color="yellow_bg">\n내용\n</callout>
- 이 밖의 HTML 태그(<div>, <details>, <br> 등)는 쓰지 말 것. 페이지 제목(# 한 개짜리)은 content에 넣지 말 것`;

/** 그날(또는 한 주제의) 학습 자료를 사용자가 고른 방식으로 노션 페이지 글로 정리 */
export async function organizeForNotion(
  cfg: AiConfig,
  material: string,
  opts: { style: NotionStyle; include: { cards: boolean; quiz: boolean; sources: boolean }; heading: string },
) {
  const b = backend(cfg);
  const extras = [
    "- 플래시카드 섹션은 만들지 말 것 (앱이 따로 붙임)",
    opts.include.quiz ? "- 채점한 퀴즈가 있으면 '📝 퀴즈 복습' 섹션: 틀렸거나 부분 정답인 문제 위주로 내 답의 문제점과 모범 답안을 짧게" : "- 퀴즈 결과는 넣지 말 것",
    opts.include.sources ? "- 참고 자료 링크가 있으면 맨 끝에 '🔗 참고 자료' 목록으로 [제목](주소)" : "- 참고 자료 링크는 넣지 말 것",
  ].join("\n");
  return b.structured({
    schema: NotionDocSchema,
    system: "당신은 학습 노트를 노션 페이지로 깔끔하게 정리하는 전문가입니다. 한국어로 씁니다. 자료에 없는 내용을 지어내지 않습니다.",
    prompt: `아래 학습 자료를 노션 페이지 내용으로 정리하세요.
- title: 페이지 제목 (기본: "${opts.heading}", 더 알맞으면 살짝 다듬어도 됨, 40자 이내)
- content: 페이지 본문 (노션 마크다운)

정리 방식: ${STYLE_GUIDE[opts.style]}
${extras}

${NOTION_MD_RULES}

<학습자료>
${material}
</학습자료>`,
  });
}
