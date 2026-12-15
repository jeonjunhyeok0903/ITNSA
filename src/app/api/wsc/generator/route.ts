import { promises as fs } from "fs";
import path from "path";
import { requireCtx } from "@/lib/context";
import { fail, json } from "@/lib/http";
import { canUseWsc } from "@/lib/wsc";

/** ITNSA와 같은 글꼴(app/layout.tsx와 같은 주소). 생성기 파일에는 바깥 주소를 넣지 않으므로 여기서 붙인다 */
const FONT_CDN = "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9";
const FONT_CSS = `${FONT_CDN}/dist/web/variable/pretendardvariable-dynamic-subset.min.css`;
/** 위 CSS가 가리키는 글꼴 파일 폴더 (CSS와 다른 곳에 있음) */
const FONT_FILES = `${FONT_CDN}/packages/pretendard/dist/web/variable/woff2-dynamic-subset/`;
const FONT_LINK = `<link rel="stylesheet" href="${FONT_CSS}">`;

/** GET → 과제 생성기 HTML (허용된 사람만). 파일은 빌드 때 scripts/wsc-generator.mjs가 ITNSA-private에서 준비한다 */
export async function GET() {
  try {
    const [allowed] = await Promise.all([canUseWsc(), requireCtx()]);
    if (!allowed) return json({ error: "WSC 메뉴를 쓸 수 있는 계정이 아니에요." }, 403);
    // 배포본에 이 파일이 들어가도록 next.config.ts의 outputFileTracingIncludes에 적어 두었다
    const html = await fs.readFile(path.join(process.cwd(), "src/wsc/generator.html"), "utf8");
    // 첫 </head>만 (뒤의 것은 인쇄용 문서를 만드는 스크립트 안의 글자)
    return new Response(html.replace("</head>", () => `${FONT_LINK}</head>`), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        // 생성기는 파일 하나로 다 돌아가므로 바깥과의 통신은 막는다 — 예외는 글꼴 CSS·파일뿐 (인쇄 창·미리보기에도 그대로 적용됨)
        "Content-Security-Policy":
          `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' ${FONT_CSS}; img-src data: blob:; font-src data: ${FONT_FILES}; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
      },
    });
  } catch (err) {
    return fail(err);
  }
}
