import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { addDays, formatKoreanDate, today, studyDates } from "@/lib/date";
import { aiStatus, notReadyMessage } from "@/lib/ai";
import Icon from "@/components/Icon";
import NewTopicForm from "./NewTopicForm";
import DeleteSessionButton from "@/components/DeleteSessionButton";
import CategoryChips from "@/components/CategoryChips";
import SearchBox from "@/components/SearchBox";
import InstallApp from "@/components/InstallApp";
import { categoriesOf, inCategory, NO_CATEGORY } from "@/lib/category";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c: cat } = await searchParams;
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const [db, ai] = await Promise.all([ctx.db.read(), aiStatus(ctx.ai)]);
  const t = today();
  const dueCount = db.flashcards.filter((c) => c.nextReview <= t).length;
  const categories = categoriesOf(db.sessions);
  const recent = [...db.sessions]
    .filter((s) => inCategory(s, cat))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, cat ? 50 : 8);
  const todayCount = db.sessions.filter((s) => studyDates(s).includes(t)).length;
  const weekAgo = addDays(t, -6);
  const weekQuizzes = db.quizzes.filter((q) => q.gradedAt && q.date >= weekAgo);
  const weekAvg = weekQuizzes.length ? Math.round(weekQuizzes.reduce((a, q) => a + (q.score ?? 0), 0) / weekQuizzes.length) : null;
  const streak = countStreak(new Set([...db.sessions.flatMap(studyDates), ...db.quizzes.map((q) => q.date)]), t);

  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-7 px-4 py-8 sm:px-6 lg:py-12">
      {!ai.ready && (
        <div className="rounded-xl bg-warn-soft px-4 py-3 text-sm leading-relaxed text-warn">
          {notReadyMessage(ai)}{" "}
          <Link href="/settings" className="font-semibold underline underline-offset-2">
            설정으로 가기
          </Link>
        </div>
      )}

      <InstallApp variant="banner" />

      <section className="flex flex-col gap-1.5">
        <p className="text-[13px] font-medium text-muted">
          {formatKoreanDate(t)}
          {streak > 1 ? ` · ${streak}일 연속 학습 중 🔥` : ""}
        </p>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[28px]">오늘은 무엇을 공부할까요?</h1>
      </section>

      <section className="card elevated flex flex-col gap-3.5 p-4 sm:p-5">
        <NewTopicForm categories={categories.map((c) => c.name)} defaultCategory={cat && cat !== NO_CATEGORY ? cat : ""} />
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <Icon name="paperclip" size={14} />
          학습 화면에서 교재 PDF나 정리 노트를 첨부하면 그 내용을 바탕으로 설명해요
        </p>
      </section>

      <SearchBox />

      <section className="grid grid-cols-3 gap-3">
        <Stat label="오늘 학습" value={`${todayCount}개`} />
        <Link href="/review" className="block">
          <Stat label="복습할 카드" value={`${dueCount}장`} highlight={dueCount > 0} />
        </Link>
        <Stat label="이번 주 퀴즈 평균" value={weekAvg === null ? "—" : `${weekAvg}점`} />
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="text-[13px] font-medium text-muted">{cat ? "카테고리별 학습" : "최근 학습"}</h2>
        <CategoryChips
          base="/"
          current={cat}
          categories={categories}
          total={db.sessions.length}
          uncategorized={db.sessions.filter((s) => !s.category).length}
        />
        {recent.length === 0 ? (
          <div className="card p-8 text-center text-sm text-muted">
            {cat ? "이 카테고리에는 아직 주제가 없어요. 위에서 새 주제를 시작해 보세요." : <>첫 주제를 입력해서 공부를 시작해 보세요. 예: &quot;OSI 7계층&quot;, &quot;서브네팅&quot;, &quot;OSPF 동작 원리&quot;</>}
          </div>
        ) : (
          <ul className="card divide-y divide-line overflow-hidden py-1">
            {recent.map((s) => {
              const cards = db.flashcards.filter((c) => c.sessionId === s.id).length;
              const graded = db.quizzes.filter((q) => q.sessionId === s.id && q.gradedAt);
              const best = graded.length ? Math.max(...graded.map((q) => q.score ?? 0)) : null;
              return (
                <li key={s.id} className="flex items-center pr-3 transition-colors hover:bg-surface-2">
                  <Link href={`/s/${s.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-5 pr-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[15px] font-medium">{s.topic}</span>
                        {!cat && s.category && (
                          <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">{s.category}</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {relativeDate(s.date, t)} · 대화 {Math.ceil(s.messages.length / 2)} · 카드 {cards}
                      </p>
                    </div>
                    <span className={`shrink-0 text-[13px] font-medium ${best === null ? "text-muted" : "text-accent"}`}>
                      {best === null ? "퀴즈 전" : `퀴즈 ${best}점`}
                    </span>
                  </Link>
                  <DeleteSessionButton id={s.id} topic={s.topic} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`flex h-full flex-col gap-1 rounded-2xl border p-4 sm:p-5 ${highlight ? "border-transparent bg-accent-soft" : "border-line bg-surface"}`}>
      <p className={`text-xs ${highlight ? "text-accent" : "text-muted"}`}>{label}</p>
      <p className={`text-lg font-bold tracking-tight sm:text-xl ${highlight ? "text-accent" : ""}`}>{value}</p>
    </div>
  );
}

function relativeDate(date: string, t: string) {
  if (date === t) return "오늘";
  if (date === addDays(t, -1)) return "어제";
  const [, m, d] = date.split("-").map(Number);
  return `${m}월 ${d}일`;
}

function countStreak(dates: Set<string>, t: string) {
  let d = dates.has(t) ? t : addDays(t, -1);
  let n = 0;
  while (dates.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}
