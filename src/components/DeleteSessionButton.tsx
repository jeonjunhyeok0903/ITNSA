"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import Icon from "@/components/Icon";

/** 홈 "최근 학습" 목록의 대화 삭제 버튼 (확인 후 삭제 → 목록 새로고침) */
export default function DeleteSessionButton({ id, topic }: { id: string; topic: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!confirm(`"${topic}" 대화를 삭제할까요?\n대화·플래시카드·퀴즈·첨부 파일이 모두 지워지고 되돌릴 수 없어요.`)) return;
    setBusy(true);
    try {
      await api(`/api/sessions/${id}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={remove}
      disabled={busy}
      className="shrink-0 rounded-lg p-2 text-muted transition-colors hover:bg-bad-soft hover:text-bad disabled:opacity-50"
      aria-label={`${topic} 대화 삭제`}
      title="대화 삭제"
    >
      <Icon name="trash" size={16} />
    </button>
  );
}
