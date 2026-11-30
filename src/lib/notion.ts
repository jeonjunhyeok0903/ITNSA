import "server-only";
import { Client, extractPageId, isNotionClientError, type BlockObjectRequest } from "@notionhq/client";
import { formatKoreanDate } from "./date";
import type { Settings } from "./settings";
import type { DB, Flashcard, Quiz, StudySession } from "./types";

export function notionConfigured(s: Settings) {
  return Boolean(s.notionToken && s.notionPageId);
}

function client(s: Settings) {
  return new Client({ auth: s.notionToken });
}

/** 설정 화면의 "연결 확인" — 토큰과 페이지 권한이 맞는지 확인하고 페이지 제목을 돌려준다 */
export async function testNotion(s: Settings): Promise<string> {
  const page = await client(s).pages.retrieve({ page_id: parentPageId(s) });
  if (!("properties" in page)) return "(제목 없음)";
  const title = Object.values(page.properties).find((p) => p.type === "title");
  return title && title.type === "title" ? title.title.map((t) => t.plain_text).join("") || "(제목 없음)" : "(제목 없음)";
}

function parentPageId(s: Settings): string {
  const raw = s.notionPageId ?? "";
  const id = extractPageId(raw) ?? raw;
  if (!id) throw new Error("NOTION_PARENT_PAGE_ID가 올바르지 않습니다.");
  return id;
}

// ── 블록 헬퍼 (노션 rich_text는 한 조각당 2000자 제한) ──
type RichText = { type: "text"; text: { content: string }; annotations?: { bold?: boolean; color?: "gray" } }[];
function rt(text: string, opts?: { bold?: boolean; gray?: boolean }): RichText {
  const parts: RichText = [];
  const s = text || " ";
  for (let i = 0; i < s.length; i += 1900) {
    parts.push({
      type: "text",
      text: { content: s.slice(i, i + 1900) },
      ...(opts ? { annotations: { bold: opts.bold, ...(opts.gray ? { color: "gray" as const } : {}) } } : {}),
    });
  }
  return parts.slice(0, 50);
}
const h2 = (t: string): BlockObjectRequest => ({ type: "heading_2", heading_2: { rich_text: rt(t) } });
const h3 = (t: string): BlockObjectRequest => ({ type: "heading_3", heading_3: { rich_text: rt(t) } });
const p = (t: string, opts?: { bold?: boolean; gray?: boolean }): BlockObjectRequest => ({ type: "paragraph", paragraph: { rich_text: rt(t, opts) } });
const li = (t: string): BlockObjectRequest => ({ type: "bulleted_list_item", bulleted_list_item: { rich_text: rt(t) } });
const divider = (): BlockObjectRequest => ({ type: "divider", divider: {} });
const callout = (t: string, emoji: string): BlockObjectRequest => ({
  type: "callout",
  callout: { rich_text: rt(t), icon: { type: "emoji", emoji: emoji as "💡" } },
});
const toggle = (t: string, children: BlockObjectRequest[]): BlockObjectRequest => ({
  type: "toggle",
  toggle: { rich_text: rt(t), children: children as never },
});

const VERDICT = { correct: "⭕ 정답", partial: "🔺 부분 정답", incorrect: "❌ 오답" } as const;

function sessionBlocks(s: StudySession, cards: Flashcard[], quizzes: Quiz[]): BlockObjectRequest[] {
  const blocks: BlockObjectRequest[] = [h2(`📘 ${s.topic}`)];
  if (s.summary) {
    blocks.push(p(s.summary.text));
    if (s.summary.keyPoints.length) {
      blocks.push(h3("핵심 개념"));
      blocks.push(...s.summary.keyPoints.map(li));
    }
  }
  const sources = [...new Map(s.messages.flatMap((m) => m.sources ?? []).map((x) => [x.url, x])).values()].slice(0, 10);
  if (sources.length) {
    blocks.push(
      toggle(
        `🔗 참고 자료 (${sources.length})`,
        sources.map((x) => ({
          type: "bulleted_list_item",
          bulleted_list_item: { rich_text: [{ type: "text", text: { content: x.title.slice(0, 1900), link: { url: x.url } } }] },
        })),
      ),
    );
  }
  if (cards.length) {
    blocks.push(h3(`🃏 플래시카드 (${cards.length})`));
    blocks.push(...cards.map((c) => toggle(c.front, [p(c.back)])));
  }
  for (const q of quizzes.filter((x) => x.gradedAt)) {
    blocks.push(h3(`📝 서술형 퀴즈 — 평균 ${q.score ?? 0}점`));
    for (const [i, question] of q.questions.entries()) {
      const g = question.grading;
      const children: BlockObjectRequest[] = [
        p("내 답안", { bold: true }),
        p(question.userAnswer || "(미작성)"),
      ];
      if (g?.feedback) children.push(p(`👍 ${g.feedback}`));
      if (g?.whyWrong) children.push(p(`❗ 틀린 이유: ${g.whyWrong}`));
      if (g?.missingPoints.length) children.push(p(`빠진 포인트: ${g.missingPoints.join(" / ")}`, { gray: true }));
      children.push(p("모범 답안", { bold: true }), p(question.modelAnswer));
      blocks.push(toggle(`Q${i + 1}. ${question.question}  ·  ${g ? `${VERDICT[g.verdict]} ${g.score}점` : "미채점"}`, children));
    }
    if (q.overallFeedback) blocks.push(callout(q.overallFeedback, "💡"));
  }
  blocks.push(divider());
  return blocks;
}

