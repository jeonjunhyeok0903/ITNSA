import { aiStatus } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { notionConfigured } from "@/lib/notion";

export async function GET() {
  try {
    const ctx = await requireCtx();
    return json({ ai: await aiStatus(ctx.ai), notion: notionConfigured(ctx.settings), mode: ctx.mode });
  } catch (err) {
    return fail(err);
  }
}
