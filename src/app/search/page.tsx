import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { formatKoreanDate } from "@/lib/date";
import SearchBox from "@/components/SearchBox";
import type { DB } from "@/lib/types";

export const dynamic = "force-dynamic";

type Hit = { kind: "주제" | "대화" | "카드" | "퀴즈" | "첨부"; text: string };

/** 찾는 말 주변을 잘라 보여 준다 */
/** 마크다운 기호(코드 울타리·굵게·백틱·제목 #)를 빼고 글만 */
const plain = (text: string) => text.replace(/^```\w*[ \t]*$/gm, "").replace(/\*\*|`/g, "").replace(/^#{1,6}\s+/gm, "");

function snippet(source: string, q: string, width = 70) {
  const text = plain(source);
  const flat = text.replace(/\s+/g, " ").trim();
  const i = flat.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return flat.slice(0, width * 2);
  const start = Math.max(0, i - width);
  return `${start > 0 ? "…" : ""}${flat.slice(start, i + q.length + width)}${i + q.length + width < flat.length ? "…" : ""}`;
}

function search(db: DB, raw: string) {
  const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (t: string | undefined) => !!t && words.every((w) => t.toLowerCase().includes(w));
  const first = words[0] ?? "";
  const results: { sessionId: string; topic: string; category?: string; date: string; hits: Hit[] }[] = [];

  for (const s of db.sessions) {
    const hits: Hit[] = [];
    if (has(s.topic) || has(s.category)) hits.push({ kind: "주제", text: s.category ? `${s.topic} · 📁 ${s.category}` : s.topic });
    for (const m of s.messages) if (has(m.content)) hits.push({ kind: "대화", text: `${m.role === "user" ? "나" : "AI"}: ${snippet(m.content, first)}` });
    for (const c of db.flashcards.filter((x) => x.sessionId === s.id))
      if (has(c.front) || has(c.back)) hits.push({ kind: "카드", text: `${plain(c.front)} → ${snippet(c.back, first, 50)}` });
    for (const qz of db.quizzes.filter((x) => x.sessionId === s.id))
      for (const q of qz.questions)
        if (has(q.question) || has(q.modelAnswer) || has(q.userAnswer))
          hits.push({ kind: "퀴즈", text: `${q.question}${q.grading ? ` (${q.grading.score}점)` : ""}` });
    for (const a of db.attachments.filter((x) => x.sessionId === s.id)) if (has(a.name)) hits.push({ kind: "첨부", text: a.name });
    if (hits.length) results.push({ sessionId: s.id, topic: s.topic, category: s.category, date: s.date, hits });
  }
  // 주제 이름이 맞는 것 → 많이 나온 것 → 최근 것 순
  return results.sort(
    (a, b) =>
      Number(b.hits[0]?.kind === "주제") - Number(a.hits[0]?.kind === "주제") || b.hits.length - a.hits.length || b.date.localeCompare(a.date),
  );
}

function Mark({ text, q }: { text: string; q: string }) {
  const words = q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "gi"));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className="rounded bg-accent-soft px-0.5 text-accent">
            {p}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  );
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q: raw = "" } = await searchParams;
  const q = raw.trim().slice(0, 100);
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const results = q ? search(await ctx.db.read(), q) : [];

  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-4 py-8 sm:px-6 lg:py-12">
      <h1 className="text-[26px] font-bold tracking-tight">검색</h1>
      <SearchBox defaultValue={q} autoFocus />
      {q && (
        <p className="text-sm text-muted">
          &quot;{q}&quot; — {results.length ? `${results.length}개 주제에서 찾았어요` : "찾은 게 없어요. 다른 낱말로 찾아보세요."}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {results.map((r) => (
          <li key={r.sessionId} className="card overflow-hidden">
            <Link href={`/s/${r.sessionId}`} className="flex items-center gap-2 border-b border-line px-5 py-3 hover:bg-surface-2">
              <span className="min-w-0 flex-1 break-words text-[15px] font-semibold">
                <Mark text={r.topic} q={q} />
              </span>
              {r.category && <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">{r.category}</span>}
              <span className="shrink-0 text-xs text-muted">{formatKoreanDate(r.date)}</span>
            </Link>
            <ul className="flex flex-col gap-1.5 px-5 py-3">
              {r.hits.slice(0, 6).map((h, i) => (
                <li key={i} className="flex items-start gap-2 text-sm leading-relaxed">
                  <span className="mt-0.5 shrink-0 rounded bg-surface-2 px-1.5 text-[11px] text-muted">{h.kind}</span>
                  <span className="min-w-0 flex-1 text-muted">
                    <Mark text={h.text} q={q} />
                  </span>
                </li>
              ))}
              {r.hits.length > 6 && <li className="text-xs text-muted">그 밖에 {r.hits.length - 6}곳</li>}
            </ul>
          </li>
        ))}
      </ul>
    </main>
  );
}
