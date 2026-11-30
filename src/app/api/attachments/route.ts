import { fromFile, ingest, info, type IngestInput } from "@/lib/attachments";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import type { Attachment } from "@/lib/types";

export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 업로드 후 글 추출. 두 가지 방식:
 * - 로컬 모드: multipart (sessionId, files[])
 * - 클라우드 모드: 브라우저가 저장소 `<사용자id>/incoming/<staged>` 에 먼저 올린 뒤
 *   JSON { sessionId, staged, name, type } 만 보낸다 (Vercel 요청 4.5MB 제한 회피)
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    let sessionId: string;
    let inputs: IngestInput[];
    let stagedName: string | null = null;

    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await req.json()) as { sessionId?: string; staged?: string; name?: string; type?: string };
      if (ctx.mode !== "cloud") return json({ error: "클라우드 모드에서만 쓰는 업로드 방식이에요." }, 400);
      if (!body.staged || !UUID.test(body.staged) || !body.name) return json({ error: "업로드 정보가 올바르지 않아요." }, 400);
      sessionId = String(body.sessionId ?? "");
      stagedName = `incoming/${body.staged}`;
      const buf = await ctx.files.get(stagedName);
      inputs = [{ name: body.name, type: body.type ?? "", size: buf.length, bytes: async () => buf }];
    } else {
      const form = await req.formData();
      sessionId = String(form.get("sessionId") ?? "");
      inputs = form
        .getAll("files")
        .filter((f): f is File => f instanceof File)
        .map(fromFile);
    }

    try {
      const db = await ctx.db.read();
      if (!db.sessions.some((s) => s.id === sessionId)) return json({ error: "학습 세션을 찾을 수 없습니다." }, 404);
      if (inputs.length === 0) return json({ error: "파일이 없습니다." }, 400);

      const created: Attachment[] = [];
      const errors: string[] = [];
      for (const f of inputs) {
        try {
          created.push(await ingest(ctx, sessionId, f));
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (created.length) await ctx.db.write((d) => void d.attachments.push(...created));
      if (!created.length) return json({ error: errors.join("\n") }, 400);
      return json({ attachments: created.map(info), errors });
    } finally {
      // 임시로 올린 파일은 정식 위치로 복사됐으니 지운다
      if (stagedName) await ctx.files.remove([stagedName]).catch(() => {});
    }
  } catch (err) {
    return fail(err);
  }
}
