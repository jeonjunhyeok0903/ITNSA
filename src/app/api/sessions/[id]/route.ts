import { requireCtx } from "@/lib/context";
import { newId, nowIso } from "@/lib/db";
import type { ChatMessage } from "@/lib/types";
import { fail, json } from "@/lib/http";
import { hideAnswers } from "@/lib/quiz";
import { info, removeFile } from "@/lib/attachments";
import { cleanCategory } from "@/lib/category";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const db = await ctx.db.read();
    const session = db.sessions.find((s) => s.id === id);
    if (!session) return json({ error: "학습 세션을 찾을 수 없습니다." }, 404);
    const flashcards = db.flashcards.filter((c) => c.sessionId === id);
    const quizzes = db.quizzes
      .filter((q) => q.sessionId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(hideAnswers);
    return json({ session, flashcards, quizzes });
  } catch (err) {
    return fail(err);
  }
}

/**
 * POST { question, answer } → claude.ai(Claude Pro)에서 물어보고 받은 답을 이 학습 기록에 추가.
 * API 키 없이 Claude를 쓰는 방법 — 추가된 내용은 플래시카드·퀴즈의 재료가 된다.
 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const body = (await req.json()) as { question?: string; answer?: string; attachmentIds?: string[]; continueId?: string };
    const question = (body.question ?? "").trim().slice(0, 4000);
    const answer = (body.answer ?? "").trim().slice(0, 100_000);
    if (!answer) return json({ error: "Claude 답변을 붙여넣어 주세요." }, 400);
    const now = nowIso();
    const added: ChatMessage[] = [
      { id: newId(), role: "user", content: question || "(Claude에게 물어본 내용)", via: "claude.ai", createdAt: now },
      { id: newId(), role: "assistant", content: answer, via: "claude.ai", createdAt: now },
    ];
    const saved = await ctx.db.write((db) => {
      const s = db.sessions.find((x) => x.id === id);
      if (!s) throw new Error("학습 세션을 찾을 수 없습니다.");
      // Gemini가 답하지 못하고 남은 질문을 이어서 물은 거면, 질문은 그대로 두고 답만 붙인다
      const last = s.messages.at(-1);
      if (body.continueId && last?.role === "user" && (last.id === body.continueId || last.content.trim() === question)) {
        s.messages.push(added[1]);
        s.updatedAt = now;
        return [added[1]];
      }
      // Claude에 같이 보낸 첨부 파일을 질문에 붙여 둔다 (기록에서 원본을 다시 열 수 있게)
      const ids = new Set(body.attachmentIds ?? []);
      const files = db.attachments.filter((a) => a.sessionId === id && ids.has(a.id)).map(info);
      if (files.length) added[0].attachments = files;
      s.messages.push(...added);
      s.updatedAt = now;
      return added;
    });
    return json({ messages: saved });
  } catch (err) {
    return fail(err);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const { topic, category, attach } = (await req.json()) as {
      topic?: string;
      category?: string;
      /** Claude가 커넥터로 저장한 질문에, ITNSA에서 같이 보냈던 첨부를 붙인다 */
      attach?: { messageId: string; attachmentIds: string[] };
    };
    const session = await ctx.db.write((db) => {
      const s = db.sessions.find((x) => x.id === id);
      if (!s) throw new Error("학습 세션을 찾을 수 없습니다.");
      if (attach?.messageId && Array.isArray(attach.attachmentIds)) {
        const m = s.messages.find((x) => x.id === attach.messageId && x.role === "user");
        const files = db.attachments.filter((a) => a.sessionId === id && attach.attachmentIds.includes(a.id)).map(info);
        if (m && files.length) m.attachments = files;
      }
      if (topic?.trim()) s.topic = topic.trim().slice(0, 200);
      // category: 문자열이면 바꾸고, 빈 문자열이면 미분류로
      if (typeof category === "string") {
        const c = cleanCategory(category);
        if (c) s.category = c;
        else delete s.category;
      }
      s.updatedAt = nowIso();
      return s;
    });
    return json({ session });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const files = await ctx.db.write((db) => {
      const removed = db.attachments.filter((a) => a.sessionId === id);
      db.sessions = db.sessions.filter((s) => s.id !== id);
      db.flashcards = db.flashcards.filter((c) => c.sessionId !== id);
      db.quizzes = db.quizzes.filter((q) => q.sessionId !== id);
      db.attachments = db.attachments.filter((a) => a.sessionId !== id);
      return removed;
    });
    await Promise.all(files.map((f) => removeFile(ctx, f)));
    return json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
