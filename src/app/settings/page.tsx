"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import NotionIcon from "@/components/NotionIcon";
import InstallApp from "@/components/InstallApp";
import WscMembers from "@/components/WscMembers";

type ProviderChoice = "auto" | "ollama" | "gemini";
type Layout = "daily" | "topic" | "append";
type Style = "summary" | "detailed" | "qa";
type NotionView = {
  connected: boolean;
  account: string;
  pageId: string;
  pageTitle: string;
  ready: boolean;
  layout: Layout;
  style: Style;
  include: string[];
};
type Current = {
  mode: "local" | "cloud";
  email: string | null;
  userId: string | null;
  wscAdmin: boolean;
  provider: ProviderChoice;
  geminiKey: string;
  ai: { provider: string; model: string; ready: boolean; detail: string };
  notion: NotionView;
  connectorPath: string | null;
};
type PageHit = { id: string; title: string; path?: string };

const LABEL: Record<string, string> = { ollama: "내 PC AI", gemini: "Gemini", claude: "Claude" };
const STUDIO_URL = "https://aistudio.google.com/apikey";

const LAYOUTS: [Layout, string, string][] = [
  ["daily", "날짜별 새 페이지", "고른 페이지 아래에 하루 한 장씩"],
  ["topic", "주제별 페이지", "주제마다 한 장, 공부한 날마다 이어 쓰기"],
  ["append", "한 페이지에 계속", "고른 페이지 맨 아래에 날짜별로 추가"],
];
const STYLES: [Style, string, string][] = [
  ["summary", "핵심 요약", "한눈에 보는 요약 + 핵심 개념"],
  ["detailed", "자세한 노트", "개념·동작·예시·비교표까지"],
  ["qa", "복습 문답", "질문을 펼치면 답이 보이는 토글"],
];
const INCLUDES: [string, string][] = [
  ["cards", "플래시카드"],
  ["quiz", "퀴즈 오답 정리"],
  ["sources", "참고 자료 링크"],
];

