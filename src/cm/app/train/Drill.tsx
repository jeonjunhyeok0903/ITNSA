/** 따라치기·빈칸 훈련 */
import { useEffect, useMemo, useRef, useState } from "react";
import { BLANK_LABEL, makeBlanks, type BlankLevel, type BlankToken } from "@/cm/core/blanks";
import { DrillSession } from "@/cm/core/drill";
import { isTrivial } from "@/cm/core/engine";
import { addWrong, markRight } from "@/cm/core/notes";
import { recordProgress } from "@/cm/core/progress";
import type { Problem } from "@/cm/core/types";
import Terminal, { type Intercept, type TerminalHandle } from "@/cm/core/ui/Terminal";
import { makeSim } from "@/cm/modules";
import Rich from "../Rich";
import { mmss } from "../store";

export interface TrainProps {
  problem: Problem;
  onRestart(): void;
  nextHref?: string;
  nextLabel?: string;
}

/** 글자 수만큼 밑줄로 가린 줄 */
export function Masked({ tokens }: { tokens: BlankToken[] }) {
  return (
    <>
      {tokens.map((t, i) =>
        t.hidden ? (
          <span key={i} className="rounded bg-accent-soft px-1 text-accent" aria-label="빈칸">
            {"_".repeat(Math.max(3, Math.min(t.text.length, 12)))}
          </span>
        ) : (
          <span key={i}>{t.text}</span>
        ),
      )}
    </>
  );
}

const LEVEL_KEY = "cm:blank-level";
const readLevel = (): BlankLevel => {
  try {
    const n = Number(localStorage.getItem(LEVEL_KEY));
    return n === 1 || n === 3 ? n : 2;
  } catch {
    return 2;
  }
};

