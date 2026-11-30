import { gradeQuiz } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { nowIso } from "@/lib/db";
import { fail, json } from "@/lib/http";

export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

/** POST { answers: { [questionId]: string } } → AI 채점 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const { answers } = (await req.json()) as { answers?: Record<string, string> };
    if (!answers) return json({ error: "답안이 없습니다." }, 400);

    const db = await ctx.db.read();
    const quiz = db.quizzes.find((q) => q.id === id);
    if (!quiz) return json({ error: "퀴즈를 찾을 수 없습니다." }, 404);
    if (quiz.gradedAt) return json({ error: "이미 채점된 퀴즈입니다. 새 퀴즈를 만들어 주세요." }, 400);
    const empty = quiz.questions.filter((q) => !answers[q.id]?.trim());
    if (empty.length === quiz.questions.length) return json({ error: "최소 한 문제는 서술해서 답해 주세요." }, 400);

    const topic = db.sessions.find((s) => s.id === quiz.sessionId)?.topic ?? "";
    const graded = await gradeQuiz(
      ctx.ai,
      topic,
      quiz.questions.map((q) => ({ question: q.question, rubric: q.rubric, modelAnswer: q.modelAnswer, userAnswer: answers[q.id] ?? "" })),
    );

    const updated = await ctx.db.write((d) => {
      const q = d.quizzes.find((x) => x.id === id)!;
      q.questions.forEach((question, i) => {
        const r = graded.results.find((x) => x.index === i) ?? graded.results[i];
        question.userAnswer = answers[question.id] ?? "";
        if (!question.userAnswer.trim()) {
          question.grading = { score: 0, verdict: "incorrect", feedback: "", whyWrong: "답안을 작성하지 않았습니다.", missingPoints: question.rubric };
        } else if (r) {
          const score = Math.round(Math.min(Math.max(r.score, 0), 100));
          question.grading = { score, verdict: r.verdict, feedback: r.feedback, whyWrong: r.whyWrong, missingPoints: r.missingPoints };
        }
      });
      q.overallFeedback = graded.overallFeedback;
      q.score = Math.round(q.questions.reduce((sum, x) => sum + (x.grading?.score ?? 0), 0) / q.questions.length);
      q.gradedAt = nowIso();
      return q;
    });
    return json({ quiz: updated });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    await ctx.db.write((d) => {
      d.quizzes = d.quizzes.filter((q) => q.id !== id);
    });
    return json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
