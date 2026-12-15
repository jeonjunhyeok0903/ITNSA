import "server-only";
import { createHash, randomBytes } from "crypto";
import { createClient } from "@supabase/supabase-js";
import { emptyDB, readDB, writeDB } from "./db";
import { readLocalSettings } from "./settings";
import { cloudEnabled, SUPABASE_KEY, SUPABASE_URL } from "./supabase";
import type { DB } from "./types";

/**
 * claude.ai 커넥터(MCP)용 저장소.
 * claude.ai 서버가 부르므로 로그인 쿠키가 없다 → 커넥터 주소에 든 비밀 토큰으로 사용자를 찾는다.
 * 클라우드: 토큰 해시만 DB 함수(mysw_mcp_read/write, supabase/mcp-connector.sql)에 넘겨서 그 사용자 것만 읽고 쓴다.
 */
export const newConnectorToken = () => randomBytes(24).toString("base64url");
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export type McpDb = { read(): Promise<DB>; write<T>(fn: (db: DB) => T | Promise<T>): Promise<T> };

export class ConnectorError extends Error {}

const BAD = "커넥터 주소가 맞지 않아요. ITNSA 설정 → Claude 커넥터에서 주소를 다시 복사해 claude.ai에 넣어 주세요.";

export function connectorDb(token: string): McpDb {
  if (!/^[\w-]{20,100}$/.test(token)) throw new ConnectorError(BAD);
  const hash = tokenHash(token);

  if (!cloudEnabled()) {
    // 로컬 모드: 이 PC 설정에 저장된 해시와 비교
    if (readLocalSettings().mcpTokenHash !== hash) throw new ConnectorError(BAD);
    return { read: readDB, write: writeDB };
  }

  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  async function readRow() {
    const { data, error } = await sb.rpc("mysw_mcp_read", { p_hash: hash });
    if (error) {
      if (/function .* does not exist|Could not find the function/i.test(error.message))
        throw new ConnectorError("ITNSA 서버 준비가 덜 됐어요 (커넥터용 DB 함수가 없음). 관리자에게 supabase/mcp-connector.sql 실행을 부탁하세요.");
      throw new Error(`데이터를 불러오지 못했어요: ${error.message}`);
    }
    const row = (data as { data: Partial<DB>; version: number }[] | null)?.[0];
    if (!row) throw new ConnectorError(BAD);
    return { db: { ...emptyDB(), ...row.data } as DB, version: row.version };
  }
  return {
    read: async () => (await readRow()).db,
    async write(fn) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const { db, version } = await readRow();
        const result = await fn(db);
        const { data, error } = await sb.rpc("mysw_mcp_write", { p_hash: hash, p_data: db, p_version: version });
        if (error) throw new Error(`저장 실패: ${error.message}`);
        if (data === true) return result;
        await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
      }
      throw new Error("저장이 겹쳐서 실패했어요. 다시 시도해 주세요.");
    },
  };
}
