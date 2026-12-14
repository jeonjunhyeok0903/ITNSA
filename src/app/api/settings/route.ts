import { aiStatus } from "@/lib/ai";
import { geminiHealth, geminiResetLabel, quickCheckGemini, testGemini } from "@/lib/gemini";
import { requireCtx, type Ctx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { NotionAuthError, notionMcpConnected, notionReady, notionSelf } from "@/lib/notionMcp";
import { notionPrefs } from "@/lib/notionExport";
import { mask, toAiConfig, type Settings, type SettingsPatch } from "@/lib/settings";
import { isWscAdminId } from "@/lib/wsc";
import { newConnectorToken, tokenHash } from "@/lib/mcpStore";

async function view(ctx: Ctx, s: Settings) {
  const prefs = notionPrefs(s);
  return {
    mode: ctx.mode,
    email: ctx.email,
    // WSC 멤버로 추가할 때 쓰는 내 사용자 id. 본인에게만 보여 준다
    userId: ctx.mode === "cloud" ? ctx.userId : null,
    wscAdmin: ctx.mode === "cloud" && isWscAdminId(ctx.userId),
    // Claude API는 설정에서 뺐다 (claude.ai로 물어보기는 학습 화면에서 그대로 사용)
    provider: s.provider === "claude" ? "auto" : (s.provider ?? "auto"),
    geminiKey: mask(s.geminiKey),
    ai: await aiStatus(toAiConfig(s, ctx.mode === "local")),
    notion: {
      connected: notionMcpConnected(s),
      account: s.notionAccount ?? "",
      pageId: s.notionPageId ?? "",
      pageTitle: s.notionPageTitle ?? "",
      ready: notionReady(s),
      layout: prefs.layout,
      style: prefs.style,
      include: Object.entries(prefs.include).filter(([, v]) => v).map(([k]) => k),
    },
    // claude.ai 커넥터 주소 (앞에 사이트 주소를 붙여 쓴다). 본인 설정 화면에만 보여 준다
    connectorPath: s.mcpToken ? `/api/mcp/${s.mcpToken}` : null,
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

const ONE_OF = (v: string | undefined, list: string[]) => (v !== undefined && list.includes(v) ? v : undefined);

/**
 * POST { provider?, geminiKey?, notionPageId?, notionPageTitle?, notionLayout?, notionStyle?, notionInclude? }
 * - 값이 없으면(undefined) 그대로, 빈 문자열이면 지움
 * - { test: "gemini" | "gemini-all" | "notion" } 연결 확인
 * - { action: "notion-disconnect" } 노션 로그아웃
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const body = (await req.json()) as Record<string, string | undefined> & { test?: string; action?: string };
    if (body.test === "gemini" || body.test === "gemini-all") {
      const cfg = toAiConfig(ctx.settings, ctx.mode === "local");
      if (!cfg.geminiKey) return json({ ok: false, message: "Gemini 키가 없어요." }, 400);
      // gemini: 빠른 확인(화면용), gemini-all: 후보 모델별 자세한 결과(문제 찾을 때)
      if (body.test === "gemini") return json(await quickCheckGemini(cfg));
      const results = await testGemini(cfg);
      return json({ ok: results.some((r) => r.ok), results });
    }
    if (body.test === "gemini-health") {
      const cfg = toAiConfig(ctx.settings, ctx.mode === "local");
      if (!cfg.geminiKey) return json({ models: [], resetLabel: geminiResetLabel() });
      return json({ models: await geminiHealth(cfg, body.fresh === "1"), resetLabel: geminiResetLabel() });
    }
    if (body.test === "notion") {
      try {
        const account = await notionSelf(ctx);
        await ctx.saveSettings({ notionAccount: account });
        return json({ ok: true, message: `노션 연결됐어요: ${account}` });
      } catch (err) {
        return json({ ok: false, message: err instanceof Error ? err.message : String(err), relogin: err instanceof NotionAuthError }, 400);
      }
    }
    // claude.ai 커넥터: 새 주소 만들기(예전 주소는 바로 끊김) / 끊기
    if (body.action === "connector-create") {
      const token = newConnectorToken();
      return json(await view(ctx, await ctx.saveSettings({ mcpToken: token, mcpTokenHash: tokenHash(token) })));
    }
    if (body.action === "connector-delete") {
      return json(await view(ctx, await ctx.saveSettings({ mcpToken: null, mcpTokenHash: null })));
    }
    if (body.action === "notion-disconnect") {
      const next = await ctx.saveSettings({ notionMcpToken: null, notionMcpRefresh: null, notionMcpExpires: null, notionAccount: null });
      return json(await view(ctx, next));
    }

    const provider = body.provider === "auto" ? "" : body.provider;
    const allowed = ctx.mode === "local" ? ["ollama", "gemini"] : ["gemini"];
    if (provider && !allowed.includes(provider)) return json({ error: "선택할 수 없는 AI입니다." }, 400);
    const patch: SettingsPatch = {
      provider,
      geminiKey: body.geminiKey,
      notionPageId: body.notionPageId,
      notionPageTitle: body.notionPageTitle,
      notionLayout: ONE_OF(body.notionLayout, ["daily", "topic", "append"]),
      notionStyle: ONE_OF(body.notionStyle, ["summary", "detailed", "qa"]),
      notionInclude:
        body.notionInclude === undefined
          ? undefined
          : body.notionInclude
              .split(",")
              .filter((x) => ["cards", "quiz", "sources"].includes(x))
              .join(",") || "none",
    };
    // 예전에 Claude API를 골라 뒀으면 자동(=Gemini)으로 돌린다
    if (ctx.settings.provider === "claude" && provider === undefined) patch.provider = "";
    const next = await ctx.saveSettings(patch);
    return json(await view(ctx, next));
  } catch (err) {
    return fail(err);
  }
}
