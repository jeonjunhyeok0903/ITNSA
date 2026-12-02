"use client";
import { useEffect, useRef, useState } from "react";
import Markdown from "./Markdown";
import Icon from "./Icon";
import AttachmentChip, { chipMeta } from "./AttachmentChip";
import { browserSupabase, stageUpload } from "@/lib/supabaseBrowser";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft";
import { claudeOpenPref, isAndroid, openClaude, setClaudeOpenPref } from "@/lib/openClaude";
import type { AttachmentInfo, ChatMessage, Source, StudyStreamEvent } from "@/lib/types";

const STARTERS = [
  "이 주제의 전체 그림을 먼저 설명해줘",
  "초보자 눈높이로 핵심 개념만 알려줘",
  "실제 예시(패킷/명령어)로 동작 과정을 보여줘",
  "자주 헷갈리는 개념끼리 비교해줘",
];

const ACCEPT = ".pdf,.docx,.txt,.md,.csv,.json,.log,.conf,.cfg,.py,.js,.ts,.html,.xml,.yaml,.yml,.sql,.sh,image/png,image/jpeg,image/gif,image/webp";

/** claude.ai 새 대화에 채울 질문 (Claude Pro 구독으로 바로 물어보기) */
function claudePrompt(topic: string, question: string) {
  return `[공부 주제: ${topic}]\n${question}\n\n한국어로, 초보자도 이해하기 쉽게 예시를 들어 설명해줘.`.slice(0, 1800);
}

type Pending = { key: string; name: string; status: "uploading" | "ready" | "error"; info?: AttachmentInfo; error?: string };

