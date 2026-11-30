import { NextResponse } from "next/server";
import { cloudEnabled, supabaseServer } from "@/lib/supabase";

/**
 * POST { action: "login", email }              → 로그인 링크를 이메일로 보낸다
 * POST { action: "password", email, password } → 비밀번호로 로그인 (메일 없이, 다른 기기에서)
 * POST { action: "set-password", password }    → (로그인한 상태) 내 계정 비밀번호 정하기
 * POST { action: "logout" }                    → 로그아웃
 */
export async function POST(req: Request) {
  if (!cloudEnabled()) return NextResponse.json({ error: "클라우드 모드가 아닙니다." }, { status: 400 });
  const body = (await req.json()) as { action?: string; email?: string; password?: string };
  const sb = await supabaseServer();

  if (body.action === "logout") {
    await sb.auth.signOut();
    return NextResponse.json({ ok: true });
  }

  if (body.action === "set-password") {
    const password = body.password ?? "";
    if (password.length < 8) return NextResponse.json({ error: "비밀번호는 8자 이상으로 정해 주세요." }, { status: 400 });
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const { error } = await sb.auth.updateUser({ password });
    if (error) return NextResponse.json({ error: `비밀번호를 저장하지 못했어요: ${error.message}` }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "이메일 주소를 확인해 주세요." }, { status: 400 });

  if (body.action === "password") {
    const { error } = await sb.auth.signInWithPassword({ email, password: body.password ?? "" });
    if (error)
      return NextResponse.json(
        { error: "이메일이나 비밀번호가 맞지 않아요. 비밀번호는 로그인된 기기의 설정에서 먼저 정해야 해요." },
        { status: 400 },
      );
    return NextResponse.json({ ok: true });
  }

  const origin = new URL(req.url).origin;
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback` } });
  if (error) {
    const msg = /rate limit/i.test(error.message)
      ? "로그인 메일을 너무 자주 요청했어요. 잠시 후 다시 시도하거나, 비밀번호로 로그인해 주세요."
      : `로그인 메일을 보내지 못했어요: ${error.message}`;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
