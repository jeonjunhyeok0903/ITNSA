import { aiStatus, notReadyMessage, studyAnswer } from "@/lib/ai";
import { info, readOriginal, withText } from "@/lib/attachments";
import { requireCtx } from "@/lib/context";
import { newId, nowIso } from "@/lib/db";
import { errorMessage, fail, json } from "@/lib/http";
import type { ChatMessage, Source, StudyStreamEvent } from "@/lib/types";

export const maxDuration = 300;

/**
 * 학습 화면의 질문 → AI 답변을 NDJSON으로 스트리밍한다.
 * body: { sessionId, message, attachmentIds? }
 */
export async function POST(req: Request) {
  try {
    return await answer(req);
  } catch (err) {
    return fail(err); // 저장 실패 등이 이유 없는 500이 되지 않게
  }
}

async function answer(req: Request) {
  let ctx;
  try {
    ctx = await requireCtx();
  } catch (err) {
    return fail(err);
  }
  const { sessionId, message, attachmentIds } = (await req.json()) as {
    sessionId?: string;
    message?: string;
    attachmentIds?: string[];
  };
  const db = await ctx.db.read();
  const session = db.sessions.find((s) => s.id === sessionId);
  if (!sessionId || !session) return json({ error: "학습 세션을 찾을 수 없습니다." }, 404);

  const status = await aiStatus(ctx.ai);
  if (!status.ready) return json({ error: notReadyMessage(status) }, 400);

  const newFiles = db.attachments.filter((a) => a.sessionId === sessionId && attachmentIds?.includes(a.id));
  const text = message?.trim() || (newFiles.length ? "첨부한 파일의 핵심 내용을 정리해서 설명해줘" : "");
  if (!text) return json({ error: "질문을 입력하세요." }, 400);

  const userMsg: ChatMessage = {
    id: newId(),
    role: "user",
    content: text,
    attachments: newFiles.length ? newFiles.map(info) : undefined,
    createdAt: nowIso(),
  };
  await ctx.db.write((d) => {
    const s = d.sessions.find((x) => x.id === sessionId);
    if (s) {
      s.messages.push(userMsg);
      s.updatedAt = nowIso();
    }
  });

  const history = [...session.messages, userMsg];
  // 이 대화에서 지금까지 첨부한 모든 파일 (추출한 글 포함)
  const usedIds = new Set(history.flatMap((m) => m.attachments?.map((a) => a.id) ?? []));
  const sessionFiles = await withText(ctx, db.attachments.filter((a) => usedIds.has(a.id)));
  const encoder = new TextEncoder();
  const c = ctx;

  const saveAssistant = (content: string, sources: Source[]) =>
    c.db.write((d) => {
      const msg: ChatMessage = {
        id: newId(),
        role: "assistant",
        content,
        sources: sources.length ? sources : undefined,
        createdAt: nowIso(),
      };
      const s = d.sessions.find((x) => x.id === sessionId);
      if (s) {
        s.messages.push(msg);
        s.updatedAt = nowIso();
      }
      return msg;
    });

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: StudyStreamEvent) => controller.enqueue(encoder.encode(JSON.stringify(ev) + "\n"));
      let fullText = "";
      let sources: Source[] = [];

      try {
        for await (const ev of studyAnswer(c.ai, session, history, sessionFiles, (a) => readOriginal(c, a), req.signal)) {
          if (ev.type === "text") fullText += ev.text;
          if (ev.type === "sources") sources = [...sources, ...ev.sources];
          send(ev);
        }
        const msg = await saveAssistant(fullText.trim() || "(응답이 비어 있습니다)", sources);
        send({ type: "done", message: msg });
      } catch (err) {
        if (req.signal.aborted) {
          // 사용자가 중단한 경우: 지금까지 받은 내용만 저장
          if (fullText.trim()) await saveAssistant(fullText.trim() + "\n\n_(중단됨)_", sources);
        } else {
          console.error(err);
          send({ type: "error", error: errorMessage(err) });
        }
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
