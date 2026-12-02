import "server-only";
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./db";
import type { AiConfig, Provider } from "./ai-types";
import { DEFAULT_CLAUDE_MODEL } from "./claude";
import { DEFAULT_GEMINI_MODEL } from "./gemini";
import { DEFAULT_OLLAMA_MODEL } from "./ollama";

/** 설정 화면에서 입력하는 값 (사용자별) */
export type Settings = {
  provider?: Provider;
  anthropicKey?: string;
  /** 사용할 Claude 모델 (CLAUDE_MODELS 중 하나) */
  claudeModel?: string;
  geminiKey?: string;
  geminiModel?: string;
  ollamaModel?: string;
  /** (예전 방식) 노션 내부 통합 시크릿 — 로컬 .env 용으로만 남겨 둠 */
  notionToken?: string;
  /** 기록을 정리해 넣을 노션 페이지 id */
  notionPageId?: string;
  notionPageTitle?: string;
  // ── 노션 MCP 로그인 (OAuth) ──
  notionMcpClientId?: string;
  /** 위 client id를 등록할 때 쓴 돌아올 주소 (사이트 주소가 바뀌면 다시 등록) */
  notionMcpRedirect?: string;
  notionMcpToken?: string;
  notionMcpRefresh?: string;
  /** 토큰 만료 시각 (ms, 문자열) */
  notionMcpExpires?: string;
  /** 연결된 노션 계정 표시용 (예: "준혁 · 내 워크스페이스") */
  notionAccount?: string;
  // ── AI 정리 방식 ──
  /** daily: 날짜마다 새 하위 페이지 / topic: 주제마다 하위 페이지에 이어 쓰기 / append: 고른 페이지에 계속 추가 */
  notionLayout?: string;
  /** summary: 핵심 요약 노트 / detailed: 자세한 학습 노트 / qa: 복습용 문답 */
  notionStyle?: string;
  /** 함께 넣을 것: cards,quiz,sources (쉼표로) */
  notionInclude?: string;
  // ── claude.ai 커넥터(MCP) ──
  /** 커넥터 주소에 든 비밀 토큰 (설정 화면에서 주소를 다시 보여 주려고 암호화해 보관) */
  mcpToken?: string;
  /** 위 토큰의 sha256 — DB 함수가 이걸로 사용자를 찾는다 */
  mcpTokenHash?: string;
};
export type SettingsPatch = Partial<Record<keyof Settings, string | null>>;

/** 비밀 값 (화면에는 끝 4자리만, 클라우드 DB에는 암호화해서 저장) */
export const SECRET_KEYS = ["anthropicKey", "geminiKey", "notionToken", "notionMcpToken", "notionMcpRefresh", "mcpToken"] as const;

export function applyPatch(cur: Settings, patch: SettingsPatch): Settings {
  const out = { ...cur } as Record<string, string | undefined>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null || v.trim() === "") delete out[k];
    else out[k] = v.trim();
  }
  return out as Settings;
}

// ── 로컬 모드: data/settings.json + .env.local ──
const FILE = path.join(DATA_DIR, "settings.json");

export function readLocalSettings(): Settings {
  let s: Settings = {};
  try {
    s = JSON.parse(fs.readFileSync(FILE, "utf8")) as Settings;
  } catch {}
  const env = (k: string) => process.env[k]?.trim() || undefined;
  return {
    ...s,
    provider: s.provider ?? (env("MYSW_PROVIDER") as Provider | undefined),
    anthropicKey: s.anthropicKey ?? env("ANTHROPIC_API_KEY"),
    claudeModel: s.claudeModel,
    geminiKey: s.geminiKey ?? env("GEMINI_API_KEY"),
    geminiModel: s.geminiModel,
    ollamaModel: s.ollamaModel,
    notionToken: s.notionToken ?? env("NOTION_TOKEN"),
    notionPageId: s.notionPageId ?? env("NOTION_PARENT_PAGE_ID"),
  };
}

export function writeLocalSettings(patch: SettingsPatch) {
  let cur: Settings = {};
  try {
    cur = JSON.parse(fs.readFileSync(FILE, "utf8")) as Settings;
  } catch {}
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(applyPatch(cur, patch), null, 2), "utf8");
}

export function toAiConfig(s: Settings, allowOllama: boolean): AiConfig {
  // 클라우드에서는 Claude API를 쓰지 않는다 (설정에서 뺌 · Claude는 학습 화면의 "Claude로 물어보기"로)
  const cloud = !allowOllama;
  return {
    provider: cloud && s.provider === "claude" ? "" : (s.provider ?? ""),
    anthropicKey: cloud ? "" : (s.anthropicKey ?? ""),
    claudeModel: s.claudeModel || process.env.MYSW_MODEL || DEFAULT_CLAUDE_MODEL,
    geminiKey: s.geminiKey ?? "",
    geminiModel: s.geminiModel || DEFAULT_GEMINI_MODEL,
    ollamaModel: s.ollamaModel || DEFAULT_OLLAMA_MODEL,
    allowOllama,
  };
}

/** 화면에 보여줄 때는 끝 4자리만 */
export function mask(v?: string) {
  return v ? `••••${v.slice(-4)}` : "";
}