export default function Drill({ problem, mode, onRestart, nextHref, nextLabel }: TrainProps & { mode: "follow" | "blank" }) {
  const [level, setLevel] = useState<BlankLevel>(readLevel);
  const drill = useMemo(() => new DrillSession(problem, makeSim), [problem]);
  const masks = useMemo(() => drill.items.map((i) => makeBlanks(i.text, level)), [drill, level]);
  const [, refresh] = useState(0);
  const [reveal, setReveal] = useState(false);
  const [result, setResult] = useState<{ percent: number; seconds: number } | null>(null);
  const started = useRef(Date.now());
  const term = useRef<TerminalHandle>(null);
  const current = useRef<HTMLLIElement>(null);
  const item = drill.item;

  useEffect(() => void current.current?.scrollIntoView({ block: "nearest" }), [drill.index]);

  const noteOf = (i: number) => ({ problemId: problem.id, index: i, text: drill.items[i].text });
  const miss = (got?: string) => {
    const it = drill.item!;
    if (!drill.missed.has(it.index) || got !== undefined) addWrong([{ ...noteOf(it.index), context: it.file ?? drill.sim.prompt(), got }]);
    drill.missed.add(it.index);
  };

  const submit = (line: string): Intercept | null => {
    if (drill.done) return null;
    const at = drill.index;
    const first = !drill.missed.has(at);
    const r = drill.submit(line);
    if (r.kind === "wrong") {
      if (first) addWrong([{ ...noteOf(at), context: drill.item!.file ?? drill.sim.prompt(), got: line }]);
      setReveal(true);
      return { output: "✗ 정답과 달라요. 왼쪽을 보고 다시 입력하세요.", style: "bad" };
    }
    if (r.kind === "right") {
      setReveal(false);
      if (first) markRight(noteOf(at));
      if (drill.done) {
        const percent = Math.round(((drill.total - drill.missed.size) / drill.total) * 100);
        const seconds = Math.round((Date.now() - started.current) / 1000);
        recordProgress(problem.id, mode, percent, seconds);
        setResult({ percent, seconds });
      }
    }
    return { output: r.output };
  };

  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col">
      <section className="flex w-[400px] shrink-0 flex-col border-r border-line max-lg:max-h-[45%] max-lg:w-full max-lg:border-r-0 max-lg:border-b">
        <details className="border-b border-line px-5 py-3" open={mode === "blank"}>
          <summary className="cursor-pointer text-sm font-bold">문제 설명</summary>
          <Rich text={problem.description} className="mt-2 max-h-[32vh] overflow-y-auto" />
        </details>
        <div className="flex items-center gap-3 px-5 py-2.5">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={drill.finished} aria-valuemax={drill.total} aria-label="진행">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(drill.finished / drill.total) * 100}%` }} />
          </div>
          <span className="text-xs text-muted tabular-nums">
            {drill.finished}/{drill.total}
          </span>
          {mode === "blank" && (
            <select
              className="input !w-auto !px-2 !py-1 !text-xs"
              aria-label="가리는 정도"
              value={level}
              onChange={(e) => {
                const n = Number(e.target.value) as BlankLevel;
                setLevel(n);
                try {
                  localStorage.setItem(LEVEL_KEY, String(n));
                } catch {
                  // 저장이 안 돼도 이번 훈련에는 적용된다
                }
                term.current?.focus();
              }}
            >
              {([1, 2, 3] as BlankLevel[]).map((n) => (
                <option key={n} value={n}>
                  {BLANK_LABEL[n]}
                </option>
              ))}
            </select>
          )}
        </div>
        <ol className="code min-h-0 flex-1 overflow-y-auto px-3 pb-4 text-[13px]">
          {drill.items.map((it, i) => {
            const state = i < drill.index ? "done" : i === drill.index && item ? "now" : "todo";
            const hidden = mode === "blank" && state !== "done" && !(state === "now" && reveal);
            const header = it.kind === "file" && it.line === 1;
            return (
              <li key={i} ref={state === "now" ? current : undefined}>
                {header && <p className="mt-2 px-2 font-sans text-xs font-bold text-accent">{it.file}{it.append ? " (끝에 추가)" : ""}</p>}
                <div
                  className={`rounded-md px-2 py-1 break-all whitespace-pre-wrap ${
                    state === "now" ? "bg-surface text-[14px] font-semibold shadow-[inset_3px_0_0_var(--accent)] outline outline-line" : state === "done" ? (drill.missed.has(i) ? "text-bad" : "text-muted") : "text-muted opacity-70"
                  }`}
                >
                  {!it.text.trim() ? <span className="font-sans text-xs text-muted">{it.kind === "cmd" ? "(Enter만 누르기)" : " "}</span> : hidden && !isTrivial(it) ? <Masked tokens={masks[i]} /> : it.text}
                </div>
              </li>
            );
          })}
        </ol>
        {item && mode === "blank" && (
          <div className="border-t border-line px-5 py-2.5">
            <button
              className="btn btn-sm"
              disabled={reveal}
              onClick={() => {
                miss();
                setReveal(true);
                term.current?.focus();
              }}
            >
              정답 보기
            </button>
            <span className="ml-3 text-xs text-muted">정답을 보면 오답 노트에 남습니다.</span>
          </div>
        )}
      </section>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {result && (
          <div className="flex flex-wrap items-center gap-3 border-b border-line bg-good-soft px-5 py-3" role="status">
            <p className="text-sm">
              <b>끝까지 입력했습니다.</b> 한 번에 맞힌 줄 {result.percent}% · {mmss(result.seconds)}
              {drill.missed.size > 0 && ` · 틀린 줄 ${drill.missed.size}개는 오답 노트에 있습니다`}
            </p>
            <div className="ml-auto flex gap-2">
              <button className="btn btn-sm" onClick={onRestart}>
                다시 하기
              </button>
              {nextHref && (
                <a className="btn btn-primary btn-sm" href={nextHref}>
                  다음: {nextLabel}
                </a>
              )}
            </div>
          </div>
        )}
        <Terminal ref={term} sim={drill.sim} prompt={() => drill.filePrompt} onSubmit={submit} onChange={() => refresh((n) => n + 1)} className="min-h-0 flex-1" />
      </section>
    </div>
  );
}
