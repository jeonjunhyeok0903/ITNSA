import Inline from "@/components/Inline";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { addDays, today } from "@/lib/date";
import CategoryChips from "@/components/CategoryChips";
import { categoriesOf, inCategory } from "@/lib/category";
import type { DB, Flashcard, StudySession } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 약한 카드: 복습에서 틀린 적이 있고 아직 상자 1~2에 머무는 카드 */
const isWeakCard = (c: Flashcard) => c.box <= 2 && ((c.lapses ?? 0) > 0 || (c.reviewCount > 0 && c.box === 1));
const isMastered = (c: Flashcard) => c.box >= 4;

function topicStats(db: DB, s: StudySession) {
  const cards = db.flashcards.filter((c) => c.sessionId === s.id);
  const graded = db.quizzes.filter((q) => q.sessionId === s.id && q.gradedAt);
  const quizAvg = graded.length ? Math.round(graded.reduce((a, q) => a + (q.score ?? 0), 0) / graded.length) : null;
  const lastQuiz = graded.sort((a, b) => (b.gradedAt ?? "").localeCompare(a.gradedAt ?? ""))[0]?.score ?? null;
  const weak = cards.filter(isWeakCard).length;
  const mastered = cards.filter(isMastered).length;
  // 약점 점수: 퀴즈를 못 봤을수록, 약한 카드가 많을수록 높다 (퀴즈를 안 풀었으면 중간값으로)
  const weakness = (100 - (lastQuiz ?? quizAvg ?? 60)) * 0.7 + (cards.length ? (weak / cards.length) * 100 : 0) * 0.3;
  return { cards: cards.length, weak, mastered, quizAvg, lastQuiz, quizzes: graded.length, weakness };
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c: cat } = await searchParams;
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const db = await ctx.db.read();
  const t = today();
  const sessions = db.sessions.filter((s) => s.messages.length > 0 && inCategory(s, cat));
  const ids = new Set(sessions.map((s) => s.id));
  const cards = db.flashcards.filter((c) => ids.has(c.sessionId));
  const monthAgo = addDays(t, -30);
  const graded = db.quizzes.filter((q) => ids.has(q.sessionId) && q.gradedAt);
  const recentGraded = graded.filter((q) => q.date >= monthAgo);
  const avg = recentGraded.length ? Math.round(recentGraded.reduce((a, q) => a + (q.score ?? 0), 0) / recentGraded.length) : null;
  const topicOf = (id: string) => db.sessions.find((s) => s.id === id);

  const topics = sessions
    .map((s) => ({ s, ...topicStats(db, s) }))
    .filter((x) => x.cards > 0 || x.quizzes > 0)
    .sort((a, b) => b.weakness - a.weakness);

  // 퀴즈에서 빠뜨린 개념 (최근 것부터)
  const missed = graded
    .sort((a, b) => (b.gradedAt ?? "").localeCompare(a.gradedAt ?? ""))
    .flatMap((q) =>
      q.questions
        .filter((x) => x.grading && x.grading.verdict !== "correct")
        .flatMap((x) => (x.grading!.missingPoints.length ? x.grading!.missingPoints : [x.question]).map((p) => ({ point: p, sessionId: q.sessionId, verdict: x.grading!.verdict }))),
    )
    .filter((m, i, all) => all.findIndex((o) => o.point === m.point) === i)
    .slice(0, 12);

  const weakCards = cards
    .filter(isWeakCard)
    .sort((a, b) => (b.lapses ?? 0) - (a.lapses ?? 0) || a.box - b.box)
    .slice(0, 8);

  const categories = categoriesOf(db.sessions.filter((s) => s.messages.length > 0));
  const byCategory = categories.map((c) => {
    const ss = db.sessions.filter((s) => s.category === c.name);
    const cs = db.flashcards.filter((x) => ss.some((s) => s.id === x.sessionId));
    const qs = db.quizzes.filter((q) => q.gradedAt && ss.some((s) => s.id === q.sessionId));
    return {
      name: c.name,
      quizAvg: qs.length ? Math.round(qs.reduce((a, q) => a + (q.score ?? 0), 0) / qs.length) : null,
      mastered: cs.length ? Math.round((cs.filter(isMastered).length / cs.length) * 100) : null,
      cards: cs.length,
    };
  });

  const empty = topics.length === 0;

  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 py-8 sm:px-6 lg:py-12">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">약점 분석</h1>
        <p className="mt-1 text-sm text-muted">퀴즈 점수와 복습 결과로 다시 볼 주제와 자주 틀리는 개념을 모아 보여 줘요.</p>
      </div>

      <CategoryChips
        base="/insights"
        current={cat}
        categories={categories}
        total={db.sessions.filter((s) => s.messages.length > 0).length}
        uncategorized={db.sessions.filter((s) => s.messages.length > 0 && !s.category).length}
      />

      <section className="grid grid-cols-3 gap-3">
        <Stat label="최근 30일 퀴즈 평균" value={avg === null ? "—" : `${avg}점`} />
        <Stat label="익힌 카드" value={cards.length ? `${cards.filter(isMastered).length}/${cards.length}장` : "—"} hint="상자 4 이상" />
        <Stat label="약한 카드" value={`${cards.filter(isWeakCard).length}장`} highlight={cards.some(isWeakCard)} />
      </section>

      {empty ? (
        <div className="card p-8 text-center text-sm text-muted">
          아직 분석할 기록이 없어요. 주제를 공부하고 퀴즈를 풀거나 카드를 복습하면 여기에 약점이 모여요.
        </div>
      ) : (
        <>
          <section className="flex flex-col gap-2.5">
            <h2 className="text-[13px] font-medium text-muted">다시 볼 주제 (약한 순)</h2>
            <ul className="card divide-y divide-line overflow-hidden py-1">
              {topics.slice(0, 8).map(({ s, quizAvg, lastQuiz, weak, mastered, cards: n, quizzes }) => {
                const level = lastQuiz ?? quizAvg;
                return (
                  <li key={s.id}>
                    <Link href={`/s/${s.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-medium">{s.topic}</span>
                          {s.category && <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">{s.category}</span>}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          퀴즈 {quizzes ? `${quizzes}회 · 평균 ${quizAvg}점` : "아직 안 풂"} · 카드 {n}장 (익힘 {mastered} · 약함 {weak})
                        </p>
                        {n > 0 && (
                          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-surface-2">
                            <span className="bg-good" style={{ width: `${(mastered / n) * 100}%` }} />
                            <span className="bg-bad/70" style={{ width: `${(weak / n) * 100}%` }} />
                          </div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                          level === null ? "bg-surface-2 text-muted" : level >= 80 ? "bg-good-soft text-good" : level >= 50 ? "bg-warn-soft text-warn" : "bg-bad-soft text-bad"
                        }`}
                      >
                        {level === null ? "퀴즈 필요" : level >= 80 ? "잘함" : level >= 50 ? "보통" : "다시 보기"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {missed.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <h2 className="text-[13px] font-medium text-muted">퀴즈에서 자주 빠뜨린 개념</h2>
              <ul className="card flex flex-col gap-2 p-4">
                {missed.map((m) => (
                  <li key={m.point} className="flex items-start gap-2 text-sm">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${m.verdict === "incorrect" ? "bg-bad" : "bg-warn"}`} />
                    <span className="min-w-0 flex-1 leading-relaxed">{m.point}</span>
                    <Link href={`/s/${m.sessionId}`} className="shrink-0 text-xs text-muted underline underline-offset-2">
                      {topicOf(m.sessionId)?.topic ?? "주제"}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {weakCards.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center">
                <h2 className="mr-auto text-[13px] font-medium text-muted">자꾸 틀리는 카드</h2>
                <Link href="/review" className="text-xs font-medium text-accent">
                  복습하러 가기 →
                </Link>
              </div>
              <ul className="card divide-y divide-line overflow-hidden py-1">
                {weakCards.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-5 py-3">
                    <span className="min-w-0 flex-1 text-sm"><Inline text={c.front} /></span>
                    <span className="shrink-0 text-xs text-bad">{c.lapses ? `${c.lapses}번 틀림` : "틀림"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {byCategory.length > 1 && !cat && (
            <section className="flex flex-col gap-2.5">
              <h2 className="text-[13px] font-medium text-muted">카테고리별</h2>
              <ul className="card flex flex-col gap-3 p-4">
                {byCategory.map((b) => (
                  <li key={b.name} className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between text-sm">
                      <Link href={`/insights?c=${encodeURIComponent(b.name)}`} className="font-medium hover:text-accent">
                        📁 {b.name}
                      </Link>
                      <span className="text-xs text-muted">
                        퀴즈 {b.quizAvg === null ? "—" : `${b.quizAvg}점`} · 카드 익힘 {b.mastered === null ? "—" : `${b.mastered}%`}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <span className="block h-full bg-accent" style={{ width: `${b.quizAvg ?? 0}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function Stat({ label, value, hint, highlight }: { label: string; value: string; hint?: string; highlight?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 rounded-2xl border p-4 ${highlight ? "border-transparent bg-bad-soft" : "border-line bg-surface"}`}>
      <p className={`text-xs ${highlight ? "text-bad" : "text-muted"}`}>{label}</p>
      <p className={`text-lg font-bold tracking-tight ${highlight ? "text-bad" : ""}`}>{value}</p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}
