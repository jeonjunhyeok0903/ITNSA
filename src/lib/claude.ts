import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import type { AiConfig, Backend, StudyEvent } from "./ai-types";
import type { Attachment, Source } from "./types";

/** 설정 화면에서 고를 수 있는 Claude 모델 (비싼 순) */
export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", label: "Opus 5.5", desc: "가장 똑똑함 · 비쌈" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", desc: "충분히 똑똑함 · 절반 가격" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", desc: "빠름 · 아주 저렴" },
] as const;
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/**
 * 안전 분류기가 요청을 거절했을 때 다른 모델로 자동 재시도 (server-side fallback).
 * Haiku는 서버 쪽 fallback이 없어서 보내지 않는다.
 */
function fallbackFor(model: string): { betas?: Anthropic.Beta.AnthropicBeta[]; fallbacks?: "default" } {
  return model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
}

/** 웹 검색 도구: Haiku는 기본 버전만 지원 */
function webSearchFor(model: string): Anthropic.Beta.BetaToolUnion {
  return model.startsWith("claude-haiku")
    ? { type: "web_search_20250305", name: "web_search", max_uses: 5 }
    : { type: "web_search_20260209", name: "web_search", max_uses: 5 };
}

/** 예시 문구(sk-ant-api03-xxxx...)를 그대로 붙여넣은 경우는 키로 보지 않음 */
export function isClaudeKey(key: string) {
  return /^sk-ant-[A-Za-z0-9_-]{30,}$/.test(key.trim());
}

const clients = new Map<string, Anthropic>();
function client(key: string): Anthropic {
  let c = clients.get(key);
  if (!c) {
    c = new Anthropic({ apiKey: key });
    clients.set(key, c);
  }
  return c;
}

const REFUSAL = "AI가 이 요청을 처리할 수 없다고 응답했습니다. 질문을 조금 바꿔 보세요.";

/** 첨부 파일 → Claude 입력 블록. PDF는 그림·표까지 읽도록 원본을, 너무 크면 추출한 글을 보낸다 */
async function fileBlock(a: Attachment, readFile: (a: Attachment) => Promise<Buffer>): Promise<Anthropic.Beta.BetaContentBlockParam> {
  if (a.kind === "image") {
    const data = (await readFile(a)).toString("base64");
    const media = (/png|gif|webp/.exec(a.mime)?.[0] ? a.mime : "image/jpeg") as "image/png" | "image/jpeg" | "image/gif" | "image/webp";
    return { type: "image", source: { type: "base64", media_type: media, data } };
  }
  if (a.kind === "pdf" && a.size <= 20 * 1024 * 1024 && (a.pages ?? 0) <= 100) {
    const data = (await readFile(a)).toString("base64");
    return { type: "document", title: a.name, source: { type: "base64", media_type: "application/pdf", data } };
  }
  return {
    type: "document",
    title: a.name,
    source: { type: "text", media_type: "text/plain", data: (a.text ?? "").slice(0, 150_000) || "(내용 없음)" },
  };
}

/** Claude API 백엔드 (유료, 사용자 키 필요) */
export function claudeBackend(cfg: AiConfig): Backend {
  const model = cfg.claudeModel || DEFAULT_CLAUDE_MODEL;
  const FALLBACK = fallbackFor(model);
  const claude = () => client(cfg.anthropicKey);
  return {
    name: "claude",
    model,
    transcriptChars: 120_000,
    hasWebSearch: true,
    readsFiles: true,

    async structured<S extends z.ZodType>(opts: { schema: S; system: string; prompt: string; effort?: "low" | "medium" | "high" }) {
      const res = await claude().beta.messages.parse({
        model,
        max_tokens: 16000,
        ...FALLBACK,
        system: opts.system,
        output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
        messages: [{ role: "user", content: opts.prompt }],
      });
      if (res.stop_reason === "refusal") throw new Error(REFUSAL);
      if (!res.parsed_output) throw new Error("AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.");
      return res.parsed_output as z.infer<S>;
    },

    async *stream({ system, messages, attachments, readFile, signal }): AsyncGenerator<StudyEvent> {
      const sources = new Map<string, Source>();
      const history: Anthropic.Beta.BetaMessageParam[] = [];
      for (const m of messages) {
        const files = (m.attachments ?? []).map((a) => attachments.get(a.id)).filter((a) => a !== undefined);
        if (m.role === "user" && files.length) {
          const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
          for (const f of files) blocks.push(await fileBlock(f, readFile));
          blocks.push({ type: "text", text: m.content });
          history.push({ role: "user", content: blocks });
        } else history.push({ role: m.role, content: m.content });
      }

      // 웹 검색이 길어지면 pause_turn으로 멈출 수 있으므로 몇 번 이어서 진행
      for (let turn = 0; turn < 4; turn++) {
        const stream = claude().beta.messages.stream(
          {
            model,
            max_tokens: 32000,
            ...FALLBACK,
            // 첨부 파일이 있는 긴 대화를 매번 다시 보내므로 자동 캐싱으로 비용 절감
            cache_control: { type: "ephemeral" },
            system,
            output_config: { effort: "medium" },
            tools: [webSearchFor(model)],
            messages: history,
          },
          { signal },
        );

        for await (const ev of stream) {
          if (ev.type === "content_block_start") {
            const block = ev.content_block;
            if (block.type === "server_tool_use") yield { type: "status", text: "웹에서 자료를 찾는 중…" };
            if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
              for (const r of block.content) {
                if (r.type === "web_search_result" && !sources.has(r.url)) sources.set(r.url, { url: r.url, title: r.title || r.url });
              }
              yield { type: "status", text: "자료를 읽고 정리하는 중…" };
            }
          } else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
            yield { type: "text", text: ev.delta.text };
          }
        }

        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          yield { type: "text", text: `\n\n> ⚠️ ${REFUSAL}` };
          break;
        }
        if (final.stop_reason === "pause_turn") {
          history.push({ role: "assistant", content: final.content });
          continue;
        }
        if (final.stop_reason === "max_tokens") {
          yield { type: "text", text: "\n\n> (답변이 길어 여기서 잘렸습니다. \"이어서 설명해줘\"라고 요청하세요.)" };
        }
        break;
      }

      if (sources.size) yield { type: "sources", sources: [...sources.values()].slice(0, 8) };
    },
  };
}
