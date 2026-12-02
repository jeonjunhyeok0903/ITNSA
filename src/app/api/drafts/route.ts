import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";

const KEY = /^(chat|claude|quiz):[\w-]{1,80}$/;
const MAX_BYTES = 200_000;
const KEEP_MS = 30 * 24 * 3600_000; // 30일 지난 임시저장은 정리

/** GET ?key= → 다른 기기에서 저장한 임시저장 */
export async function GET(req: Request) {
  try {
    const ctx = await requireCtx();
    const key = new URL(req.url).searchParams.get("key") ?? "";
    if (!KEY.test(key)) return json({ error: "잘못된 키" }, 400);
    const db = await ctx.db.read();
    return json({ draft: db.drafts?.[key] ?? null });
  } catch (err) {
    return fail(err);
  }
}

/** PUT/POST { key, v, at } → 더 최신일 때만 저장 (v가 null이면 지운 기록) */
async function save(req: Request) {
  try {
    const ctx = await requireCtx();
    const text = await req.text();
    if (text.length > MAX_BYTES) return json({ error: "임시저장이 너무 커요." }, 413);
    const { key = "", v = null, at = Date.now() } = JSON.parse(text) as { key?: string; v?: unknown; at?: number };
    if (!KEY.test(key)) return json({ error: "잘못된 키" }, 400);
    const stamp = Math.min(Number(at) || Date.now(), Date.now() + 60_000);
    const saved = await ctx.db.write((d) => {
      const drafts = (d.drafts ??= {});
      if ((drafts[key]?.at ?? 0) >= stamp) return false;
      drafts[key] = { v, at: stamp };
      const old = Date.now() - KEEP_MS;
      for (const [k, x] of Object.entries(drafts)) if (x.at < old) delete drafts[k];
      return true;
    });
    return json({ ok: true, saved });
  } catch (err) {
    return fail(err);
  }
}

export const PUT = save;
export const POST = save;
