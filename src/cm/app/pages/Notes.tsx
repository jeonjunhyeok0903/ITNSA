/** 오답 노트: 목록과 복습 */
import { useMemo, useRef, useState } from "react";
import { DrillSession } from "@/cm/core/drill";
import { expandItems } from "@/cm/core/engine";
import { addWrong, findNoteItem, GRADUATE, loadNotes, markRight, removeNotes, sortNotes, type Note } from "@/cm/core/notes";
import type { Problem, Track } from "@/cm/core/types";
import Terminal, { type Intercept, type TerminalHandle } from "@/cm/core/ui/Terminal";
import { makeSim, TRACK_LIST } from "@/cm/modules";
import Rich from "../Rich";
import { go, useNotes, useRoute } from "../store";

interface Card {
  note: Note;
  problem: Problem;
}
const keyOf = (n: Note) => `${n.problemId}|${n.index}|${n.text}`;

export default function NotesPage({ problems }: { problems: Problem[] }) {
  const notes = useNotes();
  const [, sub, filter] = useRoute();
  const track = filter as Track | undefined;
  const find = (n: Note) => problems.find((p) => p.id === n.problemId);
  const list = sortNotes(notes).filter((n) => !track || find(n)?.track === track);

  if (sub === "run") return <Review problems={problems} track={track} />;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 px-8 py-10 max-md:px-4 max-md:py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">오답 노트</h1>
          <p className="mt-1 text-sm text-muted">자주 틀린 줄부터 나옵니다. {GRADUATE}번 연속 맞히면 노트에서 빠집니다.</p>
        </div>
        {list.length > 0 && (
          <button className="btn btn-primary" onClick={() => go("notes", "run", ...(track ? [track] : []))}>
            {list.length}줄 복습하기
          </button>
        )}
      </header>
      {notes.length > 0 && (
        <nav className="flex flex-wrap gap-1.5" aria-label="과제별 보기">
          {[{ id: "", label: "전체" }, ...TRACK_LIST].map((t) => (
            <a key={t.id} href={t.id ? `#/notes/list/${t.id}` : "#/notes"} className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${(track ?? "") === t.id ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"}`}>
              {t.label}
            </a>
          ))}
        </nav>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-muted">틀린 줄이 없습니다. 훈련이나 채점에서 틀린 줄이 여기에 모입니다.</p>
      ) : (
        <ul className="card divide-y divide-line">
          {list.map((n) => {
            const p = find(n);
            return (
              <li key={keyOf(n)} className="flex items-center gap-4 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="code text-sm break-all">{n.text.trim() || "(Enter)"}</p>
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {p ? p.title : "삭제된 문제"} · {n.context}
                    {n.got?.trim() && (
                      <>
                        {" "}
                        · 입력: <span className="code text-bad">{n.got.trim()}</span>
                      </>
                    )}
                  </p>
                </div>
                <p className="text-right text-xs whitespace-nowrap">
                  <span className="text-bad">{n.wrong}번 틀림</span>
                  <br />
                  <span className="text-muted" aria-label={`연속 정답 ${n.streak}번`}>
                    {"●".repeat(n.streak) + "○".repeat(GRADUATE - n.streak)}
                  </span>
                </p>
                <button className="btn btn-ghost btn-sm" onClick={() => removeNotes((x) => keyOf(x) === keyOf(n))}>
                  삭제
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Review({ problems, track }: { problems: Problem[]; track?: Track }) {
  // 시작할 때의 노트로 순서를 정하고, 틀린 카드는 뒤에 다시 넣는다
  const [queue, setQueue] = useState<Card[]>(() =>
    sortNotes(loadNotes())
      .map((note) => ({ note, problem: problems.find((p) => p.id === note.problemId) }))
      .filter((c): c is Card => !!c.problem && (!track || c.problem.track === track) && (c.problem.type === "gui" ? true : findNoteItem(c.problem, c.note) !== null)),
  );
  const [turn, setTurn] = useState(0);
  const [right, setRight] = useState(0);
  const card = queue[0];

  if (!card)
    return (
      <div className="mx-auto max-w-xl px-8 py-16 text-center">
        <h1 className="text-xl font-bold">복습을 마쳤습니다.</h1>
        <p className="mt-2 text-sm text-muted">{right > 0 ? `${right}줄을 맞혔습니다.` : "복습할 줄이 없습니다."}</p>
        <a className="btn btn-primary mt-6" href="#/notes">
          오답 노트로
        </a>
      </div>
    );
  return (
    <ReviewCard
      key={turn}
      card={card}
      left={queue.length}
      onDone={(ok) => {
        setQueue((q) => (ok ? q.slice(1) : [...q.slice(1), q[0]]));
        setRight((n) => n + (ok ? 1 : 0));
        setTurn((n) => n + 1);
      }}
    />
  );
}

function ReviewCard({ card, left, onDone }: { card: Card; left: number; onDone(ok: boolean): void }) {
  const { note, problem } = card;
  const gui = problem.type === "gui";
  const item = useMemo(() => (gui ? null : findNoteItem(problem, note)!), [gui, problem, note]);
  const drill = useMemo(() => (item ? new DrillSession(problem, makeSim, item.index, item.index + 1) : null), [problem, item]);
  const items = useMemo(() => expandItems(problem.answer), [problem]);
  const [failed, setFailed] = useState(false);
  const [finished, setFinished] = useState(false);
  const term = useRef<TerminalHandle>(null);
  const target = { problemId: note.problemId, index: note.index, text: note.text };

  const fail = (got?: string) => {
    if (!failed) addWrong([{ ...target, context: note.context, got }]);
    setFailed(true);
  };

  if (!item || !drill) return <GuiReview card={card} left={left} onDone={onDone} />;

  const submit = (line: string): Intercept | null => {
    if (finished) {
      onDone(!failed);
      return {};
    }
    const r = drill.submit(line);
    if (r.kind === "wrong") {
      fail(line);
      return { output: "✗ 정답과 달라요. 왼쪽의 정답을 그대로 입력하세요.", style: "bad" };
    }
    if (r.kind === "right") {
      if (!failed) markRight(target);
      setFinished(true);
      return { output: `${r.output}✓ 맞았습니다. Enter를 누르면 다음 줄로 갑니다.`, style: "ok" };
    }
    return { output: r.output };
  };

  const around = items.slice(Math.max(0, item.index - 4), item.index + 3);
  return (
    <div className="flex h-full max-lg:flex-col">
      <section className="flex w-[400px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line p-5 max-lg:max-h-[50%] max-lg:w-full">
        <div className="flex items-center justify-between text-sm">
          <a className="text-muted hover:text-ink" href="#/notes">
            ← 오답 노트
          </a>
          <span className="text-muted tabular-nums">남은 줄 {left}</span>
        </div>
        <div>
          <h1 className="font-bold">{problem.title}</h1>
          <p className="text-xs text-muted">가려진 줄을 기억해서 입력하세요. 지금까지 {note.wrong}번 틀렸습니다.</p>
        </div>
        <ol className="code card p-3 text-[13px]">
          {around.map((i) => {
            const now = i.index === item.index;
            return (
              <li key={i.index} className={`rounded-md px-2 py-1 break-all whitespace-pre-wrap ${now ? "bg-accent-soft font-semibold text-accent" : "text-muted"}`}>
                {now && !failed && !finished ? "?" : i.text.trim() ? i.text : "(Enter)"}
              </li>
            );
          })}
        </ol>
        {!failed && !finished && (
          <button
            className="btn btn-sm self-start"
            onClick={() => {
              fail();
              term.current?.focus();
            }}
          >
            모르겠어요
          </button>
        )}
        {finished && (
          <button className="btn btn-primary btn-sm self-start" onClick={() => onDone(!failed)}>
            다음 줄
          </button>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-bold">문제 설명</summary>
          <Rich text={problem.description} className="mt-2" />
        </details>
      </section>
      <Terminal ref={term} sim={drill.sim} prompt={() => drill.filePrompt} onSubmit={submit} className="min-h-0 flex-1" />
    </div>
  );
}

/** GUI 경로 문제는 화면만 보고 다음에 누를 곳을 떠올린다 */
function GuiReview({ card, left, onDone }: { card: Card; left: number; onDone(ok: boolean): void }) {
  const { note, problem } = card;
  const [shown, setShown] = useState(false);
  const target = { problemId: note.problemId, index: note.index, text: note.text };
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 px-8 py-10">
      <div className="flex justify-between text-sm text-muted">
        <a className="hover:text-ink" href="#/notes">
          ← 오답 노트
        </a>
        <span>남은 줄 {left}</span>
      </div>
      <div>
        <h1 className="text-lg font-bold">{problem.title}</h1>
        <p className="mt-1 text-sm text-muted">{note.context} 화면에서 다음에 할 일은?</p>
      </div>
      <p className="card p-6 text-center font-bold">{shown ? note.text : "?"}</p>
      {shown ? (
        <div className="flex justify-center gap-2">
          <button
            className="btn"
            onClick={() => {
              addWrong([{ ...target, context: note.context, got: undefined }]);
              onDone(false);
            }}
          >
            틀렸어요
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              markRight(target);
              onDone(true);
            }}
          >
            맞혔어요
          </button>
        </div>
      ) : (
        <button className="btn btn-primary self-center" autoFocus onClick={() => setShown(true)}>
          정답 확인
        </button>
      )}
    </div>
  );
}
