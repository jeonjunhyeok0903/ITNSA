/**
 * claude.ai를 질문이 채워진 채로 연다.
 * - 안드로이드: 이미 로그인된 Claude 앱으로 연다 (앱이 없거나 못 열면 브라우저로)
 * - 그 밖(PC 등): 매번 새 탭을 만들지 않고 "mysw-claude" 탭 하나를 다시 쓴다 → 로그인된 탭을 계속 씀
 * 어느 쪽이든 질문은 클립보드에도 복사해 둔다 (앱이 질문을 안 채워 주면 붙여넣기만 하면 됨)
 */
const CLAUDE_ANDROID_PACKAGE = "com.anthropic.claude";
const PREF_KEY = "mysw:claude-open"; // "app" | "browser"

export function claudeWebUrl(prompt: string) {
  return `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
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

export function openClaude(prompt: string, how: "auto" | "browser" = "auto") {
  navigator.clipboard?.writeText(prompt).catch(() => {});
  const web = claudeWebUrl(prompt);
  if (how === "auto" && isAndroid() && claudeOpenPref() === "app") {
    const path = web.replace(/^https:\/\//, "");
    window.location.href =
      `intent://${path}#Intent;scheme=https;package=${CLAUDE_ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(web)};end`;
    return;
  }
  const w = window.open(web, "mysw-claude");
  w?.focus();
}
