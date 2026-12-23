"use client";
import { useEffect, useRef, useState } from "react";
import Markdown from "./Markdown";
import Icon from "./Icon";
import AttachmentChip, { chipMeta } from "./AttachmentChip";
import { browserSupabase, stageUpload } from "@/lib/supabaseBrowser";
import { clearDraft, loadDraft, pullDraft, saveDraft } from "@/lib/draft";
import { claudeOpenPref, claudeWindowOpen, closeClaudeWindow, isAndroid, openClaude, setClaudeOpenPref } from "@/lib/openClaude";
import type { AttachmentInfo, ChatMessage, Source, StudyStreamEvent } from "@/lib/types";

const STARTERS = [
  "이 주제의 전체 그림을 먼저 설명해줘",
  "초보자 눈높이로 핵심 개념만 알려줘",
  "실제 예시(패킷/명령어)로 동작 과정을 보여줘",
  "자주 헷갈리는 개념끼리 비교해줘",
];

const ACCEPT = ".pdf,.docx,.txt,.md,.csv,.json,.log,.conf,.cfg,.py,.js,.ts,.html,.xml,.yaml,.yml,.sql,.sh,image/png,image/jpeg,image/gif,image/webp";

/** claude.ai 새 대화에 채울 질문 (Claude Pro 구독으로 바로 물어보기) */
function claudePrompt(topic: string, question: string, saveTo?: string) {
  const head = `[공부 주제: ${topic}]\n`;
  // 커넥터를 만들어 뒀으면 답한 뒤 ITNSA에 바로 저장해 달라고 한다 (커넥터가 꺼져 있으면 Claude가 그냥 넘어감)
  const save = saveTo
    ? `\n\n(답한 뒤 ITNSA 커넥터가 켜져 있으면 save_answer 도구로 topic_id "${saveTo}"에 question은 위 질문 그대로, answer는 네 답 전체를 저장해줘.)`
    : "";
  const tail = `\n\n한국어로, 초보자도 이해하기 쉽게 예시를 들어 설명해줘.${save}`;
  return head + question.slice(0, 1800 - head.length - tail.length) + tail;
}

/** Claude에 붙여넣을 첨부 자료 글의 최대 길이 (긴 글은 Claude가 첨부처럼 받아 준다) */
const CLAUDE_DOCS_MAX = 150_000;
const KIND_LABEL: Record<string, string> = { pdf: "PDF", docx: "Word", text: "텍스트", image: "이미지" };

/** 질문 + 첨부 파일에서 뽑은 글 (이미지는 따로 붙여넣기) */
function claudeFullPrompt(topic: string, question: string, files: AttachmentInfo[], texts: Record<string, string>, saveTo?: string) {
  const base = claudePrompt(topic, question, saveTo);
  const docs = files.filter((f) => f.kind !== "image" && texts[f.id]?.trim());
  const images = files.filter((f) => f.kind === "image");
  if (!docs.length && !images.length) return base;
  let out = base;
  if (docs.length) {
    out += `\n\n아래는 내가 첨부한 자료(${docs.map((d) => d.name).join(", ")})에서 뽑은 글이야. 이 내용을 바탕으로 답해줘.`;
    let left = CLAUDE_DOCS_MAX;
    for (const d of docs) {
      const body = texts[d.id].trim();
      const cut = body.slice(0, Math.max(left, 0));
      out += `\n\n===== 첨부: ${d.name} (${KIND_LABEL[d.kind]}${d.pages ? ` · ${d.pages}쪽` : ""}) =====\n${cut}${cut.length < body.length ? "\n…(너무 길어서 여기까지)" : ""}`;
      left -= cut.length;
    }
  }
  if (images.length) out += `\n\n(이미지 ${images.length}개(${images.map((i) => i.name).join(", ")})는 이어서 붙여넣을게. 이미지 내용도 함께 참고해줘.)`;
  return out;
}

/** 이미지를 PNG로 바꿔 클립보드에 복사 (Claude 입력칸에 바로 붙여넣기용) */
function copyImage(id: string) {
  const png = (async () => {
    const blob = await fetch(`/api/attachments/${id}`).then((r) => {
      if (!r.ok) throw new Error("이미지를 불러오지 못했어요");
      return r.blob();
    });
    if (blob.type === "image/png") return blob;
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0);
    return await new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("변환 실패"))), "image/png"));
  })();
  // 사용자 클릭 직후에 write를 불러야 해서 Promise를 그대로 넘긴다
  return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/**
 * continueId: Gemini가 답하지 못한 질문(이미 기록에 저장됨)을 Claude로 이어서 물을 때 그 질문의 id
 *   → 답을 저장할 때 질문을 또 만들지 않고 그 아래에 답만 붙인다
 * shared: 첨부가 이미 기록의 질문에 붙어 있음 → 패널을 닫아도 지우지 않는다
 */