export default function SettingsPage() {
  const router = useRouter();
  const [cur, setCur] = useState<Current | null>(null);
  const [provider, setProvider] = useState<ProviderChoice>("auto");
  const [geminiKey, setGeminiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = (c: Current) => {
    setCur(c);
    setProvider(c.provider);
  };
  useEffect(() => {
    api<Current>("/api/settings").then(load).catch((e) => setMsg({ ok: false, text: String(e.message ?? e) }));
    // 노션 로그인에서 돌아왔을 때 결과 알려 주기
    const q = new URLSearchParams(window.location.search);
    const n = q.get("notion");
    if (n === "connected") setMsg({ ok: true, text: "노션에 연결됐어요. 아래에서 기록을 넣을 페이지를 골라 주세요." });
    else if (n === "error") setMsg({ ok: false, text: `노션 연결에 실패했어요: ${q.get("reason") ?? "알 수 없는 오류"}` });
    if (n) window.history.replaceState(null, "", "/settings");
  }, []);

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const body: Record<string, string> = { provider };
      if (geminiKey.trim()) body.geminiKey = geminiKey;
      const c = await api<Current>("/api/settings", { method: "POST", body });
      load(c);
      setGeminiKey("");
      router.refresh();
      setMsg({ ok: c.ai.ready, text: c.ai.ready ? "저장했어요." : "저장했어요. Gemini 키를 아직 넣지 않았어요." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  /** 앱(특히 휴대폰에 설치한 앱)에서 벗어나지 않게 새 창으로 연다 */
  function openStudio() {
    const w = window.open(STUDIO_URL, "_blank");
    if (w) {
      w.opener = null;
      return;
    }
    navigator.clipboard
      .writeText(STUDIO_URL)
      .then(() => setMsg({ ok: true, text: `새 창이 막혀 있어서 주소를 복사했어요. 새 탭을 열고 붙여넣으세요: ${STUDIO_URL}` }))
      .catch(() => setMsg({ ok: false, text: `새 창이 막혀 있어요. 새 탭에서 이 주소를 열어 주세요: ${STUDIO_URL}` }));
  }

  async function checkGemini() {
    setGeminiBusy(true);
    setMsg({ ok: true, text: "Gemini 연결을 확인하는 중…" });
    try {
      const r = await api<{ ok: boolean; message: string }>("/api/settings", { method: "POST", body: { test: "gemini" } });
      setMsg({ ok: r.ok, text: r.message });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setGeminiBusy(false);
    }
  }

  /** 복사해 둔 키를 붙여넣고 → 바로 저장 → 연결 확인 */
  async function pasteGemini() {
    let key = geminiKey.trim();
    if (!key) {
      try {
        key = (await navigator.clipboard.readText()).trim();
      } catch {
        setMsg({ ok: false, text: "붙여넣기 권한이 없어요. 입력칸을 길게 눌러(또는 Ctrl+V) 붙여넣은 뒤 다시 눌러 주세요." });
        return;
      }
    }
    if (!key) {
      setMsg({ ok: false, text: "복사된 키가 없어요. Google AI Studio에서 키를 먼저 복사해 주세요." });
      return;
    }
    setGeminiBusy(true);
    setMsg(null);
    try {
      const body: Record<string, string> = { geminiKey: key };
      if (provider === "auto" || provider === "ollama") body.provider = "gemini";
      load(await api<Current>("/api/settings", { method: "POST", body }));
      setGeminiKey("");
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
      setGeminiBusy(false);
      return;
    }
    await checkGemini();
  }

  async function logout() {
    await api("/api/auth", { method: "POST", body: { action: "logout" } }).catch(() => {});
    window.location.href = "/login";
  }

  if (!cur) return <main className="mx-auto max-w-[640px] px-4 py-12 text-sm text-muted">불러오는 중…</main>;

  const choices: [ProviderChoice, string, string][] = [
    ["ollama", "내 PC (무료)", "Ollama · 그래픽카드 사용"],
    ["gemini", "Gemini (무료)", "구글 무료 키 · 추천"],
    ["auto", "자동", "키가 있는 AI를 사용"],
  ];

  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-6 px-4 py-8 sm:px-6 lg:py-12">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">설정</h1>
        <p className="mt-1 text-sm text-muted">
          {cur.mode === "cloud"
            ? "입력한 키는 암호화돼서 내 계정에만 저장돼요. 다른 사람은 볼 수 없어요."
            : "여기 입력한 값은 이 컴퓨터의 data/settings.json에만 저장돼요."}
        </p>
      </div>

      {msg && <div className={`rounded-xl px-4 py-3 text-sm ${msg.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>{msg.text}</div>}

      {cur.mode === "cloud" && (
        <section className="card flex items-center gap-3 p-5">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">로그인한 계정</p>
            <p className="truncate text-[15px] font-medium">{cur.email}</p>
          </div>
          <button className="btn btn-sm" onClick={logout}>
            로그아웃
          </button>
        </section>
      )}

      {cur.userId && <UserCodeSection code={cur.userId} setMsg={setMsg} />}

      {cur.wscAdmin && <WscMembers />}

      <section className="card flex flex-col gap-4 p-5">
        <h2 className="text-base font-bold">AI</h2>
        {cur.mode === "local" && (
          <div className="grid gap-2 sm:grid-cols-3">
            {choices.map(([v, title, desc]) => (
              <label
                key={v}
                className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${provider === v ? "border-accent bg-accent-soft" : "border-line"}`}
              >
                <input type="radio" name="provider" className="sr-only" checked={provider === v} onChange={() => setProvider(v)} />
                <span className="text-sm font-medium">{title}</span>
                <span className="text-xs text-muted">{desc}</span>
              </label>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-2 text-[13px] font-medium">
            Gemini API 키
            <span className="text-xs font-normal text-muted">{cur.geminiKey ? `저장됨 ${cur.geminiKey}` : "무료 · Google AI Studio에서 발급"}</span>
          </span>
          <div className="flex gap-2">
            <input
              type="password"
              className="input min-w-0 flex-1"
              autoComplete="off"
              placeholder={cur.geminiKey ? "바꾸려면 새 키를 붙여넣으세요" : "Gemini API 키 붙여넣기"}
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
            />
            <button type="button" className="btn shrink-0" disabled={geminiBusy} onClick={pasteGemini}>
              {geminiBusy ? "확인 중…" : "붙여넣기"}
            </button>
          </div>
          <span className="text-xs text-muted">
            ①{" "}
            <button type="button" onClick={openStudio} className="text-accent underline underline-offset-2">
              Google AI Studio 새 창으로 열기
            </button>{" "}
            → Create API key → 복사 ② 이 화면으로 돌아와 <b className="text-ink">붙여넣기</b> — 저장과 연결 확인까지 자동으로 돼요
          </span>
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn">
            ⚠️ 키는 꼭 <b>개인 Gmail(@gmail.com) 계정</b>으로 만들어 주세요. 학교·회사 계정(예: @학교.hs.kr)으로 만든 키는 무료로 쓸 수 없어서
            &quot;free tier is not available&quot; 오류가 나요. AI Studio 오른쪽 위에서 계정을 개인 Gmail로 바꾼 뒤 만들면 돼요.
          </p>
          {cur.geminiKey && !geminiKey && (
            <button type="button" className="self-start text-xs text-accent underline underline-offset-2" disabled={geminiBusy} onClick={() => checkGemini()}>
              지금 키로 연결 확인
            </button>
          )}
        </div>

        <p className="text-xs text-muted">
          현재 사용 중: {LABEL[cur.ai.provider] ?? cur.ai.provider} · {cur.ai.model} ·{" "}
          <span className={cur.ai.ready ? "text-good" : "text-warn"}>{cur.ai.ready ? "준비됨" : "키 필요"}</span>
          {" · "}Claude는 학습 화면의 <b className="text-ink">Claude로 물어보기</b>로 쓸 수 있어요
        </p>

        {cur.geminiKey && <GeminiHealth />}

        <button className="btn btn-primary self-end px-6" disabled={saving} onClick={save}>
          {saving ? "저장하는 중…" : "저장"}
        </button>
      </section>

      <NotionSection notion={cur.notion} onChange={(n) => setCur({ ...cur, notion: n })} />

      <ConnectorSection path={cur.connectorPath} onChange={(p) => setCur({ ...cur, connectorPath: p })} setMsg={setMsg} />

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="text-base font-bold">앱 설치</h2>
        <InstallApp variant="card" />
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="text-base font-bold">내 기록 백업</h2>
        <p className="text-sm text-muted">
          주제·대화·플래시카드·퀴즈 기록 전체를 파일(JSON) 하나로 내려받아요. 가끔 받아 두면 무슨 일이 생겨도 기록을 지킬 수 있어요. (첨부 원본 파일과 키는
          들어가지 않아요)
        </p>
        <a href="/api/export" download className="btn self-start">
          내 기록 전체 내려받기
        </a>
      </section>

      {cur.mode === "cloud" && <PasswordSection />}
    </main>
  );
}

/** 내 사용자 코드(Supabase 사용자 id): 허용된 사람만 쓰는 메뉴를 열어 달라고 할 때 관리자에게 보내는 값 */
function UserCodeSection({ code, setMsg }: { code: string; setMsg: (m: { ok: boolean; text: string } | null) => void }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setMsg({ ok: false, text: "복사하지 못했어요. 코드를 직접 선택해서 복사해 주세요." });
    }
  }

  return (
    <section className="card flex flex-col gap-2 p-5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">내 사용자 코드</p>
          <p className="select-all break-all font-mono text-[13px]">{code}</p>
        </div>
        <button type="button" className="btn btn-sm shrink-0" onClick={copy}>
          {copied ? "복사했어요" : "복사"}
        </button>
      </div>
      <p className="text-xs leading-relaxed text-muted">
        WSC처럼 허용된 사람만 쓰는 메뉴가 필요할 때 이 코드를 ITNSA 관리자에게 보내 주세요. 비밀번호가 아니라서 이 코드로 로그인할 수는 없어요.
      </p>
    </section>
  );
}

/** claude.ai 커넥터: Claude가 대화 중에 ITNSA 기록을 읽고, 답을 바로 저장하게 */
function ConnectorSection({
  path,
  onChange,
  setMsg,
}: {
  path: string | null;
  onChange: (p: string | null) => void;
  setMsg: (m: { ok: boolean; text: string } | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = path ? `${origin}${path}` : "";

  async function act(action: "connector-create" | "connector-delete") {
    if (action === "connector-create" && path && !confirm("새 주소를 만들면 지금 주소는 바로 끊겨요. claude.ai에도 새 주소를 다시 넣어야 해요. 만들까요?")) return;
    if (action === "connector-delete" && !confirm("커넥터 주소를 지울까요? claude.ai에서 ITNSA를 더 쓸 수 없게 돼요.")) return;
    setBusy(true);
    try {
      const c = await api<Current>("/api/settings", { method: "POST", body: { action } });
      onChange(c.connectorPath);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setMsg({ ok: false, text: "복사하지 못했어요. 주소를 직접 선택해서 복사해 주세요." });
    }
  }

  return (
    <section className="card flex flex-col gap-3 p-5">
      <div className="flex items-center gap-2.5">
        <ClaudeMark />
        <h2 className="text-base font-bold">Claude 커넥터</h2>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ${path ? "bg-good-soft text-good" : "bg-surface-2 text-muted"}`}>
          {path ? "주소 있음" : "안 만듦"}
        </span>
      </div>
      <p className="text-sm leading-relaxed text-muted">
        claude.ai에 ITNSA를 연결하면 Claude가 답한 뒤 <b className="text-ink">바로 ITNSA 기록에 저장</b>해요 (복사·붙여넣기 필요 없음). Claude에게
        &quot;ITNSA에 저장해&quot;, &quot;ITNSA FHRP 내용으로 문제 내줘&quot;처럼 말하면 돼요.
      </p>

      {path ? (
        <>
          <div className="flex items-center gap-2">
            <input className="input min-w-0 flex-1 font-mono text-xs" readOnly value={url} onFocus={(e) => e.target.select()} />
            <button className="btn btn-primary btn-sm shrink-0" onClick={copy}>
              {copied ? "✓ 복사됨" : "주소 복사"}
            </button>
          </div>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm leading-relaxed">
            <li>
              위 <b>주소 복사</b> →{" "}
              <a href="https://claude.ai/settings/connectors" target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2">
                claude.ai 커넥터 설정
              </a>{" "}
              열기
            </li>
            <li>
              <b>사용자 지정 커넥터 추가</b> → 이름 <b>ITNSA</b>, 주소 칸에 붙여넣기 → <b>추가</b>
            </li>
            <li>
              Claude 대화창 <b>+</b> → 커넥터에서 <b>ITNSA</b>가 켜져 있는지 확인
            </li>
          </ol>
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn">
            이 주소는 비밀번호와 같아요. 주소를 아는 사람은 내 ITNSA 기록을 읽고 쓸 수 있으니 다른 곳에 올리지 마세요. 새어 나갔다면 <b>새 주소 만들기</b>로
            바꾸세요.
          </p>
          <div className="flex gap-2">
            <button className="btn btn-sm" disabled={busy} onClick={() => act("connector-create")}>
              새 주소 만들기
            </button>
            <button className="btn btn-sm text-bad" disabled={busy} onClick={() => act("connector-delete")}>
              끊기
            </button>
          </div>
        </>
      ) : (
        <button className="btn btn-primary self-start" disabled={busy} onClick={() => act("connector-create")}>
          {busy ? "만드는 중…" : "커넥터 주소 만들기"}
        </button>
      )}
    </section>
  );
}

function ClaudeMark() {
  // Claude 느낌의 주황 별 (상표 그림이 아닌 간단한 표시)
  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#d97757] text-white" aria-hidden>
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        {[0, 30, 60, 90, 120, 150].map((a) => (
          <line key={a} x1="12" y1="3" x2="12" y2="21" transform={`rotate(${a} 12 12)`} />
        ))}
      </svg>
    </span>
  );
}

/** 노션: 로그인(공식 MCP) → 기록 넣을 페이지 고르기 → AI 정리 방식 고르기 */
function NotionSection({
  notion,
  onChange,
}: {
  notion: NotionView;
  onChange: (n: NotionView) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; pages: PageHit[]; databases: number } | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 페이지 찾기 칸을 펼쳤는지. 아직 고르지 않았으면 늘 펼쳐 둔다 */
  const [changing, setChanging] = useState(false);
  /** 안내는 화면 맨 위가 아니라 이 칸 안에 보여 준다 (맨 위는 스크롤해 내려오면 안 보임) */
  const [note, setNote] = useState<{ ok: boolean; text: string; relogin?: boolean } | null>(null);
  const request = useRef<AbortController | null>(null);
  const picking = changing || !notion.pageId;

  const login = () => {
    window.location.href = "/api/notion/oauth/start";
  };

  const showError = (err: unknown) =>
    setNote({ ok: false, text: err instanceof Error ? err.message : String(err), relogin: Boolean((err as { relogin?: boolean })?.relogin) });

  /** 저장됐으면 true */
  async function patch(body: Record<string, string>) {
    setBusy(true);
    setNote(null);
    try {
      const c = await api<Current>("/api/settings", { method: "POST", body });
      onChange(c.notion);
      return true;
    } catch (err) {
      showError(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function search() {
    const q = query.trim();
    if (!q) return;
    // 앞서 찾던 것이 늦게 와서 새 결과를 덮지 않게 끊는다
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    setSearching(true);
    setFound(null);
    setNote(null);
    try {
      const r = await api<{ pages: PageHit[]; databases: number }>(`/api/notion/pages?q=${encodeURIComponent(q)}`, { signal: mine.signal });
      if (request.current === mine) setFound({ q, ...r });
    } catch (err) {
      if (request.current === mine) showError(err);
    } finally {
      if (request.current === mine) setSearching(false);
    }
  }

  function closePicker() {
    request.current?.abort();
    request.current = null;
    setSearching(false);
    setFound(null);
    setQuery("");
    setChanging(false);
  }

  async function pick(h: PageHit) {
    if (h.id !== notion.pageId && !(await patch({ notionPageId: h.id, notionPageTitle: h.title }))) return;
    closePicker();
    setNote({ ok: true, text: `이제 "${h.title}" 페이지에 정리해 넣어요. 이미 보낸 기록은 예전 페이지에 그대로 있어요.` });
  }

  async function disconnect() {
    if (!confirm("노션 연결을 끊을까요? 노션에 이미 들어간 기록은 그대로 남아요.")) return;
    if (await patch({ action: "notion-disconnect" })) closePicker();
  }

  const radio = <T extends string>(name: string, value: T, cur: T, title: string, desc: string, key: string) => (
    <label
      key={value}
      className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${cur === value ? "border-accent bg-accent-soft" : "border-line"} ${busy ? "opacity-60" : ""}`}
    >
      <input type="radio" name={name} className="sr-only" checked={cur === value} disabled={busy} onChange={() => patch({ [key]: value })} />
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-muted">{desc}</span>
    </label>
  );

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-bold">노션 정리</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs ${notion.ready ? "bg-good-soft text-good" : "bg-surface-2 text-muted"}`}>
          {notion.ready ? "준비됨" : notion.connected ? "페이지를 골라 주세요" : "선택 사항"}
        </span>
      </div>
      <p className="text-sm text-muted">
        노션에 로그인해 두면 기록 화면의 <b className="text-ink">노션으로 보내기</b>를 눌렀을 때 AI가 그날 공부한 내용을 골라 둔 페이지에 정리해 넣어요.
      </p>

      {/* ① 계정 */}
      {notion.connected ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3.5 py-3">
          <NotionIcon size={30} />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">연결된 노션 계정</p>
            <p className="truncate text-sm font-medium">{[...new Set(notion.account.split(" · "))].join(" · ") || "노션 계정"}</p>
          </div>
          <button className="btn btn-sm" onClick={login} disabled={busy}>
            다른 계정으로 로그인
          </button>
          <button className="text-xs text-muted underline" onClick={disconnect} disabled={busy}>
            연결 해제
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button className="btn btn-primary self-start" onClick={login}>
            <NotionIcon size={20} className="rounded" />
            노션으로 로그인
          </button>
          <p className="text-xs leading-relaxed text-muted">
            노션 공식 연결(MCP)을 써요. 이 브라우저에서 이미 노션에 로그인돼 있으면 <b className="text-ink">지금 로그인된 계정</b>이 바로 보여서 허용만
            누르면 되고, 아니면 노션 로그인 화면이 나와요.
          </p>
        </div>
      )}

      {notion.connected && (
        <>
          {/* ② 페이지 */}
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium">기록을 넣을 페이지</span>
            {notion.pageId && (
              <div className="flex items-center gap-2 rounded-lg border border-accent bg-accent-soft py-1.5 pr-1.5 pl-3 text-sm">
                <span>📄</span>
                <span className="min-w-0 flex-1 truncate font-medium">{notion.pageTitle || notion.pageId}</span>
                <button type="button" className="btn btn-sm shrink-0" disabled={busy} onClick={() => (changing ? closePicker() : setChanging(true))}>
                  {changing ? "취소" : "바꾸기"}
                </button>
              </div>
            )}
            {picking && (
              <>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    search();
                  }}
                >
                  <input
                    className="input min-w-0 flex-1"
                    aria-label="노션 페이지 이름 또는 링크"
                    placeholder="페이지 이름 또는 노션 링크"
                    autoFocus={changing}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <button className="btn shrink-0" disabled={busy || !query.trim()}>
                    찾기
                  </button>
                </form>
                <p className="text-xs text-muted">이름으로 안 나오면 노션에서 페이지 링크를 복사해 붙여넣으세요.</p>
              </>
            )}
            <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
              {searching && <p className="px-1 text-sm text-muted">노션에서 찾는 중…</p>}
              {found && (
                <>
                  <p className="px-1 text-xs text-muted">
                    {found.pages.length ? `"${found.q}" 결과 ${found.pages.length}개 — 넣을 페이지를 누르세요.` : `"${found.q}"에 맞는 페이지가 없어요. 다른 이름이나 페이지 링크로 찾아보세요.`}
                    {found.databases > 0 && ` 표(데이터베이스) ${found.databases}개는 기록을 넣을 수 없어 뺐어요.`}
                  </p>
                  {found.pages.length > 0 && (
                    <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto rounded-lg border border-line p-1">
                      {found.pages.map((h) => (
                        <li key={h.id}>
                          <button
                            type="button"
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-surface-2 ${h.id === notion.pageId ? "bg-accent-soft" : ""}`}
                            disabled={busy}
                            onClick={() => pick(h)}
                          >
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="text-sm font-medium break-words">📄 {h.title}</span>
                              {h.path && <span className="text-xs break-words text-muted">{h.path}</span>}
                            </span>
                            {h.id === notion.pageId && <span className="shrink-0 text-xs text-accent">지금 페이지</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              {note && (
                <div className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${note.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>
                  <span className="min-w-0 flex-1">{note.text}</span>
                  {note.relogin && (
                    <button type="button" className="btn btn-sm shrink-0" onClick={login}>
                      다시 로그인
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ③ 넣는 방식 */}
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium">어떻게 넣을까요?</span>
            <div className="grid gap-2 sm:grid-cols-3">{LAYOUTS.map(([v, t, d]) => radio("notionLayout", v, notion.layout, t, d, "notionLayout"))}</div>
          </div>

          {/* ④ 정리 스타일 */}
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium">AI 정리 스타일</span>
            <div className="grid gap-2 sm:grid-cols-3">{STYLES.map(([v, t, d]) => radio("notionStyle", v, notion.style, t, d, "notionStyle"))}</div>
            <div className="flex flex-wrap gap-3 pt-1">
              {INCLUDES.map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={notion.include.includes(k)}
                    onChange={(e) => {
                      const next = e.target.checked ? [...notion.include, k] : notion.include.filter((x) => x !== k);
                      patch({ notionInclude: next.join(",") });
                    }}
                  />
                  {label} 넣기
                </label>
              ))}
            </div>
            <p className="text-xs text-muted">바꾸면 바로 저장돼요. 다음에 노션으로 보낼 때부터 적용돼요.</p>
          </div>
        </>
      )}
    </section>
  );
}

/** 로그인 비밀번호 바꾸기 */
function PasswordSection() {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function savePassword() {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/auth", { method: "POST", body: { action: "set-password", password: pw } });
      setPw("");
      setMsg({ ok: true, text: "비밀번호를 바꿨어요. 다음 로그인부터 새 비밀번호를 쓰면 돼요." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3 p-5">
      <h2 className="text-base font-bold">비밀번호 바꾸기</h2>
      <p className="text-sm text-muted">로그인할 때 쓰는 비밀번호를 바꿔요. 비밀번호를 잊어서 메일 링크로 들어왔다면 여기서 새로 정해 주세요.</p>
      <div className="flex gap-2">
        <input
          type="password"
          className="input flex-1"
          autoComplete="new-password"
          placeholder="새 비밀번호 (8자 이상)"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
        />
        <button className="btn" disabled={busy || pw.length < 8} onClick={savePassword}>
          {busy ? "저장 중…" : "정하기"}
        </button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</p>}
    </section>
  );
}

type ModelState = { model: string; state: "ok" | "daily" | "minute" | "busy" | "error"; ms: number };
const STATE_LABEL: Record<ModelState["state"], [string, string]> = {
  ok: ["사용 가능", "bg-good-soft text-good"],
  daily: ["오늘 한도 끝", "bg-bad-soft text-bad"],
  minute: ["잠깐 쉬는 중(분당 한도)", "bg-warn-soft text-warn"],
  busy: ["붐빔·느림", "bg-warn-soft text-warn"],
  error: ["오류", "bg-surface-2 text-muted"],
};

/** Gemini 무료 한도 상태: 모델마다 지금 쓸 수 있는지, 하루 한도는 언제 다시 채워지는지 */
function GeminiHealth() {
  const [data, setData] = useState<{ models: ModelState[]; resetLabel: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(fresh = false) {
    setBusy(true);
    try {
      setData(await api("/api/settings", { method: "POST", body: { test: "gemini-health", fresh: fresh ? "1" : "" } }));
    } catch {
      setData(null);
    } finally {
      setBusy(false);
    }
  }

  const usable = data?.models.filter((m) => m.state === "ok").length ?? 0;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface-2 px-3.5 py-3">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-medium">Gemini 무료 한도 상태</span>
        <button type="button" className="ml-auto text-xs text-accent underline underline-offset-2" disabled={busy} onClick={() => check(!!data)}>
          {busy ? "확인 중…" : data ? "다시 확인" : "지금 확인"}
        </button>
      </div>
      {data ? (
        <>
          <p className={`text-xs ${usable ? "text-good" : "text-bad"}`}>
            {usable
              ? `지금 쓸 수 있는 모델 ${usable}개 — 앱이 알아서 되는 모델로 답해요.`
              : `지금 쓸 수 있는 모델이 없어요. 하루 한도는 ${data.resetLabel}(한국 시간)에 다시 채워져요. 그동안은 학습 화면의 "Claude로 물어보기"를 쓰세요.`}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {data.models.map((m) => (
              <li key={m.model} className={`rounded-full px-2.5 py-1 text-xs ${STATE_LABEL[m.state][1]}`}>
                {m.model.replace(/^gemini-/, "")} · {STATE_LABEL[m.state][0]}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">하루 한도는 매일 {data.resetLabel.replace(/^\S+\s/, "")}(한국 시간)에 다시 채워져요. 확인할 때 모델마다 아주 짧은 요청을 한 번씩 보내요.</p>
        </>
      ) : (
        <p className="text-xs text-muted">무료 키는 모델마다 하루·분당 사용 한도가 있어요. 답이 안 나오면 여기서 어떤 모델이 막혔는지 확인해 보세요.</p>
      )}
    </div>
  );
}
