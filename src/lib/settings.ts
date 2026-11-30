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
  notionToken?: string;
  notionPageId?: string;
};
export type SettingsPatch = Partial<Record<keyof Settings, string | null>>;

/** 비밀 값 (화면에는 끝 4자리만, 클라우드 DB에는 암호화해서 저장) */
export const SECRET_KEYS = ["anthropicKey", "geminiKey", "notionToken"] as const;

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
  return {
    provider: s.provider ?? "",
    anthropicKey: s.anthropicKey ?? "",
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
