"use client";
import { useState } from "react";
import { api } from "@/lib/api";

export default function LoginForm({ mode, linkError }: { mode: "email" | "password"; linkError: boolean }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(linkError ? "로그인 링크가 만료됐거나 다른 브라우저에서 열렸어요. 다시 요청한 뒤 메일의 숫자 코드로 로그인해 주세요." : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "email") {
        await api("/api/auth", { method: "POST", body: { action: "login", email: value } });
        setSent(true);
      } else {
        await api("/api/login", { method: "POST", body: { password: value } });
        window.location.href = "/";
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth", { method: "POST", body: { action: "verify", email: value, token: code } });
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  if (sent)
    return (
      <form onSubmit={verify} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5 rounded-xl bg-accent-soft p-4 text-sm leading-relaxed">
          <p className="font-semibold text-accent">메일을 보냈어요 📬</p>
          <p>
            <b>{value}</b> 메일에 있는 <b>숫자 코드</b>를 아래에 입력해 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.
          </p>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">로그인 코드</span>
          <input
            className="input text-center text-lg tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            autoFocus
            required
          />
        </label>
        <button className="btn btn-primary py-2.5" disabled={busy || code.length < 6}>
          {busy ? "확인 중…" : "로그인"}
        </button>
        <button
          type="button"
          className="text-xs text-muted underline"
          onClick={() => {
            setSent(false);
            setCode("");
            setError(null);
          }}
        >
          이메일 다시 입력 / 코드 다시 받기
        </button>
        {error && <p className="text-sm text-bad">{error}</p>}
      </form>
    );

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">{mode === "email" ? "이메일" : "접속 비밀번호"}</span>
        <input
          className="input"
          type={mode === "email" ? "email" : "password"}
          autoComplete={mode === "email" ? "email" : "current-password"}
          placeholder={mode === "email" ? "you@example.com" : ""}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          required
        />
      </label>
      <button className="btn btn-primary py-2.5" disabled={busy || !value.trim()}>
        {busy ? "보내는 중…" : mode === "email" ? "로그인 코드 받기" : "들어가기"}
      </button>
      {mode === "email" && <p className="text-xs text-muted">처음이면 자동으로 가입돼요. 비밀번호는 필요 없어요.</p>}
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}
