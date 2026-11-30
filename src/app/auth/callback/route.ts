import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";

/** 이메일의 로그인 링크를 누르면 여기로 돌아온다 → 세션을 만들고 홈으로 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const sb = await supabaseServer();
  if (code) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/", url.origin));
  }
  // 이미 쓴 링크를 다시 눌렀어도 이 브라우저가 로그인돼 있으면 그냥 홈으로
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (user) return NextResponse.redirect(new URL("/", url.origin));
  return NextResponse.redirect(new URL("/login?error=link", url.origin));
}
