import { studyDates } from "./date";
import "server-only";
import { summarizeSession } from "./ai";
import type { Ctx } from "./context";
import { nowIso } from "./db";
import { formatKoreanDate } from "./date";
import type { DB } from "./types";

/** 그날 공부한 세션 중 요약이 없거나 오래된 것을 AI로 요약해 둔다 */
export async function ensureSummaries(ctx: Ctx, date: string) {
  const db = await ctx.db.read();
  const stale = db.sessions.filter(
    (s) => studyDates(s).includes(date) && s.messages.some((m) => m.role === "assistant") && (!s.summary || s.summary.updatedAt < s.updatedAt),
  );
  for (const s of stale) {
    const summary = await summarizeSession(ctx.ai, s);
    await ctx.db.write((d) => {
      const target = d.sessions.find((x) => x.id === s.id);
      if (target) target.summary = { text: summary.summary, keyPoints: summary.keyPoints, updatedAt: nowIso() };
    });
  }
}

// ── 문서 구조 하나로 Markdown과 HTML을 같이 만든다 ──
type Block =
  | { t: "h1" | "h2" | "h3" | "p"; text: string; muted?: boolean }
  | { t: "ul"; items: string[] }
  | { t: "links"; items: { title: string; url: string }[] }
  | { t: "toggle"; summary: string; children: Block[] }
  | { t: "quote"; text: string }
  | { t: "hr" };

const VERDICT = { correct: "⭕ 정답", partial: "🔺 부분 정답", incorrect: "❌ 오답" } as const;

