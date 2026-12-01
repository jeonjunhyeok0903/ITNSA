import { aiStatus } from "@/lib/ai";
import { CLAUDE_MODELS } from "@/lib/claude";
import { quickCheckGemini, testGemini } from "@/lib/gemini";
import { requireCtx, type Ctx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { notionConfigured, notionErrorMessage, testNotion } from "@/lib/notion";
import { mask, toAiConfig, type Settings } from "@/lib/settings";

async function view(ctx: Ctx, s: Settings) {
  return {
    mode: ctx.mode,
    email: ctx.email,
    provider: s.provider ?? "auto",
    anthropicKey: mask(s.anthropicKey),
    claudeModel: toAiConfig(s, false).claudeModel,
    claudeModels: CLAUDE_MODELS,
    geminiKey: mask(s.geminiKey),
    notionToken: mask(s.notionToken),
    notionPageId: s.notionPageId ?? "",
    ai: await aiStatus(toAiConfig(s, ctx.mode === "local")),
    notion: notionConfigured(s),
  };
}

export async function GET() {
  try {
    const ctx = await requireCtx();
    return json(await view(ctx, ctx.settings));
  } catch (err) {
    return fail(err);
  }
}

/**
 * POST { provider?, anthropicKey?, geminiKey?, notionToken?, notionPageId? }
 * - 값이 없으면(undefined) 그대로, 빈 문자열이면 지움
 * - { test: "notion" } 이면 노션 연결 확인
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const body = (await req.json()) as Record<string, string | undefined> & { test?: string };
    if (body.test === "gemini" || body.test === "gemini-all") {
      const cfg = toAiConfig(ctx.settings, ctx.mode === "local");
      if (!cfg.geminiKey) return json({ ok: false, message: "Gemini 키가 없어요." }, 400);
      // gemini: 빠른 확인(화면용), gemini-all: 후보 모델별 자세한 결과(문제 찾을 때)
      if (body.test === "gemini") return json(await quickCheckGemini(cfg));
      const results = await testGemini(cfg);
      return json({ ok: results.some((r) => r.ok), results });
    }
    if (body.test === "notion") {
      try {
        const title = await testNotion(ctx.settings);
        return json({ ok: true, message: `연결됐어요! "${title}" 페이지에 기록이 쌓입니다.` });
      } catch (err) {
        return json({ ok: false, message: notionErrorMessage(err) ?? (err instanceof Error ? err.message : String(err)) }, 400);
      }
    }
    const provider = body.provider === "auto" ? "" : body.provider;
    const allowed = ctx.mode === "local" ? ["ollama", "claude", "gemini"] : ["claude", "gemini"];
    if (provider && !allowed.includes(provider)) return json({ error: "선택할 수 없는 AI입니다." }, 400);
    if (body.claudeModel && !CLAUDE_MODELS.some((m) => m.id === body.claudeModel))
      return json({ error: "선택할 수 없는 Claude 모델입니다." }, 400);
    const next = await ctx.saveSettings({
      provider,
      anthropicKey: body.anthropicKey,
      claudeModel: body.claudeModel,
      geminiKey: body.geminiKey,
      notionToken: body.notionToken,
      notionPageId: body.notionPageId,
    });
    return json(await view(ctx, next));
  } catch (err) {
    return fail(err);
  }
}
