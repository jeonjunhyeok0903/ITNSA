import { requireCtx } from "@/lib/context";
import { newId, nowIso } from "@/lib/db";
import { today } from "@/lib/date";
import { fail, json } from "@/lib/http";
import type { StudySession } from "@/lib/types";
import { cleanCategory } from "@/lib/category";

export async function GET(req: Request) {
  try {
    const ctx = await requireCtx();
    const date = new URL(req.url).searchParams.get("date");
    const db = await ctx.db.read();
    const sessions = db.sessions
      .filter((s) => !date || s.date === date)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => ({
        id: s.id,
        date: s.date,
        topic: s.topic,
        category: s.category ?? "",
        messageCount: s.messages.length,
        cardCount: db.flashcards.filter((c) => c.sessionId === s.id).length,
        updatedAt: s.updatedAt,
      }));
    return json({ sessions });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const { topic, category } = (await req.json()) as { topic?: string; category?: string };
    if (!topic?.trim()) return json({ error: "공부할 주제를 입력하세요." }, 400);
    const session = await ctx.db.write((db) => {
      const s: StudySession = {
        id: newId(),
        date: today(),
        topic: topic.trim().slice(0, 200),
        ...(cleanCategory(category) ? { category: cleanCategory(category) } : {}),
        messages: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      db.sessions.push(s);
      return s;
    });
    return json({ session });
  } catch (err) {
    return fail(err);
  }
}
