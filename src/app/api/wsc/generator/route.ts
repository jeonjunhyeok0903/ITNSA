import { promises as fs } from "fs";
import path from "path";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { canUseWsc } from "@/lib/wsc";

/** GET → 과제 생성기 HTML (허용된 사람만). 파일은 `npm run sync:wsc`로 갱신한다 */
export async function GET() {
  try {
    const [allowed] = await Promise.all([canUseWsc(), requireCtx()]);
    if (!allowed) return json({ error: "WSC 메뉴를 쓸 수 있는 계정이 아니에요." }, 403);
    // 배포본에 이 파일이 들어가도록 next.config.ts의 outputFileTracingIncludes에 적어 두었다
    const html = await fs.readFile(path.join(process.cwd(), "src/wsc/generator.html"));
    return new Response(new Uint8Array(html), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        // 생성기는 파일 하나로 다 돌아가므로 바깥과의 통신은 막는다 (인쇄 창·미리보기에도 그대로 적용됨)
        "Content-Security-Policy":
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      },
    });
  } catch (err) {
    return fail(err);
  }
}
