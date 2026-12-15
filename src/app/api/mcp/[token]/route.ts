import { connectorDb, ConnectorError, type McpDb } from "@/lib/mcpStore";
import { newId, nowIso } from "@/lib/db";
import { today } from "@/lib/date";
import type { ChatMessage, Flashcard, StudySession } from "@/lib/types";

/**
 * claude.ai 커넥터(원격 MCP 서버, Streamable HTTP · JSON 응답).
 * claude.ai → 설정 → 커넥터 → "사용자 지정 커넥터 추가"에 ITNSA 설정 화면의 주소를 넣으면
 * Claude가 대화 중에 ITNSA 학습 기록을 읽고, 답을 바로 저장할 수 있다.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://itnsa.vercel.app";
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = `ITNSA는 사용자의 개인 학습 앱이에요 (주제별 학습 대화 · 플래시카드 · 퀴즈).
- 사용자가 "ITNSA에 저장해", "기록해 줘"라고 하거나, 질문에 "ITNSA 주제 id"가 적혀 있으면 답한 뒤 save_answer로 질문과 답을 저장하세요.
- 저장할 답은 대화에서 한 답을 그대로(마크다운 포함) 넣으세요. 요약하지 마세요.
- 주제 id를 모르면 list_topics로 찾고, 맞는 주제가 없으면 topic 이름으로 저장하면 새 주제가 만들어져요.
- 사용자가 원하면 add_flashcards로 복습 카드를 만들 수 있어요 (앞: 짧은 질문, 뒤: 핵심 답).`;

const TOOLS = [
  {
    name: "list_topics",
    title: "ITNSA 학습 주제 목록",
    description: "ITNSA에 있는 학습 주제(최근 순)를 보여 줘요. query를 주면 이름·카테고리로 걸러요.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "찾을 주제 이름 (선택)" } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_topic",
    title: "ITNSA 주제 내용 읽기",
    description: "주제 하나의 학습 대화(최근 것부터 잘림)와 플래시카드를 읽어요. 이어서 설명하거나 정리할 때 쓰세요.",
    inputSchema: {
      type: "object",
      properties: { topic_id: { type: "string", description: "list_topics에서 받은 주제 id" } },
      required: ["topic_id"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "save_answer",
    title: "ITNSA에 질문과 답 저장",
    description:
      "사용자 질문과 Claude의 답을 ITNSA 주제의 학습 기록에 추가해요. topic_id가 있으면 그 주제에, 없으면 topic 이름이 같은 주제(없으면 새로 만듦)에 저장해요. 저장된 기록은 플래시카드·퀴즈 재료가 돼요.",
    inputSchema: {
      type: "object",
      properties: {
        topic_id: { type: "string", description: "저장할 주제 id (프롬프트나 list_topics에서)" },
        topic: { type: "string", description: "topic_id가 없을 때 주제 이름" },
        question: { type: "string", description: "사용자가 한 질문" },
        answer: { type: "string", description: "Claude가 한 답 전체 (마크다운 그대로)" },
      },
      required: ["question", "answer"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  {
    name: "add_flashcards",
    title: "ITNSA 플래시카드 추가",
    description: "주제에 복습용 플래시카드를 추가해요 (앞면 질문 / 뒷면 답). 이미 있는 앞면과 같은 카드는 건너뛰어요.",
    inputSchema: {
      type: "object",
      properties: {
        topic_id: { type: "string" },
        cards: {
          type: "array",
          maxItems: 30,
          items: {
            type: "object",
            properties: { front: { type: "string" }, back: { type: "string" } },
            required: ["front", "back"],
          },
        },
      },
      required: ["topic_id", "cards"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
];

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const link = (id: string) => `${SITE}/s/${id}`;
/** 띄어쓰기·줄바꿈을 빼고 비교 (Claude가 질문을 옮기며 공백을 바꾸거나, 프롬프트 머리말을 같이 넣어도 같은 질문으로) */
const flat = (t: string) => t.replace(/\s+/g, "");
const sameQuestion = (a: string, b: string) => {
  const x = flat(a);
  const y = flat(b);
  return x.length > 0 && (x === y || (y.length > x.length && y.includes(x)) || (x.length > 30 && x.includes(y) && y.length > x.length * 0.6));
};

function findTopic(sessions: StudySession[], id: string) {
  const s = sessions.find((x) => x.id === id);
  if (!s) throw new ConnectorError(`주제 id "${id}"를 찾지 못했어요. list_topics로 확인해 주세요.`);
  return s;
}

