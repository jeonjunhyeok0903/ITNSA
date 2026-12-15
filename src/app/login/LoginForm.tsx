"use client";
import { useState } from "react";
import { api } from "@/lib/api";

type View = "login" | "signup" | "link";

export default function LoginForm({
  mode,
  linkError,
  domainError,
  domainHint = "",
}: {
  mode: "email" | "password";
  linkError: boolean;
  domainError?: string;
  domainHint?: string;
}) {
  if (mode === "password") return <AccessPasswordForm />;
  return <EmailForm linkError={linkError} domainError={domainError} domainHint={domainHint} />;
}

/** 클라우드 모드: 회원가입(이메일+비밀번호) → 로그인. 비밀번호를 잊으면 로그인 링크 메일 */
function EmailForm({ linkError, domainError, domainHint }: { linkError: boolean; domainError?: string; domainHint: string }) {
  const [view, setView] = useState<View>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ title: string; body: React.ReactNode } | null>(null);
  const [error, setError] = useState<string | null>(
    domainError ?? (linkError ? "메일 링크가 만료됐거나 다른 브라우저에서 열렸어요. 가입 확인 링크였다면 이메일과 비밀번호로 로그인해 보세요." : null),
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

  const field = "h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15px] outline-none placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/30";
  const bigBtn = "flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold transition-colors disabled:opacity-50";

  return (
    <div className="flex flex-col gap-3">
      {notice && (
        <div className="flex flex-col gap-1 rounded-xl bg-accent-soft px-4 py-3 text-sm leading-relaxed">
          <p className="font-semibold text-accent">{notice.title}</p>
          <p>{notice.body}</p>
        </div>
      )}
      {view === "link" && (
        <p className="text-center text-sm leading-relaxed text-muted">
          가입한 이메일로 로그인 링크를 보내 드려요. 링크로 들어간 뒤 설정에서 비밀번호를 새로 정하면 돼요.
        </p>
      )}
      {view === "signup" && <p className="text-center text-sm font-medium">새 계정 만들기</p>}

      <form onSubmit={submit} className="flex flex-col gap-2.5">
        <input
          className={field}
          type="email"
          autoComplete="email"
          placeholder={domainHint ? `학교 이메일 (${domainHint})` : "이메일"}
          aria-label="이메일"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoFocus
          required
        />
        {view !== "link" && (
          <input
            className={field}
            type="password"
            autoComplete={view === "signup" ? "new-password" : "current-password"}
            placeholder={view === "signup" ? "비밀번호 (8자 이상)" : "비밀번호"}
            aria-label="비밀번호"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        )}
        {view === "signup" && (
          <input
            className={field}
            type="password"
            autoComplete="new-password"
            placeholder="비밀번호 확인"
            aria-label="비밀번호 확인"
            value={password2}
            onChange={(e) => setPassword2(e.target.value)}
            required
          />
        )}
        {error && <p className="px-1 text-sm text-bad">{error}</p>}
        <button
          className={`${bigBtn} mt-1.5 bg-ink text-bg hover:opacity-90`}
          disabled={busy || !email.trim() || (view !== "link" && !password) || (view === "signup" && !password2)}
        >
          {busy ? "확인 중…" : view === "login" ? "로그인" : view === "signup" ? "가입하고 시작하기" : "로그인 링크 받기"}
        </button>
      </form>

      <button type="button" className={`${bigBtn} bg-surface-2 text-ink hover:bg-line`} onClick={() => go(view === "login" ? "signup" : "login")}>
        {view === "login" ? "이메일로 회원가입" : "로그인으로 돌아가기"}
      </button>

      <div className="mt-3 flex items-center justify-between px-1 text-xs text-muted">
        {view === "login" ? (
          <button type="button" className="underline underline-offset-2 hover:text-ink" onClick={() => go("link")}>
            비밀번호를 잊었어요
          </button>
        ) : (
          <span />
        )}
        <span>IT Network Systems Administration</span>
      </div>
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
