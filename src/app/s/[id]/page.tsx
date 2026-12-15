import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { hideAnswers } from "@/lib/quiz";
import Workspace from "./Workspace";
import { categoriesOf } from "@/lib/category";
import { canUseWsc } from "@/lib/wsc";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const { id } = await params;
  const [db, practice] = await Promise.all([ctx.db.read(), canUseWsc()]);
  const session = db.sessions.find((s) => s.id === id);
  if (!session) notFound();
  const cards = db.flashcards.filter((c) => c.sessionId === id);
  const quizzes = db.quizzes
    .filter((q) => q.sessionId === id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(hideAnswers);
  const categories = categoriesOf(db.sessions).map((c) => c.name);
  return <Workspace key={session.id} session={session} initialCards={cards} initialQuizzes={quizzes} categories={categories} connector={!!ctx.settings.mcpTokenHash} practice={practice} />;
}