export default function StudyChat({
  sessionId,
  topic,
  initialMessages,
  onAssistantMessage,
}: {
  sessionId: string;
  topic: string;
  initialMessages: ChatMessage[];
  onAssistantMessage?: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [streaming, setStreaming] = useState<{ text: string; status: string; sources: Source[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // claude.ai(Claude Pro)로 물어보고 답을 붙여넣어 가져오기 (API 키 없이 Claude 쓰기)
  const [claude, setClaude] = useState<{ question: string; answer: string; saving: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  // 안드로이드면 Claude 앱으로 열기 (서버 렌더와 어긋나지 않게 마운트 뒤에 판단)
  const [android, setAndroid] = useState(false);
  const [openPref, setOpenPref] = useState<"app" | "browser">("app");
  useEffect(() => {
    setAndroid(isAndroid());
    setOpenPref(claudeOpenPref());
  }, []);

  // 임시저장: 쓰다 만 질문과 claude.ai에서 가져오던 답을 다시 열었을 때 되살린다
  const chatKey = `chat:${sessionId}`;
  const claudeKey = `claude:${sessionId}`;
  useEffect(() => {
    const q = loadDraft<string>(chatKey);
    if (q) setInput(q);
    const c = loadDraft<{ question: string; answer: string }>(claudeKey);
    if (c?.question) setClaude({ question: c.question, answer: c.answer ?? "", saving: false });
  }, [chatKey, claudeKey]);
  const changeInput = (v: string) => {
    setInput(v);
    saveDraft(chatKey, v);
  };
  const changeClaude = (c: { question: string; answer: string; saving: boolean } | null) => {
    setClaude(c);
    if (c) saveDraft(claudeKey, { question: c.question, answer: c.answer });
    else clearDraft(claudeKey);
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streaming?.text.length]);

  // 입력창 높이 자동 조절
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, [input]);

  async function upload(files: File[]) {
    if (!files.length) return;
    const items = files.map((f) => ({ key: crypto.randomUUID(), name: f.name, status: "uploading" as const }));
    setPending((p) => [...p, ...items]);
    await Promise.all(
      files.map(async (file, i) => {
        try {
          const sb = browserSupabase();
          let res: Response;
          if (sb) {
            // 클라우드: 저장소에 먼저 올리고 서버에는 위치만 알려 준다 (큰 PDF도 가능)
            const staged = await stageUpload(sb, file);
            res = await fetch("/api/attachments", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId, staged, name: file.name, type: file.type }),
            });
          } else {
            const fd = new FormData();
            fd.append("sessionId", sessionId);
            fd.append("files", file);
            res = await fetch("/api/attachments", { method: "POST", body: fd });
          }
          const data = (await res.json()) as { attachments?: AttachmentInfo[]; error?: string };
          if (!res.ok || !data.attachments?.[0]) throw new Error(data.error || "업로드 실패");
          setPending((p) => p.map((x) => (x.key === items[i].key ? { ...x, status: "ready", info: data.attachments![0] } : x)));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setPending((p) => p.map((x) => (x.key === items[i].key ? { ...x, status: "error", error: msg } : x)));
        }
      }),
    );
  }

  function removePending(item: Pending) {
    setPending((p) => p.filter((x) => x.key !== item.key));
    if (item.info) fetch(`/api/attachments/${item.info.id}`, { method: "DELETE" }).catch(() => {});
  }

  const ready = pending.filter((p) => p.status === "ready" && p.info);
  const uploading = pending.some((p) => p.status === "uploading");

  async function send(text: string) {
    const q = text.trim();
    if ((!q && ready.length === 0) || streaming || uploading) return;
    setError(null);
    changeInput("");
    const attachments = ready.map((p) => p.info!);
    setPending([]);
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: q || "첨부한 파일의 핵심 내용을 정리해서 설명해줘",
      attachments: attachments.length ? attachments : undefined,
      createdAt: new Date().toISOString(),
    };
    setMessages((m) => [...m, userMsg]);
    setStreaming({ text: "", status: "생각하는 중…", sources: [] });

    const controller = new AbortController();
    abortRef.current = controller;
    let acc = "";
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, message: q, attachmentIds: attachments.map((a) => a.id) }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || `요청 실패 (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as StudyStreamEvent;
          if (ev.type === "text") {
            acc += ev.text;
            setStreaming((s) => s && { ...s, text: acc, status: "" });
          } else if (ev.type === "status") {
            setStreaming((s) => s && { ...s, status: ev.text });
          } else if (ev.type === "sources") {
            setStreaming((s) => s && { ...s, sources: ev.sources });
          } else if (ev.type === "done") {
            setMessages((m) => [...m, ev.message]);
            onAssistantMessage?.();
          } else if (ev.type === "error") {
            throw new Error(ev.error);
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        if (acc.trim())
          setMessages((m) => [...m, { id: crypto.randomUUID(), role: "assistant", content: acc + "\n\n_(중단됨)_", createdAt: new Date().toISOString() }]);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setStreaming(null);
      abortRef.current = null;
    }
  }

  /** claude.ai 새 대화를 질문이 채워진 채로 연다 */
  function askClaude() {
    const lastQ = [...messages].reverse().find((m) => m.role === "user")?.content;
    const question = input.trim() || lastQ || `${topic}의 핵심 개념을 설명해줘`;
    // 패널(답 붙여넣기)을 먼저 저장해 둔다 — 안드로이드는 Claude 앱으로 넘어가므로
    changeClaude({ question, answer: "", saving: false });
    changeInput("");
    openClaude(claudePrompt(topic, question)); // 질문은 클립보드에도 복사됨
  }

  async function saveClaudeAnswer() {
    if (!claude?.answer.trim()) return;
    setClaude({ ...claude, saving: true });
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: claude.question, answer: claude.answer }),
      });
      const data = (await res.json()) as { messages?: ChatMessage[]; error?: string };
      if (!res.ok || !data.messages) throw new Error(data.error || "저장 실패");
      setMessages((m) => [...m, ...data.messages!]);
      changeClaude(null);
      onAssistantMessage?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setClaude((c) => c && { ...c, saving: false });
    }
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        upload([...e.dataTransfer.files]);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/80 text-sm font-semibold text-accent">
          여기에 놓으면 첨부돼요 (PDF · Word · 텍스트 · 이미지)
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
        <div className="mx-auto flex max-w-[680px] flex-col gap-6 py-7">
          {messages.length === 0 && !streaming && (
            <div className="py-8 text-center">
              <p className="text-[13px] text-muted">오늘의 주제</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">{topic}</h2>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
                궁금한 것을 물어보거나 교재·노트 파일을 첨부해 보세요. 공부한 내용은 플래시카드와 퀴즈의 재료가 됩니다.
              </p>
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                {STARTERS.map((s) => (
                  <button key={s} className="card px-4 py-3 text-left text-sm font-medium transition-colors hover:bg-surface-2" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <Bubble key={m.id} message={m} />
          ))}
          {streaming && (
            <div className="flex flex-col gap-3">
              {streaming.text ? <Markdown>{streaming.text}</Markdown> : null}
              {streaming.status && (
                <div className="flex items-center gap-2 text-sm text-muted">
                  <span className="dots"><span /><span /><span /></span>
                  {streaming.status}
                </div>
              )}
              {streaming.sources.length > 0 && <Sources sources={streaming.sources} />}
            </div>
          )}
          {error && <div className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">{error}</div>}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 입력창 (Figma: Composer) */}
      <div className="px-3 pb-3 sm:px-6 sm:pb-5">
        {claude && (
          <div className="card mx-auto mb-2 flex max-w-[680px] flex-col gap-2 p-3.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Claude에서 받은 답 붙여넣기</p>
                <p className="mt-0.5 text-xs text-muted">
                  {android && openPref === "app" ? "Claude 앱" : "Claude 탭"}에서 질문을 보내고(입력칸이 비어 있으면 <b>붙여넣기</b> — 질문이 복사돼 있어요), 답변 아래{" "}
                  <b>복사</b> 버튼으로 복사해 여기에 붙여넣으세요. 이 기록에 저장돼 카드·퀴즈 재료가 돼요.
                </p>
                <p className="mt-1 truncate text-xs text-muted">질문: {claude.question}</p>
              </div>
              <button type="button" className="text-xs text-muted underline" onClick={() => changeClaude(null)}>
                닫기
              </button>
            </div>
            <textarea
              className="input min-h-[96px] text-sm"
              placeholder="Claude 답변을 여기에 붙여넣기"
              value={claude.answer}
              onChange={(e) => changeClaude({ ...claude, answer: e.target.value })}
              autoFocus
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="text-xs text-accent underline underline-offset-2"
                onClick={() => openClaude(claudePrompt(topic, claude.question))}
              >
                Claude 다시 열기
              </button>
              {android && (
                <label className="flex items-center gap-1 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={openPref === "app"}
                    onChange={(e) => {
                      const v = e.target.checked ? "app" : "browser";
                      setClaudeOpenPref(v);
                      setOpenPref(v);
                    }}
                  />
                  Claude 앱으로 열기
                </label>
              )}
              <button type="button" className="btn btn-primary btn-sm ml-auto" disabled={claude.saving || !claude.answer.trim()} onClick={saveClaudeAnswer}>
                {claude.saving ? "저장 중…" : "기록에 추가"}
              </button>
            </div>
          </div>
        )}
        <form
          className="card elevated mx-auto flex max-w-[680px] flex-col gap-2.5 px-3.5 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          {pending.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pending.map((p) => (
                <AttachmentChip
                  key={p.key}
                  name={p.name}
                  kind={p.info?.kind}
                  status={p.status === "ready" ? undefined : p.status}
                  meta={p.status === "error" ? p.error : p.info ? chipMeta(p.info.kind, p.info.size, p.info.pages) : undefined}
                  onRemove={() => removePending(p)}
                />
              ))}
            </div>
          )}
          <textarea
            ref={taRef}
            className="max-h-[200px] min-h-[28px] w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed outline-none placeholder:text-muted"
            rows={1}
            placeholder="무엇이든 물어보세요 · 파일을 끌어다 놓아도 돼요"
            title="Enter 전송 · Shift+Enter 줄바꿈"
            value={input}
            onChange={(e) => changeInput(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (files.length) {
                e.preventDefault();
                upload(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
          />
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                upload([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-ink"
              onClick={() => fileRef.current?.click()}
            >
              <Icon name="paperclip" size={16} />
              파일 첨부
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-ink disabled:opacity-40"
              onClick={askClaude}
              disabled={!!streaming}
              title="claude.ai(Claude Pro)에서 물어보고 답을 가져와요 · API 키 필요 없음"
            >
              Claude로 물어보기
            </button>
            <span className="ml-auto" />
            {streaming ? (
              <button
                type="button"
                className="grid h-9 w-9 place-items-center rounded-[10px] bg-ink text-bg"
                onClick={() => abortRef.current?.abort()}
                aria-label="답변 중단"
              >
                <Icon name="stop" size={14} />
              </button>
            ) : (
              <button
                type="submit"
                className="grid h-9 w-9 place-items-center rounded-[10px] bg-accent text-accent-fg transition-opacity disabled:opacity-40"
                disabled={uploading || (!input.trim() && ready.length === 0)}
                aria-label="보내기"
              >
                <Icon name="arrowUp" size={18} />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function Bubble({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {message.attachments && message.attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {message.attachments.map((a) => (
              <AttachmentChip key={a.id} name={a.name} kind={a.kind} meta={chipMeta(a.kind, a.size, a.pages)} href={`/api/attachments/${a.id}`} />
            ))}
          </div>
        )}
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-accent-soft px-4 py-2.5 text-[15px] leading-relaxed">{message.content}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {message.via === "claude.ai" && <span className="self-start rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">Claude Pro에서 가져옴</span>}
      <Markdown>{message.content}</Markdown>
      {message.sources && message.sources.length > 0 && <Sources sources={message.sources} />}
    </div>
  );
}

function Sources({ sources }: { sources: Source[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {sources.map((s) => (
        <a
          key={s.url}
          href={s.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-muted transition-colors hover:border-accent hover:text-accent"
          title={s.url}
        >
          <Icon name="globe" size={14} />
          <span className="max-w-[260px] truncate">{s.title}</span>
        </a>
      ))}
    </div>
  );
}
