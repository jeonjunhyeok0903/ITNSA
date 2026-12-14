/** 실전(백지): 설명만 보고 자유롭게 설정 → 채점 */
import { useEffect, useMemo, useRef, useState } from "react";
import { grade, startSim, type GradeResult, type LineStatus } from "@/cm/core/engine";
import { addWrong, markRight } from "@/cm/core/notes";
import { recordProgress } from "@/cm/core/progress";
import Terminal, { type TerminalHandle } from "@/cm/core/ui/Terminal";
import { makeSim } from "@/cm/modules";
import Rich from "../Rich";
import SimTools from "../SimTools";
import { mmss } from "../store";
import type { TrainProps } from "./Drill";

export default function Exam({ problem, onRestart }: TrainProps) {
  const sim = useMemo(() => startSim(problem, makeSim), [problem]);
  const [started, setStarted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [hints, setHints] = useState(0);
  const [, refresh] = useState(0);
  const startAt = useRef(0);
  const term = useRef<TerminalHandle>(null);
  const limit = problem.timeLimit;
  const running = started && !result;

  // 첫 입력부터 시간을 잰다
  const begin = () => {
    if (started) return;
    startAt.current = Date.now();
    setStarted(true);
  };
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setSeconds((Date.now() - startAt.current) / 1000), 500);
    return () => clearInterval(t);
  }, [running]);
  // 푸는 중에 탭이 닫히는 실수(vim에서 Ctrl+W 등)를 막는다
  useEffect(() => {
    if (!running) return;
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [running]);

  const check = () => {
    sim.settle(null);
    const r = grade(problem, makeSim, sim);
    const time = started ? Math.round((Date.now() - startAt.current) / 1000) : 0;
    recordProgress(problem.id, "exam", r.total ? Math.round((r.score / r.total) * 100) : 0, time);
    const note = (l: GradeResult["lines"][number]) => ({ problemId: problem.id, index: l.item.index, text: l.item.text });
    addWrong(r.lines.filter((l) => l.status !== "ok" && l.status !== "none").map((l) => ({ ...note(l), context: l.group, got: l.got })));
    r.lines.filter((l) => l.status === "ok").forEach((l) => markRight(note(l)));
    setSeconds(time);
    setResult(r);
  };

  const over = limit !== undefined && seconds > limit;
  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col">
      <section className="flex w-[400px] shrink-0 flex-col border-r border-line max-lg:max-h-[50%] max-lg:w-full max-lg:border-r-0 max-lg:border-b">
        <div className="flex items-center gap-2 border-b border-line px-5 py-3">
          <p className={`mr-auto text-xl font-bold tabular-nums ${over ? "text-bad" : ""}`} role="timer">
            {mmss(seconds)}
            {limit && <span className="ml-1 text-sm font-medium text-muted">/ {mmss(limit)}</span>}
          </p>
          <button className="btn btn-sm" onClick={onRestart}>
            처음부터
          </button>
          {result ? (
            <button
              className="btn btn-sm"
              onClick={() => {
                setResult(null);
                startAt.current = Date.now() - seconds * 1000;
                term.current?.focus();
              }}
            >
              이어서 고치기
            </button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={check}>
              채점
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {result ? (
            <Result result={result} />
          ) : (
            <>
              <Rich text={problem.description} />
              {problem.hints && problem.hints.length > 0 && (
                <div className="mt-5 text-sm">
                  <ul className="flex flex-col gap-1.5">
                    {problem.hints.slice(0, hints).map((h) => (
                      <li key={h} className="rounded-lg bg-warn-soft px-3 py-2">
                        {h}
                      </li>
                    ))}
                  </ul>
                  {hints < problem.hints.length && (
                    <button className="mt-2 text-muted underline underline-offset-2 hover:text-ink" onClick={() => setHints((n) => n + 1)}>
                      힌트 보기 ({hints}/{problem.hints.length})
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {"addDisk" in sim && (
          <div className="flex justify-end border-b border-line px-3 py-1.5">
            <SimTools sim={sim} onChange={() => refresh((n) => n + 1)} onMessage={(t) => term.current?.print(t, "info")} />
          </div>
        )}
        <Terminal
          ref={term}
          sim={sim}
          className="min-h-0 flex-1"
          onSubmit={() => {
            begin();
            return null;
          }}
          onChange={() => refresh((n) => n + 1)}
        />
      </section>
    </div>
  );
}

const STATUS: Record<Exclude<LineStatus, "none">, { mark: string; label: string; cls: string }> = {
  ok: { mark: "✓", label: "맞음", cls: "text-good" },
  missing: { mark: "−", label: "빠짐", cls: "text-bad" },
  wrong: { mark: "✗", label: "값이 다름", cls: "text-bad" },
  order: { mark: "↕", label: "순서가 다름", cls: "text-warn" },
};

function Result({ result }: { result: GradeResult }) {
  const [all, setAll] = useState(false);
  const bad = result.lines.filter((l) => l.status !== "ok" && l.status !== "none");
  const shown = all ? result.lines.filter((l) => l.status !== "none" || l.item.text.trim()) : bad;
  const percent = result.total ? Math.round((result.score / result.total) * 100) : 0;
  return (
    <div>
      <p className="text-3xl font-bold tabular-nums">
        {percent}점{" "}
        <span className="text-base font-medium text-muted">
          {result.score}/{result.total}줄
        </span>
      </p>
      {bad.length === 0 ? <p className="mt-1 text-sm text-good">모든 설정이 정답과 같습니다.</p> : <p className="mt-1 text-sm text-muted">틀린 {bad.length}줄을 오답 노트에 넣었습니다.</p>}
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> 정답 전체 보기
      </label>
      <ul className="mt-2 flex flex-col text-[13px]">
        {shown.map((l, i) => {
          const s = l.status === "none" ? null : STATUS[l.status];
          const head = l.group && l.group !== shown[i - 1]?.group && l.status !== "none";
          return (
            <li key={l.item.index}>
              {head && <p className="mt-2 text-xs text-muted">{l.group}</p>}
              <div className="flex gap-2 py-0.5">
                <span className={`w-4 shrink-0 text-center font-bold ${s?.cls ?? ""}`} title={s?.label} aria-label={s?.label}>
                  {s?.mark ?? ""}
                </span>
                <div className="min-w-0">
                  <p className={`code break-all whitespace-pre-wrap ${s ? "" : "text-muted"}`}>{l.item.text}</p>
                  {l.got && (
                    <p className="text-xs text-muted">
                      입력한 값: <span className="code text-bad">{l.got}</span>
                    </p>
                  )}
                  {l.lacks && (
                    <p className="text-xs text-muted">
                      빠진 설정: <span className="code text-bad">{l.lacks.slice(0, 4).join(" · ")}</span>
                      {l.lacks.length > 4 && ` 외 ${l.lacks.length - 4}개`}
                    </p>
                  )}
                  {l.status === "order" && <p className="text-xs text-warn">줄은 맞지만 앞뒤 순서가 정답과 다릅니다.</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {result.extra.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted">정답에 없는 설정 {result.extra.length}개 (감점 없음)</summary>
          <ul className="code mt-1 text-[13px] text-muted">
            {result.extra.map((f) => (
              <li key={f.key} className="break-all">
                {f.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