type ClaudeState = { question: string; answer: string; saving: boolean; files?: AttachmentInfo[]; continueId?: string; shared?: boolean };

/** 안드로이드 공유(Claude 앱)로 넘길 수 있는 파일 — 크롬이 공유를 허용하는 종류만 */
const SHAREABLE = (f: AttachmentInfo) => f.kind === "image" || f.kind === "pdf" || f.kind === "text";

type Pending = { key: string; name: string; status: "uploading" | "ready" | "error"; info?: AttachmentInfo; error?: string };

export default function StudyChat({
  sessionId,
  topic,
  initialMessages,
  onAssistantMessage,
  connector = false,
}: {
  sessionId: string;
  topic: string;
  initialMessages: ChatMessage[];
  onAssistantMessage?: () => void;
  /** claude.ai 커넥터를 만들어 뒀으면 Claude에게 답을 ITNSA에 바로 저장하라고 부탁한다 */
  connector?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  // 뒤로 가기는 예전 화면 데이터를 다시 써서 그 뒤에 나눈 대화가 안 보인다 → 들어올 때 한 번 새로 받는다
  useEffect(() => {
    fetch(`/api/sessions/${sessionId}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ session: { messages: ChatMessage[] } }>) : null))
      .then((d) => {
        // 그사이 여기서 말을 더 했으면(화면이 바뀌었으면) 덮어쓰지 않는다
        if (d && d.session.messages.length > initialMessages.length) setMessages((cur) => (cur === initialMessages ? d.session.messages : cur));
      })
      .catch(() => {});
  }, [sessionId, initialMessages]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [streaming, setStreaming] = useState<{ text: string; status: string; sources: Source[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // claude.ai(Claude Pro)로 물어보고 답을 붙여넣어 가져오기 (API 키 없이 Claude 쓰기)
  const [claude, setClaude] = useState<ClaudeState | null>(null);
  // 첨부 파일에서 뽑은 글 (Claude에 같이 붙여넣기용) — id → 글
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const fetchingTexts = useRef(new Set<string>());
  function loadText(f: AttachmentInfo) {
    if (f.kind === "image" || fetchingTexts.current.has(f.id)) return;
    fetchingTexts.current.add(f.id);
    fetch(`/api/attachments/${f.id}?format=text`)
      .then((r) => (r.ok ? (r.json() as Promise<{ text: string }>) : { text: "" }))
      .then(({ text }) => setTexts((t) => ({ ...t, [f.id]: text })))
      .catch(() => setTexts((t) => ({ ...t, [f.id]: "" })));
  }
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
    type Saved = { question: string; answer: string; files?: AttachmentInfo[]; continueId?: string; shared?: boolean };
    const c = loadDraft<Saved>(claudeKey);
    if (c?.question) setClaude({ ...c, answer: c.answer ?? "", saving: false });
    // 다른 기기에서 이어 쓰던 게 더 최신이면 가져온다
    pullDraft<string>(chatKey, (v) => setInput(v ?? ""));
    pullDraft<Saved>(claudeKey, (v) => setClaude(v?.question ? { ...v, answer: v.answer ?? "", saving: false } : null));
  }, [chatKey, claudeKey]);
  const changeInput = (v: string) => {
    setInput(v);
    saveDraft(chatKey, v);
  };
  const changeClaude = (c: ClaudeState | null) => {
    setClaude(c);
    if (c) saveDraft(claudeKey, { question: c.question, answer: c.answer, files: c.files, continueId: c.continueId, shared: c.shared });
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
          const att = data.attachments[0];
          loadText(att); // Claude로 물어볼 때 바로 붙여넣을 수 있게 미리 받아 둔다
          setPending((p) => p.map((x) => (x.key === items[i].key ? { ...x, status: "ready", info: att } : x)));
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
  // 첨부 글을 아직 받는 중이면 Claude 버튼을 잠깐 막는다 (빠진 채로 복사되지 않게)
  const textsLoading = ready.some((p) => p.info!.kind !== "image" && texts[p.info!.id] === undefined);

  // 새로고침 뒤에도 "Claude 다시 열기"가 첨부 글을 함께 복사하도록 다시 받아 둔다
  useEffect(() => {
    claude?.files?.forEach(loadText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claude?.files]);

  async function send(text: string) {
    const q = text.trim();
    if ((!q && ready.length === 0) || streaming || uploading) return;
    setError(null);
    setSavedNote(null);
    changeInput("");
    const sent = ready;
    const attachments = sent.map((p) => p.info!);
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
    let accepted = false; // 서버가 질문을 받았는가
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
      accepted = true;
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
        if (!accepted) {
          // 저장되지 않은 질문: 말풍선을 지우고 입력과 첨부를 되돌린다
          setMessages((m) => m.filter((x) => x.id !== userMsg.id));
          setInput((cur) => {
            const v = cur || text;
            if (v) saveDraft(chatKey, v);
            return v;
          });
          setPending((p) => [...sent, ...p]);
        }
      }
    } finally {
      setStreaming(null);
      abortRef.current = null;
    }
  }

  /**
   * claude.ai 새 대화를 연다. 첨부가 없으면 질문을 입력칸에 채워서,
   * 첨부가 있으면 질문 + 첨부 글 전체를 클립보드에 복사하고 빈 대화를 연다 (주소에는 다 못 넣으므로)
   */
  const saveTo = connector ? sessionId : undefined;

  /** 아직 안 받아 둔 첨부 글을 받아서 (기다렸다가) 전체 글 목록을 돌려준다 */
  async function ensureTexts(files: AttachmentInfo[]) {
    const missing = files.filter((f) => f.kind !== "image" && texts[f.id] === undefined);
    if (!missing.length) return texts;
    const got = await Promise.all(
      missing.map((f) =>
        fetch(`/api/attachments/${f.id}?format=text`)
          .then((r) => (r.ok ? (r.json() as Promise<{ text: string }>) : { text: "" }))
          .then(({ text }) => [f.id, text] as const)
          .catch(() => [f.id, ""] as const),
      ),
    );
    const next = { ...texts, ...Object.fromEntries(got) };
    setTexts(next);
    return next;
  }

  async function openClaudeFor(question: string, files: AttachmentInfo[]) {
    const full = claudeFullPrompt(topic, question, files, await ensureTexts(files), saveTo);
    openClaude(full, files.length ? null : full);
  }

  // ── Claude에서 답을 복사하고 돌아오면 클립보드에서 바로 가져와 채운다 ──
  const [pulled, setPulled] = useState(false);
  const claudeRef = useRef(claude);
  claudeRef.current = claude;
  /** auto: 창으로 돌아왔을 때 저절로 (조용히 실패), 아니면 버튼으로 */
  async function pasteFromClipboard(auto: boolean) {
    const c = claudeRef.current;
    if (!c || (auto && c.answer.trim())) return;
    try {
      const text = (await navigator.clipboard.readText()).trim();
      // 우리가 복사해 둔 질문은 답이 아니다
      const ours = !text || text.startsWith("[공부 주제:") || text === c.question.trim();
      if (ours) {
        if (!auto) setError("클립보드에 Claude 답이 없어요. Claude 답변 아래 복사 버튼을 먼저 눌러 주세요.");
        return;
      }
      if (auto && text.length < 20) return;
      changeClaude({ ...c, answer: text });
      setPulled(true);
    } catch {
      if (!auto) setError("클립보드를 읽지 못했어요. 주소창 옆에서 클립보드 권한을 허용하거나 칸에 직접 붙여넣어 주세요.");
    }
  }
  /** 커넥터로 Claude가 이미 ITNSA에 저장했으면 기록을 새로 받아오고 패널을 닫는다 */
  /** 답을 저장한 뒤: 누가 저장했는지 + Claude 창 닫기 버튼 */
  const [savedNote, setSavedNote] = useState<null | "connector" | "manual">(null);
  const [winOpen, setWinOpen] = useState(false);
  useEffect(() => {
    if (!savedNote) return;
    setWinOpen(claudeWindowOpen());
    // 닫을 Claude 창이 없으면 잠깐 보여 주고 사라진다
    if (claudeWindowOpen()) return;
    const t = setTimeout(() => setSavedNote(null), 6000);
    return () => clearTimeout(t);
  }, [savedNote]);
  function endClaudeChat() {
    closeClaudeWindow();
    setSavedNote(null);
  }
  async function pickUpConnectorSave() {
    const c = claudeRef.current;
    if (!c || !connector) return false;
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, { cache: "no-store" });
      if (!res.ok) return false;
      const { session } = (await res.json()) as { session: { messages: ChatMessage[] } };
      const known = new Set(messagesRef.current.map((m) => m.id));
      const i = session.messages.findIndex((m) => !known.has(m.id) && m.role === "assistant" && m.via === "claude.ai");
      if (i < 0) return false;
      // 같이 보냈던 첨부를 그 질문에 붙여 둔다 (Claude는 ITNSA 첨부를 모르므로)
      const q = session.messages[i - 1];
      if (c.files?.length && q?.role === "user" && !q.attachments?.length) {
        await fetch(`/api/sessions/${sessionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ attach: { messageId: q.id, attachmentIds: c.files.map((f) => f.id) } }),
        }).catch(() => {});
        q.attachments = c.files;
      }
      setMessages(session.messages);
      changeClaude(null);
      setSavedNote("connector");
      onAssistantMessage?.();
      return true;
    } catch {
      return false;
    }
  }

  const claudeOpen = !!claude;
  useEffect(() => {
    setPulled(false);
    if (!claudeOpen) return;
    const onBack = async () => {
      if (document.visibilityState !== "visible") return;
      if (await pickUpConnectorSave()) return;
      pasteFromClipboard(true);
    };
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claudeOpen]);

  function askClaude() {
    if (textsLoading || uploading) return;
    let question = input.trim();
    let files = ready.map((p) => p.info!);
    let continueId: string | undefined;
    let shared = false;
    if (!question) {
      // 입력칸이 비었으면 마지막 질문을 그 질문의 첨부와 함께 다시 묻는다
      // (Gemini가 답하지 못한 질문이면 답을 저장할 때 그 질문 아래에 붙인다)
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      if (lastUser) {
        question = lastUser.content;
        if (lastUser.attachments?.length) {
          files = [...files, ...lastUser.attachments.filter((a) => !files.some((f) => f.id === a.id))];
          shared = true;
        }
        if (messages.at(-1)?.id === lastUser.id) continueId = lastUser.id;
      } else question = `${topic}의 핵심 개념을 설명해줘`;
    }
    // 패널(답 붙여넣기)을 먼저 저장해 둔다 — 안드로이드는 Claude 앱으로 넘어가므로
    changeClaude({ question, answer: "", saving: false, files: files.length ? files : undefined, continueId, shared: shared || undefined });
    changeInput("");
    setPending([]); // 첨부는 Claude 쪽으로 옮겨 감 (답을 저장하면 이 질문에 붙는다)
    setError(null);
    setSavedNote(null);
    openClaudeFor(question, files);
  }

  function closeClaude() {
    // Claude 답을 저장하지 않고 닫으면, 같이 보냈던 (아직 어디에도 안 쓴) 첨부는 지운다
    if (!claude?.shared) claude?.files?.forEach((f) => fetch(`/api/attachments/${f.id}`, { method: "DELETE" }).catch(() => {}));
    changeClaude(null);
  }

  // ── 안드로이드: 공유 기능으로 PDF·이미지 파일 자체를 Claude 앱에 넘기기 ──
  const [shareFiles, setShareFiles] = useState<File[] | null>(null);
  const claudeFileIds = claude?.files?.map((f) => f.id).join(",") ?? "";
  useEffect(() => {
    setShareFiles(null);
    const list = claude?.files?.filter(SHAREABLE) ?? [];
    if (!android || !list.length || typeof navigator.canShare !== "function") return;
    let stop = false;
    // 누르는 순간 바로 공유 창을 띄워야 해서 파일을 미리 받아 둔다
    Promise.all(
      list.map(async (f) => {
        const blob = await fetch(`/api/attachments/${f.id}`).then((r) => (r.ok ? r.blob() : Promise.reject()));
        return new File([blob], f.name, { type: blob.type || (f.kind === "pdf" ? "application/pdf" : "") });
      }),
    )
      .then((fs) => !stop && navigator.canShare({ files: fs }) && setShareFiles(fs))
      .catch(() => {});
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [android, claudeFileIds]);

  async function shareToClaude() {
    if (!claude || !shareFiles) return;
    const docsLeft = (claude.files ?? []).filter((f) => !SHAREABLE(f));
    // 파일은 그대로 넘기므로 글에는 질문(+공유 못 하는 문서의 글)만 넣는다
    const text = claudeFullPrompt(topic, claude.question, docsLeft, texts, saveTo);
    navigator.clipboard?.writeText(text).catch(() => {});
    try {
      await navigator.share({ files: shareFiles, text });
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError("공유하지 못했어요. 아래 순서대로 붙여넣어 주세요.");
    }
  }

  const where = android && openPref === "app" ? "Claude 앱" : "Claude 창";

  /** 질문(+문서 내용)을 다시 클립보드에 (이미지를 복사한 뒤 다시 필요할 때) */
  async function copyQuestion() {
    if (!claude) return;
    const files = claude.files ?? [];
    try {
      await navigator.clipboard.writeText(claudeFullPrompt(topic, claude.question, files, await ensureTexts(files), saveTo));
      setCopied("text");
      setTimeout(() => setCopied((c) => (c === "text" ? null : c)), 2500);
    } catch {
      setError("복사하지 못했어요. 이 화면을 한 번 클릭한 뒤 다시 눌러 주세요.");
    }
  }

  async function copyImageFor(f: AttachmentInfo) {
    try {
      await copyImage(f.id);
      setCopied(f.id);
      setTimeout(() => setCopied((c) => (c === f.id ? null : c)), 2500);
    } catch {
      setError("이미지를 복사하지 못했어요. '원본'을 눌러 열고 Claude로 끌어다 놓아 주세요.");
    }
  }

  async function saveClaudeAnswer() {
    if (!claude?.answer.trim()) return;
    setClaude({ ...claude, saving: true });
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: claude.question,
          answer: claude.answer,
          attachmentIds: claude.files?.map((f) => f.id),
          continueId: claude.continueId,
        }),
      });
      const data = (await res.json()) as { messages?: ChatMessage[]; error?: string };
      if (!res.ok || !data.messages) throw new Error(data.error || "저장 실패");
      setMessages((m) => [...m, ...data.messages!]);
      changeClaude(null);
      setSavedNote("manual");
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
          {error && (
            <div className="flex flex-col gap-2 rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">
              <p>{error}</p>
              {/Gemini 무료|Gemini(.*)가 응답하지|붐비/.test(error) && !claude && (
                <button type="button" className="btn btn-sm self-start" onClick={askClaude}>
                  이 질문 Claude로 물어보기로 이어서 →
                </button>
              )}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 입력창 (Figma: Composer) */}
      <div className="px-3 pb-3 sm:px-6 sm:pb-5">
        {savedNote && (
          <div className="mx-auto mb-2 flex max-w-[680px] flex-wrap items-center gap-2 rounded-xl bg-good-soft px-4 py-2.5 text-sm text-good">
            <span className="min-w-0 flex-1">
              {savedNote === "connector" ? "✓ Claude가 커넥터로 ITNSA에 답을 저장했어요." : "✓ Claude 답을 기록에 저장했어요."}
            </span>
            {winOpen ? (
              <>
                <button type="button" className="btn btn-sm shrink-0" onClick={endClaudeChat} title="시크릿 채팅이었다면 이 대화는 Claude 기록에 남지 않아요">
                  Claude 창 닫기
                </button>
                <button type="button" className="shrink-0 text-xs text-muted underline" onClick={() => setSavedNote(null)}>
                  계속 쓰기
                </button>
              </>
            ) : null}
          </div>
        )}
        {claude && (
          <div className="card mx-auto mb-2 flex max-w-[680px] flex-col gap-2 p-3.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Claude로 물어보기</p>
                <p className="mt-1 truncate text-xs text-muted">질문: {claude.question}</p>
              </div>
              <button type="button" className="text-xs text-muted underline" onClick={closeClaude}>
                닫기
              </button>
            </div>
            {android && claude.files?.some(SHAREABLE) && (
              <button type="button" className="btn btn-primary btn-sm self-start" disabled={!shareFiles} onClick={shareToClaude}>
                {shareFiles ? "📤 파일까지 Claude 앱으로 보내기 (공유 → Claude 선택)" : "공유할 파일 준비 중…"}
              </button>
            )}
            {/* 다른 사이트(claude.ai)에 파일을 직접 넣는 건 브라우저가 막아서, 붙여넣기 순서를 크게 보여 준다 */}
            <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
              👻 Claude 기록에 안 남기려면: 붙여넣기 전에 {where} <b>오른쪽 위 유령 아이콘(시크릿 채팅)</b>을 먼저 누르세요.
              {android ? "" : " 저장한 뒤 ITNSA에서 Claude 창을 닫으면 그 대화는 사라져요."}
            </p>
            <ol className="flex flex-col gap-1.5 text-sm">
              <Step n={1}>
                <span className="min-w-0 flex-1">
                  {where} 입력칸을 클릭하고 <Kbd>Ctrl</Kbd>+<Kbd>V</Kbd>
                  <span className="text-muted">
                    {" "}
                    — {claude.files?.some((f) => f.kind !== "image") ? "질문과 문서 내용이" : "질문이"} 복사돼 있어요
                  </span>
                </span>
                <button type="button" className="shrink-0 text-xs font-medium text-accent" onClick={copyQuestion}>
                  {copied === "text" ? "✓ 복사됨" : "다시 복사"}
                </button>
              </Step>
              {claude.files
                ?.filter((f) => f.kind !== "image")
                .map((f) => (
                  <li key={f.id} className="ml-8 flex items-center gap-2 text-xs text-muted">
                    <span>📄</span>
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="shrink-0">
                      {texts[f.id] === undefined ? "내용 불러오는 중…" : texts[f.id].trim() ? "✓ 내용 함께 복사됨" : "글을 못 뽑았어요 — 원본을 받아 Claude에 끌어다 놓기"}
                    </span>
                    <a href={`/api/attachments/${f.id}`} target="_blank" rel="noreferrer" className="shrink-0 underline">
                      원본
                    </a>
                  </li>
                ))}
              {claude.files
                ?.filter((f) => f.kind === "image")
                .map((f, i) => (
                  <Step key={f.id} n={2 + i}>
                    <span className="min-w-0 flex-1 truncate">
                      🖼 {f.name} <span className="text-muted">이미지 복사 → 다시</span> <Kbd>Ctrl</Kbd>+<Kbd>V</Kbd>
                    </span>
                    <button type="button" className="btn btn-sm shrink-0" onClick={() => copyImageFor(f)}>
                      {copied === f.id ? "✓ 복사됨" : "이미지 복사"}
                    </button>
                  </Step>
                ))}
              <Step n={2 + (claude.files?.filter((f) => f.kind === "image").length ?? 0)}>
                <span className="min-w-0 flex-1">
                  {connector ? (
                    <>
                      Claude에서 보내기 → ITNSA 커넥터가 켜져 있으면 Claude가 <b>바로 저장</b>해요. 이 창으로 돌아오기만 하면 돼요 (커넥터가 꺼져 있으면 답 아래{" "}
                      <b>복사</b> → 돌아오기 → <b>기록에 추가</b>)
                    </>
                  ) : (
                    <>
                      Claude에서 보내기 → 답 아래 <b>복사</b> 버튼 → 이 창으로 돌아오면 답이 저절로 채워져요 → <b>기록에 추가</b>
                    </>
                  )}
                </span>
              </Step>
            </ol>
            <textarea
              className="input min-h-[96px] text-sm"
              placeholder="Claude 답변 아래 복사 버튼을 누르고 이 창으로 돌아오면 저절로 채워져요 (안 되면 여기에 붙여넣기)"
              value={claude.answer}
              onChange={(e) => {
                setPulled(false);
                changeClaude({ ...claude, answer: e.target.value });
              }}
              autoFocus
            />
            {pulled ? (
              <p className="-mt-1 text-xs text-good">✓ Claude 답을 클립보드에서 가져왔어요. 확인하고 기록에 추가를 누르세요.</p>
            ) : (
              !claude.answer.trim() && (
                <button type="button" className="btn btn-sm -mt-1 self-start" onClick={() => pasteFromClipboard(false)}>
                  📋 복사한 Claude 답 가져오기
                </button>
              )
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="text-xs text-accent underline underline-offset-2"
                onClick={() => openClaudeFor(claude.question, claude.files ?? [])}
              >
                {where} 다시 열기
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
              disabled={!!streaming || uploading || textsLoading}
              title="claude.ai(Claude Pro)에서 물어보고 답을 가져와요 · 첨부 파일 내용도 함께 · API 키 필요 없음"
            >
              {uploading || textsLoading ? "첨부 준비 중…" : ready.length ? `Claude로 물어보기 (첨부 ${ready.length})` : "Claude로 물어보기"}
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

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-2">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-white">{n}</span>
      {children}
    </li>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-line bg-surface px-1 py-px font-sans text-[11px] font-semibold">{children}</kbd>;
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
