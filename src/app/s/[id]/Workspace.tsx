"use client";
import { useState } from "react";
import Link from "next/link";
import StudyChat from "@/components/StudyChat";
import FlashcardPanel from "@/components/FlashcardPanel";
import QuizPanel from "@/components/QuizPanel";
import Icon from "@/components/Icon";
import { formatKoreanDate } from "@/lib/date";
import type { Flashcard, Quiz, StudySession } from "@/lib/types";

type Tab = "study" | "cards" | "quiz";

export default function Workspace({
  session,
  initialCards,
  initialQuizzes,
}: {
  session: StudySession;
  initialCards: Flashcard[];
  initialQuizzes: Quiz[];
}) {
  const [tab, setTab] = useState<Tab>("study");
  const [cards, setCards] = useState(initialCards);
  const [quizzes, setQuizzes] = useState(initialQuizzes);
  const [hasStudied, setHasStudied] = useState(session.messages.some((m) => m.role === "assistant"));

  const tabBtn = (t: Tab, label: React.ReactNode, extra = "") => (
    <button
      onClick={() => setTab(t)}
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
      <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-8 sm:py-4">
        <Link href="/" className="-ml-1 rounded-lg p-1 text-muted hover:text-ink lg:hidden" aria-label="홈으로">
          <Icon name="arrowLeft" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="hidden text-xs text-muted sm:block">{formatKoreanDate(session.date)} · 오늘의 주제</p>
          <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">{session.topic}</h1>
        </div>
        <div className="flex shrink-0 gap-0.5 rounded-[10px] bg-surface-2 p-1">
          {tabBtn("study", <><span className="hidden sm:inline">① </span>학습</>)}
          {tabBtn("cards", `카드 ${cards.length}`, "lg:hidden")}
          {tabBtn("quiz", <><span className="hidden sm:inline">② </span>퀴즈</>)}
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
          />
        </div>
        <div className={`h-full ${tab === "quiz" ? "hidden" : "flex"}`}>
          <section className={`min-w-0 flex-1 ${tab === "cards" ? "hidden lg:block" : "block"}`}>
            <StudyChat
              sessionId={session.id}
              topic={session.topic}
              initialMessages={session.messages}
              onAssistantMessage={() => setHasStudied(true)}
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
