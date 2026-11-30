import { NextResponse } from "next/server";
import { cloudEnabled, supabaseServer } from "@/lib/supabase";

/**
 * POST { action: "login", email }  → 로그인 링크를 이메일로 보낸다
 * POST { action: "logout" }        → 로그아웃
 */
export async function POST(req: Request) {
  if (!cloudEnabled()) return NextResponse.json({ error: "클라우드 모드가 아닙니다." }, { status: 400 });
  const body = (await req.json()) as { action?: string; email?: string };
  const sb = await supabaseServer();

  if (body.action === "logout") {
    await sb.auth.signOut();
    return NextResponse.json({ ok: true });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "이메일 주소를 확인해 주세요." }, { status: 400 });
  const origin = new URL(req.url).origin;
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback` } });
  if (error) {
    const msg = /rate limit/i.test(error.message)
      ? "로그인 메일을 너무 자주 요청했어요. 잠시 후 다시 시도해 주세요."
      : `로그인 메일을 보내지 못했어요: ${error.message}`;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
