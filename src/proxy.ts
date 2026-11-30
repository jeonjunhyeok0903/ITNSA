import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { AUTH_COOKIE, passwordHash } from "@/lib/auth";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

const PUBLIC = (p: string) => p === "/login" || p.startsWith("/auth/") || p === "/api/login" || p === "/api/auth" || p.startsWith("/api/auth/");

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // ── 클라우드 모드: Supabase 로그인 세션 갱신 + 로그인 안 했으면 /login 으로 ──
  if (SUPABASE_URL && SUPABASE_KEY) {
    let res = NextResponse.next({ request: req });
    const sb = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) req.cookies.set(name, value);
          res = NextResponse.next({ request: req });
          for (const { name, value, options } of list) res.cookies.set(name, value, options);
        },
      },
    });
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user && !PUBLIC(pathname)) {
      if (pathname.startsWith("/api/")) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
      const url = req.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      return NextResponse.redirect(url);
    }
    return res;
  }

  // ── 로컬 모드: APP_PASSWORD가 있을 때만 간단한 비밀번호 보호 ──
  const password = process.env.APP_PASSWORD;
  if (!password || PUBLIC(pathname)) return NextResponse.next();
  const cookie = req.cookies.get(AUTH_COOKIE)?.value;
  if (cookie && cookie === (await passwordHash(password))) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/|icon|apple-icon|pwa-icon|manifest.webmanifest|favicon).*)"],
};
