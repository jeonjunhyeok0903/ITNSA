/** 화면에서 쓰는 저장 데이터와 주소(#/…) 훅 */
import { useMemo, useSyncExternalStore } from "react";
import { loadNotes } from "@/cm/core/notes";
import { loadCustom, mergeProblems } from "@/cm/core/problems";
import { loadProgress } from "@/cm/core/progress";
import { mergeQuiz } from "@/cm/core/quiz/pick";
import { loadQuizCustom, loadRecords } from "@/cm/core/quiz/records";
import type { QuizFile } from "@/cm/core/quiz/types";
import quizData from "@/cm/data/quiz.json";
import { storeVersion, subscribe } from "@/cm/core/storage";
import { BUILTIN } from "@/cm/modules";

const useVersion = () => useSyncExternalStore(subscribe, storeVersion);

export function useProblems() {
  useVersion();
  const custom = loadCustom();
  return useMemo(() => mergeProblems(BUILTIN, custom), [custom]);
}
export function useNotes() {
  const v = useVersion();
  return useMemo(loadNotes, [v]);
}
export function useProgress() {
  const v = useVersion();
  return useMemo(loadProgress, [v]);
}

/** 기본 퀴즈 + 이 기기에서 가져온 퀴즈 파일 */
export function useQuiz(): QuizFile {
  const v = useVersion();
  return useMemo(() => mergeQuiz(quizData as unknown as QuizFile, loadQuizCustom()), [v]);
}
export function useQuizRecords() {
  const v = useVersion();
  return useMemo(loadRecords, [v]);
}

const onHash = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  return () => window.removeEventListener("hashchange", fn);
};
/** 주소 조각: "#/p/abc/exam" → ["p", "abc", "exam"] */
export function useRoute(): string[] {
  const hash = useSyncExternalStore(onHash, () => window.location.hash);
  return hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
}
let navigate = (hash: string) => {
  window.location.hash = hash;
};
/** 다른 앱(예: MySW의 Next.js 라우터) 안에서 쓸 때 화면 이동 방법을 바꿔 끼운다 */
export function setNavigator(fn: (hash: string) => void) {
  navigate = fn;
}
export const go = (...parts: string[]) => navigate("#/" + parts.map(encodeURIComponent).join("/"));

export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
