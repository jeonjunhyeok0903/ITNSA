import { ensureSummaries } from "@/lib/dayExport";
import { requireCtx } from "@/lib/context";
import { nowIso } from "@/lib/db";
import { fail, json } from "@/lib/http";
import { exportDayToNotion, notionConfigured, notionErrorMessage } from "@/lib/notion";

export const maxDuration = 300;

/** POST { date } → 그날 학습 기록을 AI로 정리해서 노션 페이지로 내보내기 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    if (!notionConfigured(ctx.settings))
      return json({ error: "노션이 연결되지 않았습니다. 설정 화면에서 노션을 연결하거나 \"노션용으로 복사\"를 쓰세요." }, 400);
    const { date } = (await req.json()) as { date?: string };
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);

    // 1) 요약이 없거나 오래된 세션은 AI로 요약
    await ensureSummaries(ctx, date);

    // 2) 노션 페이지 생성
    const fresh = await ctx.db.read();
    const previous = fresh.notionExports.find((e) => e.date === date);
    const result = await exportDayToNotion(ctx.settings, fresh, date, previous?.pageId);
    await ctx.db.write((d) => {
      d.notionExports = d.notionExports.filter((e) => e.date !== date);
      d.notionExports.push({ date, pageId: result.pageId, url: result.url, exportedAt: nowIso() });
    });
    return json(result);
  } catch (err) {
    const notionMsg = notionErrorMessage(err);
    if (notionMsg) {
      console.error(err);
      return json({ error: notionMsg }, 502);
    }
    return fail(err);
  }
}
