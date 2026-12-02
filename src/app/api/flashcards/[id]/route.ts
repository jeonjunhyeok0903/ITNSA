import { requireCtx } from "@/lib/context";
import { addDays, today } from "@/lib/date";
import { fail, json } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** Leitner 상자별 다음 복습 간격(일) */
const INTERVALS = [0, 1, 3, 7, 14, 30];

/**
 * PATCH { result: "know" | "again" }  → 복습 결과 기록 (간격 반복)
 * PATCH { front, back }               → 카드 내용 수정
 */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const body = (await req.json()) as { result?: "know" | "again"; front?: string; back?: string };
    const card = await ctx.db.write((db) => {
      const c = db.flashcards.find((x) => x.id === id);
      if (!c) throw new Error("카드를 찾을 수 없습니다.");
      if (body.result) {
        c.box = body.result === "know" ? Math.min(c.box + 1, 5) : 1;
        c.nextReview = addDays(today(), body.result === "know" ? INTERVALS[c.box] : 0);
        c.reviewCount += 1;
        if (body.result === "again") c.lapses = (c.lapses ?? 0) + 1;
        c.lastReviewed = today();
      }
      if (body.front?.trim()) c.front = body.front.trim();
      if (body.back?.trim()) c.back = body.back.trim();
      return c;
    });
    return json({ card });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    await ctx.db.write((db) => {
      db.flashcards = db.flashcards.filter((c) => c.id !== id);
    });
    return json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
