import type { Metadata, Viewport } from "next";
import { aiStatus } from "@/lib/ai";
import { getCtx } from "@/lib/context";
import { today } from "@/lib/date";
import { canUseWsc } from "@/lib/wsc";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "MySW — My Study Way",
  description: "AI와 함께 공부하고, 플래시카드로 외우고, 서술형 퀴즈로 확인하는 나만의 학습 공간",
  appleWebApp: { capable: true, title: "MySW", statusBarStyle: "default" },
  // icons를 직접 적으면 app/icon.svg 자동 연결이 꺼지므로 탭 아이콘도 함께 적는다
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/pwa-icon/192", type: "image/png", sizes: "192x192" },
    ],
    apple: "/pwa-icon/180",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f4" },
    { media: "(prefers-color-scheme: dark)", color: "#121211" },
  ],
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();

  let shell: {
    sessions: { id: string; topic: string }[];
    ai: { provider: string; model: string; ready: boolean };
    wsc: boolean;
  } | null = null;
  if (ctx) {
    const [db, ai] = await Promise.all([ctx.db.read(), aiStatus(ctx.ai)]);
    const t = today();
    shell = {
      sessions: db.sessions
        .filter((s) => s.date === t)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((s) => ({ id: s.id, topic: s.topic })),
      ai: { provider: ai.provider, model: ai.model, ready: ai.ready },
      wsc: canUseWsc(ctx),
    };
  }

  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body className="min-h-dvh">
        {shell ? (
          <>
            <div className="flex min-h-dvh">
              <Sidebar sessions={shell.sessions} ai={shell.ai} wsc={shell.wsc} />
              <div className="min-w-0 flex-1 pb-14 lg:pb-0">{children}</div>
            </div>
            <MobileNav wsc={shell.wsc} />
          </>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
