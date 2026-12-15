"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { startSim } from "@/cm/core/engine";
import Terminal from "@/cm/core/ui/Terminal";
import { makeSim, trackInfo } from "@/cm/modules";
import { checkPractice, longerFor, practicesFor, problemOf, type StepResult } from "@/lib/practice";
import { PRACTICES, type Practice } from "@/lib/practiceData";
import Icon from "./Icon";
import "@/cm/app/train.css";

/** 끝낸 실습 id. 이 기기에만 남는다 */
const DONE_KEY = "mysw:practice-done";
function loadDone(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const GROUPS: [string, (p: Practice) => boolean][] = [
  ["Cisco", (p) => p.track.startsWith("cisco")],
  ["Linux", (p) => p.track === "linux"],
  ["Windows Server", (p) => p.track === "windows"],
];

/** 학습 화면의 "실습" 탭. 브라우저에서만 그린다 (Workspace가 탭을 처음 열 때 불러온다) */
export default function PracticePanel({ topic, category }: { topic: string; category: string }) {
  const matched = useMemo(() => practicesFor(topic, category), [topic, category]);
  const [open, setOpen] = useState<Practice | null>(null);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(loadDone);

  const finish = (id: string) => {
    if (done.includes(id)) return;
    const next = [...done, id];
    setDone(next);
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify(next));
    } catch {
      // 저장 공간이 막혀 있으면 이번 화면에서만 표시한다
    }
  };

  if (open) {
    return <Lab key={`${open.id}-${round}`} practice={open} onBack={() => setOpen(null)} onRestart={() => setRound((n) => n + 1)} onDone={() => finish(open.id)} />;
  }

  const list = (items: Practice[]) => (
    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
      {items.map((p) => (
        <li key={p.id}>
          <button onClick={() => setOpen(p)} className="card h-full w-full px-4 py-3 text-left transition-colors hover:border-accent">
            <span className="flex items-start justify-between gap-2">
              <span className="font-semibold">{p.title}</span>
              {done.includes(p.id) && <span className="shrink-0 rounded-full bg-good-soft px-2 py-0.5 text-xs font-medium text-good">완료</span>}
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              {trackInfo(p.track)?.label} · {p.steps.length}단계
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-8">
        <h2 className="text-lg font-bold">배운 개념을 명령어로 쳐 보기</h2>
        <p className="mt-1 text-sm text-muted">기본 구성이 되어 있는 연습용 장비에 바로 명령을 칩니다. VMware나 Packet Tracer를 켤 필요가 없습니다.</p>
        {matched.length > 0 ? (
          <section className="mt-6">
            <h3 className="text-sm font-semibold break-words text-accent">이 주제에 맞는 실습</h3>
            {list(matched)}
          </section>
        ) : (
          <p className="mt-6 rounded-xl bg-surface-2 px-4 py-3 text-sm">이 주제에 딱 맞는 실습은 아직 없습니다. 아래에서 골라 연습할 수 있습니다.</p>
        )}
        {GROUPS.map(([name, ok]) => {
          const items = PRACTICES.filter((p) => ok(p) && !matched.includes(p));
          if (!items.length) return null;
          return (
            <section key={name} className="mt-7">
              <h3 className="text-sm font-semibold text-muted">{matched.length > 0 ? `다른 실습 · ${name}` : name}</h3>
              {list(items)}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Lab({ practice, onBack, onRestart, onDone }: { practice: Practice; onBack: () => void; onRestart: () => void; onDone: () => void }) {
  const sim = useMemo(() => startSim(problemOf(practice), makeSim), [practice]);
  const [results, setResults] = useState<StepResult[]>(() => practice.steps.map(() => ({ done: false, bad: [] })));
  const [graded, setGraded] = useState(false);
  const [shown, setShown] = useState<number[]>([]);
  const top = useRef<HTMLDivElement>(null);

  const count = results.filter((r) => r.done).length;
  const finished = count === practice.steps.length;
  const cisco = practice.track.startsWith("cisco");
  const longer = longerFor(practice);

  // 휴대폰에서는 열자마자 키보드가 목표를 가리지 않게 한다 (터미널을 누르면 올라온다)
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) (document.activeElement as HTMLElement | null)?.blur();
  }, []);

  const update = () => {
    const next = checkPractice(practice, sim);
    setResults(next);
    if (next.every((r) => r.done) && !finished) {
      onDone();
      top.current?.scrollTo({ top: 0 });
    }
  };
  // 여러 줄 명령이나 질문에 답하는 중, vim을 연 동안에는 채점하지 않는다
  const onChange = () => {
    if (!sim.pending && (!sim.screen || sim.screen.done)) update();
  };
  const check = () => {
    if (sim.screen && !sim.screen.done) {
      alert("편집기가 열려 있습니다. 저장하고 닫은 뒤 채점하세요.");
      return;
    }
    sim.settle(null);
    setGraded(true);
    update();
    // 휴대폰에서는 목표 칸이 좁으므로 처음 틀린 단계를 보여 준다
    requestAnimationFrame(() => top.current?.querySelector("[data-missed]")?.scrollIntoView({ block: "nearest" }));
  };

  // "do show …"는 설정 모드에서만 된다
  const [lookCmd, lookFor] = practice.look;
  const look = cisco && !sim.prompt().includes("(config") ? lookCmd.replace(/^do /, "") : lookCmd;

  return (
    <div className="cm flex h-full flex-col lg:flex-row">
      <section className="flex max-h-[52%] shrink-0 flex-col border-b border-line bg-surface lg:max-h-none lg:w-[400px] lg:border-r lg:border-b-0">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <button onClick={onBack} className="-ml-1 rounded-lg p-1 text-muted hover:text-ink" aria-label="실습 목록으로">
            <Icon name="arrowLeft" size={18} />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold">{practice.title}</h2>
          <button className="btn btn-sm" onClick={onRestart}>
            처음부터
          </button>
          <button className="btn btn-primary btn-sm" onClick={check}>
            채점
          </button>
        </div>

        <div ref={top} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
          {finished && (
            <div className="mb-3 rounded-xl bg-good-soft px-3 py-2.5" role="status">
              <p className="font-semibold text-good">모든 단계를 끝냈습니다.</p>
              <p className="mt-1">
                확인 명령 <code className="code rounded bg-surface px-1 py-0.5 break-all">{look}</code>
              </p>
              <p className="mt-0.5 text-muted">볼 곳: {lookFor}</p>
              {longer && (
                <Link href={`/cm#/p/${longer.id}/follow`} className="mt-1.5 inline-block font-medium text-accent underline underline-offset-2">
                  명령어 메뉴에서 더 해 보기: {longer.title}
                </Link>
              )}
            </div>
          )}
          <p>{practice.concept}</p>
          <Diagram map={practice.map} />

          <div className="mt-4 flex items-baseline justify-between">
            <h3 className="font-semibold">할 일</h3>
            <span className="text-xs text-muted tabular-nums" aria-live="polite">
              {count}/{practice.steps.length} 완료
            </span>
          </div>
          <ol className="mt-1.5 flex flex-col gap-1.5">
            {practice.steps.map((s, i) => {
              const r = results[i];
              const opened = shown.includes(i);
              const missed = graded && !r.done;
              return (
                <li key={s.task} data-missed={missed || undefined} className={`rounded-xl border px-3 py-2 ${missed ? "border-bad" : "border-line"}`}>
                  <div className="flex gap-2">
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${r.done ? "bg-good-soft text-good" : missed ? "bg-bad-soft text-bad" : "bg-surface-2 text-muted"}`}
                      role="img"
                      aria-label={r.done ? "완료" : missed ? "아직 안 맞음" : `${i + 1}단계`}
                    >
                      {r.done ? "✓" : missed ? "✗" : i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words">{s.task}</p>
                      {missed && <Missed result={r} total={s.cmds.length} />}
                      {opened && <pre className="code mt-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[13px] break-all whitespace-pre-wrap">{s.cmds.join("\n")}</pre>}
                      {(r.done || missed || opened) && <p className="mt-1 text-[13px] text-muted">{s.why}</p>}
                      <button
                        className="mt-1 text-xs text-muted underline underline-offset-2 hover:text-ink"
                        onClick={() => setShown((list) => (opened ? list.filter((x) => x !== i) : [...list, i]))}
                      >
                        {opened ? "정답 접기" : "정답 보기"}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            {cisco ? "명령을 줄여 쓰거나 순서를 바꿔도 됩니다. 명령이 생각나지 않으면 ?를 치세요." : `옵션 순서를 바꿔도 됩니다.${practice.track === "linux" ? " 파일은 nano나 vim으로 고쳐도 됩니다." : ""}`} 맞는 설정이라도 적는 방식이 정답과 많이 다르면 틀렸다고 나올 수 있습니다. 이
            장비 한 대만 흉내 내는 연습이라 다른 장비와 실제로 통신되는지는 확인할 수 없습니다.
          </p>
        </div>
      </section>
      <Terminal sim={sim} className="min-h-0 min-w-0 flex-1" onChange={onChange} />
    </div>
  );
}

/** 채점했을 때 안 맞은 단계: 무엇이 다른지 */
function Missed({ result, total }: { result: StepResult; total: number }) {
  const got = [...new Set(result.bad.flatMap((l) => (l.got ? [l.got] : [])))];
  if (result.bad.some((l) => l.status === "order")) return <p className="mt-1 text-[13px] text-warn">설정은 맞지만 순서가 다릅니다.</p>;
  if (got.length > 0) {
    return (
      <p className="mt-1 text-[13px] text-bad">
        정답과 다릅니다. 지금 설정: <span className="code break-all">{got.join(" · ")}</span>
      </p>
    );
  }
  return <p className="mt-1 text-[13px] text-bad">{result.bad.length < total && result.bad.some((l) => l.lacks?.length) ? "일부 설정이 빠졌습니다." : "아직 설정되지 않았습니다."}</p>;
}

/** 작은 구성도. 지금 만지는 장비는 색을 칠한다 */
function Diagram({ map }: { map: string[] }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-y-1.5 rounded-xl bg-surface-2 px-3 py-2.5 text-xs">
      {map.map((text, i) =>
        i % 2 === 1 ? (
          <span key={i} className="flex items-center text-muted">
            <span className="h-px w-2 bg-muted" />
            {text && <span className="px-1">{text}</span>}
            <span className="h-px w-2 bg-muted" />
          </span>
        ) : (
          <span
            key={i}
            className={`rounded-md border px-1.5 py-0.5 ${text.startsWith("*") ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface"}`}
          >
            {text.replace(/^\*/, "")}
          </span>
        ),
      )}
    </div>
  );
}
