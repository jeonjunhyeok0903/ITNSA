import { makeDistractors } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";

export const maxDuration = 120;

/**
 * POST { ids } → 오답 보기가 없는(예전) 카드에 AI 함정 보기 3개씩 만들어 저장
 * 복습을 열 때 자동으로 불린다. 한 번에 최대 24장, 주제별로 묶어서 AI 호출
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const { ids = [] } = (await req.json()) as { ids?: string[] };
    const db = await ctx.db.read();
    const want = new Set(ids.slice(0, 24));
    const targets = db.flashcards.filter((c) => want.has(c.id) && (c.distractors?.length ?? 0) < 3);
    if (!targets.length) return json({ distractors: {} });

    const bySession = new Map<string, typeof targets>();
    for (const c of targets) bySession.set(c.sessionId, [...(bySession.get(c.sessionId) ?? []), c]);

    const made: Record<string, string[]> = {};
    for (const [sessionId, cards] of bySession) {
      const topic = db.sessions.find((s) => s.id === sessionId)?.topic ?? "";
      let lists: string[][];
      try {
        lists = await makeDistractors(ctx.ai, topic, cards.map((c) => ({ front: c.front, back: c.back })));
      } catch (err) {
        // AI를 못 쓰면(키 없음·PC AI 꺼짐) 다른 카드의 답으로 보기를 만든다 — 복습을 열 때마다 500을 내지 않는다
        console.warn("오답 보기 생성 건너뜀:", err instanceof Error ? err.message : err);
        break;
      }
      cards.forEach((c, i) => {
        if (lists[i]?.length >= 2) made[c.id] = lists[i];
      });
    }
    if (Object.keys(made).length) {
      await ctx.db.write((d) => {
        for (const c of d.flashcards) if (made[c.id]) c.distractors = made[c.id];
      });
    }
    return json({ distractors: made });
  } catch (err) {
    return fail(err);
  }
}
