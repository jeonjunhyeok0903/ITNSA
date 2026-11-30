import type { Quiz } from "./types";

/** 채점 전에는 모범답안/채점기준을 클라이언트에 보내지 않는다 */
export function hideAnswers(quiz: Quiz): Quiz {
  if (quiz.gradedAt) return quiz;
  return { ...quiz, questions: quiz.questions.map((q) => ({ ...q, rubric: [], modelAnswer: "" })) };
}
