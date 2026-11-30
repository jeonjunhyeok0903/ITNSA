import { ingest, info } from "@/lib/attachments";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import type { Attachment } from "@/lib/types";

export const maxDuration = 120;

/** POST multipart: sessionId, files[] → 업로드 후 글 추출 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    const form = await req.formData();
    const sessionId = String(form.get("sessionId") ?? "");
    const db = await ctx.db.read();
    if (!db.sessions.some((s) => s.id === sessionId)) return json({ error: "학습 세션을 찾을 수 없습니다." }, 404);
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (files.length === 0) return json({ error: "파일이 없습니다." }, 400);

    const created: Attachment[] = [];
    const errors: string[] = [];
    for (const f of files) {
      try {
        created.push(await ingest(ctx, sessionId, f));
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
    if (created.length) await ctx.db.write((d) => void d.attachments.push(...created));
    if (!created.length) return json({ error: errors.join("\n") }, 400);
    return json({ attachments: created.map(info), errors });
  } catch (err) {
    return fail(err);
  }
}
