import "server-only";
import { ApiError, GoogleGenAI, type Content, type Part } from "@google/genai";
import { z } from "zod";
import type { AiConfig, Backend, StudyEvent } from "./ai-types";
import type { Attachment, Source } from "./types";

/**
 * Google Gemini API 백엔드 — https://aistudio.google.com/apikey 에서 무료 키 발급.
 * 무료 등급은 분당/하루 요청 수 제한이 있다.
 */
export const DEFAULT_GEMINI_MODEL = process.env.MYSW_GEMINI_MODEL || "gemini-flash-latest";

/**
 * Gemini 키처럼 보이는지 대략만 확인한다. 예전 키는 AIza…, 새 키는 다른 형식(AQ.… 등)일 수 있어
 * 접두어로 막지 않는다 — 진짜로 틀린 키면 실제 호출에서 Gemini가 알려 준다.
 */
export function isGeminiKey(key: string) {
  const k = key.trim();
  return k.length >= 20 && /^[0-9A-Za-z._-]+$/.test(k) && !/x{6,}/i.test(k);
}

const clients = new Map<string, GoogleGenAI>();
function client(key: string) {
  let c = clients.get(key);
  if (!c) {
    c = new GoogleGenAI({ apiKey: key });
    clients.set(key, c);
  }
  return c;
}

/** Gemini 무료 하루 한도가 다시 채워지는 시각 (미국 태평양 시간 자정) → 한국 시간 표시 */
export function geminiResetLabel(now = new Date()) {
  const pt = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const offsetMs = now.getTime() - pt.getTime(); // PT와 UTC 차이 (서머타임 반영)
  const nextMidnightPt = new Date(pt);
  nextMidnightPt.setHours(24, 0, 0, 0);
  const reset = new Date(nextMidnightPt.getTime() + offsetMs);
  return reset.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", weekday: "short" });
}