async function runTool(db: McpDb, name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "list_topics") {
    const q = str(args.query, 100).toLowerCase();
    const all = (await db.read()).sessions
      .filter((s) => !q || s.topic.toLowerCase().includes(q) || (s.category ?? "").toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 40);
    if (!all.length) return q ? `"${q}"에 맞는 주제가 없어요. save_answer에 topic 이름을 주면 새로 만들어요.` : "아직 주제가 없어요.";
    return all
      .map((s) => `- ${s.topic}${s.category ? ` [${s.category}]` : ""} · ${s.date} · 대화 ${s.messages.length}개 · id: ${s.id}`)
      .join("\n");
  }

  if (name === "get_topic") {
    const db0 = await db.read();
    const s = findTopic(db0.sessions, str(args.topic_id, 80));
    const cards = db0.flashcards.filter((c) => c.sessionId === s.id);
    // 최근 대화부터 거꾸로 담고 40k자에서 자른다
    const parts: string[] = [];
    let left = 40_000;
    for (const m of [...s.messages].reverse()) {
      const files = m.attachments?.length ? ` (첨부: ${m.attachments.map((a) => a.name).join(", ")})` : "";
      const piece = `### ${m.role === "user" ? "나" : "AI"}${files}\n${m.content}`;
      if (piece.length > left) {
        parts.push("…(이전 대화는 길어서 생략)");
        break;
      }
      parts.push(piece);
      left -= piece.length;
    }
    return [
      `# ${s.topic}${s.category ? ` [${s.category}]` : ""} (${s.date})`,
      s.summary?.text ? `## 요약\n${s.summary.text}` : "",
      `## 학습 대화\n${parts.reverse().join("\n\n") || "(아직 없음)"}`,
      cards.length ? `## 플래시카드 ${cards.length}장\n${cards.map((c) => `- ${c.front} → ${c.back}`).join("\n")}` : "",
      `ITNSA에서 열기: ${link(s.id)}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  if (name === "save_answer") {
    const question = str(args.question, 4000);
    const answer = str(args.answer, 100_000);
    if (!answer) throw new ConnectorError("answer(답)가 비어 있어요.");
    const id = str(args.topic_id, 80);
    const topicName = str(args.topic, 200);
    const now = nowIso();
    const res = await db.write((d) => {
      let s = id ? findTopic(d.sessions, id) : undefined;
      let created = false;
      if (!s) {
        if (!topicName) throw new ConnectorError("topic_id나 topic(주제 이름) 중 하나는 있어야 해요.");
        s = [...d.sessions].reverse().find((x) => x.topic.trim().toLowerCase() === topicName.toLowerCase());
        if (!s) {
          s = { id: newId(), date: today(), topic: topicName, messages: [], createdAt: now, updatedAt: now };
          d.sessions.push(s);
          created = true;
        }
      }
      const answerMsg: ChatMessage = { id: newId(), role: "assistant", content: answer, via: "claude.ai", createdAt: now };
      const last = s.messages.at(-1);
      // ITNSA에서 이미 물어본(답을 못 받은) 같은 질문이면 그 아래에 답만 붙인다
      if (last?.role === "user" && (!question || sameQuestion(last.content, question))) s.messages.push(answerMsg);
      else
        s.messages.push(
          { id: newId(), role: "user", content: question || "(Claude에게 물어본 내용)", via: "claude.ai", createdAt: now },
          answerMsg,
        );
      s.updatedAt = now;
      return { s, created };
    });
    return `ITNSA "${res.s.topic}" 주제에 ${res.created ? "새 주제를 만들고 " : ""}저장했어요. 열기: ${link(res.s.id)} (주제 id: ${res.s.id})`;
  }

  if (name === "add_flashcards") {
    const id = str(args.topic_id, 80);
    const raw = Array.isArray(args.cards) ? (args.cards as Record<string, unknown>[]).slice(0, 30) : [];
    const cards = raw.map((c) => ({ front: str(c?.front, 500), back: str(c?.back, 2000) })).filter((c) => c.front && c.back);
    if (!cards.length) throw new ConnectorError("cards가 비어 있어요 (front, back 필요).");
    const now = nowIso();
    const r = await db.write((d) => {
      const s = findTopic(d.sessions, id);
      const have = new Set(d.flashcards.filter((c) => c.sessionId === s.id).map((c) => c.front.trim()));
      const added: Flashcard[] = cards
        .filter((c) => !have.has(c.front) && (have.add(c.front), true))
        .map((c) => ({ id: newId(), sessionId: s.id, date: today(), ...c, box: 1, nextReview: today(), reviewCount: 0, source: "ai", createdAt: now }));
      d.flashcards.push(...added);
      return { s, added: added.length };
    });
    return `"${r.s.topic}"에 카드 ${r.added}장을 추가했어요${r.added < cards.length ? ` (같은 앞면 ${cards.length - r.added}장은 건너뜀)` : ""}. 복습: ${SITE}/review`;
  }

  throw new ConnectorError(`모르는 도구예요: ${name}`);
}

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handle(token: string, msg: Rpc) {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });

  switch (msg.method) {
    case "initialize": {
      // 주소가 맞는지 먼저 확인해서, 틀린 주소면 커넥터를 추가할 때 바로 알 수 있게 한다
      await connectorDb(token).read();
      const asked = String(msg.params?.protocolVersion ?? "");
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "itnsa", title: "ITNSA", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const text = await runTool(connectorDb(token), name, args);
        return reply({ content: [{ type: "text", text }] });
      } catch (e) {
        // 도구 실패는 Claude가 읽고 고칠 수 있게 결과로 돌려준다
        return reply({ content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    case "resources/list":
      return reply({ resources: [] });
    case "prompts/list":
      return reply({ prompts: [] });
    default:
      return err(-32601, `지원하지 않는 요청: ${msg.method}`);
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let body: Rpc | Rpc[];
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON이 아니에요" } }, { status: 400 });
  }
  const list = Array.isArray(body) ? body : [body];
  const out = [];
  for (const m of list) {
    if (m.id === undefined || m.id === null) continue; // 알림(notifications/*)은 답하지 않는다
    try {
      out.push(await handle(token, m));
    } catch (e) {
      const bad = e instanceof ConnectorError;
      if (bad && m.method === "initialize") return Response.json({ error: e.message }, { status: 404 });
      out.push({ jsonrpc: "2.0", id: m.id, error: { code: bad ? -32001 : -32603, message: e instanceof Error ? e.message : String(e) } });
    }
  }
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0]);
}

// 서버가 먼저 보내는 알림 스트림은 쓰지 않는다
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
