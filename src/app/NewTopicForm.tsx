"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import type { StudySession } from "@/lib/types";

export default function NewTopicForm() {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { session } = await api<{ session: StudySession }>("/api/sessions", { method: "POST", body: { topic } });
      router.push(`/s/${session.id}`);
      router.refresh(); // 사이드바의 "오늘의 학습" 목록 갱신
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex gap-2.5">
        <input
          className="min-w-0 flex-1 rounded-xl bg-surface-2 px-4 py-3 text-[15px] outline-none placeholder:text-muted focus:ring-2 focus:ring-accent/40"
          placeholder="공부할 주제 (예: VLAN, OSPF 동작 원리, 서브네팅)"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          autoFocus
        />
        <button className="btn btn-primary px-5" disabled={busy || !topic.trim()}>
          {busy ? "만드는 중…" : "학습 시작"}
        </button>
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}
