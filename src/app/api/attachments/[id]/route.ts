import { readOriginal, removeFile } from "@/lib/attachments";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** 원본 파일 보기/다운로드 */
export async function GET(_req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const a = (await ctx.db.read()).attachments.find((x) => x.id === id);
    if (!a) return json({ error: "파일을 찾을 수 없습니다." }, 404);
    const data = await readOriginal(ctx, a);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": a.mime,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      },
    });
  } catch (err) {
    return fail(err);
  }
}

/** 아직 보내지 않은 첨부 취소 */
export async function DELETE(_req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const removed = await ctx.db.write((d) => {
      const a = d.attachments.find((x) => x.id === id);
      const used = d.sessions.some((s) => s.messages.some((m) => m.attachments?.some((x) => x.id === id)));
      if (!a || used) return null;
      d.attachments = d.attachments.filter((x) => x.id !== id);
      return a;
    });
    if (removed) await removeFile(ctx, removed);
    return json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
