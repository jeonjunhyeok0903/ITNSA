import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * 클라우드 모드: Supabase 환경변수가 있으면 로그인 + 사용자별 저장소를 쓴다.
 * 없으면 지금처럼 이 PC 혼자 쓰는 로컬 모드.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function cloudEnabled() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

/** 로그인한 사용자 권한으로 동작하는 클라이언트 (DB 보안 규칙(RLS)이 사용자별로 데이터를 나눠 준다) */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // 서버 컴포넌트에서는 쿠키를 쓸 수 없다 — proxy에서 세션을 갱신하므로 무시해도 된다
        }
      },
    },
  });
}
