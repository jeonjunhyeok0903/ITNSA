"use client";
import { useState } from "react";
import { api } from "@/lib/api";

export default function LoginForm({ mode, linkError }: { mode: "email" | "password"; linkError: boolean }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(linkError ? "로그인 링크가 만료됐거나 다른 브라우저에서 열렸어요. 다시 요청해 주세요." : null);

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

  if (sent)
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-accent-soft p-4 text-sm leading-relaxed">
        <p className="font-semibold text-accent">메일을 보냈어요 📬</p>
        <p>
          <b>{value}</b> 받은편지함에서 MySW 로그인 링크를 눌러 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.
        </p>
        <p className="text-xs text-muted">
          링크는 한 번만 쓸 수 있어요. 링크가 열린 브라우저에서 로그인되니, 다른 브라우저에서 열렸다면 그 브라우저에서 MySW를 쓰면 돼요.
        </p>
      </div>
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
        {busy ? "보내는 중…" : mode === "email" ? "로그인 링크 받기" : "들어가기"}
      </button>
      {mode === "email" && <p className="text-xs text-muted">처음이면 자동으로 가입돼요. 비밀번호는 필요 없어요.</p>}
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}
