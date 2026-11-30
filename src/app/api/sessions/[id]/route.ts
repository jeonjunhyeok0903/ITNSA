import { requireCtx } from "@/lib/context";
import { nowIso } from "@/lib/db";
import { fail, json } from "@/lib/http";
import { hideAnswers } from "@/lib/quiz";
import { removeFile } from "@/lib/attachments";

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

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const { topic } = (await req.json()) as { topic?: string };
    const session = await ctx.db.write((db) => {
      const s = db.sessions.find((x) => x.id === id);
      if (!s) throw new Error("학습 세션을 찾을 수 없습니다.");
      if (topic?.trim()) s.topic = topic.trim().slice(0, 200);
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
