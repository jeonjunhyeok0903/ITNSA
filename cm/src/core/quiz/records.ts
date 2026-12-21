/** 퀴즈 기록: 문제별 정답률, 마지막 결과, 세트 소요 시간 (localStorage "cm:quiz") */
import { load, save } from "../storage";
import type { QuizFile, Verdict } from "./types";

export interface QuestionStat {
  tries: number;
  right: number;
  last: Verdict;
  at: string;
}
export interface SetRecord {
  at: string;
  topics: string[];
  count: number;
  right: number;
  review: number;
  seconds: number;
}
export interface QuizRecords {
  stats: Record<string, QuestionStat>;
  sets: SetRecord[];
}

const KEY = "quiz";
const CUSTOM = "quiz-custom";
/** 세트 기록은 최근 것만 남긴다 */
const MAX_SETS = 100;

export const loadRecords = () => load<QuizRecords>(KEY, { stats: {}, sets: [] });

export function recordAnswer(id: string, verdict: Verdict) {
  const r = loadRecords();
  const s = r.stats[id] ?? { tries: 0, right: 0, last: verdict, at: "" };
  r.stats[id] = { tries: s.tries + 1, right: s.right + (verdict === "right" ? 1 : 0), last: verdict, at: new Date().toISOString() };
  save(KEY, r);
}

/** 확인 필요로 나온 답을 본인이 비교해 보고 맞다/틀리다로 고칠 때 (시도 수는 그대로) */
export function settleReview(id: string, right: boolean) {
  const r = loadRecords();
  const s = r.stats[id];
  if (!s || s.last !== "review") return;
  r.stats[id] = { ...s, right: s.right + (right ? 1 : 0), last: right ? "right" : "wrong" };
  save(KEY, r);
}

export function recordSet(rec: Omit<SetRecord, "at">) {
  const r = loadRecords();
  r.sets = [{ ...rec, at: new Date().toISOString() }, ...r.sets].slice(0, MAX_SETS);
  save(KEY, r);
}

/** 마지막 결과가 오답이거나 확인 필요인 문제 */
export const retryIds = (r: QuizRecords) =>
  Object.entries(r.stats)
    .filter(([, s]) => s.last !== "right")
    .map(([id]) => id);

export const rate = (s?: QuestionStat) => (s && s.tries ? Math.round((s.right / s.tries) * 100) : undefined);

export function resetRecords() {
  save(KEY, { stats: {}, sets: [] });
}

/** 가져온 퀴즈 파일 (이 기기에만) */
export const loadQuizCustom = () => load<QuizFile[]>(CUSTOM, []);
export function addQuizCustom(file: QuizFile) {
  save(CUSTOM, [...loadQuizCustom(), file]);
}
export function clearQuizCustom() {
  save(CUSTOM, []);
}
