import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireCtx } from "@/lib/context";
import { finishLogin, notionSelf } from "@/lib/notionMcp";

const COOKIE = "mysw_notion_oauth";

/** 노션에서 "허용"을 누르면 여기로 돌아온다 → 토큰 저장 → 설정 화면으로 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => {
    const res = NextResponse.redirect(`${url.origin}/settings?${q}`);
    res.cookies.set(COOKIE, "", { path: "/api/notion/oauth", maxAge: 0 });
    return res;
  };
  try {
    const err = url.searchParams.get("error");
    if (err) return back(`notion=error&reason=${encodeURIComponent(err === "access_denied" ? "노션 연결을 취소했어요." : err)}`);
    const code = url.searchParams.get("code");
    const raw = (await cookies()).get(COOKIE)?.value;
    const saved = raw ? (JSON.parse(raw) as { verifier: string; state: string }) : null;
    if (!code || !saved || saved.state !== url.searchParams.get("state"))
      return back(`notion=error&reason=${encodeURIComponent("연결 시간이 지났거나 다른 창에서 열렸어요. 다시 시도해 주세요.")}`);
    const ctx = await requireCtx();
    await finishLogin(ctx, code, saved.verifier, `${url.origin}/api/notion/oauth/callback`);
    try {
      ctx.settings = await ctx.saveSettings({ notionAccount: await notionSelf(ctx) });
    } catch {}
    return back("notion=connected");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return back(`notion=error&reason=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}