/** 해당 날짜의 학습 기록을 노션 페이지로 만든다. 이미 내보낸 페이지가 있으면 휴지통으로 보내고 새로 만든다. */
export async function exportDayToNotion(s: Settings, db: DB, date: string, previousPageId?: string) {
  const sessions = db.sessions.filter((s) => s.date === date);
  const cardsOfDay = db.flashcards.filter((c) => c.date === date);
  const quizzesOfDay = db.quizzes.filter((q) => q.date === date && q.gradedAt);

  const graded = quizzesOfDay.filter((q) => typeof q.score === "number");
  const avg = graded.length ? Math.round(graded.reduce((a, q) => a + (q.score ?? 0), 0) / graded.length) : null;

  const blocks: BlockObjectRequest[] = [
    callout(
      `학습 주제 ${sessions.length}개 · 플래시카드 ${cardsOfDay.length}장 · 퀴즈 ${quizzesOfDay.length}회${avg !== null ? ` (평균 ${avg}점)` : ""}`,
      "📅",
    ),
  ];
  // 오늘 만든 카드/퀴즈가 다른 날 세션에 속할 수도 있으므로 세션 id 기준으로 묶는다
  const sessionIds = new Set([...sessions.map((s) => s.id), ...cardsOfDay.map((c) => c.sessionId), ...quizzesOfDay.map((q) => q.sessionId)]);
  for (const id of sessionIds) {
    const s = db.sessions.find((x) => x.id === id);
    if (!s) continue;
    blocks.push(...sessionBlocks(s, cardsOfDay.filter((c) => c.sessionId === id), quizzesOfDay.filter((q) => q.sessionId === id)));
  }

  const notion = client(s);
  if (previousPageId) {
    try {
      await notion.pages.update({ page_id: previousPageId, in_trash: true });
    } catch (err) {
      if (!isNotionClientError(err)) throw err; // 이미 삭제된 페이지 등은 무시
    }
  }

  const topics = sessions.map((s) => s.topic).join(", ");
  const title = `${formatKoreanDate(date)} 학습 기록${topics ? ` — ${topics}` : ""}`.slice(0, 200);
  const page = await notion.pages.create({
    parent: { page_id: parentPageId(s) },
    icon: { type: "emoji", emoji: "📚" },
    properties: { title: { title: [{ type: "text", text: { content: title } }] } },
    children: blocks.slice(0, 100),
  });
  for (let i = 100; i < blocks.length; i += 100) {
    await notion.blocks.children.append({ block_id: page.id, children: blocks.slice(i, i + 100) });
  }
  const url = "url" in page && typeof page.url === "string" ? page.url : `https://www.notion.so/${page.id.replace(/-/g, "")}`;
  return { pageId: page.id, url };
}

export function notionErrorMessage(err: unknown): string | null {
  if (!isNotionClientError(err)) return null;
  if ("code" in err && err.code === "unauthorized") return "노션 토큰이 올바르지 않습니다. 설정 화면에서 다시 붙여넣어 보세요.";
  if ("code" in err && err.code === "object_not_found")
    return "노션 페이지를 찾을 수 없습니다. 페이지의 ··· 메뉴 > 연결(Connections)에서 만든 통합을 추가했는지 확인하세요.";
  return `노션 오류: ${err.message}`;
}
