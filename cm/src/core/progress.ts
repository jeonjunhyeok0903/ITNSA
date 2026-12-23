/** 문제별·모드별 진도 */
import { load, save } from "./storage";
import type { Mode } from "./types";

export interface ModeProgress {
  tries: number;
  /** 최고 정답률 0~100 */
  best: number;
  /** 100점일 때 가장 빠른 시간(초) */
  bestTime?: number;
  last: string;
}
export type Progress = Record<string, Partial<Record<Mode, ModeProgress>>>;

export const loadProgress = () => load<Progress>("progress", {});

export function recordProgress(problemId: string, mode: Mode, percent: number, seconds: number) {
  const all = loadProgress();
  const p = (all[problemId] ??= {});
  const old = p[mode];
  const best = Math.max(old?.best ?? 0, percent);
  const bestTime = percent === 100 ? Math.min(old?.bestTime ?? Infinity, seconds) : old?.bestTime;
  p[mode] = { tries: (old?.tries ?? 0) + 1, best, bestTime, last: new Date().toISOString() };
  save("progress", all);
}
