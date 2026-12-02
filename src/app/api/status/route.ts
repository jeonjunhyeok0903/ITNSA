import { aiStatus } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { notionReady } from "@/lib/notionMcp";

export async function GET() {
  try {
    const ctx = await requireCtx();
    return json({ ai: await aiStatus(ctx.ai), notion: notionReady(ctx.settings), mode: ctx.mode });
  } catch (err) {
    return fail(err);
  }
}
