import { toDateKey } from "./date";
import "server-only";
import { organizeForNotion, type NotionStyle } from "./ai";
import type { Ctx } from "./context";
import { formatKoreanDate } from "./date";
import { nowIso } from "./db";
import { callNotionTool, isChildOfPage, notionPageUrl, pageRefFrom, samePageId } from "./notionMcp";
import type { DB, StudySession } from "./types";

export type NotionLayout = "daily" | "topic" | "append";

export function notionPrefs(s: Ctx["settings"]) {
  const layout = (["daily", "topic", "append"].includes(s.notionLayout ?? "") ? s.notionLayout : "daily") as NotionLayout;
  const style = (["summary", "detailed", "qa"].includes(s.notionStyle ?? "") ? s.notionStyle : "summary") as NotionStyle;
  const inc = new Set((s.notionInclude ?? "cards,quiz,sources").split(",").filter(Boolean));
  return { layout, style, include: { cards: inc.has("cards"), quiz: inc.has("quiz"), sources: inc.has("sources") } };
}

const VERDICT = { correct: "정답", partial: "부분 정답", incorrect: "오답" } as const;

/** AI에게 줄 한 주제의 그날 학습 자료 (대화·카드·퀴즈·참고 자료) */
function sessionMaterial(db: DB, s: StudySession, date: string) {
  const out: string[] = [`## 주제: ${s.topic}${s.category ? ` (카테고리: ${s.category})` : ""}`];
  const talk = s.messages
    .filter((m) => toDateKey(new Date(m.createdAt)) === date || s.date === date)
    .map((m) => `${m.role === "user" ? "나" : "AI"}: ${m.content}`)
    .join("\n\n");
  out.push(`### 학습 대화\n${talk.length > 24_000 ? `${talk.slice(0, 24_000)}\n…(이후 생략)` : talk || "(대화 없음)"}`);
  const files = [...new Map(s.messages.flatMap((m) => m.attachments ?? []).map((a) => [a.id, a])).values()];
  if (files.length) out.push(`### 첨부 자료\n${files.map((f) => `- ${f.name}`).join("\n")}`);
  const cards = db.flashcards.filter((c) => c.sessionId === s.id);
  if (cards.length) out.push(`### 플래시카드\n${cards.map((c) => `- Q: ${c.front}\n  A: ${c.back}`).join("\n")}`);
  for (const q of db.quizzes.filter((x) => x.sessionId === s.id && x.gradedAt && x.date === date)) {
    out.push(
      `### 퀴즈 (평균 ${q.score ?? 0}점)\n` +
        q.questions
          .map(
            (x, i) =>
              `Q${i + 1}. ${x.question}\n- 내 답: ${x.userAnswer || "(미작성)"}\n- 결과: ${x.grading ? `${VERDICT[x.grading.verdict]} ${x.grading.score}점` : "미채점"}${x.grading?.whyWrong ? `\n- 틀린 이유: ${x.grading.whyWrong}` : ""}\n- 모범 답안: ${x.modelAnswer}`,
          )
          .join("\n\n"),
    );
  }
  const sources = [...new Map(s.messages.flatMap((m) => m.sources ?? []).map((x) => [x.url, x])).values()].slice(0, 10);
  if (sources.length) out.push(`### 참고 자료\n${sources.map((x) => `- [${x.title}](${x.url})`).join("\n")}`);
  return out.join("\n\n");
}

function daySessions(db: DB, date: string) {
  const ids = new Set([
    ...db.sessions.filter((s) => s.date === date || toDateKey(new Date(s.updatedAt)) === date).map((s) => s.id),
    ...db.flashcards.filter((c) => c.date === date).map((c) => c.sessionId),
    ...db.quizzes.filter((q) => q.date === date && q.gradedAt).map((q) => q.sessionId),
  ]);
  return db.sessions.filter((s) => ids.has(s.id) && s.messages.length > 0);
}

/** 노션은 콜아웃·토글 안의 **굵게**를 글자 그대로 보여 주므로 <b>로 바꾼다 (코드 블록은 건드리지 않음) */
function tidy(md: string) {
  return md
    .split(/(```[\s\S]*?```)/)
    .map((part, i) => (i % 2 ? part : part.replace(/\*\*([^*\n]+?)\*\*/g, "<b>$1</b>")))
    .join("");
}

const esc = (t: string) => t.replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 플래시카드는 AI에게 맡기지 않고 전부 그대로 토글로 붙인다 */
function cardsSection(db: DB, sessions: StudySession[], on: boolean) {
  if (!on) return "";
  const cards = db.flashcards.filter((c) => sessions.some((s) => s.id === c.sessionId));
  if (!cards.length) return "";
  const items = cards.map((c) => `<toggle>\nQ: ${esc(c.front)}\n\nA: ${esc(c.back)}\n</toggle>`);
  return `\n\n## 🃏 플래시카드 (${cards.length})\n\n${items.join("\n\n")}`;
}

/** 노션 기록 표시용 키 — 날짜별 페이지는 날짜, 주제별 페이지는 topic:<세션id> */
const topicKey = (id: string) => `topic:${id}`;

/**
 * 그날 공부한 것을 AI가 정리해서 사용자가 고른 노션 페이지에 넣는다 (노션 MCP 사용).
 * 돌려주는 url은 기록 화면의 "노션에서 보기" 링크.
 */
