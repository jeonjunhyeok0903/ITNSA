import { TRACK_LIST, trackInfo } from "@/modules";
import Icon, { type IconName } from "./Icon";
import FreePage from "./pages/Free";
import Home from "./pages/Home";
import ManagePage from "./pages/Manage";
import NotesPage from "./pages/Notes";
import ProblemPage from "./pages/Problem";
import TrackPage from "./pages/Track";
import { useNotes, useProblems, useRoute } from "./store";

export default function App() {
  const route = useRoute();
  const problems = useProblems();
  const [page, arg, sub] = route;
  const problem = page === "p" ? problems.find((p) => p.id === arg) : undefined;
  const section = page === "p" ? (problem?.track ?? "") : page === "free" || page === "track" ? arg : (page ?? "home");

  let body;
  if (page === "track" && trackInfo(arg)) body = <TrackPage info={trackInfo(arg)!} problems={problems.filter((p) => p.track === arg)} />;
  else if (page === "free" && trackInfo(arg)) body = <FreePage key={arg} info={trackInfo(arg)!} device={sub} />;
  else if (problem) body = <ProblemPage key={problem.id} problem={problem} problems={problems} mode={sub} />;
  else if (page === "notes") body = <NotesPage problems={problems} />;
  else if (page === "manage") body = <ManagePage problems={problems} />;
  else body = <Home problems={problems} />;

  return (
    <div className="flex h-full max-md:flex-col">
      <Sidebar section={section} />
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">{body}</main>
    </div>
  );
}

function Sidebar({ section }: { section: string }) {
  const notes = useNotes();
  const nav: { id: string; href: string; label: string; icon: IconName; badge?: string }[] = [
    { id: "home", href: "#/", label: "홈", icon: "home" },
    ...TRACK_LIST.map((t) => ({ id: t.id, href: `#/track/${t.id}`, label: t.label, icon: t.icon, badge: t.exam })),
    { id: "notes", href: "#/notes", label: "오답 노트", icon: "review", badge: notes.length ? String(notes.length) : undefined },
    { id: "manage", href: "#/manage", label: "문제 관리", icon: "file" },
  ];
  return (
    <aside className="flex w-52 shrink-0 flex-col gap-5 border-r border-line bg-surface px-3 py-5 max-md:w-full max-md:flex-row max-md:items-center max-md:gap-2 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:py-2">
      <a href="#/" className="flex items-baseline gap-2 px-2.5">
        <span className="text-lg font-extrabold tracking-tight text-accent">CM</span>
        <span className="text-xs text-muted max-md:hidden">명령어 암기 훈련</span>
      </a>
      <nav className="flex flex-col gap-0.5 max-md:flex-row">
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
