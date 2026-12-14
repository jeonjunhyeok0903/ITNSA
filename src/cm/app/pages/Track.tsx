import { useState } from "react";
import type { Mode, Problem } from "@/cm/core/types";
import type { TrackInfo } from "@/cm/modules";
import { mmss, useProgress } from "../store";

export const MODE_LABEL: Record<Mode, string> = { follow: "따라치기", blank: "빈칸", exam: "실전" };
export const LEVEL = ["", "쉬움", "보통", "어려움"];
const href = (p: Problem, mode: Mode) => `#/p/${encodeURIComponent(p.id)}/${mode}`;

export default function TrackPage({ info, problems }: { info: TrackInfo; problems: Problem[] }) {
  const progress = useProgress();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? problems.filter((p) => [p.title, p.category, p.set, p.description].join(" ").toLowerCase().includes(q)) : problems;
  const groups = [...new Set(shown.map((p) => p.category))];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-7 px-8 py-10 max-md:px-4 max-md:py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{info.exam}</p>
          <h1 className="text-2xl font-bold tracking-tight">{info.label}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {problems.length > 5 && <input className="input !w-44" placeholder="문제 검색" aria-label="문제 검색" value={query} onChange={(e) => setQuery(e.target.value)} />}
          {info.devices.length > 0 && (
            <a className="btn" href={`#/free/${info.id}`}>
              자유 연습
            </a>
          )}
        </div>
      </header>

      {groups.map((g) => (
        <section key={g}>
          <h2 className="mb-2 text-sm font-bold text-muted">{g}</h2>
          <ul className="card divide-y divide-line">
            {shown
              .filter((p) => p.category === g)
              .map((p) => (
                <li key={p.id} className="flex items-center gap-4 px-5 py-3.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
                  <div className="min-w-0 flex-1">
                    <a href={href(p, "follow")} className="font-semibold hover:text-accent">
                      {p.title}
                    </a>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">
                      {p.type === "gui" && <span className="text-accent">GUI 경로</span>}
                      {p.level && <span>{LEVEL[p.level]}</span>}
                      {p.set && <span>{p.set}</span>}
                      <span>{p.type === "gui" ? `${p.gui!.length}단계` : `${p.answer!.length}단계`}</span>
                      {progress[p.id]?.exam?.bestTime !== undefined && <span>최고 기록 {mmss(progress[p.id]!.exam!.bestTime!)}</span>}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {(["follow", "blank", "exam"] as Mode[]).map((m) => {
                      const best = progress[p.id]?.[m]?.best;
                      return (
                        <a
                          key={m}
                          href={href(p, m)}
                          className={`min-w-[76px] rounded-lg border px-2.5 py-1.5 text-center text-xs font-semibold transition-colors hover:border-accent ${best === 100 ? "border-transparent bg-good-soft text-good" : "border-line"}`}
                        >
                          {MODE_LABEL[m]}
                          <span className="block text-[11px] font-normal tabular-nums opacity-80">{best === undefined ? "아직" : `${best}%`}</span>
                        </a>
                      );
                    })}
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {!shown.length && (
        <p className="text-sm text-muted">
          {q ? "검색 결과가 없습니다." : "아직 문제가 없습니다."}{" "}
          <a className="text-accent underline" href="#/manage">
            문제 가져오기
          </a>
        </p>
      )}
    </div>
  );
}
