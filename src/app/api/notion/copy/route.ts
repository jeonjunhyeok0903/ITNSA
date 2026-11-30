import { requireCtx } from "@/lib/context";
import { buildDayReport } from "@/lib/dayExport";
import { fail, json } from "@/lib/http";

export const maxDuration = 300;

/** POST { date } → 노션에 붙여넣을 그날 기록 (Markdown + HTML). 노션 연결 없이 쓸 수 있다 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const { date } = (await req.json()) as { date?: string };
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);
    return json(await buildDayReport(ctx, date));
  } catch (err) {
    return fail(err);
  }
}
