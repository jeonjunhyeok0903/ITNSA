import type { MetadataRoute } from "next";

/** 브라우저에서 "앱 설치"를 할 수 있게 해 주는 설정 (PWA) */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ITNSA — IT Network Systems Administration",
    short_name: "ITNSA",
    description: "AI 학습 · 플래시카드 · 서술형 퀴즈 · 날짜별 기록",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f7f4",
    theme_color: "#4f46e5",
    lang: "ko",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "오늘의 복습", short_name: "복습", url: "/review" },
      { name: "학습 기록", short_name: "기록", url: "/history" },
    ],
  };
}
