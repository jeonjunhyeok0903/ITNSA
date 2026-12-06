import { resolveProvider } from "@/lib/ai";
import { requireCtx } from "@/lib/context";
import { isGeminiKey, transcribeAudio } from "@/lib/gemini";
import { fail, json } from "@/lib/http";

export const maxDuration = 60;

/** POST multipart: audio(wav), topic, question → { text }. Gemini 키가 있어야 함 (없으면 fallback: true) */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx();
    if (!isGeminiKey(ctx.ai.geminiKey) || resolveProvider(ctx.ai) === "ollama")
      return json({ error: "AI 받아쓰기는 Gemini 키가 있을 때만 돼요.", fallback: true }, 400);
    const form = await req.formData();
    const audio = form.get("audio");
    if (!(audio instanceof File) || audio.size === 0) return json({ error: "녹음이 비어 있어요." }, 400);
    if (audio.size > 4 * 1024 * 1024) return json({ error: "녹음이 너무 길어요. 2분 안으로 나눠서 말해 주세요." }, 400);
    const text = await transcribeAudio(ctx.ai, Buffer.from(await audio.arrayBuffer()), audio.type || "audio/wav", {
      topic: String(form.get("topic") ?? ""),
      question: String(form.get("question") ?? ""),
    });
    return json({ text });
  } catch (err) {
    return fail(err);
  }
}
