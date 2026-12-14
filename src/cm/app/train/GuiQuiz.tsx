/** GUI 클릭 순서 훈련. 따라치기는 정답을 보여주고, 빈칸은 바로 맞았는지 알려주고, 실전은 끝에 채점한다 */
import { useEffect, useMemo, useRef, useState } from "react";
import { guiAnswer, guiChoices, guiScreen, guiText, sameGui } from "@/cm/core/gui";
import { addWrong, markRight } from "@/cm/core/notes";
import { recordProgress } from "@/cm/core/progress";
import type { Mode, Problem } from "@/cm/core/types";
import Rich from "../Rich";
import { mmss } from "../store";
import type { TrainProps } from "./Drill";

export default function GuiQuiz({ problem, mode, pool, onRestart, nextHref, nextLabel }: TrainProps & { mode: Mode; pool: Problem[] }) {
  const steps = problem.gui ?? [];
  const choices = useMemo(() => (problem.gui ?? []).map((_, i) => guiChoices(problem, i, pool)), [problem, pool]);
  const [index, setIndex] = useState(0);
  const [bad, setBad] = useState<Record<number, string>>({});
  const [tried, setTried] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [seconds, setSeconds] = useState(0);
  const started = useRef(Date.now());
  const current = useRef<HTMLLIElement>(null);
  const step = steps[index];
  const done = !step;
  const screen = guiScreen(problem, index);
  const limit = mode === "exam" ? problem.timeLimit : undefined;

  useEffect(() => void current.current?.scrollIntoView({ block: "nearest" }), [index]);
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setSeconds((Date.now() - started.current) / 1000), 500);
    return () => clearInterval(t);
  }, [done]);

  const answer = (got: string) => {
    if (!step || tried.includes(got)) return;
    const ok = sameGui(step, got);
    const note = { problemId: problem.id, index, text: guiText(step) };
    if (!ok && !(index in bad)) {
      addWrong([{ ...note, context: screen, got }]);
      setBad({ ...bad, [index]: got });
    }
    if (!ok && mode !== "exam") {
      setTried([...tried, got]);
      return;
    }
    if (ok && !(index in bad)) markRight(note);
    const missed = Object.keys(bad).length + (!ok && !(index in bad) ? 1 : 0);
    if (index + 1 === steps.length) {
      const time = Math.round((Date.now() - started.current) / 1000);
      setSeconds(time);
      recordProgress(problem.id, mode, Math.round(((steps.length - missed) / steps.length) * 100), time);
    }
    setIndex(index + 1);
    setTried([]);
    setValue("");
  };

  // 숫자 키로 보기 고르기
  useEffect(() => {
    if (step?.click === undefined) return;
    const key = (e: KeyboardEvent) => {
      const c = choices[index][Number(e.key) - 1];
      if (!c || e.ctrlKey || e.altKey || e.metaKey) return;
      // 다음 단계가 입력 칸이면 이 숫자가 그 칸에 찍히지 않게 한다
      e.preventDefault();
      answer(c);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const missed = Object.keys(bad).length;
  const percent = Math.round(((steps.length - missed) / Math.max(1, steps.length)) * 100);
  const showText = (i: number) => mode === "follow" || i < index;

  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col">
      <section className="flex w-[400px] shrink-0 flex-col border-r border-line max-lg:max-h-[40%] max-lg:w-full max-lg:border-r-0 max-lg:border-b">
        <div className="max-h-[40%] overflow-y-auto border-b border-line px-5 py-3">
          <Rich text={problem.description} />
        </div>
        <div className="flex items-center gap-3 px-5 py-2.5">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={index} aria-valuemax={steps.length} aria-label="진행">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(index / steps.length) * 100}%` }} />
          </div>
          <span className="text-xs text-muted tabular-nums">
            {index}/{steps.length}
          </span>
          {mode === "exam" && (
            <span className={`text-sm font-bold tabular-nums ${limit && seconds > limit ? "text-bad" : ""}`} role="timer">
              {mmss(seconds)}
              {limit && <span className="font-medium text-muted"> / {mmss(limit)}</span>}
            </span>
          )}
        </div>
        <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 text-sm">
          {steps.map((s, i) => {
            const now = i === index;
            const graded = i < index && (mode !== "exam" || done);
            return (
              <li key={i} ref={now ? current : undefined} className={`flex gap-2.5 rounded-md px-2 py-1 ${now ? "bg-surface font-semibold shadow-[inset_3px_0_0_var(--accent)] outline outline-line" : i > index ? "text-muted" : ""}`}>
                <span className="w-5 shrink-0 text-right text-muted tabular-nums">{i + 1}</span>
                <span className="min-w-0">
                  {mode === "exam" && i < index && !done ? "답함" : showText(i) ? guiText(s) : "?"}
                  {graded && (i in bad ? <span className="ml-1.5 text-xs text-bad">✗ {bad[i]}</span> : <span className="ml-1.5 text-xs text-good">✓</span>)}
                  {s.note && showText(i) && (mode !== "exam" || done) && <span className="block text-xs font-normal text-muted">{s.note}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-y-auto bg-surface-2 p-8 max-md:p-4">
        {done ? (
          <div className="card mt-8 w-full max-w-lg p-8 text-center" role="status">
            <p className="text-3xl font-bold tabular-nums">
              {percent}점{" "}
              <span className="text-base font-medium text-muted">
                {steps.length - missed}/{steps.length}단계
              </span>
            </p>
            <p className="mt-2 text-sm text-muted">
              {mmss(seconds)} · {missed ? `틀린 ${missed}단계를 오답 노트에 넣었습니다.` : "모든 순서를 맞혔습니다."}
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <button className="btn" onClick={onRestart}>
                다시 하기
              </button>
              {nextHref && (
                <a className="btn btn-primary" href={nextHref}>
                  다음: {nextLabel}
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="card mt-4 w-full max-w-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
              <h2 className="text-sm font-bold">{screen}</h2>
              <span className="text-xs tracking-[0.4em] text-muted" aria-hidden>
                ─□✕
              </span>
            </div>
            {step.click !== undefined ? (
              <div className="p-5">
                <p className="mb-3 text-sm text-muted">{mode === "follow" ? "표시된 항목을 누르세요." : "다음에 누를 항목은?"} 숫자 키로도 고를 수 있습니다.</p>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {choices[index].map((c, i) => {
                    const right = sameGui(step, c);
                    const wrong = tried.includes(c);
                    const hint = right && (mode === "follow" || tried.length > 0);
                    return (
                      <li key={c}>
                        <button
                          className={`flex w-full items-center gap-3 rounded-lg border px-3.5 py-3 text-left text-sm ${wrong ? "border-bad text-bad line-through" : hint ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface hover:border-accent"}`}
                          disabled={wrong}
                          onClick={() => answer(c)}
                        >
                          <span className="text-xs text-muted tabular-nums">{i + 1}</span>
                          {c}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <form
                className="p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (value.trim()) answer(value);
                }}
              >
                <label className="text-sm font-semibold" htmlFor="gui-value">
                  {step.field ?? "값"}
                </label>
                <div className="mt-2 flex gap-2">
                  <input id="gui-value" key={index} className="input code" autoFocus autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} />
                  <button className="btn btn-primary" type="submit">
                    입력
                  </button>
                </div>
                {(mode === "follow" || tried.length > 0) && (
                  <p className="mt-3 text-sm">
                    <span className="text-muted">정답</span> <span className="code font-semibold text-accent">{guiAnswer(step)}</span>
                  </p>
                )}
              </form>
            )}
            {tried.length > 0 && (
              <p className="border-t border-line px-5 py-3 text-sm text-bad" role="status">
                ✗ 정답과 달라요. 표시된 정답을 {step.click !== undefined ? "누르세요" : "입력하세요"}.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
