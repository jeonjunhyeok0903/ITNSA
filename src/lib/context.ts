import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { cache } from "react";
import type { AiConfig } from "./ai-types";
import { emptyDB, readDB, writeDB, UPLOAD_DIR } from "./db";
import { decrypt, encrypt } from "./secret";
import {
  applyPatch,
  readLocalSettings,
  SECRET_KEYS,
  toAiConfig,
  writeLocalSettings,
  type Settings,
  type SettingsPatch,
} from "./settings";
import { cloudEnabled, supabaseServer } from "./supabase";
import { isAllowedEmail } from "./allowed";
import type { DB } from "./types";

/**
 * 요청 하나에서 쓰는 "현재 사용자" 정보와 저장소.
 * - 로컬 모드: 이 PC 혼자 쓰는 JSON 파일 + data/uploads
 * - 클라우드 모드: Supabase 로그인 사용자별 DB 행 + Storage 폴더
 */
export type Ctx = {
  mode: "local" | "cloud";
  userId: string;
  email: string | null;
  db: { read(): Promise<DB>; write<T>(fn: (db: DB) => T | Promise<T>): Promise<T> };
  files: {
    put(name: string, data: Buffer, mime: string): Promise<void>;
    get(name: string): Promise<Buffer>;
    remove(names: string[]): Promise<void>;
    /** 클라우드 모드만: 브라우저가 원본을 직접 받는 5분짜리 링크 (Vercel 응답 4.5MB 제한을 피하려고) */
    signedUrl?(name: string): Promise<string>;
  };
  settings: Settings;
  saveSettings(patch: SettingsPatch): Promise<Settings>;
  ai: AiConfig;
};

export class UnauthorizedError extends Error {
  constructor() {
    super("로그인이 필요합니다.");
  }
}

// ───────────────────────── 로컬 모드 ─────────────────────────
function localCtx(): Ctx {
  const settings = readLocalSettings();
  return {
    mode: "local",
    userId: "local",
    email: null,
    db: { read: readDB, write: writeDB },
    files: {
      async put(name, data) {
        await fs.mkdir(UPLOAD_DIR, { recursive: true });
        await fs.writeFile(path.join(UPLOAD_DIR, name), data);
      },
      get: (name) => fs.readFile(path.join(UPLOAD_DIR, name)),
      async remove(names) {
        await Promise.all(names.map((n) => fs.rm(path.join(UPLOAD_DIR, n), { force: true })));
      },
    },
    settings,
    async saveSettings(patch) {
      writeLocalSettings(patch);
      return readLocalSettings();
    },
    ai: toAiConfig(settings, true),
  };
}

// ───────────────────────── 클라우드 모드 (Supabase) ─────────────────────────
const BUCKET = "attachments";

function decryptSettings(raw: Record<string, string> | null): Settings {
  const s = { ...(raw ?? {}) } as Record<string, string>;
  for (const k of SECRET_KEYS) if (s[k]) s[k] = decrypt(s[k]);
  return s as Settings;
}

function encryptSettings(s: Settings): Record<string, string> {
  const out = { ...s } as Record<string, string>;
  for (const k of SECRET_KEYS) if (out[k]) out[k] = encrypt(out[k]);
  return out;
}

/** 로그인한 사용자 (요청당 한 번만 확인). 로그인 안 했거나 학교 계정이 아니면 null */
export const cloudUser = cache(async () => {
  const sb = await supabaseServer();
  // 토큰 서명을 이 서버에서 확인 (Supabase 서버 왕복 없음). 데이터 접근은 DB 보안 규칙(RLS)이 한 번 더 막아 준다
  const { data: auth } = await sb.auth.getClaims();
  const claims = auth?.claims;
  if (!claims?.sub) return null;
  // 학교 계정(gsm.hs.kr)이 아니면 로그인 안 한 것으로 본다
  const email = typeof claims.email === "string" ? claims.email : null;
  if (!isAllowedEmail(email)) return null;
  return { sb, id: claims.sub, email };
});

