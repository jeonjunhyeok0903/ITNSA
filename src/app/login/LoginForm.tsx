"use client";
import { useState } from "react";
import { api } from "@/lib/api";

type View = "login" | "signup" | "link";

export default function LoginForm({ mode, linkError }: { mode: "email" | "password"; linkError: boolean }) {
  if (mode === "password") return <AccessPasswordForm />;
  return <EmailForm linkError={linkError} />;
}

/** 클라우드 모드: 회원가입(이메일+비밀번호) → 로그인. 비밀번호를 잊으면 로그인 링크 메일 */
function EmailForm({ linkError }: { linkError: boolean }) {
  const [view, setView] = useState<View>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ title: string; body: React.ReactNode } | null>(null);
  const [error, setError] = useState<string | null>(
    linkError ? "메일 링크가 만료됐거나 다른 브라우저에서 열렸어요. 가입 확인 링크였다면 이메일과 비밀번호로 로그인해 보세요." : null,
  );

  function go(v: View) {
    setView(v);
    setError(null);
    setNotice(null);
    setPassword("");
    setPassword2("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (view === "signup") {
      if (password.length < 8) return setError("비밀번호는 8자 이상으로 정해 주세요.");
      if (password !== password2) return setError("비밀번호 확인이 서로 달라요.");
    }
    setBusy(true);
    try {
      if (view === "login") {
        await api("/api/auth", { method: "POST", body: { action: "password", email, password } });
        window.location.href = "/";
        return;
      }
      if (view === "signup") {
        const r = await api<{ ok: boolean; loggedIn: boolean }>("/api/auth", { method: "POST", body: { action: "signup", email, password } });
        if (r.loggedIn) {
          window.location.href = "/";
          return;
        }
        setNotice({
          title: "가입 확인 메일을 보냈어요 📬",
          body: (
            <>
              <b>{email}</b> 받은편지함에서 확인 링크를 누르면 가입이 끝나요. 그다음부터는 이메일과 비밀번호로 로그인하면 돼요. 메일이 안 보이면 스팸함도 확인해 주세요.
            </>
          ),
        });
        setView("login");
        setPassword("");
        setPassword2("");
        return;
      }
      await api("/api/auth", { method: "POST", body: { action: "login", email } });
      setNotice({
        title: "로그인 링크를 보냈어요 📬",
        body: (
          <>
            <b>{email}</b> 받은편지함의 링크를 누르면 로그인돼요. 로그인한 뒤 <b>설정</b>에서 새 비밀번호를 정해 주세요.
          </>
        ),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const tab = (v: View, label: string) => (
    <button
      type="button"
      onClick={() => go(v)}
      className={`flex-1 rounded-lg py-1.5 text-[13px] font-medium transition-colors ${
        view === v ? "elevated bg-surface text-ink" : "text-muted hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {view !== "link" && (
        <div className="flex gap-0.5 rounded-[10px] bg-surface-2 p-1">
          {tab("login", "로그인")}
          {tab("signup", "회원가입")}
        </div>
      )}

      {notice && (
        <div className="flex flex-col gap-1.5 rounded-xl bg-accent-soft p-4 text-sm leading-relaxed">
          <p className="font-semibold text-accent">{notice.title}</p>
          <p>{notice.body}</p>
        </div>
      )}

      <form onSubmit={submit} className="flex flex-col gap-3">
        {view === "link" && (
          <p className="text-sm leading-relaxed text-muted">
            가입한 이메일로 로그인 링크를 보내 드려요. 링크로 들어간 뒤 설정에서 비밀번호를 새로 정하면 돼요.
          </p>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">이메일</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
            required
          />
        </label>
        {view !== "link" && (
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">비밀번호{view === "signup" ? " (8자 이상)" : ""}</span>
            <input
              className="input"
              type="password"
              autoComplete={view === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
        )}
        {view === "signup" && (
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">비밀번호 확인</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              required
            />
          </label>
        )}
        <button
          className="btn btn-primary py-2.5"
          disabled={busy || !email.trim() || (view !== "link" && !password) || (view === "signup" && !password2)}
        >
          {busy ? "확인 중…" : view === "login" ? "로그인" : view === "signup" ? "가입하기" : "로그인 링크 받기"}
        </button>
        {error && <p className="text-sm text-bad">{error}</p>}
      </form>

      <p className="text-center text-xs text-muted">
        {view === "login" && (
          <>
            처음이세요?{" "}
            <button type="button" className="text-accent underline underline-offset-2" onClick={() => go("signup")}>
              회원가입
            </button>
            {" · "}
            <button type="button" className="text-accent underline underline-offset-2" onClick={() => go("link")}>
              비밀번호를 잊었어요
            </button>
          </>
        )}
        {view === "signup" && (
          <>
            이미 계정이 있으면{" "}
            <button type="button" className="text-accent underline underline-offset-2" onClick={() => go("login")}>
              로그인
            </button>
          </>
        )}
        {view === "link" && (
          <button type="button" className="text-accent underline underline-offset-2" onClick={() => go("login")}>
            ← 비밀번호로 로그인하기
          </button>
        )}
      </p>
    </div>
  );
}

/** 로컬 모드: 하나의 접속 비밀번호 */
function AccessPasswordForm() {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/login", { method: "POST", body: { password: value } });
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">접속 비밀번호</span>
        <input
          className="input"
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          required
        />
      </label>
      <button className="btn btn-primary py-2.5" disabled={busy || !value.trim()}>
        {busy ? "확인 중…" : "들어가기"}
      </button>
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}
