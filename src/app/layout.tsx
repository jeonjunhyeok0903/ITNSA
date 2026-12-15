import type { Metadata, Viewport } from "next";
import { aiStatus } from "@/lib/ai";
import { getCtx } from "@/lib/context";
import { today } from "@/lib/date";
import { canUseWsc } from "@/lib/wsc";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "ITNSA — IT Network Systems Administration",
  description: "AI와 함께 공부하고, 플래시카드로 외우고, 서술형 퀴즈로 확인하는 나만의 학습 공간",
  applicationName: "ITNSA",
  appleWebApp: { capable: true, title: "ITNSA", statusBarStyle: "default" },
  openGraph: {
    type: "website",
    siteName: "ITNSA — IT Network Systems Administration",
    title: "ITNSA — IT Network Systems Administration",
    description: "AI와 함께 공부하고, 플래시카드로 외우고, 서술형 퀴즈로 확인하는 IT네트워크시스템 학습 공간",
    locale: "ko_KR",
    images: [{ url: "/pwa-icon/512", width: 512, height: 512, alt: "ITNSA" }],
  },
  // icons를 직접 적으면 app/icon.svg 자동 연결이 꺼지므로 탭 아이콘도 함께 적는다 (로고 = Logo.tsx의 굽이진 S 길, 예전 MySW 로고 그대로)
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
  const wsc = canUseWsc(); // 멤버 확인은 학습 데이터 조회와 동시에 (화면이 느려지지 않게)
  const ctx = await getCtx();

  let shell: {
    sessions: { id: string; topic: string }[];
    ai: { provider: string; model: string; ready: boolean };
    wsc: boolean;
  } | null = null;
  if (ctx) {
    const [db, ai, canWsc] = await Promise.all([ctx.db.read(), aiStatus(ctx.ai), wsc]);
    const t = today();
    shell = {
      sessions: db.sessions
        .filter((s) => s.date === t)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((s) => ({ id: s.id, topic: s.topic })),
      ai: { provider: ai.provider, model: ai.model, ready: ai.ready },
      wsc: canWsc,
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
