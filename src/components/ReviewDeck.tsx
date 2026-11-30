"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Flashcard } from "@/lib/types";

/** 플래시카드 한 장씩 뒤집으며 복습 (간격 반복) */
export default function ReviewDeck({
  cards,
  onUpdated,
  onDone,
  compact = false,
}: {
  cards: (Flashcard & { topic?: string })[];
  onUpdated?: (card: Flashcard) => void;
  onDone?: () => void;
  compact?: boolean;
}) {
  const [queue, setQueue] = useState(cards);
  const [flipped, setFlipped] = useState(false);
  const [stats, setStats] = useState({ know: 0, again: 0 });
  const [busy, setBusy] = useState(false);
  const current = queue[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.key === " ") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && e.key === "ArrowRight") answer("know");
      else if (flipped && e.key === "ArrowLeft") answer("again");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function answer(result: "know" | "again") {
    if (!current || busy) return;
    setBusy(true);
    try {
      const { card } = await api<{ card: Flashcard }>(`/api/flashcards/${current.id}`, { method: "PATCH", body: { result } });
      onUpdated?.(card);
      setStats((s) => ({ ...s, [result]: s[result] + 1 }));
      // 모르는 카드는 이번 복습 세트 뒤로 다시 보내기
      setQueue((q) => (result === "again" ? [...q.slice(1), q[0]] : q.slice(1)));
      setFlipped(false);
    } finally {
      setBusy(false);
    }
  }

  if (!current) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-10 text-center">
        <div className="text-3xl">🎉</div>
        <p className="font-semibold">복습 완료!</p>
        <p className="text-sm text-muted">
          알았어요 {stats.know} · 다시 보기 {stats.again}
        </p>
        {onDone && (
          <button className="btn btn-sm" onClick={onDone}>
            돌아가기
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>남은 카드 {queue.length}장</span>
        <span>상자 {current.box}/5{current.topic ? ` · ${current.topic}` : ""}</span>
      </div>
      <button
        type="button"
        className={`flip w-full text-left ${flipped ? "flipped" : ""} ${compact ? "h-56" : "h-72 sm:h-80"}`}
        onClick={() => setFlipped((f) => !f)}
        aria-label={flipped ? "앞면 보기" : "뒷면 보기"}
      >
        <div className="flip-inner">
          <div className="flip-face card flex flex-col p-5">
            <span className="text-xs font-semibold text-accent">질문</span>
            <div className="flex flex-1 items-center justify-center overflow-y-auto text-center text-lg font-semibold leading-snug">
              {current.front}
            </div>
            <span className="text-center text-xs text-muted">눌러서 답 보기 (Space)</span>
          </div>
          <div className="flip-face flip-back card flex flex-col bg-surface-2 p-5">
            <span className="text-xs font-semibold text-good">답</span>
            <div className="flex flex-1 items-center overflow-y-auto whitespace-pre-wrap text-[15px] leading-relaxed">
              {current.back}
            </div>
          </div>
        </div>
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn" disabled={!flipped || busy} onClick={() => answer("again")}>
          ← 몰랐어요
        </button>
        <button className="btn btn-primary" disabled={!flipped || busy} onClick={() => answer("know")}>
          알았어요 →
        </button>
      </div>
    </div>
  );
}
