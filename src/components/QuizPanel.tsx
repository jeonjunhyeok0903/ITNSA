"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft";
import Icon from "./Icon";
import type { Flashcard, Quiz, QuizQuestion, Verdict } from "@/lib/types";

/** Figma: Verdict Badge */
const VERDICT: Record<Verdict, { label: string; cls: string }> = {
  correct: { label: "정답", cls: "bg-good-soft text-good" },
  partial: { label: "부분 정답", cls: "bg-warn-soft text-warn" },
  incorrect: { label: "오답", cls: "bg-bad-soft text-bad" },
};

export default function QuizPanel({
  sessionId,
  topic,
  quizzes,
  setQuizzes,
  canGenerate,
  onCardAdded,
}: {
  sessionId: string;
  topic: string;
  quizzes: Quiz[];
  setQuizzes: (fn: (q: Quiz[]) => Quiz[]) => void;
  canGenerate: boolean;
  onCardAdded: (card: Flashcard) => void;
}) {
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState<"gen" | "grade" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState<string | null>(quizzes[0]?.id ?? null);
  const active = quizzes.find((q) => q.id === activeId) ?? null;
  const round = active ? quizzes.length - quizzes.indexOf(active) : 0;
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  // 임시저장: 채점 전 답안을 이 기기에 저장해 두고, 퀴즈를 다시 열면 되살린다
  useEffect(() => {
    setAnswers(activeId ? (loadDraft<Record<string, string>>(`quiz:${activeId}`) ?? {}) : {});
    setSavedAt(null);
  }, [activeId]);
  function changeAnswer(qid: string, v: string) {
    const next = { ...answers, [qid]: v };
    setAnswers(next);
    if (activeId) {
      saveDraft(`quiz:${activeId}`, next);
      setSavedAt(new Date());
    }
  }

  async function generate() {
    setBusy("gen");
    setError(null);
    try {
      const { quiz } = await api<{ quiz: Quiz }>("/api/quiz", { method: "POST", body: { sessionId, count } });
      setQuizzes((q) => [quiz, ...q]);
      setActiveId(quiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function grade() {
    if (!active) return;
    const unanswered = active.questions.filter((q) => !answers[q.id]?.trim()).length;
    if (unanswered > 0 && !confirm(`아직 ${unanswered}문제를 안 풀었어요. 이대로 채점할까요? (빈 답안은 0점)`)) return;
    setBusy("grade");
    setError(null);
    try {
      const { quiz } = await api<{ quiz: Quiz }>(`/api/quiz/${active.id}`, { method: "POST", body: { answers } });
      setQuizzes((qs) => qs.map((q) => (q.id === quiz.id ? quiz : q)));
      clearDraft(`quiz:${quiz.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const counts = active?.gradedAt
    ? (["correct", "partial", "incorrect"] as Verdict[]).map((v) => active.questions.filter((q) => q.grading?.verdict === v).length)
    : null;

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 py-7 sm:px-6 lg:py-10">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <p className="text-[13px] font-medium text-muted">
            {topic} · ② 퀴즈{active ? ` · ${round}회차` : ""}
          </p>
          <h2 className="mt-1 text-[26px] font-bold tracking-tight">{active?.gradedAt ? "채점 결과" : "서술형 퀴즈"}</h2>
        </div>
        <select
          className="rounded-xl border border-line bg-surface px-3 py-2 text-sm"
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
          aria-label="문제 수"
        >
          {[3, 5, 7, 10].map((n) => (
            <option key={n} value={n}>{n}문제</option>
          ))}
        </select>
        <button className="btn btn-primary" disabled={!!busy || !canGenerate} onClick={generate}>
          <Icon name="sparkles" size={16} />
          {busy === "gen" ? "출제 중…" : "새 퀴즈"}
        </button>
      </div>

      {!canGenerate && (
        <div className="card p-6 text-center text-sm text-muted">학습 탭에서 먼저 공부하면, 그 내용으로 서술형 문제를 내 드려요.</div>
      )}

      {quizzes.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {quizzes.map((q, i) => (
            <button
              key={q.id}
              className={`rounded-full px-3 py-1 text-xs font-medium ${q.id === activeId ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted hover:text-ink"}`}
              onClick={() => {
                setActiveId(q.id);
              }}
            >
              {quizzes.length - i}회차 · {q.gradedAt ? `${q.score}점` : "미채점"}
            </button>
          ))}
        </div>
      )}

      {error && <div className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">{error}</div>}

      {busy === "gen" && (
        <div className="card flex items-center justify-center gap-2 p-10 text-sm text-muted">
          <span className="dots"><span /><span /><span /></span> 학습 내용을 바탕으로 문제를 만드는 중
        </div>
      )}

      {active && busy !== "gen" && (
        <>
          {/* Figma: Score card */}
          {active.gradedAt && counts && (
            <div className="card flex items-center gap-5 p-5 sm:px-6">
              <div className="grid h-[88px] w-[88px] shrink-0 place-items-center rounded-full bg-accent-soft text-[28px] font-bold tabular-nums text-accent">
                {active.score}
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-[15px] font-medium">
                  평균 {active.score}점 · 정답 {counts[0]} · 부분 정답 {counts[1]} · 오답 {counts[2]}
                </p>
                {active.overallFeedback && <p className="text-[15px] leading-relaxed text-muted">{active.overallFeedback}</p>}
              </div>
            </div>
          )}

          {!active.gradedAt && (
            <p className="-mb-2 text-sm text-muted">
              모든 문제는 서술형이에요. 핵심 용어, 동작 과정, 이유를 문장으로 설명해 보세요.{" "}
              <span className="text-xs">
                {savedAt
                  ? `✓ 임시저장됨 ${savedAt.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`
                  : "쓰는 답안은 자동으로 임시저장돼요."}
              </span>
            </p>
          )}

          <ol className="flex flex-col gap-4">
            {active.questions.map((q, i) => (
              <QuestionCard
                key={q.id}
                index={i}
                q={q}
                graded={!!active.gradedAt}
                value={answers[q.id] ?? ""}
                onChange={(v) => changeAnswer(q.id, v)}
                sessionId={sessionId}
                onCardAdded={onCardAdded}
              />
            ))}
          </ol>

          {!active.gradedAt && (
            <button className="btn btn-primary self-end px-6 py-3" disabled={!!busy} onClick={grade}>
              {busy === "grade" ? "채점 중…" : "제출하고 채점받기"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function QuestionCard({
  index,
  q,
  graded,
  value,
  onChange,
  sessionId,
  onCardAdded,
}: {
  index: number;
  q: QuizQuestion;
  graded: boolean;
  value: string;
  onChange: (v: string) => void;
  sessionId: string;
  onCardAdded: (card: Flashcard) => void;
}) {
  const [added, setAdded] = useState(false);
  const g = q.grading;

  async function addToCards() {
    const { cards } = await api<{ cards: Flashcard[] }>("/api/flashcards", {
      method: "POST",
      body: { sessionId, front: q.question, back: q.modelAnswer, source: "quiz" },
    });
    cards.forEach(onCardAdded);
    setAdded(true);
  }

  return (
    <li className="card flex flex-col gap-3 p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-bold text-muted">{index + 1}</span>
        <p className="flex-1 text-base font-bold leading-relaxed">{q.question}</p>
        {g && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[13px] font-medium ${VERDICT[g.verdict].cls}`}>
            {VERDICT[g.verdict].label} · {g.score}
          </span>
        )}
      </div>

      {!graded ? (
        <textarea
          className="input min-h-36 leading-relaxed"
          placeholder="문장으로 자세히 설명해 보세요."
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <div className="flex flex-col gap-2.5 text-[15px] leading-relaxed">
          <Section title="내 답안">
            <p className="whitespace-pre-wrap">{q.userAnswer || "(미작성)"}</p>
          </Section>
          {g?.feedback && (
            <Section title="잘한 점" tone="good">
              <p>{g.feedback}</p>
            </Section>
          )}
          {g?.whyWrong && (
            <Section title="왜 틀렸을까?" tone="bad">
              <p className="whitespace-pre-wrap">{g.whyWrong}</p>
              {g.missingPoints.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-sm">
                  {g.missingPoints.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          <Section title="모범 답안" tone="accent">
            <p className="whitespace-pre-wrap">{q.modelAnswer}</p>
          </Section>
          {g && g.verdict !== "correct" && (
            <button className="btn btn-sm self-start" disabled={added} onClick={addToCards}>
              {added ? "✓ 플래시카드에 추가됨" : "이 문제를 플래시카드로 추가"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Section({ title, tone, children }: { title: string; tone?: "good" | "bad" | "accent"; children: React.ReactNode }) {
  const cls = tone === "good" ? "bg-good-soft" : tone === "bad" ? "bg-bad-soft" : tone === "accent" ? "bg-accent-soft" : "bg-surface-2";
  const titleCls = tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : tone === "accent" ? "text-accent" : "text-muted";
  return (
    <div className={`rounded-xl px-4 py-3 ${cls}`}>
      <p className={`mb-1 text-[13px] font-medium ${titleCls}`}>{title}</p>
      {children}
    </div>
  );
}