async function cloudCtx(): Promise<Ctx | null> {
  const user = await cloudUser();
  if (!user) return null;
  const { sb, id: uid, email } = user;

  async function readRow(): Promise<{ db: DB; version: number | null }> {
    const { data, error } = await sb.from("user_data").select("data, version").eq("user_id", uid).maybeSingle();
    if (error) throw new Error(`데이터를 불러오지 못했어요: ${error.message}`);
    if (!data) return { db: emptyDB(), version: null };
    return { db: { ...emptyDB(), ...(data.data as Partial<DB>) }, version: data.version as number };
  }

  // 설정과 학습 데이터를 동시에 불러온다 (순서대로 기다리지 않게). 미리 받은 데이터는 첫 번째 읽기에 쓴다
  let prefetched: Promise<{ db: DB; version: number | null }> | null = readRow();
  prefetched.catch(() => {});
  const takeRow = () => {
    const p = prefetched ?? readRow();
    prefetched = null;
    return p;
  };

  const { data: srow, error: serror } = await sb.from("user_settings").select("data").eq("user_id", uid).maybeSingle();
  // 실패를 "설정 없음"으로 넘기면 다음 저장이 키·노션 연결을 지운다
  if (serror) throw new Error(`설정을 불러오지 못했어요: ${serror.message}`);
  let settings = decryptSettings((srow?.data as Record<string, string> | undefined) ?? null);

  return {
    mode: "cloud",
    userId: uid,
    email,
    db: {
      read: async () => (await takeRow()).db,
      // 동시에 두 요청이 저장해도 덮어쓰지 않도록 version 값으로 비교 후 저장 (실패하면 다시 시도)
      async write(fn) {
        for (let attempt = 0; attempt < 6; attempt++) {
          const { db, version } = await (attempt === 0 ? takeRow() : readRow());
          const result = await fn(db);
          if (version === null) {
            const { error } = await sb.from("user_data").insert({ user_id: uid, data: db, version: 1 });
            if (!error) return result;
            if (error.code !== "23505") throw new Error(`저장 실패: ${error.message}`);
          } else {
            const { data, error } = await sb
              .from("user_data")
              .update({ data: db, version: version + 1, updated_at: new Date().toISOString() })
              .eq("user_id", uid)
              .eq("version", version)
              .select("user_id");
            if (error) throw new Error(`저장 실패: ${error.message}`);
            if (data && data.length === 1) return result;
          }
          await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
        }
        throw new Error("저장이 겹쳐서 실패했어요. 다시 시도해 주세요.");
      },
    },
    files: {
      async put(name, data, mime) {
        const { error } = await sb.storage.from(BUCKET).upload(`${uid}/${name}`, data, { contentType: mime, upsert: true });
        if (error) throw new Error(`파일 저장 실패: ${error.message}`);
      },
      async get(name) {
        const { data, error } = await sb.storage.from(BUCKET).download(`${uid}/${name}`);
        if (error || !data) throw new Error(`파일을 불러오지 못했어요: ${error?.message ?? name}`);
        return Buffer.from(await data.arrayBuffer());
      },
      async remove(names) {
        if (names.length) await sb.storage.from(BUCKET).remove(names.map((n) => `${uid}/${n}`));
      },
      async signedUrl(name) {
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(`${uid}/${name}`, 300);
        if (error || !data) throw new Error(`파일 링크를 만들지 못했어요: ${error?.message ?? name}`);
        return data.signedUrl;
      },
    },
    settings,
    async saveSettings(patch) {
      const next = applyPatch(settings, patch);
      const { error } = await sb
        .from("user_settings")
        .upsert({ user_id: uid, data: encryptSettings(next), updated_at: new Date().toISOString() });
      if (error) throw new Error(`설정 저장 실패: ${error.message}`);
      settings = next; // 같은 요청 안에서 여러 번 저장해도 앞의 변경이 사라지지 않게
      return next;
    },
    ai: toAiConfig(settings, false),
  };
}

/** 현재 요청의 사용자 컨텍스트. 클라우드 모드에서 로그인 안 했으면 null */
export const getCtx = cache(async (): Promise<Ctx | null> => (cloudEnabled() ? cloudCtx() : localCtx()));

export async function requireCtx(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) throw new UnauthorizedError();
  return ctx;
}
