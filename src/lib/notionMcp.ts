import "server-only";
import crypto from "crypto";
import { extractPageId } from "@notionhq/client";
import type { Ctx } from "./context";
import type { Settings } from "./settings";

/**
 * 노션 공식 MCP 서버(https://mcp.notion.com) 연결.
 * - 로그인: OAuth 2.1 + PKCE. 앱 등록은 동적 등록(/register)으로 자동 (노션 개발자 설정 필요 없음)
 * - 사용: MCP Streamable HTTP로 도구(notion-search, notion-create-pages …)를 부른다
 */
const ISSUER = "https://mcp.notion.com";
const MCP_URL = `${ISSUER}/mcp`;
const RESOURCE = ISSUER;
const PROTOCOL = "2025-06-18";

export const notionMcpConnected = (s: Settings) => Boolean(s.notionMcpToken || s.notionMcpRefresh);

const b64url = (b: Buffer) => b.toString("base64url");

/** 이 사이트 주소로 돌아오는 OAuth 클라이언트를 (필요할 때만) 등록한다 */
export async function ensureClient(ctx: Ctx, redirectUri: string): Promise<string> {
  const s = ctx.settings;
  if (s.notionMcpClientId && s.notionMcpRedirect === redirectUri) return s.notionMcpClientId;
  const res = await fetch(`${ISSUER}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "ITNSA",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { client_id?: string; error_description?: string; error?: string };
  if (!res.ok || !data.client_id) throw new Error(`노션 연결 준비에 실패했어요: ${data.error_description ?? data.error ?? res.status}`);
  await ctx.saveSettings({ notionMcpClientId: data.client_id, notionMcpRedirect: redirectUri });
  return data.client_id;
}

/** 로그인 시작: 노션 동의 화면 주소 + 콜백에서 확인할 값 */
export function authorizeUrl(clientId: string, redirectUri: string) {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  const u = new URL(`${ISSUER}/authorize`);
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: RESOURCE,
  }).toString();
  return { url: u.toString(), verifier, state };
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };

function tokenPatch(t: TokenResponse, keepRefresh?: string) {
  return {
    notionMcpToken: t.access_token ?? null,
    notionMcpRefresh: t.refresh_token ?? keepRefresh ?? null,
    notionMcpExpires: String(Date.now() + (t.expires_in ?? 3600) * 1000),
  };
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${ISSUER}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...params, resource: RESOURCE }).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  if (res.status >= 500) throw new Error(`노션 서버가 잠시 응답하지 않아요 (${res.status}). 조금 뒤에 다시 해 주세요.`);
  if (!res.ok || !data.access_token) throw new NotionAuthError(data.error_description ?? data.error ?? `토큰 요청 실패 (${res.status})`);
  return data;
}

/** 콜백: 받은 code를 토큰으로 바꿔 저장 */
export async function finishLogin(ctx: Ctx, code: string, verifier: string, redirectUri: string) {
  const clientId = ctx.settings.notionMcpClientId;
  if (!clientId) throw new Error("노션 연결을 처음부터 다시 시작해 주세요.");
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier });
  ctx.settings = await ctx.saveSettings(tokenPatch(t));
}

export class NotionAuthError extends Error {}

/** 쓸 수 있는 접근 토큰 (만료 1분 전이면 새로 받는다) */
async function accessToken(ctx: Ctx, force = false): Promise<string> {
  const s = ctx.settings;
  const fresh = s.notionMcpToken && Number(s.notionMcpExpires ?? 0) - 60_000 > Date.now();
  if (fresh && !force) return s.notionMcpToken!;
  if (!s.notionMcpRefresh || !s.notionMcpClientId) {
    if (s.notionMcpToken && !force) return s.notionMcpToken;
    throw new NotionAuthError("노션 로그인이 필요해요. 설정에서 다시 연결해 주세요.");
  }
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.notionMcpRefresh, client_id: s.notionMcpClientId }).catch((err) => {
    throw err instanceof NotionAuthError ? new NotionAuthError("노션 로그인이 만료됐어요. 다시 로그인해 주세요.") : err;
  });
  ctx.settings = await ctx.saveSettings(tokenPatch(t, s.notionMcpRefresh));
  return t.access_token!;
}

// ── MCP (Streamable HTTP) ──
type RpcResult = { result?: unknown; error?: { message: string } };

async function rpc(token: string, body: object, sessionId?: string, timeoutMs = 120_000) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL,
      ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401) throw new NotionAuthError("노션 로그인이 만료됐어요. 설정에서 다시 연결해 주세요.");
  const sid = res.headers.get("mcp-session-id") ?? sessionId;
  if (!("id" in body)) return { sid, msg: null as RpcResult | null }; // 알림은 답이 없다
  const text = await res.text();
  if (!res.ok) throw new Error(`노션 MCP 오류 (${res.status}): ${text.slice(0, 200)}`);
  let msg: RpcResult | null = null;
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    // SSE: data: 줄 중에서 이 요청의 답을 찾는다
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      try {
        const m = JSON.parse(line.slice(5).trim()) as RpcResult & { id?: number };
        if (m.id === (body as { id: number }).id) msg = m;
      } catch {}
    }
  } else msg = JSON.parse(text) as RpcResult;
  if (!msg) throw new Error("노션 MCP 응답을 읽지 못했어요.");
  return { sid, msg };
}

/** 노션 MCP 도구를 하나 부르고 글 결과를 돌려준다 */
export async function callNotionTool(ctx: Ctx, name: string, args: object, timeoutMs?: number): Promise<string> {
  const run = async (token: string) => {
    const init = await rpc(token, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "ITNSA", version: "1.0" } },
    }, undefined, timeoutMs);
    if (init.msg?.error) throw new Error(`노션 MCP 연결 실패: ${init.msg.error.message}`);
    await rpc(token, { jsonrpc: "2.0", method: "notifications/initialized" }, init.sid, timeoutMs);
    const { msg } = await rpc(token, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }, init.sid, timeoutMs);
    if (msg?.error) throw new Error(`노션 오류: ${msg.error.message}`);
    const r = msg?.result as { content?: { type: string; text?: string }[]; isError?: boolean } | undefined;
    const text = (r?.content ?? []).map((c) => c.text ?? "").join("\n");
    if (r?.isError) throw new Error(`노션 오류: ${text.slice(0, 300)}`);
    return text;
  };
  try {
    return await run(await accessToken(ctx));
  } catch (err) {
    // 토큰이 막 만료됐으면 한 번 새로 받아 다시 시도
    if (err instanceof NotionAuthError && ctx.settings.notionMcpRefresh) return run(await accessToken(ctx, true));
    throw err;
  }
}

export async function notionSelf(ctx: Ctx): Promise<string> {
  const text = await callNotionTool(ctx, "notion-get-self", {});
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    const pick = (o: unknown, ...keys: string[]) => {
      for (const k of keys) {
        const v = (o as Record<string, unknown> | undefined)?.[k];
        if (typeof v === "string" && v) return v;
      }
      return "";
    };
    const user = (j.user ?? j.bot ?? j) as Record<string, unknown>;
    const ws = (j.workspace ?? {}) as Record<string, unknown>;
    const names = [pick(user, "name", "email"), pick(ws, "name") || pick(j, "workspace_name")].filter(Boolean);
    return [...new Set(names)].join(" · ") || "노션 계정"; // 이름과 워크스페이스가 같으면 한 번만
  } catch {
    return text.slice(0, 60) || "노션 계정";
  }
}

export type NotionPageHit = { id: string; title: string; path?: string; url?: string };

export type NotionPageSearch = {
  pages: NotionPageHit[];
  /** 결과에 있었지만 기록을 넣을 수 없어 뺀 표(데이터베이스) 수 */
  databases: number;
};

/** 설정 화면에서 기다리는 요청이라 짧게 끊는다 */
const PICKER_TIMEOUT = 30_000;

function parseNotion<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("노션이 보낸 검색 결과를 읽지 못했어요. 조금 뒤에 다시 해 주세요.");
  }
}

/** 이름이 똑같은 것 → 이름에 들어 있는 것 → 본문에만 있는 것 순서 */
function titleRank(title: string, query: string): number {
  const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const t = norm(title);
  const q = norm(query);
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  return t.includes(q) ? 2 : 3;
}

/** 이름으로 찾거나, 노션 페이지 링크(또는 페이지 id)를 붙여넣으면 그 페이지를 바로 찾는다 */
export async function searchNotionPages(ctx: Ctx, query: string): Promise<NotionPageSearch> {
  const id = extractPageId(query);
  if (id) {
    const page = parseNotion<{ metadata?: { type?: string }; title?: string; url?: string }>(
      await callNotionTool(ctx, "notion-fetch", { id }, PICKER_TIMEOUT),
    );
    if (page.metadata?.type && page.metadata.type !== "page") return { pages: [], databases: 1 };
    return { pages: [{ id, title: page.title || "(제목 없음)", url: page.url }], databases: 0 };
  }
  const j = parseNotion<{ results?: { id: string; title?: string; type?: string; path?: string; url?: string }[] }>(
    await callNotionTool(ctx, "notion-search", { query, page_size: 25, max_highlight_length: 0 }, PICKER_TIMEOUT),
  );
  const results = j.results ?? [];
  const pages = results
    .filter((r) => r.type === "page")
    .map((r) => ({ id: r.id, title: r.title || "(제목 없음)", path: r.path, url: r.url }))
    .sort((a, b) => titleRank(a.title, query) - titleRank(b.title, query));
  return { pages, databases: results.filter((r) => r.type === "database").length };
}

/** 이 페이지의 바로 위 페이지가 parentId인지 (상위 페이지를 적어 두지 않은 예전 기록 확인용) */
export async function isChildOfPage(ctx: Ctx, pageId: string, parentId: string): Promise<boolean> {
  try {
    const { text } = JSON.parse(await callNotionTool(ctx, "notion-fetch", { id: pageId }, PICKER_TIMEOUT)) as { text?: string };
    const url = text?.match(/<ancestor-path>\s*<parent-page url="([^"]+)"/)?.[1];
    return Boolean(url) && samePageId(extractPageId(url!), parentId);
  } catch {
    return false;
  }
}

/** 하이픈이 있든 없든 같은 페이지 id인지 */
export function samePageId(a?: string | null, b?: string | null): boolean {
  const norm = (s?: string | null) => (s ? (extractPageId(s) ?? s) : "").replace(/-/g, "").toLowerCase();
  return Boolean(a && b) && norm(a) === norm(b);
}

/** 결과 글에서 새 페이지 id/주소를 찾는다 */
export function pageRefFrom(text: string): { id?: string; url?: string } {
  try {
    const j = JSON.parse(text) as { pages?: { id?: string; url?: string }[]; id?: string; url?: string };
    const p = j.pages?.[0] ?? j;
    if (p.id || p.url) return { id: p.id, url: p.url };
  } catch {}
  const url = text.match(/https:\/\/[^\s"')]*notion[^\s"')]*/)?.[0];
  const id = text.match(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i)?.[0];
  return { id, url };
}

export const notionPageUrl = (id: string) => `https://www.notion.so/${id.replace(/-/g, "")}`;

/** "노션으로 보내기"를 쓸 수 있는지: 노션 로그인 + 페이지 선택 (또는 예전 토큰 방식) */
export const notionReady = (s: Settings) => (notionMcpConnected(s) || Boolean(s.notionToken)) && Boolean(s.notionPageId);