function buildBlocks(db: DB, date: string): { title: string; blocks: Block[] } {
  const sessions = db.sessions.filter((s) => studyDates(s).includes(date));
  const cardsOfDay = db.flashcards.filter((c) => c.date === date);
  const quizzesOfDay = db.quizzes.filter((q) => q.date === date && q.gradedAt);
  const avg = quizzesOfDay.length ? Math.round(quizzesOfDay.reduce((a, q) => a + (q.score ?? 0), 0) / quizzesOfDay.length) : null;

  const topics = sessions.map((s) => s.topic).join(", ");
  const title = `${formatKoreanDate(date)} 학습 기록${topics ? ` — ${topics}` : ""}`;
  const blocks: Block[] = [
    { t: "quote", text: `📅 학습 주제 ${sessions.length}개 · 플래시카드 ${cardsOfDay.length}장 · 퀴즈 ${quizzesOfDay.length}회${avg !== null ? ` (평균 ${avg}점)` : ""}` },
  ];

  const ids = new Set([...sessions.map((s) => s.id), ...cardsOfDay.map((c) => c.sessionId), ...quizzesOfDay.map((q) => q.sessionId)]);
  for (const id of ids) {
    const s = db.sessions.find((x) => x.id === id);
    if (!s) continue;
    blocks.push({ t: "h2", text: `📘 ${s.topic}` });
    if (s.summary) {
      blocks.push({ t: "p", text: s.summary.text });
      if (s.summary.keyPoints.length) blocks.push({ t: "h3", text: "핵심 개념" }, { t: "ul", items: s.summary.keyPoints });
    }
    const files = [...new Map(s.messages.flatMap((m) => m.attachments ?? []).map((a) => [a.id, a])).values()];
    if (files.length) blocks.push({ t: "p", text: `📎 첨부 자료: ${files.map((f) => f.name).join(", ")}`, muted: true });
    const sources = [...new Map(s.messages.flatMap((m) => m.sources ?? []).map((x) => [x.url, x])).values()].slice(0, 10);
    if (sources.length) blocks.push({ t: "toggle", summary: `🔗 참고 자료 (${sources.length})`, children: [{ t: "links", items: sources }] });

    const cards = cardsOfDay.filter((c) => c.sessionId === id);
    if (cards.length) {
      blocks.push({ t: "h3", text: `🃏 플래시카드 (${cards.length})` });
      for (const c of cards) blocks.push({ t: "toggle", summary: c.front, children: [{ t: "p", text: c.back }] });
    }
    for (const q of quizzesOfDay.filter((x) => x.sessionId === id)) {
      blocks.push({ t: "h3", text: `📝 서술형 퀴즈 — 평균 ${q.score ?? 0}점` });
      for (const [i, question] of q.questions.entries()) {
        const g = question.grading;
        const children: Block[] = [{ t: "p", text: `내 답안: ${question.userAnswer || "(미작성)"}` }];
        if (g?.feedback) children.push({ t: "p", text: `👍 ${g.feedback}` });
        if (g?.whyWrong) children.push({ t: "p", text: `❗ 틀린 이유: ${g.whyWrong}` });
        if (g?.missingPoints.length) children.push({ t: "p", text: `빠진 포인트: ${g.missingPoints.join(" / ")}`, muted: true });
        children.push({ t: "p", text: `✅ 모범 답안: ${question.modelAnswer}` });
        blocks.push({ t: "toggle", summary: `Q${i + 1}. ${question.question} · ${g ? `${VERDICT[g.verdict]} ${g.score}점` : "미채점"}`, children });
      }
      if (q.overallFeedback) blocks.push({ t: "quote", text: `💡 ${q.overallFeedback}` });
    }
    blocks.push({ t: "hr" });
  }
  return { title, blocks };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const oneLine = (s: string) => s.replace(/\s*\n+\s*/g, " ").trim();

function toHtml(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.t) {
        case "h1":
        case "h2":
        case "h3":
          return `<${b.t}>${esc(b.text)}</${b.t}>`;
        case "p":
          return `<p>${b.muted ? "<em>" : ""}${esc(b.text).replace(/\n/g, "<br>")}${b.muted ? "</em>" : ""}</p>`;
        case "ul":
          return `<ul>${b.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
        case "links":
          return `<ul>${b.items.map((i) => `<li><a href="${esc(i.url)}">${esc(i.title)}</a></li>`).join("")}</ul>`;
        case "toggle":
          return `<details><summary>${esc(b.summary)}</summary>${toHtml(b.children)}</details>`;
        case "quote":
          return `<blockquote>${esc(b.text)}</blockquote>`;
        case "hr":
          return "<hr>";
      }
    })
    .join("\n");
}

function toMarkdown(blocks: Block[], indent = ""): string {
  const out: string[] = [];
  for (const b of blocks) {
    switch (b.t) {
      case "h1":
        out.push(`${indent}# ${oneLine(b.text)}`);
        break;
      case "h2":
        out.push(`${indent}## ${oneLine(b.text)}`);
        break;
      case "h3":
        out.push(`${indent}### ${oneLine(b.text)}`);
        break;
      case "p":
        out.push(b.text.split("\n").map((l) => indent + (b.muted ? `*${l}*` : l)).join("\n"));
        break;
      case "ul":
        out.push(b.items.map((i) => `${indent}- ${oneLine(i)}`).join("\n"));
        break;
      case "links":
        out.push(b.items.map((i) => `${indent}- [${oneLine(i.title)}](${i.url})`).join("\n"));
        break;
      case "toggle":
        // 마크다운에는 토글이 없어서 목록 + 들여쓰기로 표현
        out.push(`${indent}- **${oneLine(b.summary)}**\n${toMarkdown(b.children, indent + "    ")}`);
        break;
      case "quote":
        out.push(`${indent}> ${oneLine(b.text)}`);
        break;
      case "hr":
        out.push(`${indent}---`);
        break;
    }
  }
  return out.join("\n\n");
}

/** 노션에 붙여넣기 좋은 형태로 그날 기록을 만든다 */
export async function buildDayReport(ctx: Ctx, date: string) {
  await ensureSummaries(ctx, date);
  const db = await ctx.db.read();
  const { title, blocks } = buildBlocks(db, date);
  return {
    title,
    markdown: toMarkdown([{ t: "h1", text: title }, ...blocks]),
    html: `<meta charset="utf-8">${toHtml([{ t: "h1", text: title }, ...blocks])}`,
  };
}
