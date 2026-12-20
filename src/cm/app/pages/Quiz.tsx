/** 서비스 퀴즈: 주제·유형·난이도를 골라 랜덤 세트를 풀고 기록을 본다 */
import { useMemo, useRef, useState } from "react";
import { checkQuizFile, filterQuestions, makeSet, mergeQuiz, parseQuizFile, type QuizFilter, type QuizSet } from "@/cm/core/quiz/pick";
import { addQuizCustom, clearQuizCustom, loadQuizCustom, rate, resetRecords, retryIds } from "@/cm/core/quiz/records";
import { DIFF_LABEL, TYPE_LABEL, type Difficulty, type QuizType } from "@/cm/core/quiz/types";
import QuizRun from "../train/QuizRun";
import { mmss, useQuiz, useQuizRecords } from "../store";

const TYPES = Object.keys(TYPE_LABEL) as QuizType[];
const DIFFS = Object.keys(DIFF_LABEL) as Difficulty[];
const COUNTS = [5, 10, 15, 20, 30];

/** 켜고 끄는 단추 묶음 (아무것도 안 고르면 전체) */
function Chips<T extends string>({ items, on, label, onToggle, count }: { items: T[]; on: T[]; label: (t: T) => string; onToggle: (t: T) => void; count?: (t: T) => number }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((t) => {
        const active = on.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(t)}
            className={`rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors ${active ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-ink"}`}
          >
            {label(t)}
            {count && <span className="ml-1.5 text-[11px] opacity-70">{count(t)}</span>}
          </button>
        );
      })}
    </div>
  );
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export default function QuizPage() {
  const quiz = useQuiz();
  const records = useQuizRecords();
  const [topics, setTopics] = useState<string[]>([]);
  const [types, setTypes] = useState<QuizType[]>([]);
  const [diffs, setDiffs] = useState<Difficulty[]>([]);
  const [count, setCount] = useState(10);
  const [randomize, setRandomize] = useState(true);
  const [variants, setVariants] = useState(false);
  const [set, setSet] = useState<QuizSet | null>(null);
  const [msg, setMsg] = useState("");
  const file = useRef<HTMLInputElement>(null);

  const filter: QuizFilter = { topics, types, difficulties: diffs, variants };
  const pool = filterQuestions(quiz.questions, filter);
  const retry = retryIds(records).filter((id) => quiz.questions.some((q) => q.id === id));
  const topicLabel = (id: string) => quiz.topics.find((t) => t.id === id)?.label ?? id;
  const inTopic = (id: string) => quiz.questions.filter((q) => q.topic === id && (variants || !q.variant));
  const checkList = quiz.questions.filter((q) => q.check);

  const start = (f: QuizFilter, n: number) => setSet(makeSet(quiz, f, n, randomize));
  const custom = loadQuizCustom();

  const stats = useMemo(
    () =>
      quiz.topics.map((t) => {
        const qs = quiz.questions.filter((q) => q.topic === t.id);
        const tried = qs.map((q) => records.stats[q.id]).filter(Boolean);
        const tries = tried.reduce((a, s) => a + s!.tries, 0);
        const right = tried.reduce((a, s) => a + s!.right, 0);
        return { t, total: qs.length, seen: tried.length, rate: tries ? Math.round((right / tries) * 100) : undefined };
      }),
    [quiz, records],
  );
  const weakest = Object.entries(records.stats)
    .map(([id, s]) => ({ q: quiz.questions.find((x) => x.id === id), s }))
    .filter((x) => x.q && x.s.right < x.s.tries)
    .sort((a, b) => (rate(a.s) ?? 0) - (rate(b.s) ?? 0))
    .slice(0, 8);

  async function takeFiles(files: FileList | File[]) {
    try {
      const parsed = await Promise.all([...files].map(async (f) => parseQuizFile(await f.text())));
      const errs = checkQuizFile(mergeQuiz(quiz, parsed));
      if (errs.length) {
        setMsg(`가져오지 않았습니다: ${errs.slice(0, 3).join(" / ")}${errs.length > 3 ? ` 외 ${errs.length - 3}개` : ""}`);
        return;
      }
      parsed.forEach(addQuizCustom);
      setMsg(`${parsed.reduce((a, f) => a + f.questions.length, 0)}문제를 가져왔습니다.`);
    } catch (e) {
      setMsg(`읽을 수 없습니다: ${(e as Error).message}`);
    }
  }

  if (set)
    return (
      <QuizRun
        key={set.seed}
        set={set}
        topicLabel={topicLabel}
        onExit={() => setSet(null)}
        onRetry={(ids) => setSet(makeSet(quiz, { only: ids, variants: true }, ids.length, randomize))}
        onAgain={() => setSet(makeSet(quiz, filter, count, randomize))}
      />
    );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-8 py-10 max-md:px-4 max-md:py-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">서비스 퀴즈</h1>
        <p className="mt-1 text-sm text-muted">1과제 Linux(Debian 13.2) · 서비스별 랜덤 문제와 명령어 연습</p>
      </header>

      <section className="card flex flex-col gap-5 p-5">
        <div>
          <p className="mb-2 text-sm font-bold">주제 <span className="font-normal text-muted">(안 고르면 전체)</span></p>
          <Chips items={quiz.topics.map((t) => t.id)} on={topics} label={topicLabel} count={(id) => inTopic(id).length} onToggle={(v) => setTopics(toggle(topics, v))} />
        </div>
        <div className="grid grid-cols-2 gap-5 max-sm:grid-cols-1">
          <div>
            <p className="mb-2 text-sm font-bold">유형</p>
            <Chips items={TYPES} on={types} label={(t) => TYPE_LABEL[t]} onToggle={(v) => setTypes(toggle(types, v))} />
          </div>
          <div>
            <p className="mb-2 text-sm font-bold">난이도</p>
            <Chips items={DIFFS} on={diffs} label={(d) => DIFF_LABEL[d]} onToggle={(v) => setDiffs(toggle(diffs, v))} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <label className="flex items-center gap-2">
            문제 수
            <select className="input !w-auto !py-1.5" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={randomize} onChange={(e) => setRandomize(e.target.checked)} />
            값 바꾸기 <span className="text-muted">(NIC 이름·대역·도메인·포트)</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={variants} onChange={(e) => setVariants(e.target.checked)} />
            iptables 변형 포함
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary" disabled={!pool.length} onClick={() => start(filter, count)}>
            {Math.min(count, pool.length)}문제 시작
          </button>
          {retry.length > 0 && (
            <button className="btn" onClick={() => start({ only: retry, variants: true }, retry.length)}>
              틀린 문제만 다시 ({retry.length})
            </button>
          )}
          <span className="text-xs text-muted">조건에 맞는 문제 {pool.length}개</span>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="font-bold">기록</h2>
        <div className="mt-3 grid grid-cols-4 gap-2 max-sm:grid-cols-2">
          {stats.map(({ t, total, seen, rate: r }) => (
            <div key={t.id} className="rounded-xl bg-surface-2 p-3">
              <p className="text-[13px] font-bold">{t.label}</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{r === undefined ? "–" : `${r}%`}</p>
              <p className="text-xs text-muted">
                푼 문제 {seen}/{total}
              </p>
            </div>
          ))}
        </div>
        {records.sets.length > 0 && (
          <>
            <h3 className="mt-5 text-sm font-bold">최근 세트</h3>
            <table className="mt-2 w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 font-medium">날짜</th>
                  <th className="py-1 font-medium">주제</th>
                  <th className="py-1 text-right font-medium">정답</th>
                  <th className="py-1 text-right font-medium">시간</th>
                </tr>
              </thead>
              <tbody>
                {records.sets.slice(0, 8).map((s) => (
                  <tr key={s.at} className="border-t border-line">
                    <td className="py-1.5 tabular-nums">{new Date(s.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="py-1.5">{s.topics.length ? s.topics.map(topicLabel).join(", ") : "전체"}</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {s.right}/{s.count}
                      {s.review > 0 && <span className="text-warn"> (+확인 {s.review})</span>}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{mmss(s.seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {weakest.length > 0 && (
          <>
            <h3 className="mt-5 text-sm font-bold">정답률 낮은 문제</h3>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {weakest.map(({ q, s }) => (
                <li key={q!.id} className="flex items-baseline gap-3">
                  <span className="tag">{topicLabel(q!.topic)}</span>
                  <span className="min-w-0 flex-1 truncate">{q!.prompt.split("\n")[0].replace(/\{\{|\}\}/g, "")}</span>
                  <span className="text-xs whitespace-nowrap text-bad tabular-nums">
                    {rate(s)}% · {s.tries}번
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {Object.keys(records.stats).length > 0 && (
          <button className="btn btn-ghost btn-sm mt-4" onClick={() => confirm("퀴즈 기록을 모두 지울까요?") && resetRecords()}>
            기록 지우기
          </button>
        )}
      </section>

      <details className="card p-5">
        <summary className="cursor-pointer font-bold">기본 토폴로지</summary>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-1 font-medium">호스트</th>
              <th className="py-1 font-medium">NIC · IP</th>
              <th className="py-1 font-medium">게이트웨이</th>
            </tr>
          </thead>
          <tbody className="code">
            <tr className="border-t border-line">
              <td className="py-1.5">fw</td>
              <td className="py-1.5">ens33 1.1.1.254/24 (외부) · ens37 172.16.10.254/24 (내부) · ens38 172.16.20.254/24 (DMZ) · ip_forward=1</td>
              <td className="py-1.5">없음</td>
            </tr>
            <tr className="border-t border-line">
              <td className="py-1.5">int-srv</td>
              <td className="py-1.5">ens33 172.16.10.10/24</td>
              <td className="py-1.5">172.16.10.254</td>
            </tr>
            <tr className="border-t border-line">
              <td className="py-1.5">dmz-srv</td>
              <td className="py-1.5">ens33 172.16.20.10/24</td>
              <td className="py-1.5">172.16.20.254</td>
            </tr>
            <tr className="border-t border-line">
              <td className="py-1.5">ext</td>
              <td className="py-1.5">ens33 1.1.1.10/24</td>
              <td className="py-1.5">없음</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">FQDN: fw.itnsa.com · int-srv.itnsa.com · dmz-srv.itnsa.com · ext.worldskills.org. "값 바꾸기"를 켜면 세트마다 NIC 이름·대역·도메인이 함께 바뀝니다.</p>
      </details>

      {checkList.length > 0 && (
        <details className="card p-5">
          <summary className="cursor-pointer font-bold">
            확인 필요 문제 <span className="font-normal text-muted">({checkList.length}) · 실제 장비에서 아직 확인하지 못한 정답</span>
          </summary>
          <ul className="mt-3 flex flex-col gap-1 text-sm">
            {checkList.map((q) => (
              <li key={q.id} className="flex items-baseline gap-3">
                <span className="tag">{q.id}</span>
                <span className="min-w-0 flex-1">{q.prompt.split("\n")[0]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <section className="card flex flex-wrap items-center gap-3 p-5 text-sm">
        <div className="min-w-0 flex-1">
          <p className="font-bold">문제 파일 가져오기</p>
          <p className="text-xs text-muted">
            {`format "cm-quiz" JSON. 새 주제(NTP·DNS·DHCP·Web·Mail·VPN·HA)를 topics에 넣으면 코드 수정 없이 메뉴에 나옵니다.`}
            {custom.length > 0 && ` 가져온 파일 ${custom.length}개.`}
          </p>
          {msg && <p className="mt-1 text-xs">{msg}</p>}
        </div>
        <input ref={file} type="file" accept=".json,application/json" multiple hidden onChange={(e) => { void takeFiles(e.target.files ?? []); e.target.value = ""; }} />
        <button className="btn btn-sm" onClick={() => file.current?.click()}>
          파일 고르기
        </button>
        {custom.length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => confirm("가져온 퀴즈 파일을 지울까요?") && clearQuizCustom()}>
            가져온 문제 지우기
          </button>
        )}
      </section>
    </div>
  );
}
