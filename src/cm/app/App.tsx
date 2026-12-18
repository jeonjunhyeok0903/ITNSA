import { TRACK_LIST, trackInfo } from "@/cm/modules";
import Icon, { type IconName } from "./Icon";
import FreePage from "./pages/Free";
import Home from "./pages/Home";
import ManagePage from "./pages/Manage";
import NotesPage from "./pages/Notes";
import ProblemPage from "./pages/Problem";
import QuizPage from "./pages/Quiz";
import TrackPage from "./pages/Track";
import { useNotes, useProblems, useRoute } from "./store";

/** embedded: 다른 앱 안에 넣을 때. 왼쪽 메뉴가 겹치지 않게 메뉴를 위쪽 한 줄로 둔다 */
export default function App({ embedded = false }: { embedded?: boolean }) {
  const route = useRoute();
  const problems = useProblems();
  const [page, arg, sub] = route;
  const problem = page === "p" ? problems.find((p) => p.id === arg) : undefined;
  const section = page === "p" ? (problem?.track ?? "") : page === "free" || page === "track" ? arg : (page ?? "home");

  let body;
  if (page === "track" && trackInfo(arg)) body = <TrackPage info={trackInfo(arg)!} problems={problems.filter((p) => p.track === arg)} />;
  else if (page === "free" && trackInfo(arg)) body = <FreePage key={arg} info={trackInfo(arg)!} device={sub} />;
  else if (problem) body = <ProblemPage key={problem.id} problem={problem} problems={problems} mode={sub} />;
  else if (page === "quiz") body = <QuizPage />;
  else if (page === "notes") body = <NotesPage problems={problems} />;
  else if (page === "manage") body = <ManagePage problems={problems} />;
  else body = <Home problems={problems} />;

  return (
    <div className={`cm flex h-full ${embedded ? "flex-col" : "max-md:flex-col"}`}>
      <Sidebar section={section} embedded={embedded} />
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">{body}</main>
    </div>
  );
}

const SIDE = {
  aside: "w-52 flex-col gap-5 border-r px-3 py-5 max-md:w-full max-md:flex-row max-md:items-center max-md:gap-2 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:py-2",
  sub: "max-md:hidden",
  nav: "flex-col max-md:flex-row",
};
const TOP = { aside: "w-full items-center gap-2 overflow-x-auto border-b px-3 py-2", sub: "hidden", nav: "flex-row" };

function Sidebar({ section, embedded }: { section: string; embedded: boolean }) {
  const cls = embedded ? TOP : SIDE;
  const notes = useNotes();
  const nav: { id: string; href: string; label: string; icon: IconName; badge?: string }[] = [
    { id: "home", href: "#/", label: "홈", icon: "home" },
    ...TRACK_LIST.map((t) => ({ id: t.id, href: `#/track/${t.id}`, label: t.label, icon: t.icon, badge: t.exam })),
    { id: "quiz", href: "#/quiz", label: "서비스 퀴즈", icon: "quiz", badge: "1과제" },
    { id: "notes", href: "#/notes", label: "오답 노트", icon: "review", badge: notes.length ? String(notes.length) : undefined },
    { id: "manage", href: "#/manage", label: "문제 관리", icon: "file" },
  ];
  return (
    <aside className={`flex shrink-0 border-line bg-surface ${cls.aside}`}>
      <a href="#/" className="flex items-baseline gap-2 px-2.5">
        <span className="text-lg font-extrabold tracking-tight text-accent">CM</span>
        <span className={`text-xs text-muted ${cls.sub}`}>명령어 암기 훈련</span>
      </a>
      <nav className={`flex gap-0.5 ${cls.nav}`}>
        {nav.map((n) => {
          const on = section === n.id;
          return (
            <a
              key={n.id}
              href={n.href}
              aria-current={on ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium whitespace-nowrap transition-colors ${on ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink"}`}
            >
              <Icon name={n.icon} />
              {n.label}
              {n.badge && <span className="ml-auto text-[11px] font-normal opacity-80">{n.badge}</span>}
            </a>
          );
        })}
      </nav>
    </aside>
  );
}
