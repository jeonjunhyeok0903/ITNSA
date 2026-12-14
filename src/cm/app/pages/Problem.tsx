/** 문제 화면: 설명 + 모드 선택. 실제 훈련은 Drill / Exam / GuiQuiz */
import { useState } from "react";
import type { Mode, Problem } from "@/cm/core/types";
import { trackInfo } from "@/cm/modules";
import Drill from "../train/Drill";
import Exam from "../train/Exam";
import GuiQuiz from "../train/GuiQuiz";
import { LEVEL, MODE_LABEL } from "./Track";

const MODES: Mode[] = ["follow", "blank", "exam"];

export default function ProblemPage({ problem, problems, mode: raw }: { problem: Problem; problems: Problem[]; mode?: string }) {
  const mode = MODES.includes(raw as Mode) ? (raw as Mode) : "follow";
  const info = trackInfo(problem.track)!;
  const [run, setRun] = useState(0);
  const next = MODES[MODES.indexOf(mode) + 1];
  const key = `${mode}-${run}`;
  const restart = () => setRun((n) => n + 1);
  const common = { problem, onRestart: restart, nextHref: next && `#/p/${encodeURIComponent(problem.id)}/${next}`, nextLabel: next && MODE_LABEL[next] };

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-5 py-2.5">
        <a className="text-sm text-muted hover:text-ink" href={`#/track/${problem.track}`}>
          ← {info.label}
        </a>
        <h1 className="font-bold">{problem.title}</h1>
        {problem.level && <span className="text-xs text-muted">{LEVEL[problem.level]}</span>}
        <nav className="ml-auto flex rounded-lg bg-surface-2 p-0.5" aria-label="훈련 방식">
          {MODES.map((m) => (
            <a
              key={m}
              href={`#/p/${encodeURIComponent(problem.id)}/${m}`}
              aria-current={m === mode ? "page" : undefined}
              className={`rounded-md px-3.5 py-1.5 text-[13px] font-semibold ${m === mode ? "bg-surface text-accent shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {MODE_LABEL[m]}
            </a>
          ))}
        </nav>
      </header>
      {problem.type === "gui" ? <GuiQuiz key={key} mode={mode} pool={problems} {...common} /> : mode === "exam" ? <Exam key={key} {...common} /> : <Drill key={key} mode={mode} {...common} />}
    </div>
  );
}
