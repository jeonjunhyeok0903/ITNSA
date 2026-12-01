"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";

type ProviderChoice = "auto" | "ollama" | "gemini" | "claude";
type Current = {
  mode: "local" | "cloud";
  email: string | null;
  provider: ProviderChoice;
  anthropicKey: string;
  claudeModel: string;
  claudeModels: { id: string; label: string; desc: string }[];
  geminiKey: string;
  notionToken: string;
  notionPageId: string;
  ai: { provider: string; model: string; ready: boolean; detail: string };
  notion: boolean;
};

const LABEL: Record<string, string> = { ollama: "내 PC AI", gemini: "Gemini", claude: "Claude" };
const STUDIO_URL = "https://aistudio.google.com/apikey";

export default function SettingsPage() {
  const router = useRouter();
  const [cur, setCur] = useState<Current | null>(null);
  const [provider, setProvider] = useState<ProviderChoice>("auto");
  const [geminiKey, setGeminiKey] = useState("");
  const [anthropicKey, setAnthropicKey] = useState("");
  const [claudeModel, setClaudeModel] = useState("");
  const [notionToken, setNotionToken] = useState("");
  const [notionPageId, setNotionPageId] = useState("");
  const [saving, setSaving] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = (c: Current) => {
    setCur(c);
    setProvider(c.provider);
    setClaudeModel(c.claudeModel);
    setNotionPageId(c.notionPageId);
  };
  useEffect(() => {
    api<Current>("/api/settings").then(load).catch((e) => setMsg({ ok: false, text: String(e.message ?? e) }));
  }, []);

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const body: Record<string, string> = { provider, notionPageId, claudeModel };
      if (geminiKey.trim()) body.geminiKey = geminiKey;
      if (anthropicKey.trim()) body.anthropicKey = anthropicKey;
      if (notionToken.trim()) body.notionToken = notionToken;
      const c = await api<Current>("/api/settings", { method: "POST", body });
      load(c);
      setGeminiKey("");
      setAnthropicKey("");
      setNotionToken("");
      router.refresh();
      // 노션 값이 다 있으면 바로 연결 확인
      if (c.notion && (notionToken.trim() || notionPageId !== cur?.notionPageId)) {
        const r = await fetch("/api/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ test: "notion" }),
        }).then((x) => x.json() as Promise<{ ok: boolean; message: string }>);
        setMsg({ ok: r.ok, text: r.message });
      } else setMsg({ ok: c.ai.ready, text: c.ai.ready ? "저장했어요." : "저장했어요. 선택한 AI의 키를 아직 넣지 않았어요." });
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
    // 새 창이 막힌 환경: 이 화면은 그대로 두고 주소만 복사해 준다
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
    ...(cur.mode === "local" ? ([["ollama", "내 PC (무료)", "Ollama · 그래픽카드 사용"]] as [ProviderChoice, string, string][]) : []),
    ["gemini", "Gemini (무료)", "구글 무료 키 · 추천"],
    ["claude", "Claude API", "유료 · 가장 정확"],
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

      {cur.mode === "cloud" && <PasswordSection />}

      <section className="card flex flex-col gap-4 p-5">
        <h2 className="text-base font-bold">AI</h2>
        <div className={`grid gap-2 ${choices.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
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
            (개인 Gmail 계정) → Create API key → 복사 ② 이 화면으로 돌아와 <b className="text-ink">붙여넣기</b> — 저장과 연결 확인까지 자동으로 돼요
          </span>
          {cur.geminiKey && !geminiKey && (
            <button type="button" className="self-start text-xs text-accent underline underline-offset-2" disabled={geminiBusy} onClick={() => checkGemini()}>
              지금 키로 연결 확인
            </button>
          )}
        </div>

        <Field label="Claude API 키" hint={cur.anthropicKey ? `저장됨 ${cur.anthropicKey}` : "선택 · 유료 · sk-ant-로 시작"}>
          <input
            type="password"
            className="input"
            autoComplete="off"
            placeholder={cur.anthropicKey ? "바꾸려면 새 키를 붙여넣으세요" : "sk-ant-…"}
            value={anthropicKey}
            onChange={(e) => setAnthropicKey(e.target.value)}
          />
        </Field>

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Claude 모델</span>
          <div className="grid gap-2 sm:grid-cols-3">
            {cur.claudeModels.map((m) => (
              <label
                key={m.id}
                className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${claudeModel === m.id ? "border-accent bg-accent-soft" : "border-line"}`}
              >
                <input type="radio" name="claudeModel" className="sr-only" checked={claudeModel === m.id} onChange={() => setClaudeModel(m.id)} />
                <span className="text-sm font-medium">{m.label}</span>
                <span className="text-xs text-muted">{m.desc}</span>
              </label>
            ))}
          </div>
          <span className="text-xs text-muted">Claude는 쓴 만큼 요금이 나와요. console.anthropic.com에서 월 사용 한도를 정해 두면 안심이에요.</span>
        </div>

        <p className="text-xs text-muted">
          현재 사용 중: {LABEL[cur.ai.provider] ?? cur.ai.provider} · {cur.ai.model} ·{" "}
          <span className={cur.ai.ready ? "text-good" : "text-warn"}>{cur.ai.ready ? "준비됨" : "키 필요"}</span>
        </p>
      </section>

      <section className="card flex flex-col gap-4 p-5">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold">노션 자동 전송</h2>
          <span className={`rounded-full px-2 py-0.5 text-xs ${cur.notion ? "bg-good-soft text-good" : "bg-surface-2 text-muted"}`}>
            {cur.notion ? "설정됨" : "선택 사항"}
          </span>
        </div>
        <p className="text-sm text-muted">
          설정 없이도 기록 화면의 <b className="text-ink">노션용으로 복사</b>로 붙여넣을 수 있어요. 버튼 하나로 자동으로 보내고 싶을 때만 아래를 채우세요.
        </p>
        <Field label="노션 내부 통합 시크릿" hint={cur.notionToken ? `저장됨 ${cur.notionToken}` : "ntn_로 시작"}>
          <input
            type="password"
            className="input"
            autoComplete="off"
            placeholder={cur.notionToken ? "바꾸려면 새 시크릿을 붙여넣으세요" : "ntn_…"}
            value={notionToken}
            onChange={(e) => setNotionToken(e.target.value)}
          />
        </Field>
        <Field label="기록을 모을 노션 페이지" hint="페이지 링크 또는 ID">
          <input className="input" value={notionPageId} onChange={(e) => setNotionPageId(e.target.value)} placeholder="https://www.notion.so/…" />
        </Field>
      </section>

      {msg && <div className={`rounded-xl px-4 py-3 text-sm ${msg.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>{msg.text}</div>}

      <button className="btn btn-primary self-end px-6" disabled={saving} onClick={save}>
        {saving ? "저장하는 중…" : "저장"}
      </button>
    </main>
  );
}

/** 다른 기기(PC·휴대폰)에서 메일 없이 바로 로그인할 수 있게 비밀번호 정하기 */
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
      setMsg({ ok: true, text: "비밀번호를 정했어요. 다른 기기 로그인 화면에서 '비밀번호로 로그인하기'를 누르세요." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3 p-5">
      <h2 className="text-base font-bold">비밀번호 로그인</h2>
      <p className="text-sm text-muted">비밀번호를 정해 두면 다른 기기에서 메일을 기다리지 않고 이메일 + 비밀번호로 바로 로그인할 수 있어요.</p>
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

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline gap-2 text-[13px] font-medium">
        {label}
        {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
