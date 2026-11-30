import "server-only";
import { z } from "zod";
import type { AiConfig, Backend, StudyEvent } from "./ai-types";

/**
 * 로컬 Ollama 백엔드 (무료, 내 PC 그래픽카드로 실행)
 * https://ollama.com — 설치 후 `ollama pull <모델>` 로 모델을 받아두면 된다.
 */
export const OLLAMA_URL = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
export const DEFAULT_OLLAMA_MODEL = process.env.MYSW_OLLAMA_MODEL || "qwen3:8b";
/** 컨텍스트 길이. 8GB 그래픽카드 기준 8192가 무난 (늘리면 느려지거나 메모리 부족) */
const NUM_CTX = Number(process.env.MYSW_OLLAMA_CTX || 8192);

type OllamaMessage = { role: "system" | "user" | "assistant"; content: string };
type ChatChunk = { message?: { content?: string }; done?: boolean; error?: string };

/** Ollama가 켜져 있는지, 모델이 받아져 있는지 확인 */
export async function ollamaStatus(model: string): Promise<{ running: boolean; hasModel: boolean; models: string[] }> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2000) });
    const data = (await res.json()) as { models?: { name: string }[] };
    const models = (data.models ?? []).map((m) => m.name);
    const want = model.includes(":") ? model : `${model}:latest`;
    return { running: true, hasModel: models.includes(want), models };
  } catch {
    return { running: false, hasModel: false, models: [] };
  }
}

function friendlyError(err: unknown, model: string): Error {
  const msg = err instanceof Error ? err.message : String(err);
  if (/fetch failed|ECONNREFUSED|connect/i.test(msg))
    return new Error("Ollama가 실행 중이 아닙니다. Ollama를 설치·실행한 뒤 다시 시도하세요. (작업 표시줄 오른쪽에 라마 아이콘이 있어야 해요)");
  if (/not found/i.test(msg))
    return new Error(`모델 '${model}'이(가) 없습니다. PowerShell에서 \`ollama pull ${model}\` 을 실행하세요.`);
  return err instanceof Error ? err : new Error(msg);
}

/** /api/chat 호출. think 옵션을 지원하지 않는 모델이면 빼고 다시 시도 */
async function chat(body: Record<string, unknown> & { model: string }, signal?: AbortSignal): Promise<Response> {
  const send = (b: Record<string, unknown>) =>
    fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
      signal,
    });
  try {
    let res = await send({ think: false, ...body });
    if (!res.ok) {
      const text = await res.text();
      if (/think/i.test(text)) {
        const { think: _t, ...rest } = { think: false, ...body };
        res = await send(rest);
        if (res.ok) return res;
        throw new Error((await res.text()) || `Ollama 오류 (${res.status})`);
      }
      throw new Error(safeError(text) || `Ollama 오류 (${res.status})`);
    }
    return res;
  } catch (err) {
    if (signal?.aborted) throw err;
    throw friendlyError(err, body.model);
  }
}

function safeError(text: string) {
  try {
    return (JSON.parse(text) as { error?: string }).error ?? text;
  } catch {
    return text;
  }
}

/** <think>…</think> 같은 생각 과정 태그를 스트림에서 걸러낸다 */
function thinkFilter() {
  let inThink = false;
  let carry = "";
  return (chunk: string): string => {
    let s = carry + chunk;
    carry = "";
    let out = "";
    while (s.length) {
      if (inThink) {
        const end = s.indexOf("</think>");
        if (end === -1) {
          carry = s.slice(-8); // 태그가 잘려 들어올 수 있으니 끝부분 보관
          return out;
        }
        s = s.slice(end + 8);
        inThink = false;
      } else {
        const start = s.indexOf("<think>");
        if (start === -1) {
          // "<thi" 처럼 태그 앞부분이 끝에 걸쳐 있으면 다음 조각과 합쳐서 판단
          const partial = s.lastIndexOf("<");
          if (partial !== -1 && "<think>".startsWith(s.slice(partial))) {
            out += s.slice(0, partial);
            carry = s.slice(partial);
          } else out += s;
          return out;
        }
        out += s.slice(0, start);
        s = s.slice(start + 7);
        inThink = true;
      }
    }
    return out;
  };
}

const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

export function ollamaBackend(cfg: AiConfig): Backend {
  const model = cfg.ollamaModel || DEFAULT_OLLAMA_MODEL;
  return {
  name: "ollama",
  model,
  transcriptChars: 7000,
  hasWebSearch: false,
  readsFiles: false,

  async structured<S extends z.ZodType>(opts: { schema: S; system: string; prompt: string }) {
    const format = z.toJSONSchema(opts.schema);
    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await chat({
        model,
        stream: false,
        format,
        options: { num_ctx: NUM_CTX, temperature: 0.3 },
        messages: [
          { role: "system", content: `${opts.system}\n\n반드시 주어진 JSON 스키마에 맞는 JSON만 출력하세요. 모든 텍스트 값은 한국어로 작성하세요.` },
          { role: "user", content: attempt === 0 ? opts.prompt : `${opts.prompt}\n\n(이전 출력이 형식에 맞지 않았습니다: ${lastError}. 스키마를 정확히 지켜 주세요.)` },
        ] satisfies OllamaMessage[],
      });
      const data = (await res.json()) as ChatChunk;
      try {
        const parsed = opts.schema.safeParse(JSON.parse(stripThink(data.message?.content ?? "")));
        if (parsed.success) return parsed.data as z.infer<S>;
        lastError = parsed.error.issues.map((i) => i.message).join(", ").slice(0, 200);
      } catch (e) {
        lastError = e instanceof Error ? e.message : "JSON 파싱 실패";
      }
    }
    throw new Error("로컬 AI 응답을 해석하지 못했습니다. 다시 시도하거나 더 큰 모델을 써 보세요.");
  },

  async *stream({ system, messages, signal }): AsyncGenerator<StudyEvent> {
    yield { type: "status", text: "로컬 AI가 답변을 준비하는 중… (처음 한 번은 모델을 불러오느라 느릴 수 있어요)" };
    // 컨텍스트가 작으니 최근 대화만 보낸다
    const recent: OllamaMessage[] = [];
    // 대략 한글 1~1.5자 ≈ 1토큰. 참고자료·답변 자리를 남기고 대화는 컨텍스트의 절반 이하로
    let budget = Math.floor(NUM_CTX * 0.45);
    for (const m of [...messages].reverse()) {
      if (budget - m.content.length < 0 && recent.length > 0) break;
      budget -= m.content.length;
      recent.unshift({ role: m.role, content: m.content });
    }

    const res = await chat(
      {
        model,
        stream: true,
        options: { num_ctx: NUM_CTX, temperature: 0.6 },
        messages: [{ role: "system", content: system }, ...recent],
      },
      signal,
    );
    if (!res.body) throw new Error("Ollama 응답이 비어 있습니다.");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const filter = thinkFilter();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const chunk = JSON.parse(line) as ChatChunk;
        if (chunk.error) throw friendlyError(new Error(chunk.error), model);
        const text = filter(chunk.message?.content ?? "");
        if (text) yield { type: "text", text };
      }
    }
  },
};
}
