import "server-only";
import type { Ctx } from "./context";

/**
 * WSC 메뉴(기능경기대회 과제 생성기)를 쓸 수 있는 사람인지. 화면·라우트·메뉴가 모두 이 함수로 확인한다.
 *
 * 환경변수 MYSW_WSC_USERS에 적힌 Supabase 사용자 id(쉼표 구분)만 허용하고, 비어 있으면 클라우드에서는 아무도 못 쓴다.
 * - 이메일로 허용하면 안 됨: Supabase "Confirm email"이 꺼져 있어서 남의 학교 주소로 먼저 가입할 수 있다
 * - user_settings·user_data에 허용 표시를 두면 안 됨: 사용자가 자기 행을 직접 고칠 수 있다
 */
export function canUseWsc(ctx: Pick<Ctx, "mode" | "userId"> | null): boolean {
  if (!ctx) return false;
  // 로컬 모드는 내 PC 혼자 쓰는 것이라 허용. 단, 배포본에서 Supabase 값이 빠져 로컬 모드로 뜬 경우는 막는다
  if (ctx.mode === "local") return !process.env.VERCEL;
  const allowed = (process.env.MYSW_WSC_USERS ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(ctx.userId.toLowerCase());
}
