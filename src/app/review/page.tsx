import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { today } from "@/lib/date";
import ReviewDeck from "@/components/ReviewDeck";
import CategoryChips from "@/components/CategoryChips";
import { categoriesOf, inCategory } from "@/lib/category";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c: cat } = await searchParams;
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const db = await ctx.db.read();
  const t = today();
  const topics = Object.fromEntries(db.sessions.map((s) => [s.id, s.topic]));
  const sessionById = new Map(db.sessions.map((s) => [s.id, s]));
  const catOf = (sessionId: string): { category?: string } => sessionById.get(sessionId) ?? {};
  const allDue = db.flashcards.filter((c) => c.nextReview <= t);
  // 카테고리별 오늘 복습할 카드 수
  const dueCats = categoriesOf(allDue.map((c) => catOf(c.sessionId)));
  const dueNone = allDue.filter((c) => !catOf(c.sessionId).category).length;
  // 잘 모르는 카드(상자 번호 낮은 순)부터
  const due = allDue
    .filter((c) => inCategory(catOf(c.sessionId), cat))
    .sort((a, b) => a.box - b.box || a.nextReview.localeCompare(b.nextReview))
    .map((c) => ({ ...c, topic: topics[c.sessionId] ?? "" }));

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">오늘의 복습</h1>
        <p className="mt-1 text-sm text-muted">
          보기 중에서 답을 고르세요. 간격 반복: 맞힌 카드는 1 → 3 → 7 → 14 → 30일 뒤에 다시 나오고, 틀린 카드는 오늘 다시 나와요.
        </p>
      </div>
      <CategoryChips base="/review" current={cat} categories={dueCats} total={allDue.length} uncategorized={dueNone} />
      {due.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="text-3xl">✅</p>
          <p className="mt-2 font-semibold">오늘 복습할 카드가 없어요</p>
          <p className="mt-1 text-sm text-muted">
            전체 카드 {db.flashcards.length}장 · <Link href="/" className="text-accent hover:underline">새로 공부하러 가기</Link>
          </p>
        </div>
      ) : (
        <ReviewDeck key={cat ?? "all"} cards={due} pool={db.flashcards.map((c) => ({ id: c.id, sessionId: c.sessionId, back: c.back }))} />
      )}
    </main>
  );
}
