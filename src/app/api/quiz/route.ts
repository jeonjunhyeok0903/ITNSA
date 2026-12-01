import { generateQuiz } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { newId, nowIso } from "@/lib/db";
import { today } from "@/lib/date";
import { fail, json } from "@/lib/http";
import { hideAnswers } from "@/lib/quiz";
import type { Quiz } from "@/lib/types";

export const maxDuration = 300;

/**
 * POST { sessionId, count?, replaceId? } → 학습 내용 기반 서술형 퀴즈 생성
 * replaceId: 아직 채점 안 한 그 회차의 문제만 새로 바꿈 (회차가 늘지 않음)
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const { sessionId, count, replaceId } = (await req.json()) as { sessionId?: string; count?: number; replaceId?: string };
    const db = await ctx.db.read();
    const session = db.sessions.find((s) => s.id === sessionId);
    if (!session) return json({ error: "학습 세션을 찾을 수 없습니다." }, 404);
    if (!session.messages.some((m) => m.role === "assistant"))
      return json({ error: "먼저 학습 화면에서 내용을 공부한 뒤 퀴즈를 풀어 주세요." }, 400);

    if (replaceId) {
      const old = db.quizzes.find((q) => q.id === replaceId && q.sessionId === session.id);
      if (!old) return json({ error: "다시 출제할 퀴즈를 찾을 수 없습니다." }, 404);
      if (old.gradedAt) return json({ error: "이미 채점된 퀴즈는 다시 출제할 수 없어요. 새 퀴즈를 만들어 주세요." }, 400);
    }

    const previous = db.quizzes
      .filter((q) => q.sessionId === session.id)
      .flatMap((q) => q.questions.map((x) => x.question))
      .slice(-30);
    const drafts = await generateQuiz(ctx.ai, session, Math.min(Math.max(count ?? 5, 1), 10), previous);

    const questions = drafts.map((x) => ({ id: newId(), question: x.question, rubric: x.rubric, modelAnswer: x.modelAnswer }));
    const quiz = await ctx.db.write((d) => {
      const old = replaceId ? d.quizzes.find((q) => q.id === replaceId && !q.gradedAt) : undefined;
      if (old) {
        old.questions = questions;
        old.date = today();
        return old;
      }
      const q: Quiz = {
        id: newId(),
        sessionId: session.id,
        date: today(),
        questions,
        createdAt: nowIso(),
      };
      d.quizzes.push(q);
      return q;
    });
    return json({ quiz: hideAnswers(quiz) });
  } catch (err) {
    return fail(err);
  }
}
