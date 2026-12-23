"use client";
import Inline from "./Inline";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Flashcard } from "@/lib/types";

type PoolCard = Pick<Flashcard, "id" | "sessionId" | "back">;

/** 카드 id로 정해지는 섞기 (서버 화면과 브라우저 화면이 같게 — Math.random을 쓰지 않음) */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 1_000_000) / 1_000_000;
  };
}
function shuffle<T>(list: T[], rand: () => number) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 정답(뒷면) + 오답 보기 3개. AI 함정 보기가 없으면 다른 카드의 답에서 고르되,
 * 길이로 정답이 티 나지 않게 정답과 길이가 가장 비슷한 것부터 (같은 주제 우선)
 */
function buildChoices(card: Flashcard, pool: PoolCard[], round: number): string[] {
  const rand = seeded(`${card.id}:${round}`);
  const wrong = [...(card.distractors ?? [])];
  if (wrong.length < 3) {
    const len = card.back.length;
    const byLength = (list: PoolCard[]) =>
      shuffle(list, rand).sort((a, b) => Math.abs(a.back.length - len) - Math.abs(b.back.length - len));
    const others = pool.filter((p) => p.id !== card.id && p.back.trim() && p.back !== card.back);
    const same = byLength(others.filter((p) => p.sessionId === card.sessionId));
    const rest = byLength(others.filter((p) => p.sessionId !== card.sessionId));
    for (const p of [...same, ...rest]) {
      if (wrong.length >= 3) break;
      if (!wrong.includes(p.back)) wrong.push(p.back);
    }
  }
  return shuffle([card.back, ...wrong.slice(0, 3)], rand);
}

