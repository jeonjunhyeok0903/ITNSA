/** 서비스 퀴즈 세트 풀기: 문제 → 채점 → 해설 ①~⑤ → 결과 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { gradeQuestion, type QuizInput } from "@/cm/core/quiz/grade";
import type { QuizSet } from "@/cm/core/quiz/pick";
import { recordAnswer, recordSet, settleReview } from "@/cm/core/quiz/records";
import { DIFF_LABEL, TYPE_LABEL, type QuizQuestion, type QuizResult, type Verdict } from "@/cm/core/quiz/types";
import { makeRng, shuffle } from "@/cm/core/quiz/vars";
import Rich from "../Rich";
import { mmss } from "../store";

interface Props {
  set: QuizSet;
  topicLabel: (id: string) => string;
  onExit: () => void;
  onRetry: (ids: string[]) => void;
  onAgain: () => void;
}

const VERDICT: Record<Verdict, { label: string; cls: string }> = {
  right: { label: "정답", cls: "border-good bg-good-soft text-good" },
  wrong: { label: "오답", cls: "border-bad bg-bad-soft text-bad" },
  review: { label: "확인 필요", cls: "border-warn bg-warn-soft text-warn" },
};

export default function QuizRun({ set, topicLabel, onExit, onRetry, onAgain }: Props) {
  const qs = set.questions;
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<(QuizResult | undefined)[]>([]);
  const [done, setDone] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const startAt = useRef(Date.now());

  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setSeconds((Date.now() - startAt.current) / 1000), 500);
    return () => clearInterval(t);
  }, [done]);

  const q = qs[index];
  const result = results[index];

  const submit = (r: QuizResult) => {
    recordAnswer(q.id, r.verdict);
    setResults((old) => Object.assign([...old], { [index]: r }));
  };
  const settle = (i: number, right: boolean) => {
    settleReview(qs[i].id, right);
    setResults((old) => Object.assign([...old], { [i]: { ...old[i]!, verdict: right ? "right" : "wrong" } }));
  };
  const finish = () => {
    const time = Math.round((Date.now() - startAt.current) / 1000);
    setSeconds(time);
    const topics = [...new Set(qs.map((x) => x.topic))];
    recordSet({ topics, count: qs.length, right: results.filter((r) => r?.verdict === "right").length, review: results.filter((r) => r?.verdict === "review").length, seconds: time });
    setDone(true);
  };
  const next = () => (index + 1 < qs.length ? setIndex(index + 1) : finish());

  if (done) {
    const right = results.filter((r) => r?.verdict === "right").length;
    const missed = qs.filter((_, i) => results[i]?.verdict !== "right").map((x) => x.id);
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-8 py-10 max-md:px-4 max-md:py-6">
        <h1 className="text-2xl font-bold tracking-tight">세트 결과</h1>
        <div className="card grid grid-cols-3 gap-3 p-5 text-center">
          <div>
            <p className="text-3xl font-bold tabular-nums">
              {right}
              <span className="text-lg text-muted">/{qs.length}</span>
            </p>
            <p className="text-xs text-muted">정답</p>
          </div>
          <div>
            <p className="text-3xl font-bold text-warn tabular-nums">{results.filter((r) => r?.verdict === "review").length}</p>
            <p className="text-xs text-muted">확인 필요</p>
          </div>
          <div>
            <p className="text-3xl font-bold tabular-nums">{mmss(seconds)}</p>
            <p className="text-xs text-muted">걸린 시간</p>
          </div>
        </div>
        <ol className="card flex flex-col divide-y divide-line">
          {qs.map((x, i) => {
            const v = results[i]?.verdict ?? "wrong";
            return (
              <li key={x.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <span className={`rounded-md border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${VERDICT[v].cls}`}>{VERDICT[v].label}</span>
                <span className="tag">{topicLabel(x.topic)}</span>
                <span className="min-w-0 flex-1 truncate">{x.prompt.split("\n")[0]}</span>
                {v === "review" && (
                  <span className="flex gap-1">
                    <button className="btn btn-sm" onClick={() => settle(i, true)}>맞음</button>
                    <button className="btn btn-sm" onClick={() => settle(i, false)}>틀림</button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap gap-2">
          {missed.length > 0 && (
            <button className="btn btn-primary" onClick={() => onRetry(missed)}>
              틀린 {missed.length}문제 다시
            </button>
          )}
          <button className="btn" onClick={onAgain}>같은 조건으로 새 세트</button>
          <button className="btn btn-ghost" onClick={onExit}>설정으로</button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-8 py-8 max-md:px-4 max-md:py-5">
      <div className="flex items-center gap-3 text-sm">
        <button className="btn btn-ghost btn-sm" onClick={() => confirm("세트를 그만둘까요? 지금까지 푼 문제의 기록은 남습니다.") && onExit()}>
          ← 그만두기
        </button>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full bg-accent transition-all" style={{ width: `${((index + (result ? 1 : 0)) / qs.length) * 100}%` }} />
        </div>
        <span className="tabular-nums">
          {index + 1}/{qs.length}
        </span>
        <span className="text-muted tabular-nums">{mmss(seconds)}</span>
      </div>

      <article className="card flex flex-col gap-4 p-6 max-md:p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="tag !bg-accent-soft !text-accent">{topicLabel(q.topic)}</span>
          <span className="tag">{TYPE_LABEL[q.type]}</span>
          <span className="tag">{DIFF_LABEL[q.difficulty]}</span>
          {q.variant && <span className="tag">변형 · {q.variant}</span>}
          {q.check && <span className="tag !text-warn">정답 확인 필요</span>}
        </div>
        {q.type === "blank" ? <BlankPrompt key={q.id} q={q} result={result} onSubmit={submit} /> : <Rich text={q.prompt} />}
        {q.context && <pre className="code overflow-x-auto rounded-xl bg-surface-2 p-4 text-[13px] leading-relaxed">{q.context}</pre>}
        {q.type === "write" && <WriteInput key={q.id} q={q} result={result} onSubmit={submit} />}
        {q.type === "choice" && <ChoiceInput key={q.id} q={q} seed={set.seed + index} result={result} onSubmit={submit} />}
        {q.type === "order" && <OrderInput key={q.id} q={q} seed={set.seed + index} result={result} onSubmit={submit} />}
        {q.type === "predict" && <PredictInput key={q.id} q={q} result={result} onSubmit={submit} />}
      </article>

      {result && (
        <>
          <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${VERDICT[result.verdict].cls}`}>
            <b>{VERDICT[result.verdict].label}</b>
            {result.reason && <span className="min-w-0 flex-1 text-sm text-ink">{result.reason}</span>}
            {result.verdict === "review" && (
              <span className="ml-auto flex gap-1">
                <button className="btn btn-sm" onClick={() => settle(index, true)}>비교해 보니 맞음</button>
                <button className="btn btn-sm" onClick={() => settle(index, false)}>틀림</button>
              </span>
            )}
          </div>
          <Explain q={q} />
          <div className="flex justify-end">
            <button className="btn btn-primary" autoFocus onClick={next}>
              {index + 1 < qs.length ? "다음 문제 →" : "결과 보기"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

type InputProps = { q: QuizQuestion; result?: QuizResult; onSubmit: (r: QuizResult) => void };
const grade = (q: QuizQuestion, input: QuizInput) => gradeQuestion(q, input);

function SubmitBar({ disabled, hint, onClick, result }: { disabled?: boolean; hint?: string; onClick: () => void; result?: QuizResult }) {
  if (result) return null;
  return (
    <div className="flex items-center justify-end gap-3">
      {hint && <span className="text-xs text-muted">{hint}</span>}
      <button className="btn btn-primary" disabled={disabled} onClick={onClick}>
        채점
      </button>
    </div>
  );
}

function WriteInput({ q, result, onSubmit }: InputProps) {
  const [text, setText] = useState("");
  const go = () => onSubmit(grade(q, { text }));
  return (
    <>
      <textarea
        className="input code min-h-28 resize-y !text-[13px] leading-relaxed"
        aria-label="답"
        placeholder="명령이나 설정 줄을 쓰세요. 여러 줄이면 줄을 바꿔 씁니다."
        spellCheck={false}
        autoFocus
        readOnly={!!result}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !result) {
            e.preventDefault();
            go();
          }
        }}
      />
      <SubmitBar result={result} disabled={!text.trim()} hint="Ctrl+Enter" onClick={go} />
    </>
  );
}

/** 빈칸 문제: ___ 자리에 입력 칸을 넣어 보여 준다 */
function BlankPrompt({ q, result, onSubmit }: InputProps) {
  const holes = q.blanks?.length ?? 0;
  const [vals, setVals] = useState<string[]>(() => Array(holes).fill(""));
  const go = () => onSubmit(grade(q, { blanks: vals }));
  let n = 0;
  const lines = q.prompt.split("\n");
  return (
    <>
      <div className="flex flex-col gap-2 text-[14px] leading-7">
        {lines.map((line, li) => {
          if (!line.includes("___")) return <Rich key={li} text={line} />;
          const parts = line.replace(/`/g, "").split(/_{3,}/);
          return (
            <p key={li} className="code flex flex-wrap items-center gap-x-1 gap-y-2 rounded-xl bg-surface-2 px-4 py-3">
              {parts.map((p, i) => {
                if (i === parts.length - 1) return <Fragment key={i}>{p}</Fragment>;
                const k = n++;
                const mark = result?.parts?.[k];
                return (
                  <Fragment key={i}>
                    <span className="whitespace-pre">{p}</span>
                    <input
                      className={`input code !w-36 !px-2 !py-1 !text-[13px] ${mark === true ? "!border-good" : mark === false ? "!border-bad" : ""}`}
                      aria-label={`빈칸 ${k + 1}`}
                      autoFocus={k === 0}
                      readOnly={!!result}
                      value={vals[k] ?? ""}
                      onChange={(e) => setVals(Object.assign([...vals], { [k]: e.target.value }))}
                      onKeyDown={(e) => {
                        // 기본 동작을 막아야 같은 Enter가 새로 나타난 "다음 문제" 단추까지 누르지 않는다
                        if (e.key === "Enter" && !result) {
                          e.preventDefault();
                          go();
                        }
                      }}
                    />
                  </Fragment>
                );
              })}
            </p>
          );
        })}
      </div>
      <SubmitBar result={result} disabled={vals.some((v) => !v.trim())} hint="Enter" onClick={go} />
    </>
  );
}

function Option({ text, picked, mark, onClick, disabled }: { text: string; picked: boolean; mark?: "good" | "bad"; onClick: () => void; disabled?: boolean }) {
  const cls = mark === "good" ? "border-good bg-good-soft" : mark === "bad" ? "border-bad bg-bad-soft" : picked ? "border-accent bg-accent-soft" : "border-line hover:border-accent";
  return (
    <button type="button" disabled={disabled} aria-pressed={picked} onClick={onClick} className={`code w-full rounded-xl border px-4 py-2.5 text-left text-[13px] transition-colors disabled:cursor-default ${cls}`}>
      {text}
    </button>
  );
}

function ChoiceInput({ q, seed, result, onSubmit }: InputProps & { seed: number }) {
  const choices = useMemo(() => shuffle(q.choices ?? [], makeRng(seed)), [q, seed]);
  const [picked, setPicked] = useState<string>();
  return (
    <>
      <div className="flex flex-col gap-2">
        {choices.map((c, i) => (
          <Option
            key={c}
            text={`${i + 1}. ${c}`}
            picked={picked === c}
            disabled={!!result}
            mark={result ? (c === q.answer ? "good" : c === picked ? "bad" : undefined) : undefined}
            onClick={() => setPicked(c)}
          />
        ))}
      </div>
      <SubmitBar result={result} disabled={!picked} onClick={() => onSubmit(grade(q, { picked }))} />
    </>
  );
}

function OrderInput({ q, seed, result, onSubmit }: InputProps & { seed: number }) {
  const all = q.choices ?? [];
  const mixed = useMemo(() => {
    const s = shuffle(all, makeRng(seed));
    // 이미 정답 순서로 섞였으면 한 번 더
    return s.every((x, i) => x === all[i]) && s.length > 1 ? [...s.slice(1), s[0]] : s;
  }, [all, seed]);
  const [seq, setSeq] = useState<string[]>([]);
  const left = mixed.filter((x) => !seq.includes(x));
  return (
    <>
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <div>
          <p className="mb-2 text-xs font-bold text-muted">단계 (눌러서 차례대로 넣기)</p>
          <div className="flex flex-col gap-2">
            {left.map((x) => (
              <Option key={x} text={x} picked={false} disabled={!!result} onClick={() => setSeq([...seq, x])} />
            ))}
            {!left.length && <p className="text-xs text-muted">모두 넣었습니다.</p>}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-bold text-muted">내 순서 (누르면 빼기)</p>
          <ol className="flex flex-col gap-2">
            {seq.map((x, i) => (
              <li key={x}>
                <Option text={`${i + 1}. ${x}`} picked disabled={!!result} mark={result ? (result.parts?.[i] ? "good" : "bad") : undefined} onClick={() => setSeq(seq.filter((y) => y !== x))} />
              </li>
            ))}
          </ol>
        </div>
      </div>
      {result && result.verdict !== "right" && (
        <div className="rounded-xl bg-surface-2 px-4 py-3">
          <p className="mb-1 text-xs font-bold text-muted">정답 순서</p>
          <ol className="code list-inside list-decimal text-[13px] leading-7">
            {all.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </div>
      )}
      <SubmitBar result={result} disabled={seq.length !== all.length} onClick={() => onSubmit(grade(q, { sequence: seq }))} />
    </>
  );
}

function PredictInput({ q, result, onSubmit }: InputProps) {
  const parts = q.predict ?? [];
  const [picked, setPicked] = useState<(string | undefined)[]>([]);
  return (
    <>
      <div className="flex flex-col gap-3">
        {parts.map((p, i) => (
          <div key={p.label}>
            <p className="mb-1.5 text-sm font-bold">
              {i + 1}. {p.label}
            </p>
            <div className="flex flex-wrap gap-2">
              {p.choices.map((c) => {
                const on = picked[i] === c;
                const mark = result ? (c === p.answer ? "good" : on ? "bad" : undefined) : undefined;
                return (
                  <button
                    key={c}
                    type="button"
                    disabled={!!result}
                    aria-pressed={on}
                    onClick={() => setPicked(Object.assign([...picked], { [i]: c }))}
                    className={`rounded-lg border px-3 py-1.5 text-[13px] transition-colors disabled:cursor-default ${mark === "good" ? "border-good bg-good-soft" : mark === "bad" ? "border-bad bg-bad-soft" : on ? "border-accent bg-accent-soft text-accent" : "border-line hover:border-accent"}`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <SubmitBar result={result} disabled={parts.some((_, i) => !picked[i])} onClick={() => onSubmit(grade(q, { parts: picked }))} />
    </>
  );
}

function Section({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-bold">
        <span className="text-accent">{n}</span> {title}
      </p>
      {children}
    </div>
  );
}
const List = ({ items, code }: { items: string[]; code?: boolean }) => (
  <ul className={`flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed ${code ? "code" : ""}`}>
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
);

/** 해설 ① 모범 답안 ② 뜻 ③ 자주 틀리는 점 ④ 확인 ⑤ 장비에서 찾기 */
function Explain({ q }: { q: QuizQuestion }) {
  const e = q.explanation;
  const others = q.type === "write" ? (q.answers ?? []).filter((a) => a !== e.model) : [];
  return (
    <section className="card flex flex-col gap-4 p-6 max-md:p-4">
      {e.model && (
        <Section n="①" title="모범 답안">
          <pre className="code overflow-x-auto rounded-xl bg-surface-2 px-4 py-3 text-[13px] leading-relaxed">{e.model}</pre>
          {others.length > 0 && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-muted">정답으로 인정하는 다른 표현 {others.length}개</summary>
              <List items={others} code />
            </details>
          )}
          {q.check && <p className="mt-2 text-xs text-warn">이 정답은 실제 장비에서 아직 확인하지 못했습니다(확인 필요).</p>}
        </Section>
      )}
      {!!e.lines?.length && (
        <Section n="②" title="줄·옵션의 뜻">
          <List items={e.lines} />
        </Section>
      )}
      {!!e.pitfalls?.length && (
        <Section n="③" title="자주 틀리는 점">
          <List items={e.pitfalls} />
        </Section>
      )}
      {!!e.verify?.length && (
        <Section n="④" title="확인 명령과 기대 결과">
          <List items={e.verify} code />
        </Section>
      )}
      {!!e.help?.length && (
        <Section n="⑤" title="장비 안에서 찾는 법">
          <List items={e.help} code />
        </Section>
      )}
    </section>
  );
}
