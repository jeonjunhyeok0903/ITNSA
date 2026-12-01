"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import type { StudySession } from "@/lib/types";

export default function NewTopicForm({ categories = [], defaultCategory = "" }: { categories?: string[]; defaultCategory?: string }) {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [category, setCategory] = useState(defaultCategory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { session } = await api<{ session: StudySession }>("/api/sessions", { method: "POST", body: { topic, category } });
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
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs text-muted">카테고리</span>
        <input
          className="min-w-0 flex-1 rounded-lg bg-surface-2 px-3 py-1.5 text-[13px] outline-none placeholder:text-muted focus:ring-2 focus:ring-accent/40 sm:max-w-[240px]"
          placeholder="선택 · 예: 네트워크, 보안, 리눅스"
          list="mysw-categories"
          maxLength={30}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        />
        <datalist id="mysw-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {categories.length > 0 && (
          <div className="hidden min-w-0 gap-1 overflow-x-auto sm:flex">
            {categories.slice(0, 5).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${category === c ? "bg-accent-soft text-accent" : "bg-surface-2 text-muted hover:text-ink"}`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}
