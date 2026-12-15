/**
 * claude.ai를 질문이 채워진 채로 연다.
 * - 안드로이드: 이미 로그인된 Claude 앱으로 연다 (앱이 없거나 못 열면 브라우저로)
 * - 그 밖(PC 등): 매번 새 탭을 만들지 않고 "mysw-claude" 탭 하나를 다시 쓴다 → 로그인된 탭을 계속 씀
 * 어느 쪽이든 질문은 클립보드에도 복사해 둔다 (앱이 질문을 안 채워 주면 붙여넣기만 하면 됨)
 */
const CLAUDE_ANDROID_PACKAGE = "com.anthropic.claude";
const PREF_KEY = "mysw:claude-open"; // "app" | "browser"

/** prompt가 없으면 빈 새 대화 (첨부 내용처럼 주소에 다 못 넣는 글은 클립보드로 붙여넣기) */
export function claudeWebUrl(prompt?: string) {
  return prompt ? `https://claude.ai/new?q=${encodeURIComponent(prompt)}` : "https://claude.ai/new";
}

export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export function claudeOpenPref(): "app" | "browser" {
  try {
    return localStorage.getItem(PREF_KEY) === "browser" ? "browser" : "app";
  } catch {
    return "app";
  }
}
export function setClaudeOpenPref(v: "app" | "browser") {
  try {
    localStorage.setItem(PREF_KEY, v);
  } catch {}
}

/**
 * clip: 클립보드에 넣을 전체 글 (질문 + 첨부 자료 내용)
 * prefill: 주소(?q=)로 Claude 입력칸에 미리 채울 글. null이면 빈 대화를 열고 붙여넣기로
 */
export function openClaude(clip: string, prefill: string | null, how: "auto" | "browser" = "auto") {
  navigator.clipboard?.writeText(clip).catch(() => {});
  const web = claudeWebUrl(prefill ?? undefined);
  if (how === "auto" && isAndroid() && claudeOpenPref() === "app") {
    const path = web.replace(/^https:\/\//, "");
    window.location.href =
      `intent://${path}#Intent;scheme=https;package=${CLAUDE_ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(web)};end`;
    return;
  }
  // PC: 화면 오른쪽에 Claude 창을 따로 띄워서 ITNSA의 안내(붙여넣기 순서)를 보면서 할 수 있게 한다
  const w = window.open(web, "mysw-claude", sideWindowFeatures());
  if (w) claudeWin = w;
  w?.focus();
}

/** ITNSA가 띄운 Claude 창 (닫기 버튼용 — 새로고침하면 잃어버린다) */
let claudeWin: Window | null = null;

export function claudeWindowOpen() {
  return !!claudeWin && !claudeWin.closed;
}

/** 답을 저장한 뒤 Claude 창을 닫는다. 시크릿 채팅이었다면 그 대화는 기록에 남지 않는다 */
export function closeClaudeWindow() {
  try {
    claudeWin?.close();
  } catch {}
  claudeWin = null;
}

/** 화면 오른쪽 절반 크기의 창 (작은 화면이면 그냥 새 탭) */
function sideWindowFeatures() {
  const s = window.screen as Screen & { availLeft?: number; availTop?: number };
  if (!s?.availWidth || s.availWidth < 1000 || matchMedia("(pointer: coarse)").matches) return undefined;
  const width = Math.round(s.availWidth * 0.52);
  const left = (s.availLeft ?? 0) + s.availWidth - width;
  return `popup=yes,width=${width},height=${s.availHeight},left=${left},top=${s.availTop ?? 0}`;
}
