import { requireCtx } from "@/lib/context";
import { fail } from "@/lib/http";
import { today } from "@/lib/date";

/**
 * GET → 내 학습 기록 전체를 JSON 파일로 내려받기 (백업용)
 * 주제·대화·플래시카드·퀴즈·노션 기록·첨부 정보(추출한 글 포함)가 들어간다. 첨부 원본 파일과 API 키는 넣지 않는다.
 */
export async function GET() {
  try {
    const ctx = await requireCtx();
    const db = await ctx.db.read();
    const backup = {
      app: "MySW",
      kind: "backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      account: ctx.email,
      counts: {
        sessions: db.sessions.length,
        flashcards: db.flashcards.length,
        quizzes: db.quizzes.length,
        attachments: db.attachments.length,
      },
      data: db,
    };
    return new Response(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="mysw-backup-${today()}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return fail(err);
  }
}
