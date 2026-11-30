import "server-only";
import path from "path";
import type { Ctx } from "./context";
import { newId, nowIso } from "./db";
import type { Attachment, AttachmentInfo, AttachmentKind } from "./types";

export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
/** 문서 하나에서 저장할 최대 글자 수 (책 한 권 분량 정도) */
const MAX_TEXT_CHARS = 400_000;

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|log|conf|cfg|ini|ya?ml|py|js|ts|tsx|jsx|java|c|cpp|h|cs|go|rs|sh|ps1|sql)$/i;
const IMAGE_MIME = /^image\/(png|jpe?g|gif|webp)$/i;

export function kindOf(name: string, mime: string): AttachmentKind | null {
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (/\.docx$/i.test(name)) return "docx";
  if (IMAGE_MIME.test(mime) || /\.(png|jpe?g|gif|webp)$/i.test(name)) return "image";
  if (mime.startsWith("text/") || TEXT_EXT.test(name)) return "text";
  return null;
}

export const info = (a: Attachment): AttachmentInfo => ({ id: a.id, name: a.name, kind: a.kind, size: a.size, pages: a.pages });

/** 업로드된 파일 하나 (폼으로 받은 파일, 또는 브라우저가 클라우드 저장소에 먼저 올려 둔 파일) */
export type IngestInput = { name: string; type: string; size: number; bytes(): Promise<Buffer> };

export const fromFile = (f: File): IngestInput => ({
  name: f.name,
  type: f.type,
  size: f.size,
  bytes: async () => Buffer.from(await f.arrayBuffer()),
});

/**
 * 업로드된 파일을 저장하고 글을 추출한다.
 * 원본은 storedAs, 추출한 글은 storedAs + ".txt" 로 저장하고 DB에는 정보만 남긴다 (DB가 커지지 않게).
 */
export async function ingest(ctx: Ctx, sessionId: string, file: IngestInput): Promise<Attachment> {
  const kind = kindOf(file.name, file.type);
  if (!kind) throw new Error(`지원하지 않는 형식이에요: ${file.name}  (PDF, Word(.docx), 텍스트/코드, 이미지만 가능)`);
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`파일이 너무 커요 (최대 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB): ${file.name}`);

  const buf = await file.bytes();
  const id = newId();
  const ext = (path.extname(file.name).toLowerCase().match(/^\.[a-z0-9]{1,8}$/) ?? [""])[0];
  const storedAs = `${id}${ext}`;
  await ctx.files.put(storedAs, buf, file.type || "application/octet-stream");

  let text: string | undefined;
  let pages: number | undefined;
  if (kind === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const res = await extractText(pdf, { mergePages: false });
    pages = res.totalPages;
    text = res.text.map((t, i) => `[${i + 1}쪽]\n${t.trim()}`).join("\n\n");
    if (!text.replace(/\[\d+쪽\]/g, "").trim())
      text = "(이 PDF에서 글자를 추출하지 못했어요. 스캔한 이미지로 된 PDF일 수 있어요.)";
  } else if (kind === "docx") {
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } else if (kind === "text") {
    text = buf.toString("utf8");
  }
  if (text && text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS) + "\n…(이후 생략)";
  if (text) await ctx.files.put(`${storedAs}.txt`, Buffer.from(text, "utf8"), "text/plain; charset=utf-8");

  return {
    id,
    sessionId,
    name: file.name.slice(0, 200),
    mime: file.type || "application/octet-stream",
    size: file.size,
    kind,
    pages,
    storedAs,
    createdAt: nowIso(),
  };
}

export function readOriginal(ctx: Ctx, a: Attachment): Promise<Buffer> {
  return ctx.files.get(a.storedAs);
}

/** AI에 넘기기 전에 추출한 글을 불러온다 (예전 데이터는 DB에 text가 들어 있음) */
export async function withText(ctx: Ctx, list: Attachment[]): Promise<Attachment[]> {
  return Promise.all(
    list.map(async (a) => {
      if (a.text !== undefined || a.kind === "image") return a;
      try {
        return { ...a, text: (await ctx.files.get(`${a.storedAs}.txt`)).toString("utf8") };
      } catch {
        return a;
      }
    }),
  );
}

export async function removeFile(ctx: Ctx, a: Attachment) {
  await ctx.files.remove([a.storedAs, `${a.storedAs}.txt`]);
}

// ───────────── 작은 로컬 모델용: 질문과 관련 있는 부분만 골라내기 ─────────────

/** 한글은 2글자 단위, 영문/숫자는 단어 단위로 쪼갠 검색용 토큰 */
function tokens(s: string): string[] {
  const out: string[] = [];
  for (const w of s.toLowerCase().match(/[a-z0-9]+|[가-힣]+/g) ?? []) {
    if (/^[가-힣]+$/.test(w)) {
      if (w.length === 1) continue;
      for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
    } else if (w.length > 1) out.push(w);
  }
  return out;
}

function chunk(text: string, size = 900, overlap = 150): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size - overlap) chunks.push(text.slice(i, i + size));
  return chunks;
}

/** 첨부 문서에서 질문과 가장 관련 있는 부분을 maxChars 만큼 뽑는다 (간단한 BM25) */
export function relevantExcerpts(docs: Attachment[], query: string, maxChars = 2400) {
  const all = docs.flatMap((d) => chunk(d.text ?? "").map((c, i) => ({ doc: d, i, c, t: tokens(c) })));
  if (all.length === 0) return "";
  const q = [...new Set(tokens(query))];
  const df = new Map<string, number>();
  for (const ch of all) for (const tok of new Set(ch.t)) df.set(tok, (df.get(tok) ?? 0) + 1);
  const avg = all.reduce((s, c) => s + c.t.length, 0) / all.length;
  const scored = all.map((ch) => {
    const tf = new Map<string, number>();
    for (const tok of ch.t) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    let score = 0;
    for (const tok of q) {
      const f = tf.get(tok) ?? 0;
      if (!f) continue;
      const idf = Math.log(1 + (all.length - (df.get(tok) ?? 0) + 0.5) / ((df.get(tok) ?? 0) + 0.5));
      score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (ch.t.length / avg))));
    }
    return { ...ch, score };
  });
  // 관련 있는 게 없으면(예: "요약해줘") 문서 앞부분을 준다
  const picked = scored.some((s) => s.score > 0)
    ? scored.sort((a, b) => b.score - a.score)
    : scored.sort((a, b) => a.i - b.i);
  let used = 0;
  const parts: string[] = [];
  for (const p of picked) {
    if (used + p.c.length > maxChars) break;
    parts.push(`(${p.doc.name})\n${p.c.trim()}`);
    used += p.c.length;
  }
  return parts.join("\n\n---\n\n");
}
