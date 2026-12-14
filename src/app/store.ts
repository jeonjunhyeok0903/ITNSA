/** 화면에서 쓰는 저장 데이터와 주소(#/…) 훅 */
import { useMemo, useSyncExternalStore } from "react";
import { loadNotes } from "@/core/notes";
import { loadCustom, mergeProblems } from "@/core/problems";
import { loadProgress } from "@/core/progress";
import { storeVersion, subscribe } from "@/core/storage";
import { BUILTIN } from "@/modules";

const useVersion = () => useSyncExternalStore(subscribe, storeVersion);

export function useProblems() {
  const v = useVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- v가 바뀌면 다시 읽는다
  return useMemo(() => mergeProblems(BUILTIN, loadCustom()), [v]);
}
export function useNotes() {
  const v = useVersion();
  return useMemo(loadNotes, [v]);
}
export function useProgress() {
  const v = useVersion();
  return useMemo(loadProgress, [v]);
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
export const go = (...parts: string[]) => {
  window.location.hash = "/" + parts.map(encodeURIComponent).join("/");
};

export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
