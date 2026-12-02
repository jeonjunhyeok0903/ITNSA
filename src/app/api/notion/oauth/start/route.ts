import { NextResponse } from "next/server";
import { requireCtx } from "@/lib/context";
import { authorizeUrl, ensureClient } from "@/lib/notionMcp";

const COOKIE = "mysw_notion_oauth";

/** GET → 노션 로그인/허용 화면으로 보낸다 (이미 노션에 로그인돼 있으면 "허용"만 누르면 됨) */
export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  try {
    const ctx = await requireCtx();
    const redirectUri = `${origin}/api/notion/oauth/callback`;
    const clientId = await ensureClient(ctx, redirectUri);
    const { url, verifier, state } = authorizeUrl(clientId, redirectUri);
    const res = NextResponse.redirect(url);
    res.cookies.set(COOKIE, JSON.stringify({ verifier, state }), {
      httpOnly: true,
      secure: origin.startsWith("https"),
      sameSite: "lax",
      path: "/api/notion/oauth",
      maxAge: 600,
    });
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.redirect(`${origin}/settings?notion=error&reason=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}
