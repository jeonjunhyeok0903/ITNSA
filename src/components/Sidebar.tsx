"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent } from "react";
import { cmNavigate } from "@/lib/cmNavigate";
import Icon, { type IconName } from "./Icon";
import Logo from "./Logo";
import "./InstallApp"; // 모든 화면에서 서비스 워커 등록 + 설치 신호 받기

type Props = {
  sessions: { id: string; topic: string }[];
  ai: { provider: string; model: string; ready: boolean };
  /** WSC 메뉴를 쓸 수 있는 사람인지 (서버에서 확인한 값) */
  wsc: boolean;
};

const PROVIDER_LABEL: Record<string, string> = { ollama: "내 PC AI", gemini: "Gemini", claude: "Claude" };

const NAV: { href: string; label: string; icon: IconName; desktopOnly?: boolean; wscOnly?: boolean }[] = [
  { href: "/", label: "학습", icon: "home" },
  { href: "/review", label: "복습", icon: "review" },
  { href: "/insights", label: "분석", icon: "chart" },
  { href: "/search", label: "검색", icon: "search", desktopOnly: true }, // 휴대폰은 홈 화면 검색칸으로
  { href: "/history", label: "기록", icon: "calendar" },
  { href: "/wsc", label: "WSC", icon: "network", wscOnly: true },
  { href: "/cm", label: "명령어", icon: "terminal", wscOnly: true },
  { href: "/settings", label: "설정", icon: "settings" },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" || pathname.startsWith("/s/") : pathname.startsWith(href);
}

/** 이미 명령어 훈련 화면이면 메뉴를 다시 눌렀을 때 훈련 첫 화면으로 (주소의 # 뒤만 바뀌어서 Link로는 화면이 안 바뀜) */
function goCmHome(e: MouseEvent, pathname: string, href: string) {
  if (href !== "/cm" || pathname !== "/cm" || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  cmNavigate("#/");
}

/** 데스크톱 왼쪽 사이드바 */
export function Sidebar({ sessions, ai, wsc }: Props) {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 border-r border-line bg-surface px-4 py-5 lg:flex">
      <Link href="/" className="flex items-center gap-2.5 px-2">
        <Logo size={26} className="text-accent" />
        <span className="text-base font-bold tracking-tight">ITNSA</span>
      </Link>

      <nav className="flex flex-col gap-0.5">
        {NAV.filter((n) => wsc || !n.wscOnly).map((n) => {
          const on = isActive(pathname, n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              onClick={(e) => goCmHome(e, pathname, n.href)}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                on ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <Icon name={n.icon} />
              {n.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <p className="px-2.5 pb-1 text-xs text-muted">오늘의 학습</p>
        {sessions.length === 0 && <p className="px-2.5 text-xs text-muted/70">아직 없어요</p>}
        {sessions.map((s) => {
          const on = pathname === `/s/${s.id}`;
          return (
            <Link
              key={s.id}
              href={`/s/${s.id}`}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-medium ${
                on ? "bg-surface-2 text-ink" : "text-muted hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${on ? "bg-accent" : "bg-line"}`} />
              <span className="truncate">{s.topic}</span>
            </Link>
          );
        })}
      </div>

      <AiStatus ai={ai} />
    </aside>
  );
}

function AiStatus({ ai }: { ai: Props["ai"] }) {
  return (
    <Link href="/settings" className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-xs text-muted hover:text-ink" title={ai.model}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${ai.ready ? "bg-good" : "bg-warn"}`} />
      <span className="truncate">
        {PROVIDER_LABEL[ai.provider] ?? ai.provider} · {ai.ready ? ai.model : "키 설정 필요"}
      </span>
    </Link>
  );
}

/** 모바일 아래쪽 탭 바 */
export function MobileNav({ wsc }: Pick<Props, "wsc">) {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex h-14 border-t border-line bg-surface/95 backdrop-blur lg:hidden">
      {NAV.filter((n) => !n.desktopOnly && (wsc || !n.wscOnly)).map((n) => {
        const on = isActive(pathname, n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            onClick={(e) => goCmHome(e, pathname, n.href)}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${on ? "text-accent" : "text-muted"}`}
          >
            <Icon name={n.icon} size={20} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
