import type { Metadata, Viewport } from "next";
import { aiStatus } from "@/lib/ai";
import { getCtx } from "@/lib/context";
import { today } from "@/lib/date";
import { canUseWsc } from "@/lib/wsc";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "SIT — Study IT",
  description: "AI와 함께 공부하고, 플래시카드로 외우고, 서술형 퀴즈로 확인하는 나만의 학습 공간",
  applicationName: "SIT",
  appleWebApp: { capable: true, title: "SIT", statusBarStyle: "default" },
  openGraph: {
    type: "website",
    siteName: "SIT — Study IT",
    title: "SIT — Study IT",
    description: "AI와 함께 공부하고, 플래시카드로 외우고, 서술형 퀴즈로 확인하는 IT네트워크시스템 학습 공간",
    locale: "ko_KR",
    images: [{ url: "/pwa-icon/512", width: 512, height: 512, alt: "SIT" }],
  },
  // icons를 직접 적으면 app/icon.svg·favicon.ico·apple-icon.png 자동 연결이 꺼지므로 모두 적는다 (원본 brand/sit/)
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/pwa-icon/192", type: "image/png", sizes: "192x192" },
    ],
    apple: "/apple-icon.png",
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
