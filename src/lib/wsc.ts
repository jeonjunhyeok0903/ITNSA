import "server-only";
import { cache } from "react";
import { cloudUser } from "./context";
import { cloudEnabled } from "./supabase";

/**
 * WSC 메뉴(기능경기대회 과제 생성기)를 쓸 수 있는 사람. 화면·라우트·메뉴가 모두 여기서 확인한다.
 * - 관리자: 환경변수 MYSW_WSC_USERS에 적힌 Supabase 사용자 id(쉼표 구분). 항상 사용 + 멤버 추가·삭제
 * - 멤버: DB 표 wsc_members(supabase/wsc-members.sql)에 관리자가 넣은 사람
 * 둘 다 아니면 못 쓴다. 표가 없거나 조회가 실패하면 관리자만 쓸 수 있다.
 *
 * - 이메일로 허용하면 안 됨: Supabase "Confirm email"이 꺼져 있어서 남의 학교 주소로 먼저 가입할 수 있다
 * - user_settings·user_data에 허용 표시를 두면 안 됨: 사용자가 자기 행을 직접 고칠 수 있다
 */
export type WscRole = "admin" | "member" | null;

const adminIds = () =>
  (process.env.MYSW_WSC_USERS ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);

export const isWscAdminId = (userId: string) => adminIds().includes(userId.toLowerCase());

/** 현재 요청의 WSC 권한. 오류를 던지지 않으므로 다른 조회와 동시에 시작해도 된다 */
export const wscRole = cache(async (): Promise<WscRole> => {
  // 로컬 모드는 내 PC 혼자 쓰는 것이라 허용. 단, 배포본에서 Supabase 값이 빠져 로컬 모드로 뜬 경우는 막는다
  if (!cloudEnabled()) return process.env.VERCEL ? null : "member";
  try {
    const user = await cloudUser();
    if (!user) return null;
    if (isWscAdminId(user.id)) return "admin";
    const { data } = await user.sb
      .from("wsc_members")
      .select("added_by")
      .eq("user_id", user.id)
      .abortSignal(AbortSignal.timeout(2000)) // DB가 느려도 다른 화면까지 붙잡지 않게
      .maybeSingle();
    // 추가해 준 사람이 지금도 관리자일 때만 인정한다 (DB에만 남아 있는 옛 관리자가 넣은 사람은 막힘)
    return data && isWscAdminId(String(data.added_by)) ? "member" : null;
  } catch {
    return null;
  }
});

export const canUseWsc = async () => (await wscRole()) !== null;
