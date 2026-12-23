import { studyDates } from "@/lib/date";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";

/** 날짜별 학습 기록 요약 */
export async function GET() {
  let ctx;
  try {
    ctx = await requireCtx();
  } catch (err) {
    return fail(err);
  }
  const db = await ctx.db.read();
  const dates = new Set<string>([
    ...db.sessions.flatMap(studyDates),
    ...db.flashcards.map((c) => c.date),
    ...db.quizzes.map((q) => q.date),
  ]);

  const days = [...dates]
    .sort((a, b) => b.localeCompare(a))
    .map((date) => {
      const quizzes = db.quizzes.filter((q) => q.date === date && q.gradedAt);
      const exp = db.notionExports.find((e) => e.date === date);
      return {
        date,
        sessions: db.sessions
          .filter((s) => studyDates(s).includes(date))
          .map((s) => ({ id: s.id, topic: s.topic, messageCount: s.messages.length })),
        cardCount: db.flashcards.filter((c) => c.date === date).length,
        quizCount: quizzes.length,
        avgScore: quizzes.length ? Math.round(quizzes.reduce((a, q) => a + (q.score ?? 0), 0) / quizzes.length) : null,
        notion: exp ? { url: exp.url, exportedAt: exp.exportedAt } : null,
      };
    });

  const totals = {
    days: days.length,
    sessions: db.sessions.length,
    cards: db.flashcards.length,
    quizzes: db.quizzes.filter((q) => q.gradedAt).length,
    streak: streak([...dates]),
  };
  return json({ days, totals });
}

/** 오늘(또는 어제)부터 거꾸로 연속 학습한 날 수 */
function streak(dates: string[]): number {
  const set = new Set(dates);
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const d = new Date();
  if (!set.has(fmt(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(fmt(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
