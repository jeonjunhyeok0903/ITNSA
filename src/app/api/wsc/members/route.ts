import { cloudUser } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { cloudEnabled } from "@/lib/supabase";
import { isWscAdminId } from "@/lib/wsc";

/**
 * WSC 멤버 관리 (관리자 = MYSW_WSC_USERS에 적힌 사람만). 표와 규칙은 supabase/wsc-members.sql
 * - GET → { state, members }
 * - POST { code, name } → 추가
 * - DELETE { code } → 삭제
 * 로그인한 사람의 권한으로 DB를 부르므로, DB에 등록된 관리자가 아니면 여기를 지나도 DB가 거부한다.
 */
export type WscMember = { code: string; name: string; addedAt: string; active: boolean };
/** ready: 쓸 수 있음 · no-table: SQL을 아직 실행 안 함 · not-admin: DB에는 관리자로 등록 안 됨 */
export type WscMembersView = { state: "ready" | "no-table" | "not-admin"; members: WscMember[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOT_DB_ADMIN = "데이터베이스에 관리자로 등록돼 있지 않아요. supabase/wsc-members.sql에 내 코드를 넣고 다시 실행해 주세요.";
const NO_TABLE = "멤버 목록을 아직 안 만들었어요. Supabase에서 supabase/wsc-members.sql을 먼저 실행해 주세요.";

type DbError = { code?: string; message: string };
// PostgREST: PGRST205 = 표 없음, PGRST202 = 함수 없음 · Postgres: 42P01 = 표 없음, 42883 = 함수 없음
const isMissing = (e: DbError | null) => !!e?.code && ["PGRST205", "PGRST202", "42P01", "42883"].includes(e.code);

async function admin() {
  if (!cloudEnabled()) return { res: json({ error: "내 PC 모드에는 멤버 기능이 없어요." }, 404) };
  const user = await cloudUser();
  if (!user) return { res: json({ error: "로그인이 필요합니다." }, 401) };
  if (!isWscAdminId(user.id)) return { res: json({ error: "WSC 관리자만 할 수 있어요." }, 403) };
  return { user };
}

async function readCode(req: Request) {
  const body = (await req.json().catch(() => null)) as { code?: unknown; name?: unknown } | null;
  return {
    code: typeof body?.code === "string" ? body.code.trim().toLowerCase() : "",
    name: typeof body?.name === "string" ? body.name.trim() : "",
  };
}

export async function GET() {
  try {
    const { user, res } = await admin();
    if (!user) return res;
    const [who, list] = await Promise.all([
      user.sb.rpc("mysw_is_wsc_admin"),
      user.sb.from("wsc_members").select("user_id, name, added_by, added_at").order("added_at"),
    ]);
    if (isMissing(who.error) || isMissing(list.error)) return json<WscMembersView>({ state: "no-table", members: [] });
    const error = who.error ?? list.error;
    if (error) throw new Error(`멤버 목록을 불러오지 못했어요: ${error.message}`);
    if (who.data !== true) return json<WscMembersView>({ state: "not-admin", members: [] });
    return json<WscMembersView>({
      state: "ready",
      members: (list.data ?? []).map((m) => ({
        code: m.user_id,
        name: m.name,
        addedAt: m.added_at,
        active: isWscAdminId(String(m.added_by)),
      })),
    });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, res } = await admin();
    if (!user) return res;
    const { code, name } = await readCode(req);
    if (!UUID.test(code))
      return json({ error: "사용자 코드 모양이 아니에요. 친구의 ITNSA 설정 → 내 사용자 코드 → 복사로 받은 값을 그대로 넣어 주세요." }, 400);
    if (!name) return json({ error: "누구인지 알아볼 수 있게 이름을 적어 주세요." }, 400);
    if (name.length > 30) return json({ error: "이름은 30자까지 쓸 수 있어요." }, 400);
    if (code === user.id.toLowerCase()) return json({ error: "내 코드예요. 관리자는 추가하지 않아도 항상 WSC를 쓸 수 있어요." }, 400);
    if (isWscAdminId(code)) return json({ error: "이미 관리자인 사람이에요. 추가하지 않아도 WSC를 쓸 수 있어요." }, 400);

    const { error } = await user.sb.from("wsc_members").insert({ user_id: code, name });
    if (!error) return json({ ok: true });
    if (error.code === "23505") return json({ error: "이미 추가한 사람이에요. 아래 목록을 확인해 주세요." }, 409);
    if (error.code === "23503") return json({ error: "이 코드로 가입한 사람이 없어요. 친구가 ITNSA에 가입했는지, 코드가 맞는지 확인해 주세요." }, 400);
    if (error.code === "42501") return json({ error: NOT_DB_ADMIN }, 403);
    if (isMissing(error)) return json({ error: NO_TABLE }, 503);
    throw new Error(`추가하지 못했어요: ${error.message}`);
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, res } = await admin();
    if (!user) return res;
    const { code } = await readCode(req);
    if (!UUID.test(code)) return json({ error: "사용자 코드 모양이 아니에요." }, 400);
    const { data, error } = await user.sb.from("wsc_members").delete().eq("user_id", code).select("user_id");
    if (isMissing(error)) return json({ error: NO_TABLE }, 503);
    if (error) throw new Error(`삭제하지 못했어요: ${error.message}`);
    // DB 관리자가 아니면 오류 없이 0줄만 지워진다 → 지워진 것처럼 보이지 않게 알려 준다
    if (!data?.length) return json({ error: "지우지 못했어요. 이미 지워졌거나 데이터베이스에 관리자로 등록돼 있지 않아요." }, 409);
    return json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
