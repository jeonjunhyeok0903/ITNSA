"use client";
import dynamic from "next/dynamic";
import type { MouseEvent } from "react";
import { cmNavigate } from "@/lib/cmNavigate";
import "@/cm/app/train.css";

// 진도와 문제를 이 기기(localStorage)에서 읽으므로 브라우저에서만 그린다. 코드가 커서 이 화면을 열 때만 받는다
const App = dynamic(
  async () => {
    const [app, store] = await Promise.all([import("@/cm/app/App"), import("@/cm/app/store")]);
    store.setNavigator(cmNavigate);
    return app.default;
  },
  { ssr: false, loading: () => <p className="p-8 text-sm text-muted">훈련 화면을 여는 중이에요…</p> },
);

export default function CmApp() {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const href = (e.target as HTMLElement).closest("a")?.getAttribute("href");
    if (!href?.startsWith("#")) return;
    e.preventDefault();
    cmNavigate(href);
  };

  return (
    <div className="h-full" onClick={onClick}>
      <App embedded />
    </div>
  );
}
