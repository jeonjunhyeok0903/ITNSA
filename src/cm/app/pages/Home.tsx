import { sortNotes } from "@/cm/core/notes";
import type { Problem } from "@/cm/core/types";
import { TRACK_LIST } from "@/cm/modules";
import Icon from "../Icon";
import { useNotes, useProgress } from "../store";

const STEPS = [
  ["따라치기", "정답을 보면서 한 줄씩 입력해 손에 익힙니다."],
  ["빈칸", "명령 일부를 가린 채 입력합니다."],
  ["실전", "설명만 보고 설정한 뒤 채점합니다."],
  ["오답 노트", "틀린 줄만 모아 세 번 연속 맞힐 때까지 다시 풉니다."],
];

export default function Home({ problems }: { problems: Problem[] }) {
  const progress = useProgress();
  const notes = useNotes();
  const last = Object.entries(progress)
    .flatMap(([id, p]) => Object.entries(p).map(([mode, m]) => ({ id, mode, at: m!.last })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .find((x) => problems.some((p) => p.id === x.id));
  const resume = last && problems.find((p) => p.id === last.id);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 px-8 py-10 max-md:px-4 max-md:py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">무엇을 외울까요?</h1>
          <p className="mt-1 text-sm text-muted">기능경기대회 IT네트워크시스템 1~4과제 명령어 훈련</p>
        </div>
        {resume && (
          <a className="btn" href={`#/p/${encodeURIComponent(resume.id)}/${last.mode}`}>
            이어서: {resume.title}
          </a>
        )}
      </header>

      <section className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        {TRACK_LIST.map((t) => {
          const mine = problems.filter((p) => p.track === t.id);
          const done = mine.filter((p) => progress[p.id]?.exam?.best === 100).length;
          return (
            <a key={t.id} href={`#/track/${t.id}`} className="card flex items-center gap-4 p-5 transition-colors hover:border-accent">
              <Icon name={t.icon} size={26} className="text-accent" />
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {t.label} <span className="ml-1 text-xs font-medium text-muted">{t.exam}</span>
                </p>
                <p className="text-sm text-muted">{t.summary}</p>
              </div>
              <p className="text-right text-sm tabular-nums">
                <b>{done}</b>
                <span className="text-muted">/{mine.length}</span>
                <br />
                <span className="text-xs text-muted">실전 만점</span>
              </p>
            </a>
          );
        })}
      </section>

      <a href="#/quiz" className="card flex items-center gap-4 p-5 transition-colors hover:border-accent">
        <Icon name="quiz" size={26} className="text-accent" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">
            서비스 퀴즈 <span className="ml-1 text-xs font-medium text-muted">1과제</span>
          </p>
          <p className="text-sm text-muted">Template · Basic Configuration · FW & NAT · CA 랜덤 문제 (작성 · 객관식 · 빈칸 · 순서 · 예측)</p>
        </div>
      </a>

      {notes.length > 0 && (
        <section className="card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-bold">자주 틀린 줄</h2>
            <a className="btn btn-primary btn-sm" href="#/notes/run">
              {notes.length}줄 복습하기
            </a>
          </div>
          <ul className="mt-3 flex flex-col gap-1.5">
            {sortNotes(notes)
              .slice(0, 5)
              .map((n) => (
                <li key={n.problemId + n.index + n.text} className="flex items-baseline gap-3 text-sm">
                  <span className="code min-w-0 flex-1 truncate">{n.text.trim() || "(Enter)"}</span>
                  <span className="text-xs whitespace-nowrap text-bad">{n.wrong}번 틀림</span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-sm font-bold text-muted">외우는 순서</h2>
        <ol className="mt-3 grid grid-cols-4 gap-5 max-md:grid-cols-2">
          {STEPS.map(([name, text], i) => (
            <li key={name} className="border-t-2 border-line pt-3">
              <p className="text-sm font-bold">
                {i + 1}. {name}
              </p>
              <p className="mt-1 text-[13px] text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
