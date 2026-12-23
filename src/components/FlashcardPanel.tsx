"use client";
import Inline from "./Inline";
import { useState } from "react";
import { api } from "@/lib/api";
import { today } from "@/lib/date";
import Icon from "./Icon";
import ReviewDeck from "./ReviewDeck";
import type { Flashcard } from "@/lib/types";

const SOURCE = { ai: "AI", manual: "직접", quiz: "오답" } as const;

export default function FlashcardPanel({
  sessionId,
  cards,
  setCards,
  canGenerate,
}: {
  sessionId: string;
  cards: Flashcard[];
  setCards: (fn: (c: Flashcard[]) => Flashcard[]) => void;
  canGenerate: boolean;
}) {
  const [mode, setMode] = useState<"list" | "review" | "add">("list");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [peek, setPeek] = useState(false);

  const t = today();
  const due = cards.filter((c) => c.nextReview <= t).sort((a, b) => a.box - b.box);
  const preview = due[0];

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const { cards: created } = await api<{ cards: Flashcard[] }>("/api/flashcards", {
        method: "POST",
        body: { sessionId, mode: "ai", count: 8 },
      });
      setCards((c) => [...c, ...created]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function addManual() {
    setBusy(true);
    setError(null);
    try {
      const { cards: created } = await api<{ cards: Flashcard[] }>("/api/flashcards", {
        method: "POST",
        body: { sessionId, front, back },
      });
      setCards((c) => [...c, ...created]);
      setFront("");
      setBack("");
      setMode("list");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("이 카드를 삭제할까요?")) return;
    try {
      await api(`/api/flashcards/${id}`, { method: "DELETE" });
    } catch (err) {
      alert(`삭제하지 못했어요: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    setCards((c) => c.filter((x) => x.id !== id));
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-5 pb-2 pt-5">
        <h3 className="text-base font-bold">플래시카드</h3>
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">{cards.length}</span>
        <div className="ml-auto">
          {mode === "list" ? (
            <button className="btn btn-ghost btn-sm" onClick={() => setMode("add")}>
              <Icon name="plus" size={14} /> 직접
            </button>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={() => setMode("list")}>
              목록으로
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-2">
        {error && <div className="mb-3 rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</div>}

        {mode === "review" && (
          <ReviewDeck
            compact
            cards={due.length ? due : cards}
            pool={cards}
            onUpdated={(card) => setCards((c) => c.map((x) => (x.id === card.id ? card : x)))}
            onDone={() => setMode("list")}
          />
        )}

        {mode === "add" && (
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted">앞면 (질문)</label>
            <textarea className="input min-h-20" value={front} onChange={(e) => setFront(e.target.value)} placeholder="예: TCP 3-way handshake 과정은?" />
            <label className="mt-1 text-xs font-medium text-muted">뒷면 (답)</label>
            <textarea className="input min-h-28" value={back} onChange={(e) => setBack(e.target.value)} placeholder="예: SYN → SYN+ACK → ACK ..." />
            <button className="btn btn-primary mt-1" disabled={busy || !front.trim() || !back.trim()} onClick={addManual}>
              카드 추가
            </button>
          </div>
        )}

        {mode === "list" && (
          <div className="flex flex-col gap-4">
            <button className="btn btn-primary w-full py-2.5" disabled={busy || !canGenerate} onClick={generate}>
              {busy ? (
                <>
                  <span className="dots"><span /><span /><span /></span> 카드 만드는 중
                </>
              ) : (
                <>
                  <Icon name="sparkles" size={16} /> 학습 내용으로 카드 만들기
                </>
              )}
            </button>
            {!canGenerate && <p className="-mt-2 text-center text-xs text-muted">왼쪽에서 먼저 공부하면 카드를 만들 수 있어요.</p>}

            {/* Figma: Review deck */}
            {preview && (
              <div className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-5">
                <p className="text-[13px] font-medium text-accent">오늘 복습할 카드 {due.length}장</p>
                <p className="text-base font-bold leading-snug"><Inline text={preview.front} /></p>
                {peek && <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink/80"><Inline text={preview.back} /></p>}
                <div className="flex gap-2">
                  <button className="btn btn-sm" onClick={() => setPeek((p) => !p)}>
                    {peek ? "답 숨기기" : "답 보기"}
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={() => setMode("review")}>
                    복습 시작
                  </button>
                </div>
              </div>
            )}

            {cards.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">아직 카드가 없습니다.</p>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted">전체 카드</p>
                <ul className="flex flex-col gap-2">
                  {cards.map((c) => (
                    <li key={c.id} className="card overflow-hidden rounded-xl">
                      <button className="w-full px-3.5 py-3 text-left" onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                        <p className="text-[15px] font-medium leading-snug"><Inline text={c.front} /></p>
                        <p className="mt-1 text-xs text-muted">
                          {SOURCE[c.source]} · 상자 {c.box}/5 · {c.nextReview <= t ? "오늘 복습" : `${c.nextReview.slice(5).replace("-", "/")} 복습`}
                        </p>
                      </button>
                      {openId === c.id && (
                        <div className="border-t border-line bg-surface-2 px-3.5 py-3 text-sm">
                          <p className="whitespace-pre-wrap leading-relaxed"><Inline text={c.back} /></p>
                          <div className="mt-2 flex justify-end">
                            <button className="inline-flex items-center gap-1 text-xs text-muted hover:text-bad" onClick={() => remove(c.id)}>
                              <Icon name="trash" size={13} /> 삭제
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