/** 플래시카드 복습: 4지선다로 답을 고르고 (보기가 부족하면 카드 뒤집기), 간격 반복으로 다음 복습일을 정한다 */
export default function ReviewDeck({
  cards,
  pool,
  onUpdated,
  onDone,
  compact = false,
}: {
  cards: (Flashcard & { topic?: string })[];
  /** 오답 보기를 고를 카드들 (없으면 cards) */
  pool?: PoolCard[];
  onUpdated?: (card: Flashcard) => void;
  onDone?: () => void;
  compact?: boolean;
}) {
  const [queue, setQueue] = useState(cards);
  const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [stats, setStats] = useState({ know: 0, again: 0 });
  const [busy, setBusy] = useState(false);
  const current = queue[0];
  const rootRef = useRef<HTMLDivElement>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const pickedRef = useRef<number | null>(null);
  pickedRef.current = picked;

  // 함정 보기가 없는 예전 카드는 복습을 열 때 AI로 한 번 만들어 둔다 (다음부터는 저장된 보기를 씀)
  const [filling, setFilling] = useState(false);
  useEffect(() => {
    const ids = cards.filter((c) => (c.distractors?.length ?? 0) < 3).map((c) => c.id).slice(0, 24);
    if (!ids.length) return;
    let alive = true;
    setFilling(true);
    api<{ distractors: Record<string, string[]> }>("/api/flashcards/distractors", { method: "POST", body: { ids } })
      .then(({ distractors }) => {
        if (!alive) return;
        setQueue((q) =>
          q.map((c, i) =>
            distractors[c.id] && !(i === 0 && pickedRef.current !== null) ? { ...c, distractors: distractors[c.id] } : c,
          ),
        );
      })
      .catch(() => {})
      .finally(() => alive && setFilling(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choices = useMemo(
    () => (current ? buildChoices(current, pool ?? cards, round) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current?.id, round, current?.distractors?.length],
  );
  /** 이 카드의 함정 보기를 아직 만드는 중 (잠깐 기다렸다가 보여 준다) */
  const waiting = filling && picked === null && (current?.distractors?.length ?? 0) < 3;
  const multiple = choices.length >= 2;
  const answered = multiple ? picked !== null : flipped;
  const correct = picked !== null && choices[picked] === current?.back;

  /** 결과를 서버에 기록 (객관식은 고르는 순간, 뒤집기는 버튼으로) */
  async function record(result: "know" | "again") {
    if (!current) return;
    setBusy(true);
    setSaveError(null);
    try {
      const { card } = await api<{ card: Flashcard }>(`/api/flashcards/${current.id}`, { method: "PATCH", body: { result } });
      onUpdated?.(card);
      setStats((s) => ({ ...s, [result]: s[result] + 1 }));
    } catch (err) {
      setSaveError(`기록을 저장하지 못했어요: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function next(result: "know" | "again") {
    // 틀린 카드는 이번 복습 세트 뒤로 다시 보내기 (보기 순서도 바꿔서)
    setQueue((q) => (result === "again" ? [...q.slice(1), q[0]] : q.slice(1)));
    setRound((r) => r + 1);
    setPicked(null);
    setFlipped(false);
  }

  async function choose(i: number) {
    if (picked !== null || busy || !current) return;
    setPicked(i);
    await record(choices[i] === current.back ? "know" : "again").catch(() => {});
  }

  async function flipAnswer(result: "know" | "again") {
    if (busy) return;
    try {
      await record(result);
    } catch {
      return; // 저장에 실패하면 같은 카드에 남는다
    }
    next(result);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      // 다른 탭에 가려져 있거나 Ctrl+숫자 같은 브라우저 단축키는 건드리지 않는다
      if (!rootRef.current?.getClientRects().length || e.ctrlKey || e.metaKey || e.altKey) return;
      if (multiple) {
        const n = Number(e.key);
        if (picked === null && !waiting && n >= 1 && n <= choices.length) choose(n - 1);
        else if (picked !== null && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) {
          e.preventDefault();
          if (!busy) next(correct ? "know" : "again");
        }
      } else if (e.key === " ") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && e.key === "ArrowRight") flipAnswer("know");
      else if (flipped && e.key === "ArrowLeft") flipAnswer("again");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!current) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-10 text-center">
        <div className="text-3xl">🎉</div>
        <p className="font-semibold">복습 완료!</p>
        <p className="text-sm text-muted">
          맞힘 {stats.know} · 틀림 {stats.again}
        </p>
        {onDone && (
          <button className="btn btn-sm" onClick={onDone}>
            돌아가기
          </button>
        )}
      </div>
    );
  }

  const header = (
    <div className="flex items-center justify-between text-xs text-muted">
      <span>남은 카드 {queue.length}장</span>
      <span>상자 {current.box}/5{current.topic ? ` · ${current.topic}` : ""}</span>
    </div>
  );

  // ── 보기가 부족할 때(카드 1장뿐 등): 카드 뒤집기 ──
  if (!multiple) {
    return (
      <div ref={rootRef} className="flex flex-col gap-3">
        {saveError && <p className="text-sm text-bad">{saveError}</p>}
        {header}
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
                <Inline text={current.front} />
              </div>
              <span className="text-center text-xs text-muted">눌러서 답 보기 (Space) · 카드가 더 있으면 객관식으로 나와요</span>
            </div>
            <div className="flip-face flip-back card flex flex-col bg-surface-2 p-5">
              <span className="text-xs font-semibold text-good">답</span>
              <div className="flex flex-1 items-center overflow-y-auto whitespace-pre-wrap text-[15px] leading-relaxed"><Inline text={current.back} /></div>
            </div>
          </div>
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn" disabled={!flipped || busy} onClick={() => flipAnswer("again")}>
            ← 몰랐어요
          </button>
          <button className="btn btn-primary" disabled={!flipped || busy} onClick={() => flipAnswer("know")}>
            알았어요 →
          </button>
        </div>
      </div>
    );
  }

  // ── 객관식 ──
  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {saveError && <p className="text-sm text-bad">{saveError}</p>}
      {header}
      <div className={`card flex flex-col gap-2 p-5 ${compact ? "" : "sm:p-6"}`}>
        <span className="text-xs font-semibold text-accent">질문</span>
        <p className={`font-semibold leading-snug ${compact ? "text-base" : "text-lg"}`}><Inline text={current.front} /></p>
      </div>
      {waiting ? (
        <div className="card flex items-center justify-center gap-2 p-8 text-sm text-muted">
          <span className="dots"><span /><span /><span /></span> 헷갈리는 보기를 만드는 중…
        </div>
      ) : (
      <ol className="flex flex-col gap-2" aria-label="보기">
        {choices.map((c, i) => {
          const isAnswer = c === current.back;
          const state =
            picked === null ? "idle" : isAnswer ? "answer" : i === picked ? "wrong" : "dim";
          const cls = {
            idle: "border-line hover:border-accent hover:bg-accent-soft",
            answer: "border-good bg-good-soft",
            wrong: "border-bad bg-bad-soft",
            dim: "border-line opacity-50",
          }[state];
          return (
            <li key={i}>
              <button
                type="button"
                disabled={picked !== null}
                onClick={() => choose(i)}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-[14px] leading-relaxed transition-colors ${cls}`}
              >
                <span
                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    state === "answer" ? "bg-good text-white" : state === "wrong" ? "bg-bad text-white" : "bg-surface-2 text-muted"
                  }`}
                >
                  {state === "answer" ? "✓" : state === "wrong" ? "✕" : i + 1}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap"><Inline text={c} /></span>
              </button>
            </li>
          );
        })}
      </ol>
      )}
      {answered ? (
        <div className="flex items-center gap-3">
          <p className={`mr-auto text-sm font-semibold ${correct ? "text-good" : "text-bad"}`}>
            {correct ? "정답이에요! 다음 복습은 더 나중에 나와요." : "아쉬워요. 초록색이 정답이에요 — 이 카드는 다시 나와요."}
          </p>
          <button className="btn btn-primary shrink-0" disabled={busy} onClick={() => next(correct ? "know" : "again")}>
            다음 →
          </button>
        </div>
      ) : (
        <p className="text-center text-xs text-muted">알맞은 답을 고르세요 (숫자키 1~{choices.length})</p>
      )}
    </div>
  );
}
