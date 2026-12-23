"use client";
import { useEffect, useState } from "react";

/**
 * 앱 설치 (PWA)
 * - 서비스 워커를 등록해서 크롬·엣지가 "앱 설치"를 띄울 수 있게 한다
 * - 안드로이드·PC 크롬: beforeinstallprompt를 받아 두었다가 "앱 설치" 버튼으로 바로 설치
 * - 아이폰 사파리: 설치 창이 없으므로 "공유 → 홈 화면에 추가" 안내
 * - 카카오톡 등 앱 안 브라우저: 설치가 안 되므로 크롬/사파리로 열라고 안내
 */
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Win = Window & { __myswInstall?: PromptEvent | null; __myswSw?: boolean };

if (typeof window !== "undefined") {
  const w = window as Win;
  if (!w.__myswSw) {
    w.__myswSw = true;
    // 설치 창 신호는 화면이 그려지기 전에 올 수 있으니 바로 받아 둔다
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      w.__myswInstall = e as PromptEvent;
      window.dispatchEvent(new Event("mysw-installable"));
    });
    window.addEventListener("appinstalled", () => {
      w.__myswInstall = null;
      window.dispatchEvent(new Event("mysw-installable"));
    });
    if ("serviceWorker" in navigator) {
      const register = () => navigator.serviceWorker.register("/sw.js").catch(() => {});
      if (document.readyState === "complete") register();
      else window.addEventListener("load", register);
    }
  }
}

type Kind = "prompt" | "ios" | "inapp" | "manual" | null;

function detect(): Kind {
  const ua = navigator.userAgent;
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  if (standalone) return null; // 이미 설치한 앱으로 열었음
  if (/KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp/i.test(ua)) return "inapp";
  if ((window as Win).__myswInstall) return "prompt";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  return "manual";
}

export default function InstallApp({ variant = "card" }: { variant?: "banner" | "card" }) {
  const [kind, setKind] = useState<Kind>(null);
  const [hidden, setHidden] = useState(true);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const update = () => setKind(detect());
    update();
    setHidden(variant === "banner" && localStorage.getItem("mysw:install-dismissed") === "1");
    window.addEventListener("mysw-installable", update);
    return () => window.removeEventListener("mysw-installable", update);
  }, [variant]);

  async function install() {
    const e = (window as Win).__myswInstall;
    if (!e) return;
    await e.prompt();
    const { outcome } = await e.userChoice;
    (window as Win).__myswInstall = null;
    if (outcome === "accepted") setDone(true);
    setKind(detect());
  }

  if (done) return variant === "card" ? <p className="text-sm text-good">설치했어요! 홈 화면(또는 바탕화면)의 ITNSA 아이콘으로 열면 돼요.</p> : null;
  // 홈 배너는 바로 설치할 수 있을 때 / 아이폰 / 앱 안 브라우저일 때만 (PC 수동 안내는 설정에서만)
  if (!kind || (variant === "banner" && (hidden || kind === "manual"))) {
    return variant === "card" && !kind ? <p className="text-sm text-good">✓ 지금 설치한 앱으로 쓰고 있어요.</p> : null;
  }

  const body =
    kind === "prompt" ? (
      <>
        <p className="text-sm">ITNSA를 앱처럼 설치하면 홈 화면 아이콘으로 바로 열리고 주소창 없이 넓게 써요.</p>
        <button className="btn btn-primary btn-sm self-start" onClick={install}>
          📲 앱 설치
        </button>
      </>
    ) : kind === "ios" ? (
      <p className="text-sm leading-relaxed">
        아이폰은 <b>사파리</b>에서 아래 <b>공유 버튼(□↑)</b> → <b>홈 화면에 추가</b>를 누르면 앱처럼 설치돼요.
      </p>
    ) : kind === "inapp" ? (
      <p className="text-sm leading-relaxed">
        카카오톡 같은 앱 안에서 열린 화면이라 설치가 안 돼요. 오른쪽 위 메뉴에서 <b>다른 브라우저로 열기</b>(크롬·사파리)를 누른 뒤 설치해 주세요.
      </p>
    ) : (
      <p className="text-sm leading-relaxed text-muted">
        설치 버튼이 안 보이면: 안드로이드 크롬은 오른쪽 위 <b className="text-ink">⋮ → 앱 설치(홈 화면에 추가)</b>, PC 크롬·엣지는 주소창 오른쪽의{" "}
        <b className="text-ink">설치 아이콘</b>을 눌러 주세요. 로그인한 상태에서 잠깐 써 본 뒤에 나타날 수 있어요.
      </p>
    );

  if (variant === "card") return <div className="flex flex-col gap-2">{body}</div>;
  return (
    <div className="flex items-start gap-3 rounded-xl bg-accent-soft px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-accent [&_p]:text-ink">{body}</div>
      <button
        className="shrink-0 text-xs text-muted underline"
        onClick={() => {
          localStorage.setItem("mysw:install-dismissed", "1");
          setHidden(true);
        }}
      >
        닫기
      </button>
    </div>
  );
}
