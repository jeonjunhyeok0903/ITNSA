"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { formatKoreanDate } from "@/lib/date";

type Day = {
  date: string;
  sessions: { id: string; topic: string; messageCount: number }[];
  cardCount: number;
  quizCount: number;
  avgScore: number | null;
  notion: { url: string; exportedAt: string } | null;
};
type Totals = { days: number; sessions: number; cards: number; quizzes: number; streak: number };

export default function HistoryPage() {
  const [data, setData] = useState<{ days: Day[]; totals: Totals } | null>(null);
  const [notionReady, setNotionReady] = useState<boolean | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [copying, setCopying] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [fallback, setFallback] = useState<{ title: string; markdown: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = () => api<{ days: Day[]; totals: Totals }>("/api/history").then(setData).catch((e) => setError(String(e.message ?? e)));

  useEffect(() => {
    load();
    api<{ notion: boolean }>("/api/status").then((s) => setNotionReady(s.notion)).catch(() => setNotionReady(false));
  }, []);

  /** 노션에 붙여넣을 수 있게 클립보드에 복사 (HTML + Markdown). 노션 연결이 필요 없다 */
  async function copyDay(date: string) {
    setCopying(date);
    setError(null);
    setCopied(null);
    const report = api<{ title: string; markdown: string; html: string }>("/api/notion/copy", { method: "POST", body: { date } });
    try {
      // AI 요약을 기다리는 동안 클릭 권한이 끊기지 않도록 Promise를 그대로 클립보드에 넘긴다
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": report.then((r) => new Blob([r.html], { type: "text/html" })),
            "text/plain": report.then((r) => new Blob([r.markdown], { type: "text/plain" })),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText((await report).markdown);
      }
      setCopied(date);
    } catch (err) {
      // 클립보드가 막힌 경우: 직접 복사할 수 있게 창으로 보여준다
      try {
        setFallback(await report);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(err));
      }
    } finally {
      setCopying(null);
    }
  }

  async function removeSession(id: string, topic: string) {
    if (!confirm(`"${topic}" 대화를 삭제할까요?\n대화·플래시카드·퀴즈·첨부 파일이 모두 지워지고 되돌릴 수 없어요.`)) return;
    setDeleting(id);
    setError(null);
    try {
      await api(`/api/sessions/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(null);
    }
  }

  async function exportDay(date: string) {
    setExporting(date);
    setError(null);
    try {
      const { url } = await api<{ url: string }>("/api/notion", { method: "POST", body: { date } });
      await load();
      window.open(url, "_blank", "noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(null);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">학습 기록</h1>
        <p className="mt-1 text-sm text-muted">날짜별로 공부한 내용, 카드, 퀴즈 점수를 모아 봐요.</p>
      </div>

      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="연속 학습" value={`${data.totals.streak}일`} />
          <Stat label="공부한 날" value={`${data.totals.days}일`} />
          <Stat label="플래시카드" value={`${data.totals.cards}장`} />
          <Stat label="푼 퀴즈" value={`${data.totals.quizzes}회`} />
        </div>
      )}

      <div className="rounded-xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-muted">
        <b className="text-ink">노션에 정리하기:</b> 날짜별 <b className="text-ink">노션용으로 복사</b>를 누른 뒤 노션 페이지에서{" "}
        <kbd className="rounded border border-line bg-surface px-1.5 text-xs">Ctrl</kbd>+
        <kbd className="rounded border border-line bg-surface px-1.5 text-xs">V</kbd> 하면 요약·핵심 개념·카드·퀴즈 결과가 그대로 들어가요.
        {notionReady === false && (
          <>
            {" "}
            버튼 하나로 자동으로 보내고 싶다면{" "}
            <Link href="/settings" className="font-medium text-accent underline underline-offset-2">
              설정
            </Link>
            에서 노션에 로그인하고 정리할 페이지를 고르세요. AI가 고른 방식대로 정리해서 넣어 줘요.
          </>
        )}
      </div>
      {error && <div className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">{error}</div>}

      {!data ? (
        <p className="text-sm text-muted">불러오는 중…</p>
      ) : data.days.length === 0 ? (
        <div className="card p-10 text-center text-sm text-muted">아직 기록이 없어요.</div>
      ) : (
        <ol className="flex flex-col gap-3">
          {data.days.map((d) => (
            <li key={d.date} className="card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto font-bold">{formatKoreanDate(d.date)}</h2>
                {d.notion && (
                  <a href={d.notion.url} target="_blank" rel="noreferrer" className="btn btn-sm">
                    노션에서 보기 ↗
                  </a>
                )}
                {notionReady && (
                  <button className="btn btn-sm" disabled={exporting !== null} onClick={() => (!d.notion || confirm("이미 보낸 날이에요. 정리 방식에 따라 같은 내용이 한 번 더 붙을 수 있어요. 다시 보낼까요?")) && exportDay(d.date)}>
                    {exporting === d.date ? "정리해서 보내는 중…" : d.notion ? "노션 다시 보내기" : "노션으로 보내기"}
                  </button>
                )}
                <button className="btn btn-sm btn-primary" disabled={copying !== null} onClick={() => copyDay(d.date)}>
                  {copying === d.date ? "정리하는 중…" : copied === d.date ? "✓ 복사됨" : "노션용으로 복사"}
                </button>
              </div>
              {copied === d.date && (
                <p className="mt-2 rounded-lg bg-good-soft px-3 py-2 text-sm text-good">
                  복사했어요! 노션 페이지를 열고 Ctrl+V 하세요.
                </p>
              )}
              <p className="mt-1 text-xs text-muted">
                카드 {d.cardCount}장 · 퀴즈 {d.quizCount}회{d.avgScore !== null ? ` · 평균 ${d.avgScore}점` : ""}
                {d.notion ? ` · 노션 내보냄 ${new Date(d.notion.exportedAt).toLocaleString("ko-KR")}` : ""}
              </p>
              {d.sessions.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {d.sessions.map((s) => (
                    <li key={s.id} className="flex items-center overflow-hidden rounded-lg bg-surface-2">
                      <Link href={`/s/${s.id}`} className="inline-block px-3 py-1.5 text-sm font-medium hover:bg-accent-soft">
                        {s.topic}
                      </Link>
                      <button
                        className="self-stretch px-2 text-muted transition-colors hover:bg-bad-soft hover:text-bad disabled:opacity-50"
                        disabled={deleting !== null}
                        onClick={() => removeSession(s.id, s.topic)}
                        aria-label={`${s.topic} 대화 삭제`}
                        title="대화 삭제"
                      >
                        {deleting === s.id ? "…" : "×"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}

      {fallback && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/40 p-4" onClick={() => setFallback(null)}>
          <div className="card flex max-h-[80dvh] w-full max-w-2xl flex-col gap-3 p-5" onClick={(e) => e.stopPropagation()}>
            <p className="font-bold">자동 복사가 막혀 있어요</p>
            <p className="text-sm text-muted">아래 내용을 전체 선택(Ctrl+A) → 복사(Ctrl+C) 한 뒤 노션에 붙여넣으세요.</p>
            <textarea className="input min-h-0 flex-1 font-mono text-xs" readOnly value={fallback.markdown} onFocus={(e) => e.currentTarget.select()} rows={16} />
            <div className="flex justify-end gap-2">
              <button
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(fallback.markdown).catch(() => {});
                  setFallback(null);
                }}
              >
                복사하고 닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}
