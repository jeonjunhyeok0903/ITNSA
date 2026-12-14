/** 문제 목록: 내장 샘플 + 가져온 문제(localStorage) */
import { load, loadRaw, save } from "./storage";
import type { GuiStep, Problem, Step, Track } from "./types";

export const TRACKS: Track[] = ["cisco-cml", "cisco-pt", "linux", "windows"];
export interface ProblemFile {
  format: "cm-problems";
  version: 1;
  problems: Problem[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isStep = (s: unknown): s is Step =>
  isStr(s) || (isObj(s) && isStr(s.file) && (isStr(s.content) || (Array.isArray(s.content) && s.content.every(isStr))));
const isGui = (s: unknown): s is GuiStep => isObj(s) && (isStr(s.click) || isStr(s.input));

export function validateProblem(p: unknown): string[] {
  if (!isObj(p)) return ["문제가 객체({ … })가 아닙니다"];
  const errors: string[] = [];
  for (const k of ["id", "title", "category", "description"]) if (!isStr(p[k]) || !(p[k] as string).trim()) errors.push(`"${k}" 항목이 없습니다`);
  if (!TRACKS.includes(p.track as Track)) errors.push(`"track"은 ${TRACKS.join(" / ")} 중 하나여야 합니다`);
  if (p.setup !== undefined && !(Array.isArray(p.setup) && p.setup.every(isStep))) errors.push('"setup"은 명령 문자열 배열이어야 합니다');
  if (p.type === "gui") {
    if (!Array.isArray(p.gui) || !p.gui.length || !p.gui.every(isGui)) errors.push('"gui"에는 click 또는 input이 있는 단계 배열이 필요합니다');
  } else if (!Array.isArray(p.answer) || !p.answer.length || !p.answer.every(isStep))
    errors.push('"answer"는 명령 문자열(또는 { file, content }) 배열이어야 합니다');
  return errors;
}

/** 문제 파일 내용을 읽는다. 형식: ProblemFile, 문제 배열, 또는 문제 하나 */
export function parseProblemFile(text: string): { problems: Problem[]; errors: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    return { problems: [], errors: [`JSON 문법 오류: ${(e as Error).message}`] };
  }
  const list: unknown[] = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.problems) ? data.problems : [data];
  const problems: Problem[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  list.forEach((p, i) => {
    const bad = validateProblem(p);
    const name = isObj(p) && isStr(p.id) ? p.id : `${i + 1}번째 문제`;
    if (!bad.length && seen.has((p as Problem).id)) bad.push("같은 파일 안에 id가 겹칩니다");
    if (bad.length) errors.push(`${name}: ${bad.join(", ")}`);
    else {
      seen.add((p as Problem).id);
      problems.push(p as Problem);
    }
  });
  return { problems, errors };
}

export function toProblemFile(problems: Problem[]): string {
  const file: ProblemFile = { format: "cm-problems", version: 1, problems: problems.map(({ custom: _, ...p }) => p) };
  return JSON.stringify(file, null, 2) + "\n";
}

let cache: { raw: string | null; list: Problem[] } = { raw: null, list: [] };
/**
 * 내용이 그대로면 같은 객체를 돌려준다. 오답·진도를 저장할 때마다 새 객체가 나오면
 * 훈련 중인 화면이 문제가 바뀐 줄 알고 장비를 초기화한다.
 */
export function loadCustom(): Problem[] {
  const raw = loadRaw("problems");
  if (raw !== cache.raw) cache = { raw, list: load<Problem[]>("problems", []).map((p) => ({ ...p, custom: true })) };
  return cache.list;
}

/** 같은 id면 덮어쓴다 */
export function addCustom(problems: Problem[]): boolean {
  const ids = new Set(problems.map((p) => p.id));
  return save("problems", [...loadCustom().filter((p) => !ids.has(p.id)), ...problems].map(({ custom: _, ...p }) => p));
}
export function removeCustom(id: string) {
  save("problems", loadCustom().filter((p) => p.id !== id).map(({ custom: _, ...p }) => p));
}

/** 가져온 문제가 같은 id의 샘플보다 우선 */
export function mergeProblems(builtin: Problem[], custom: Problem[]): Problem[] {
  const ids = new Set(custom.map((p) => p.id));
  return [...builtin.filter((p) => !ids.has(p.id)), ...custom];
}
