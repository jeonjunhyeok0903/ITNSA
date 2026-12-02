import { NextResponse } from "next/server";
import { cloudEnabled, supabaseServer } from "@/lib/supabase";
import { isAllowedEmail, notAllowedMessage } from "@/lib/allowed";

/**
 * POST { action: "signup", email, password }   → 회원가입 (메일 확인이 꺼져 있으면 바로 로그인)
 * POST { action: "password", email, password } → 이메일+비밀번호 로그인
 * POST { action: "login", email }              → (비밀번호를 잊었을 때) 가입된 이메일로 로그인 링크 보내기
 * POST { action: "set-password", password }    → (로그인한 상태) 내 계정 비밀번호 바꾸기
 * POST { action: "logout" }                    → 로그아웃
 */
export async function POST(req: Request) {
  if (!cloudEnabled()) return NextResponse.json({ error: "클라우드 모드가 아닙니다." }, { status: 400 });
  const body = (await req.json()) as { action?: string; email?: string; password?: string };
  const sb = await supabaseServer();
  const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

  if (body.action === "logout") {
    await sb.auth.signOut();
    return NextResponse.json({ ok: true });
  }

  if (body.action === "set-password") {
    const password = body.password ?? "";
    if (password.length < 8) return bad("비밀번호는 8자 이상으로 정해 주세요.");
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return bad("로그인이 필요합니다.", 401);
    const { error } = await sb.auth.updateUser({ password });
    if (error) return bad(`비밀번호를 저장하지 못했어요: ${error.message}`);
    return NextResponse.json({ ok: true });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad("이메일 주소를 확인해 주세요.");
  // 학교 계정만 (노션·Claude·Gemini 연결 계정은 상관없음)
  if (!isAllowedEmail(email)) return bad(notAllowedMessage(), 403);
  const origin = new URL(req.url).origin;
  const rateLimited = (msg: string) => /rate limit|too many/i.test(msg);

  if (body.action === "signup") {
    const password = body.password ?? "";
    if (password.length < 8) return bad("비밀번호는 8자 이상으로 정해 주세요.");
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/auth/callback` } });
    if (error) {
      if (error.code === "user_already_exists" || /already registered/i.test(error.message))
        return bad("이미 가입된 이메일이에요. 로그인해 주세요.");
      if (error.code === "weak_password") return bad("비밀번호가 너무 쉬워요. 더 길거나 복잡하게 정해 주세요.");
      if (rateLimited(error.message)) return bad("가입 메일을 너무 자주 요청했어요. 잠시 후 다시 시도해 주세요.");
      // DB 규칙(supabase/allow-domain.sql)이 막은 경우
      if (/database error saving new user/i.test(error.message)) return bad(notAllowedMessage(), 403);
      return bad(`가입하지 못했어요: ${error.message}`);
    }
    // 메일 확인을 켜 둔 상태에서 이미 있는 이메일이면 Supabase는 identities가 빈 가짜 사용자를 돌려준다
    if (data.user && data.user.identities?.length === 0) return bad("이미 가입된 이메일이에요. 로그인해 주세요.");
    return NextResponse.json({ ok: true, loggedIn: !!data.session });
  }

  if (body.action === "password") {
    const { error } = await sb.auth.signInWithPassword({ email, password: body.password ?? "" });
    if (error) {
      if (error.code === "email_not_confirmed") return bad("아직 가입 확인이 안 됐어요. 메일의 확인 링크를 먼저 눌러 주세요.");
      if (rateLimited(error.message)) return bad("로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.");
      return bad("이메일이나 비밀번호가 맞지 않아요. 처음이면 회원가입을 먼저 해 주세요.");
    }
    return NextResponse.json({ ok: true });
  }

  if (body.action === "login") {
    // 가입은 회원가입 화면에서만 — 링크 로그인은 이미 가입된 이메일만
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false },
    });
    if (error) {
      if (rateLimited(error.message)) return bad("메일을 너무 자주 요청했어요. 잠시 후 다시 시도해 주세요.");
      if (error.code === "otp_disabled" || /signups not allowed|not found/i.test(error.message))
        return bad("가입되지 않은 이메일이에요. 회원가입을 먼저 해 주세요.");
      return bad(`로그인 메일을 보내지 못했어요: ${error.message}`);
    }
    return NextResponse.json({ ok: true });
  }

  return bad("알 수 없는 요청이에요.");
}
