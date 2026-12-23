import { readOriginal, removeFile, withText } from "@/lib/attachments";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** 원본 파일 보기/다운로드. ?format=text 면 추출한 글을 JSON으로 (Claude에 붙여넣을 때 사용) */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireCtx();
    const { id } = await params;
    const a = (await ctx.db.read()).attachments.find((x) => x.id === id);
    if (!a) return json({ error: "파일을 찾을 수 없습니다." }, 404);
    if (new URL(req.url).searchParams.get("format") === "text") {
      const [t] = await withText(ctx, [a]);
      return json({ name: a.name, kind: a.kind, pages: a.pages, text: t.text ?? "" });
    }
    // 클라우드: 서버를 거치지 않고 저장소에서 바로 받게 한다 (큰 PDF도 열리도록)
    if (ctx.files.signedUrl) return Response.redirect(await ctx.files.signedUrl(a.storedAs), 302);
    const data = await readOriginal(ctx, a);
    // 올린 쪽이 정한 형식을 그대로 내보내지 않는다: HTML·SVG가 앱 주소에서 실행되면 모든 API를 쓸 수 있다
    const viewable = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"].includes(a.mime);
    const docx = a.kind === "docx";
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": viewable || docx ? a.mime : "text/plain; charset=utf-8",
        "Content-Disposition": `${docx ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
        "X-Content-Type-Options": "nosniff",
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
