import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";

/** 이메일의 로그인 링크를 누르면 여기로 돌아온다 → 세션을 만들고 홈으로 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (code) {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/", url.origin));
  }
  return NextResponse.redirect(new URL("/login?error=link", url.origin));
}
