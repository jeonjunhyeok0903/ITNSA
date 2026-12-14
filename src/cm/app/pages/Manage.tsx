/** 문제 가져오기·내보내기·직접 작성 */
import { useRef, useState } from "react";
import { checkAnswer } from "@/cm/core/engine";
import { addCustom, parseProblemFile, removeCustom, toProblemFile } from "@/cm/core/problems";
import type { Problem } from "@/cm/core/types";
import { makeSim, trackInfo } from "@/cm/modules";
import { useProblems } from "../store";

const TEMPLATE: Problem = {
  id: "my-001",
  track: "cisco-cml",
  category: "라우팅",
  title: "정적 경로",
  set: "내 문제",
  level: 1,
  timeLimit: 120,
  device: "router",
  description: "기본 경로를 `10.0.0.254`로 설정하세요.",
  setup: ["enable", "configure terminal", "hostname R1", "end"],
  answer: ["configure terminal", "ip route 0.0.0.0 0.0.0.0 10.0.0.254", "end"],
};

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 시뮬레이터가 거부하는 정답 줄을 찾아 작성자에게 알려준다 */
function warnings(problems: Problem[]): string[] {
  return problems
    .filter((p) => p.type !== "gui")
    .flatMap((p) => checkAnswer(p, makeSim).map((f) => `${p.id}: "${f.item.text.trim()}" — ${f.output.replace(/[\s^]+/g, " ").trim() || "알 수 없는 명령"}`));
}

export default function ManagePage({ problems }: { problems: Problem[] }) {
  const custom = problems.filter((p) => p.custom);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<{ ok?: string; errors: string[]; warn: string[] } | null>(null);
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const take = (source: string): boolean => {
    const { problems: list, errors } = parseProblemFile(source);
    if (!list.length) {
      setReport({ errors: errors.length ? errors : ["문제가 들어 있지 않습니다."], warn: [] });
      return false;
    }
    const saved = addCustom(list);
    setReport({
      ok: saved ? `문제 ${list.length}개를 저장했습니다.` : undefined,
      errors: saved ? errors : ["브라우저 저장 공간이 부족해 저장하지 못했습니다.", ...errors],
      warn: warnings(list),
    });
    return saved;
  };
  const takeFiles = async (files: Iterable<File>) => {
    const all = await Promise.all([...files].map((f) => f.text()));
    if (all.length === 1) take(all[0]);
    else if (all.length) {
      const parsed = all.map(parseProblemFile);
      const list = parsed.flatMap((p) => p.problems);
      const saved = list.length > 0 && addCustom(list);
      setReport({ ok: saved ? `파일 ${all.length}개에서 문제 ${list.length}개를 저장했습니다.` : undefined, errors: parsed.flatMap((p) => p.errors), warn: warnings(list) });
    }
  };
  const edit = (p: Problem) => {
    setText(toProblemFile([p]));
    setOpen(true);
    setReport(null);
    window.scrollTo({ top: 0 });
  };

  return (
    <div
      className="mx-auto flex max-w-4xl flex-col gap-6 px-8 py-10 max-md:px-4 max-md:py-6"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void takeFiles(e.dataTransfer.files);
      }}
    >
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">문제 관리</h1>
          <p className="mt-1 text-sm text-muted">문제는 JSON 파일로 주고받습니다. 형식은 README의 “문제 형식”에 있습니다.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => file.current?.click()}>
            파일 가져오기
          </button>
          <button
            className="btn"
            onClick={() => {
              setText(toProblemFile([TEMPLATE]));
              setOpen(true);
              setReport(null);
            }}
          >
            새 문제 작성
          </button>
          <input ref={file} type="file" accept=".json,application/json" multiple hidden onChange={(e) => { void takeFiles(e.target.files ?? []); e.target.value = ""; }} />
        </div>
      </header>

      <p className={`rounded-xl border border-dashed px-5 py-4 text-sm ${drag ? "border-accent bg-accent-soft text-accent" : "border-line text-muted"}`}>JSON 파일을 이 화면에 끌어다 놓아도 됩니다. id가 같은 문제는 새 내용으로 바뀝니다.</p>

      {report && (
        <div className="flex flex-col gap-2 text-sm" role="status">
          {report.ok && <p className="rounded-lg bg-good-soft px-4 py-2.5 text-good">{report.ok}</p>}
          {report.errors.length > 0 && (
            <ul className="rounded-lg bg-bad-soft px-4 py-2.5 text-bad">
              {report.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {report.warn.length > 0 && (
            <div className="rounded-lg bg-warn-soft px-4 py-2.5">
              <p className="font-bold text-warn">시뮬레이터가 모르거나 거부한 정답 줄 {report.warn.length}개</p>
              <p className="text-xs text-muted">오타인지 확인하세요. 맞는 명령이면 그대로 두어도 훈련과 채점이 됩니다.</p>
              <ul className="code mt-1 max-h-48 overflow-y-auto text-[13px]">
                {report.warn.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {open && (
        <section className="card p-4">
          <textarea className="input code h-96 resize-y !text-[13px]" aria-label="문제 JSON" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-3 flex justify-end gap-2">
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>
              닫기
            </button>
            <button className="btn btn-primary" onClick={() => take(text) && setOpen(false)}>
              저장
            </button>
          </div>
        </section>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-muted">내 문제 {custom.length}개</h2>
          <div className="flex gap-1.5">
            <button className="btn btn-sm" disabled={!custom.length} onClick={() => download("cm-내문제.json", toProblemFile(custom))}>
              내 문제 내보내기
            </button>
            <button className="btn btn-sm" onClick={() => download("cm-전체문제.json", toProblemFile(problems))}>
              샘플까지 내보내기
            </button>
          </div>
        </div>
        {custom.length === 0 ? (
          <p className="text-sm text-muted">아직 추가한 문제가 없습니다.</p>
        ) : (
          <ul className="card divide-y divide-line">
            {custom.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <a className="font-semibold hover:text-accent" href={`#/p/${encodeURIComponent(p.id)}/follow`}>
                    {p.title}
                  </a>
                  <p className="text-xs text-muted">
                    {trackInfo(p.track)?.label} · {p.category} · <span className="code">{p.id}</span>
                  </p>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => edit(p)}>
                  수정
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => window.confirm(`"${p.title}" 문제를 삭제할까요?`) && removeCustom(p.id)}>
                  삭제
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
