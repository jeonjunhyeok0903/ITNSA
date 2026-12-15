import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { NotionAuthError, notionMcpConnected, searchNotionPages } from "@/lib/notionMcp";

/** GET ?q=이름 또는 노션 링크 → 기록을 넣을 노션 페이지 고르기용 검색 */
export async function GET(req: Request) {
  try {
    const ctx = await requireCtx();
    if (!notionMcpConnected(ctx.settings)) return json({ error: "먼저 노션에 로그인해 주세요." }, 400);
    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
    if (!q) return json({ error: "찾을 페이지 이름이나 노션 링크를 넣어 주세요." }, 400);
    return json(await searchNotionPages(ctx, q));
  } catch (err) {
    if (err instanceof NotionAuthError) return json({ error: err.message, relogin: true }, 401);
    if (err instanceof DOMException && err.name === "TimeoutError") return json({ error: "노션이 늦게 답하고 있어요. 다시 찾아 주세요." }, 504);
    return fail(err);
  }
}