function friendly(err: unknown): Error {
  if (err instanceof ApiError) {
    if ((err.status === 400 || err.status === 401) && /api.?key|credential|unauth/i.test(err.message)) return new Error("Gemini API 키가 올바르지 않습니다. 설정에서 다시 확인해 주세요.");
    if (err.status === 429) {
      const quota = err.message.match(/quotaId["\\:\s]+([A-Za-z0-9_-]+)/)?.[1] ?? "";
      const model = err.message.match(/model["\\:\s]+([a-z0-9.-]+)/)?.[1] ?? "";
      if (/limit:\s*0\b/.test(err.message))
        return new Error(`이 Gemini 모델(${model || "?"})은 무료로 쓸 수 없는 모델이에요. (${quota})`);
      if (/PerDay/i.test(quota))
        return new Error(
          `오늘 Gemini 무료 한도를 다 썼어요. ${geminiResetLabel()}(한국 시간)에 다시 채워져요. 그동안은 "Claude로 물어보기"를 써 주세요. (${model})`,
        );
      return new Error(`Gemini 무료 사용량(분당 한도)에 걸렸어요. 1분쯤 뒤에 다시 시도하거나 "Claude로 물어보기"를 써 주세요. (${model} ${quota})`.trim());
    }
    if (err.status === 403) {
      // 원인이 여러 가지라(키 제한, API 미사용 설정, 모델 권한) Gemini 원문을 같이 보여 준다
      const detail = err.message.replace(/AIza[0-9A-Za-z_-]+|AQ\.[0-9A-Za-z._-]+/g, "(키)").slice(0, 300);
      if (/free tier is not available/i.test(err.message))
        return new Error(
          "이 구글 계정(또는 프로젝트)은 Gemini 무료 사용이 막혀 있어요. 학교·회사 계정이면 흔히 그래요. 개인 Gmail 계정으로 Google AI Studio에 들어가 새 키를 만들어 넣어 주세요.",
        );
      if (/SERVICE_DISABLED|has not been used|is disabled/i.test(err.message))
        return new Error(`이 키의 구글 프로젝트에서 Gemini API가 꺼져 있어요. Google AI Studio에서 새 키를 만들어 넣어 주세요. (${detail})`);
      if (/API_KEY_SERVICE_BLOCKED|referer|restricted|not authorized/i.test(err.message))
        return new Error(`이 키는 사용 제한이 걸려 있어 Gemini를 부를 수 없어요. Google AI Studio에서 새 키를 만들어 넣어 주세요. (${detail})`);
      return new Error(`Gemini가 요청을 거절했어요 (403): ${detail}`);
    }
    if (err.status === 404) return new Error(`Gemini 모델을 찾을 수 없어요: ${err.message.slice(0, 200)}`);
    if (err.status === 503 || err.status === 500)
      return new Error("지금 Gemini 사용자가 너무 많아요. 잠시 후 다시 시도해 주세요. (구글 쪽 일시적 문제예요)");
    return new Error(`Gemini 오류 (${err.status}): ${err.message}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}

/** 첨부 파일 → Gemini 입력. PDF·이미지는 원본을 직접 읽힌다 (요청당 약 20MB 한도) */
async function filePart(a: Attachment, readFile: (a: Attachment) => Promise<Buffer>): Promise<Part[]> {
  if ((a.kind === "image" || a.kind === "pdf") && a.size <= 15 * 1024 * 1024) {
    const data = (await readFile(a)).toString("base64");
    const mimeType = a.kind === "pdf" ? "application/pdf" : a.mime || "image/png";
    return [{ text: `[첨부 파일: ${a.name}]` }, { inlineData: { mimeType, data } }];
  }
  return [{ text: `[첨부 파일: ${a.name}]\n${(a.text ?? "").slice(0, 300_000) || "(내용 없음)"}` }];
}

/**
 * 설정된 모델 이름을 이 키로 실제 쓸 수 있는지 확인하고, 없으면 쓸 수 있는 최신 Flash 모델로 바꾼다.
 * 구글이 모델 이름(별칭)을 자주 바꿔서 고정 이름만 쓰면 "모델을 찾을 수 없음"이 난다.
 */
const resolved = new Map<string, Promise<string[]>>();
/**
 * 시도할 모델 순서: 설정한 모델(쓸 수 있으면) → 최신 정식 Flash 1개 → 최신 Flash-Lite 1개 → 나머지.
 * 정식 Flash가 자주 붐벼서(503·무응답) 가볍고 빠른 Lite를 일찍 시도한다.
 */
function candidateModels(key: string, preferred: string, limit = 4): Promise<string[]> {
  const cacheKey = `${key}|${preferred}|${limit}`;
  let p = resolved.get(cacheKey);
  if (!p) {
    p = (async () => {
      try {
        const names: string[] = [];
        for await (const m of await client(key).models.list({ config: { pageSize: 100 } })) {
          if (m.name && (m.supportedActions ?? ["generateContent"]).includes("generateContent")) names.push(m.name.replace(/^models\//, ""));
        }
        if (names.length === 0) return [preferred];
        const version = (n: string) => parseFloat(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? "0");
        const byNewest = (a: string, b: string) => Number(/preview/.test(a)) - Number(/preview/.test(b)) || version(b) - version(a);
        const usable = names.filter((n) => /^gemini-.*flash/.test(n) && !/image|tts|live|audio|embed|exp|omni/.test(n));
        const full = usable.filter((n) => !/lite/.test(n)).sort(byNewest);
        const lite = usable.filter((n) => /lite/.test(n)).sort(byNewest);
        const ordered = [full[0], lite[0], ...full.slice(1), ...lite.slice(1)].filter((n): n is string => !!n);
        const list = [...(names.includes(preferred) ? [preferred] : []), ...ordered.filter((n) => n !== preferred)];
        return (list.length ? list : [names.find((n) => n.startsWith("gemini-")) ?? preferred]).slice(0, limit);
      } catch {
        resolved.delete(cacheKey); // 목록 조회 실패는 다음 요청에서 다시 시도
        return [preferred];
      }
    })();
    resolved.set(cacheKey, p);
  }
  return p;
}

/** 방금 실패한(붐빔·무응답·없음) 모델은 잠시 건너뛴다 — 매번 20초씩 기다리지 않게 */
const COOLDOWN_MS = 5 * 60_000;
const cooldown = new Map<string, number>();
function markBad(model: string) {
  cooldown.set(model, Date.now() + COOLDOWN_MS);
}
/** 쉬는 중인 모델을 뒤로 보낸다 (모두 쉬는 중이면 원래 순서 그대로) */
function healthyFirst(models: string[]) {
  const now = Date.now();
  const ok = models.filter((m) => (cooldown.get(m) ?? 0) < now);
  return ok.length ? [...ok, ...models.filter((m) => !ok.includes(m))] : models;
}

/**
 * 지금 답하는 모델을 먼저 쓰도록 순서를 정한다.
 * 후보 모델에 아주 짧은 요청을 동시에 보내, 처음 성공한 뒤 1.5초 안에 답한 모델들을 원래 우선순위대로 앞에 둔다.
 * 결과는 3분간 기억해서 매번 확인하지 않는다 (붐비는 모델 때문에 몇 초~20초씩 기다리던 문제 해결).
 */
const PROBE_TTL_MS = 3 * 60_000;
type Probe = { order: string[]; ok: string[]; firstError: unknown };
const probed = new Map<string, { at: number; result: Promise<Probe> }>();
function probe(key: string, models: string[]): Promise<Probe> {
  const cacheKey = `${key}|${models.join(",")}`;
  const hit = probed.get(cacheKey);
  if (hit && Date.now() - hit.at < PROBE_TTL_MS) return hit.result;
  const result = new Promise<Probe>((resolve) => {
    const ok = new Set<string>();
    let firstError: unknown = null;
    let pending = models.length;
    let grace: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (grace) clearTimeout(grace);
      const okList = models.filter((m) => ok.has(m));
      resolve({ order: [...okList, ...models.filter((m) => !ok.has(m))], ok: okList, firstError });
    };
    const hardStop = setTimeout(finish, 8_000);
    for (const m of models) {
      client(key)
        .models.generateContent({ model: m, contents: "ok", config: { abortSignal: AbortSignal.timeout(8_000) } })
        .then(() => {
          ok.add(m);
          grace ??= setTimeout(() => (clearTimeout(hardStop), finish()), 1_500);
        })
        .catch((err) => {
          firstError ??= err;
          if (tryNextModel(err) || (err instanceof Error && /abort|timeout/i.test(err.name))) markBad(m);
        })
        .finally(() => {
          if (--pending === 0) (clearTimeout(hardStop), finish());
        });
    }
  });
  probed.set(cacheKey, { at: Date.now(), result });
  // 아무 모델도 답하지 않았으면(키 오류 등) 기억하지 않고 다음에 다시 확인
  result.then((r) => r.ok.length === 0 && probed.get(cacheKey)?.result === result && probed.delete(cacheKey));
  return result;
}
const liveFirst = async (key: string, models: string[]) => healthyFirst((await probe(key, models)).order);

/** 설정 화면용 빠른 연결 확인: 지금 답하는 모델이 하나라도 있는지 (몇 초 안에 끝남) */
export async function quickCheckGemini(cfg: AiConfig): Promise<{ ok: boolean; model?: string; message: string }> {
  const models = await candidateModels(cfg.geminiKey, cfg.geminiModel || DEFAULT_GEMINI_MODEL);
  probed.delete(`${cfg.geminiKey}|${models.join(",")}`); // 방금 바꾼 키일 수 있으니 새로 확인
  const r = await probe(cfg.geminiKey, models);
  if (r.ok.length) return { ok: true, model: r.ok[0], message: `Gemini 연결됐어요! (${r.ok[0]})` };
  return { ok: false, message: r.firstError ? friendly(r.firstError).message : "Gemini가 응답하지 않아요. 잠시 후 다시 확인해 주세요." };
}

/** 무료 키는 웹 검색 한도가 작다 — 한도에 걸리면 10분 동안은 검색 없이 바로 답한다 */
const SEARCH_PAUSE_MS = 10 * 60_000;
const searchPausedUntil = new Map<string, number>();

/** 첫 응답을 기다리는 최대 시간 (이보다 오래 조용하면 붐비는 것으로 보고 다음 모델로) */
const FIRST_CHUNK_MS = 15_000;
/** 카드·퀴즈처럼 한 번에 받는 요청의 최대 대기 시간 */
const STRUCTURED_MS = 75_000;
class SlowModelError extends Error {
  constructor(model: string) {
    super(`Gemini(${model})가 응답하지 않아요. 지금 구글 쪽이 붐비는 것 같아요. 잠시 후 다시 시도해 주세요.`);
  }
}

/** 다른 모델로 바꿔 보면 될 수도 있는 오류 (붐빔·무료 한도·모델 없음·응답 없음) */
const tryNextModel = (err: unknown) =>
  err instanceof SlowModelError || (err instanceof ApiError && [404, 429, 500, 503].includes(err.status));

export type GeminiModelState = { model: string; state: "ok" | "daily" | "minute" | "busy" | "error"; ms: number };
const healthCache = new Map<string, { at: number; result: Promise<GeminiModelState[]> }>();

/** 설정 화면 "Gemini 상태": 모델마다 지금 쓸 수 있는지 / 오늘 한도를 다 썼는지 (2분 기억) */
export function geminiHealth(cfg: AiConfig, fresh = false): Promise<GeminiModelState[]> {
  const hit = healthCache.get(cfg.geminiKey);
  if (!fresh && hit && Date.now() - hit.at < 120_000) return hit.result;
  const result = testGemini(cfg, 8_000).then((rows) =>
    rows
      .filter((r) => r.ok || !/^404/.test(r.error ?? ""))
      .map((r): GeminiModelState => {
        if (r.ok) return { model: r.model, state: "ok", ms: r.ms };
        const e = r.error ?? "";
        if (/^429/.test(e)) return { model: r.model, state: "daily" in r && r.daily ? "daily" : "minute", ms: r.ms };
        if (/^(503|500)|abort|timeout/i.test(e)) return { model: r.model, state: "busy", ms: r.ms };
        return { model: r.model, state: "error", ms: r.ms };
      }),
  );
  healthCache.set(cfg.geminiKey, { at: Date.now(), result });
  result.catch(() => healthCache.delete(cfg.geminiKey));
  return result;
}

/** 설정 화면 "연결 확인": 후보 모델마다 아주 짧은 요청을 보내 결과와 걸린 시간을 알려 준다 (키는 돌려주지 않음) */
export async function testGemini(cfg: AiConfig, timeoutMs = 25_000) {
  const models = await candidateModels(cfg.geminiKey, cfg.geminiModel || DEFAULT_GEMINI_MODEL, 10);
  return Promise.all(
    models.map(async (m) => {
      const t0 = Date.now();
      try {
        const res = await client(cfg.geminiKey).models.generateContent({
          model: m,
          contents: "Reply with the single word: ok",
          config: { abortSignal: AbortSignal.timeout(timeoutMs) },
        });
        return { model: m, ok: true, ms: Date.now() - t0, reply: (res.text ?? "").slice(0, 40) };
      } catch (err) {
        const msg = err instanceof ApiError ? `${err.status} ${err.message}` : err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        return { model: m, ok: false, ms: Date.now() - t0, daily: /PerDay/i.test(msg), error: msg.replace(/AIza[0-9A-Za-z_-]+|AQ\.[0-9A-Za-z._-]+/g, "(키)").slice(0, 300) };
      }
    }),
  );
}

const isSearchError =(err: unknown) => err instanceof ApiError && err.status === 400 && /search|grounding|tool/i.test(err.message);

export function geminiBackend(cfg: AiConfig): Backend {
  const model = cfg.geminiModel || DEFAULT_GEMINI_MODEL;
  const ai = () => client(cfg.geminiKey);
  return {
    name: "gemini",
    model,
    transcriptChars: 150_000,
    hasWebSearch: true,
    readsFiles: true,

    async structured<S extends z.ZodType>(opts: { schema: S; system: string; prompt: string }) {
      let lastError = "";
      const models = await liveFirst(cfg.geminiKey, await candidateModels(cfg.geminiKey, model));
      let mi = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await ai().models.generateContent({
            model: models[mi],
            contents: attempt === 0 ? opts.prompt : `${opts.prompt}\n\n(이전 출력이 형식에 맞지 않았습니다: ${lastError})`,
            config: {
              systemInstruction: opts.system,
              abortSignal: AbortSignal.timeout(STRUCTURED_MS),
              responseMimeType: "application/json",
              responseJsonSchema: z.toJSONSchema(opts.schema),
              temperature: 0.4,
            },
          });
          const parsed = opts.schema.safeParse(JSON.parse(res.text ?? ""));
          if (parsed.success) return parsed.data as z.infer<S>;
          lastError = parsed.error.issues.map((i) => i.message).join(", ").slice(0, 200);
        } catch (e) {
          const err = e instanceof Error && /abort|timeout/i.test(e.name) ? new SlowModelError(models[mi]) : e;
          if (err instanceof SyntaxError) lastError = "JSON 파싱 실패";
          else if (tryNextModel(err) && mi < models.length - 1) {
            markBad(models[mi]);
            mi++; // 붐비거나 막힌 모델이면 다음 모델로 (형식 재시도 횟수는 쓰지 않음)
            attempt--;
          } else throw friendly(err);
        }
      }
      throw new Error("AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.");
    },

    async *stream({ system, messages, attachments, readFile, signal }): AsyncGenerator<StudyEvent> {
      const contents: Content[] = [];
      for (const m of messages) {
        const parts: Part[] = [];
        if (m.role === "user") {
          for (const info of m.attachments ?? []) {
            const a = attachments.get(info.id);
            if (a) parts.push(...(await filePart(a, readFile)));
          }
        }
        parts.push({ text: m.content });
        contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
      }

      const sources = new Map<string, Source>();
      const models = await liveFirst(cfg.geminiKey, await candidateModels(cfg.geminiKey, model));
      const run = async function* (useModel: string, withSearch: boolean): AsyncGenerator<StudyEvent> {
        // 구글이 붐빌 때 요청을 받고 아무 답도 안 주는 경우가 있어, 첫 글자가 FIRST_CHUNK_MS 안에 안 오면 끊고 다음으로
        const ctrl = new AbortController();
        const onAbort = () => ctrl.abort();
        signal?.addEventListener("abort", onAbort);
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          ctrl.abort();
        }, FIRST_CHUNK_MS);
        try {
          const stream = await ai().models.generateContentStream({
            model: useModel,
            contents,
            config: {
              systemInstruction: system,
              abortSignal: ctrl.signal,
              ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
            },
          });
          for await (const chunk of stream) {
            clearTimeout(timer);
            const text = chunk.text;
            if (text) yield { type: "text", text };
            for (const g of chunk.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
              if (g.web?.uri && !sources.has(g.web.uri)) sources.set(g.web.uri, { url: g.web.uri, title: g.web.title || g.web.uri });
            }
          }
        } catch (err) {
          if (timedOut && !signal?.aborted) throw new SlowModelError(useModel);
          throw err;
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
        }
      };

      // 모델마다: 웹 검색 포함 → (검색 오류·한도면) 검색 없이 → (붐빔·한도면) 다음 모델
      let started = false;
      let lastErr: unknown = null;
      outer: for (let i = 0; i < models.length; i++) {
        const searchOk = (searchPausedUntil.get(cfg.geminiKey) ?? 0) < Date.now();
        for (const withSearch of searchOk ? [true, false] : [false]) {
          try {
            for await (const ev of run(models[i], withSearch)) {
              started = true;
              yield ev;
            }
            lastErr = null;
            break outer;
          } catch (err) {
            if (started) throw friendly(err); // 이미 답이 나가기 시작했으면 바꿀 수 없음
            lastErr = err;
            // 모델 자체 문제(붐빔·무응답·없음)면 검색을 빼도 소용없으니 바로 다음 모델로
            const modelProblem = err instanceof SlowModelError || (err instanceof ApiError && [404, 500, 503].includes(err.status));
            const searchProblem = withSearch && !modelProblem && (isSearchError(err) || (err instanceof ApiError && err.status === 429));
            if (searchProblem) {
              searchPausedUntil.set(cfg.geminiKey, Date.now() + SEARCH_PAUSE_MS);
              yield { type: "status", text: "웹 검색 없이 답변하는 중…" };
              continue;
            }
            if (tryNextModel(err)) markBad(models[i]);
            if (tryNextModel(err) && i < models.length - 1) {
              yield { type: "status", text: "다른 Gemini 모델로 다시 시도하는 중…" };
              continue outer;
            }
            throw friendly(err);
          }
        }
      }
      if (lastErr) throw friendly(lastErr);
      if (sources.size) yield { type: "sources", sources: [...sources.values()].slice(0, 8) };
    },
  };
}

/**
 * 음성 받아쓰기 (퀴즈를 말로 답하기).
 * 주제와 문제를 같이 알려 줘서 OSPF·VLAN 같은 네트워크 용어를 정확히 적게 한다.
 */
export async function transcribeAudio(cfg: AiConfig, audio: Buffer, mimeType: string, context: { topic: string; question: string }) {
  const models = await liveFirst(cfg.geminiKey, await candidateModels(cfg.geminiKey, cfg.geminiModel || DEFAULT_GEMINI_MODEL));
  const prompt = `다음은 학습자가 서술형 문제에 말로 답한 녹음입니다. 한국어로 받아쓰기 해 주세요.
- 학습 주제: ${context.topic}
- 문제: ${context.question}
규칙:
- 말한 내용을 빠짐없이, 뜻을 바꾸지 말고 적기. 내용을 고치거나 보충하지 말 것 (채점용이라 틀린 말도 그대로)
- "음", "어", "그…" 같은 군말과 반복은 빼고 자연스러운 문장으로 문장부호를 넣기
- 전문 용어는 흔히 쓰는 표기로 (예: 오에스피에프 → OSPF, 브이랜 → VLAN, 티씨피 → TCP, 신 패킷 → SYN 패킷)
- 받아쓴 글만 출력. 말소리가 없으면 빈 문자열`;
  let lastErr: unknown = null;
  for (const m of models.slice(0, 3)) {
    try {
      const res = await client(cfg.geminiKey).models.generateContent({
        model: m,
        contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: audio.toString("base64") } }] }],
        config: { temperature: 0, abortSignal: AbortSignal.timeout(45_000) },
      });
      return (res.text ?? "").trim();
    } catch (err) {
      lastErr = err;
      if (!tryNextModel(err)) break;
      markBad(m);
    }
  }
  throw friendly(lastErr);
}
