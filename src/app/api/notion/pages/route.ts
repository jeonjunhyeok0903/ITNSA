import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { NotionAuthError, notionMcpConnected, searchNotionPages } from "@/lib/notionMcp";

/** GET ?q= → 기록을 넣을 노션 페이지 고르기용 검색 */
export async function GET(req: Request) {
  try {
    const ctx = await requireCtx();
    if (!notionMcpConnected(ctx.settings)) return json({ error: "먼저 노션에 로그인해 주세요." }, 400);
    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
    return json({ pages: await searchNotionPages(ctx, q) });
  } catch (err) {
    if (err instanceof NotionAuthError) return json({ error: err.message, relogin: true }, 401);
    return fail(err);
  }
}
