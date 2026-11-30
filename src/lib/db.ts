import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { DB } from "./types";

/**
 * 로컬 모드 저장소: 아주 단순한 JSON 파일 (data/mysw.json).
 * 클라우드 모드(Supabase)는 lib/context.ts 에서 사용자별로 따로 저장한다.
 * 라우트/페이지에서는 이 파일 대신 getCtx()의 ctx.db 를 쓴다.
 */
export const DATA_DIR = process.env.MYSW_DATA_DIR || path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "mysw.json");

export const emptyDB = (): DB => ({ sessions: [], flashcards: [], quizzes: [], notionExports: [], attachments: [] });
const empty = emptyDB;

export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

// 페이지와 API 라우트가 서로 다른 모듈 인스턴스로 번들될 수 있으므로
// 메모리 캐시 없이 매번 파일을 읽고, 쓰기 순서 큐는 globalThis에 둬서 프로세스 전체에서 공유한다.
const g = globalThis as unknown as { __myswQueue?: Promise<unknown> };
g.__myswQueue ??= Promise.resolve();

async function load(): Promise<DB> {
  try {
    const raw = await fs.readFile(DB_FILE, "utf8");
    return { ...empty(), ...(JSON.parse(raw) as Partial<DB>) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return empty();
  }
}

async function persist(db: DB) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  await fs.rename(tmp, DB_FILE);
}

/** 읽기 전용 접근 */
export async function readDB(): Promise<DB> {
  await g.__myswQueue;
  return load();
}

/** 쓰기는 한 번에 하나씩 직렬화해서 실행 */
export function writeDB<T>(fn: (db: DB) => T | Promise<T>): Promise<T> {
  const run = g.__myswQueue!.then(async () => {
    const db = await load();
    const result = await fn(db);
    await persist(db);
    return result;
  });
  g.__myswQueue = run.catch(() => undefined);
  return run;
}

export const newId = () => randomUUID();
export const nowIso = () => new Date().toISOString();
