"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import StudyChat from "@/components/StudyChat";
import FlashcardPanel from "@/components/FlashcardPanel";
import QuizPanel from "@/components/QuizPanel";
import Icon from "@/components/Icon";
import { formatKoreanDate } from "@/lib/date";
import type { Flashcard, Quiz, StudySession } from "@/lib/types";

// 시뮬레이터 코드가 커서 실습 탭을 처음 열 때만 받는다
const PracticePanel = dynamic(() => import("@/components/PracticePanel"), {
  ssr: false,
  loading: () => <p className="p-8 text-sm text-muted">실습 화면을 여는 중이에요…</p>,
});

type Tab = "study" | "cards" | "quiz" | "practice";

export default function Workspace({
  session,
  initialCards,
  initialQuizzes,
  categories = [],
  connector = false,
  practice = false,
}: {
  session: StudySession;
  initialCards: Flashcard[];
  initialQuizzes: Quiz[];
  categories?: string[];
  /** claude.ai 커넥터 주소를 만들어 뒀는지 */
  connector?: boolean;
  /** 실습 탭을 보여 줄지 (명령어 메뉴를 쓸 수 있는 사람만) */
  practice?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("study");
  const [practiceOpened, setPracticeOpened] = useState(false);
  const [cards, setCards] = useState(initialCards);
  const [quizzes, setQuizzes] = useState(initialQuizzes);
  const [hasStudied, setHasStudied] = useState(session.messages.some((m) => m.role === "assistant"));

  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [category, setCategory] = useState(session.category ?? "");
  const [editingCat, setEditingCat] = useState(false);

  async function saveCategory(next: string) {
    setEditingCat(false);
    const value = next.replace(/\s+/g, " ").trim().slice(0, 30);
    if (value === category) return;
    const prev = category;
    setCategory(value);
    try {
      await api(`/api/sessions/${session.id}`, { method: "PATCH", body: { category: value } });
      router.refresh();
    } catch (err) {
      setCategory(prev);
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function removeSession() {
    if (!confirm(`"${session.topic}" 대화를 삭제할까요?\n대화·플래시카드·퀴즈·첨부 파일이 모두 지워지고 되돌릴 수 없어요.`)) return;
    setDeleting(true);
    try {
      await api(`/api/sessions/${session.id}`, { method: "DELETE" });
      router.replace("/");
      router.refresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  const tabBtn =(t: Tab, label: React.ReactNode, extra = "") => (
    <button
      onClick={() => {
        setTab(t);
        if (t === "practice") setPracticeOpened(true);
      }}
      className={`rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors sm:px-3.5 ${
        tab === t ? "elevated bg-surface text-ink" : "text-muted hover:text-ink"
      } ${extra}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      {/* Header (Figma: Header) */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 sm:px-8 sm:py-4">
        <Link href="/" className="-ml-1 rounded-lg p-1 text-muted hover:text-ink lg:hidden" aria-label="홈으로">
          <Icon name="arrowLeft" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <span className="hidden sm:inline">{formatKoreanDate(session.date)} ·</span>
            {editingCat ? (
              <>
                <input
                  autoFocus
                  list="mysw-ws-categories"
                  maxLength={30}
                  defaultValue={category}
                  placeholder="카테고리 (비우면 미분류)"
                  className="w-40 rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink outline-none focus:ring-2 focus:ring-accent/40"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveCategory(e.currentTarget.value);
                    else if (e.key === "Escape") setEditingCat(false);
                  }}
                  onBlur={(e) => saveCategory(e.currentTarget.value)}
                />
                <datalist id="mysw-ws-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setEditingCat(true)}
                className={`rounded-full px-2 py-0.5 transition-colors ${category ? "bg-accent-soft text-accent" : "bg-surface-2 hover:text-ink"}`}
                title="카테고리 바꾸기"
              >
                {category ? `📁 ${category}` : "+ 카테고리"}
              </button>
            )}
          </div>
          <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">{session.topic}</h1>
        </div>
        <button
          onClick={removeSession}
          disabled={deleting}
          className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-bad-soft hover:text-bad disabled:opacity-50"
          aria-label="이 대화 삭제"
          title="이 대화 삭제"
        >
          <Icon name="trash" size={18} />
        </button>
        {/* 탭이 4개면 휴대폰에서 제목이 눌리지 않게 아랫줄로 내린다 */}
        <div className={`flex shrink-0 gap-0.5 rounded-[10px] bg-surface-2 p-1 ${practice ? "max-sm:w-full max-sm:*:flex-1" : ""}`}>
          {tabBtn("study", <><span className="hidden sm:inline">① </span>학습</>)}
          {tabBtn("cards", `카드 ${cards.length}`, "lg:hidden")}
          {tabBtn("quiz", <><span className="hidden sm:inline">② </span>퀴즈</>)}
          {practice && tabBtn("practice", <><span className="hidden sm:inline">③ </span>실습</>)}
        </div>
      </header>

      {/* 탭을 바꿔도 대화/답안 상태가 사라지지 않도록 모두 마운트해 두고 숨김 처리 */}
      <div className="min-h-0 flex-1">
        <div className={`h-full overflow-y-auto ${tab === "quiz" ? "block" : "hidden"}`}>
          <QuizPanel
            sessionId={session.id}
            topic={session.topic}
            quizzes={quizzes}
            setQuizzes={setQuizzes}
            canGenerate={hasStudied}
            onCardAdded={(c) => setCards((cs) => [...cs, c])}
            cardFronts={new Set(cards.map((c) => c.front.trim()))}
          />
        </div>
        {practiceOpened && (
          <div className={`h-full ${tab === "practice" ? "block" : "hidden"}`}>
            <PracticePanel topic={session.topic} category={category} />
          </div>
        )}
        <div className={`h-full ${tab === "quiz" || tab === "practice" ? "hidden" : "flex"}`}>
          <section className={`min-w-0 flex-1 ${tab === "cards" ? "hidden lg:block" : "block"}`}>
            <StudyChat
              sessionId={session.id}
              topic={session.topic}
              initialMessages={session.messages}
              onAssistantMessage={() => setHasStudied(true)}
              connector={connector}
            />
          </section>
          <aside
            className={`w-full shrink-0 border-line bg-surface lg:block lg:w-[372px] lg:border-l ${tab === "cards" ? "block" : "hidden"}`}
          >
            <FlashcardPanel sessionId={session.id} cards={cards} setCards={setCards} canGenerate={hasStudied} />
          </aside>
        </div>
      </div>
    </div>
  );
}