export async function exportDayViaMcp(ctx: Ctx, date: string): Promise<{ url: string; pageId: string }> {
  const parent = ctx.settings.notionPageId;
  if (!parent) throw new Error("설정에서 기록을 넣을 노션 페이지를 먼저 골라 주세요.");
  const { layout, style, include } = notionPrefs(ctx.settings);
  const db = await ctx.db.read();
  const sessions = daySessions(db, date);
  if (!sessions.length) throw new Error("이 날짜에는 정리할 학습 기록이 없어요.");
  const day = formatKoreanDate(date);

  const remember = async (key: string, pageId: string, url: string) => {
    await ctx.db.write((d) => {
      d.notionExports = d.notionExports.filter((e) => e.date !== key);
      d.notionExports.push({ date: key, pageId, url, exportedAt: nowIso(), parentId: parent, layout });
    });
  };

  if (layout === "topic") {
    // 주제마다 하위 페이지 하나: 처음이면 만들고, 있으면 그날 내용을 아래에 이어 붙인다
    let firstUrl = "";
    let firstId = "";
    for (const s of sessions) {
      const doc = await organizeForNotion(ctx.ai, sessionMaterial(db, s, date), { style, include, heading: s.topic });
      const known = (await ctx.db.read()).notionExports.find((e) => e.date === topicKey(s.id));
      // 설정에서 페이지를 바꿨으면 예전 페이지에 잇지 않고 새 페이지 아래에 만든다
      const here = known?.pageId && (known.parentId ? samePageId(known.parentId, parent) : await isChildOfPage(ctx, known.pageId, parent));
      let pageId = here ? known!.pageId : "";
      let url = here ? known!.url : "";
      const section = `## ${day}\n\n${tidy(doc.content)}${cardsSection(db, [s], include.cards)}\n\n---`;
      if (pageId) {
        try {
          await callNotionTool(ctx, "notion-update-page", {
            page_id: pageId,
            command: "insert_content",
            content: section,
            position: { type: "end" },
            allow_async: false,
          });
        } catch {
          pageId = ""; // 페이지가 지워졌으면 새로 만든다
        }
      }
      if (!pageId) {
        const r = pageRefFrom(
          await callNotionTool(ctx, "notion-create-pages", {
            parent: { type: "page_id", page_id: parent },
            pages: [{ properties: { title: s.topic }, icon: "📘", content: section }],
            allow_async: false,
          }),
        );
        pageId = r.id ?? "";
        url = r.url ?? (pageId ? notionPageUrl(pageId) : notionPageUrl(parent));
        if (pageId) await remember(topicKey(s.id), pageId, url);
      }
      firstUrl ||= url;
      firstId ||= pageId;
    }
    await remember(date, firstId, firstUrl);
    return { url: firstUrl, pageId: firstId };
  }

  // 날짜별·계속 추가: 그날 전체를 한 번에 정리
  const material = sessions.map((s) => sessionMaterial(db, s, date)).join("\n\n=====\n\n");
  const heading = `${day} 학습 기록 — ${sessions.map((s) => s.topic).join(", ")}`.slice(0, 80);
  const doc = await organizeForNotion(ctx.ai, material, { style, include, heading });
  doc.content = tidy(doc.content) + cardsSection(db, sessions, include.cards);

  if (layout === "append") {
    await callNotionTool(ctx, "notion-update-page", {
      page_id: parent,
      command: "insert_content",
      content: `## ${doc.title}\n\n${doc.content}\n\n---`,
      position: { type: "end" },
      allow_async: false,
    });
    const url = notionPageUrl(parent);
    await remember(date, parent, url);
    return { url, pageId: parent };
  }

  // daily: 날짜마다 새 하위 페이지. 같은 날을 다시 보내면 그 페이지 내용을 새로 바꾼다.
  // 내용을 통째로 바꾸므로 이 방식으로 지금 고른 페이지 아래에 만든 것이 확실할 때만 다시 쓴다
  // (주제별 페이지나 직접 고른 페이지의 내용을 지우지 않게. 방식을 적어 두지 않은 예전 기록은 새 페이지로)
  const prev = db.notionExports.find((e) => e.date === date);
  if (prev?.pageId && prev.layout === "daily" && samePageId(prev.parentId, parent)) {
    try {
      await callNotionTool(ctx, "notion-update-page", {
        page_id: prev.pageId,
        command: "replace_content",
        new_str: doc.content,
        allow_async: false,
      });
      await callNotionTool(ctx, "notion-update-page", {
        page_id: prev.pageId,
        command: "update_properties",
        properties: { title: doc.title },
        allow_async: false,
      }).catch(() => "");
      await remember(date, prev.pageId, prev.url);
      return { url: prev.url, pageId: prev.pageId };
    } catch {
      // 지워진 페이지면 아래에서 새로 만든다
    }
  }
  const r = pageRefFrom(
    await callNotionTool(ctx, "notion-create-pages", {
      parent: { type: "page_id", page_id: parent },
      pages: [{ properties: { title: doc.title }, icon: "📚", content: doc.content }],
      allow_async: false,
    }),
  );
  const pageId = r.id ?? "";
  const url = r.url ?? (pageId ? notionPageUrl(pageId) : notionPageUrl(parent));
  await remember(date, pageId, url);
  return { url, pageId };
}
