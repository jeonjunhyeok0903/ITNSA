import { ensureSummaries } from "@/lib/dayExport";
import { requireCtx } from "@/lib/context";
import { nowIso } from "@/lib/db";
import { fail, json } from "@/lib/http";
import { exportDayToNotion, notionConfigured, notionErrorMessage } from "@/lib/notion";
import { NotionAuthError, notionMcpConnected } from "@/lib/notionMcp";
import { exportDayViaMcp } from "@/lib/notionExport";

export const maxDuration = 300;

/** POST { date } → 그날 학습 기록을 AI가 정리해서 노션으로 (노션 로그인(MCP)이 우선, 예전 토큰 방식도 지원) */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const { date } = (await req.json()) as { date?: string };
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);

    if (notionMcpConnected(ctx.settings)) return json(await exportDayViaMcp(ctx, date));

    if (!notionConfigured(ctx.settings))
      return json({ error: "노션이 연결되지 않았습니다. 설정에서 노션에 로그인하거나 \"노션용으로 복사\"를 쓰세요." }, 400);
    await ensureSummaries(ctx, date);
    const fresh = await ctx.db.read();
    const previous = fresh.notionExports.find((e) => e.date === date);
    const result = await exportDayToNotion(ctx.settings, fresh, date, previous?.pageId);
    await ctx.db.write((d) => {
      d.notionExports = d.notionExports.filter((e) => e.date !== date);
      d.notionExports.push({ date, pageId: result.pageId, url: result.url, exportedAt: nowIso() });
    });
    return json(result);
  } catch (err) {
    if (err instanceof NotionAuthError) return json({ error: err.message }, 401);
    const notionMsg = notionErrorMessage(err);
    if (notionMsg) {
      console.error(err);
      return json({ error: notionMsg }, 502);
    }
    return fail(err);
  }
}
