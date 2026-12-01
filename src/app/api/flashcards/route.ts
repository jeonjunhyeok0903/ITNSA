import { generateFlashcards } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { newId, nowIso } from "@/lib/db";
import { today } from "@/lib/date";
import { fail, json } from "@/lib/http";
import type { Flashcard } from "@/lib/types";

export const maxDuration = 300;

/**
 * POST { sessionId, mode: "ai", count? }           → AI가 학습 내용으로 카드 생성
 * POST { sessionId, front, back, source? }          → 직접 카드 추가
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const body = (await req.json()) as {
      sessionId?: string;
      mode?: "ai";
      count?: number;
      front?: string;
      back?: string;
      source?: Flashcard["source"];
    };
    if (!body.sessionId) return json({ error: "sessionId가 필요합니다." }, 400);
    const db = await ctx.db.read();
    const session = db.sessions.find((s) => s.id === body.sessionId);
    if (!session) return json({ error: "학습 세션을 찾을 수 없습니다." }, 404);

    let drafts: { front: string; back: string; distractors?: string[] }[];
    let source: Flashcard["source"];
    if (body.mode === "ai") {
      if (!session.messages.some((m) => m.role === "assistant"))
        return json({ error: "먼저 왼쪽 학습 화면에서 내용을 공부한 뒤 카드를 만들어 주세요." }, 400);
      const existing = db.flashcards.filter((c) => c.sessionId === session.id).map((c) => c.front);
      drafts = await generateFlashcards(ctx.ai, session, existing, Math.min(Math.max(body.count ?? 8, 1), 20));
      source = "ai";
    } else {
      if (!body.front?.trim() || !body.back?.trim()) return json({ error: "앞면과 뒷면을 모두 입력하세요." }, 400);
      drafts = [{ front: body.front.trim(), back: body.back.trim() }];
      source = body.source ?? "manual";
    }

    const cards = await ctx.db.write((d) => {
      const created: Flashcard[] = drafts.map((c) => ({
        id: newId(),
        sessionId: session.id,
        date: today(),
        front: c.front,
        back: c.back,
        ...(c.distractors?.length ? { distractors: c.distractors } : {}),
        box: 1,
        nextReview: today(),
        reviewCount: 0,
        source,
        createdAt: nowIso(),
      }));
      d.flashcards.push(...created);
      return created;
    });
    return json({ cards });
  } catch (err) {
    return fail(err);
  }
}
