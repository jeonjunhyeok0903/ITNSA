/** 서비스 퀴즈 채점 */
import type { QuizQuestion, QuizResult } from "./types";

/** { } 한 줄 집합 안의 순서를 맞춘다: "{ ens38,lo }" → "{ ens38, lo }" (정렬) */
function sortSets(line: string): string {
  return line.replace(/\{([^{}\n]*,[^{}\n]*)\}/g, (_, inner: string) => {
    const items = inner
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    return `{ ${items.join(", ")} }`;
  });
}

/**
 * 한 줄 맞추기: 앞뒤 공백·탭 지우기, 공백 여러 개 → 하나, 집합 순서 정렬,
 * 괄호·쉼표·세미콜론 앞뒤 공백 통일
 */
export function normalizeLine(line: string): string {
  let s = line.replace(/\t/g, " ").trim().replace(/ {2,}/g, " ");
  s = s.replace(/\s*,\s*/g, ", ").replace(/\{\s*/g, "{ ").replace(/\s*\}/g, " }").replace(/\s+;/g, ";");
  s = s.replace(/\{ \}/g, "{}");
  return sortSets(s).trim();
}

/** 여러 줄 답 → 의미 있는 줄 목록 (빈 줄·# 주석 줄 제외) */
export function normalizeAnswer(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map(normalizeLine)
    .filter((l) => l && !l.startsWith("#"));
}

const sameSeq = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameBag = (a: string[], b: string[]) => sameSeq([...a].sort(), [...b].sort());

/** 줄마다 인정 표현이 있을 때: 사용자 줄을 필요한 줄에 하나씩 맞출 수 있는지 */
function matchLines(user: string[], lines: string[][], ordered: boolean): boolean {
  if (user.length !== lines.length) return false;
  const alts = lines.map((l) => l.map(normalizeLine));
  if (ordered) return user.every((u, i) => alts[i].includes(u));
  // 순서 무관: 이분 매칭(줄 수가 적어 단순 백트래킹으로 충분)
  const used = new Array(alts.length).fill(false);
  const go = (i: number): boolean => {
    if (i === user.length) return true;
    for (let j = 0; j < alts.length; j++) {
      if (!used[j] && alts[j].includes(user[i])) {
        used[j] = true;
        if (go(i + 1)) return true;
        used[j] = false;
      }
    }
    return false;
  };
  return go(0);
}

/** 핵심어가 단어 단위로 들어 있는지 (172.16.20.10이 172.16.20.100에 걸리지 않게) */
export function hasKeyword(text: string, kw: string): boolean {
  const k = normalizeLine(kw).toLowerCase();
  if (!k) return true;
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w.])${esc}(?![\\w.])`).test(text.toLowerCase());
}

export function gradeWrite(q: QuizQuestion, input: string): QuizResult {
  const user = normalizeAnswer(input);
  if (!user.length) return { verdict: "wrong", reason: "답이 비어 있습니다." };
  const ordered = !!q.ordered;
  const cmp = (ans: string) => {
    const a = normalizeAnswer(ans);
    return ordered ? sameSeq(user, a) : sameBag(user, a);
  };
  if ((q.answers ?? []).some(cmp)) return { verdict: "right" };
  if (q.lines && matchLines(user, q.lines, ordered)) return { verdict: "right" };

  for (const w of q.wrong ?? []) if (sameBag(user, normalizeAnswer(w.answer))) return { verdict: "wrong", reason: w.why };

  if (ordered) {
    const shuffled = (q.answers ?? []).some((ans) => sameBag(user, normalizeAnswer(ans))) || (q.lines ? matchLines(user, q.lines, false) : false);
    if (shuffled) return { verdict: "wrong", reason: "줄은 맞지만 순서가 다릅니다. 이 문제는 규칙 순서가 결과를 바꿉니다." };
  }

  const kws = q.keywords ?? [];
  const joined = user.join("\n");
  if (kws.length && kws.every((k) => hasKeyword(joined, k))) {
    return { verdict: "review", reason: "정답 목록에 없는 표현입니다. 핵심 값은 모두 들어 있어 맞을 수도 있으니 모범 답안과 비교해 확인하세요." };
  }
  const missing = kws.filter((k) => !hasKeyword(joined, k));
  return { verdict: "wrong", reason: missing.length ? `빠진 것: ${missing.join(", ")}` : undefined };
}

const normBlank = (s: string) => normalizeLine(s);

export function gradeBlank(q: QuizQuestion, inputs: string[]): QuizResult {
  const parts = (q.blanks ?? []).map((alts, i) => alts.map(normBlank).includes(normBlank(inputs[i] ?? "")));
  return { verdict: parts.length && parts.every(Boolean) ? "right" : "wrong", parts };
}

export function gradeChoice(q: QuizQuestion, picked: string | undefined): QuizResult {
  return { verdict: picked !== undefined && picked === q.answer ? "right" : "wrong" };
}

/** order: choices가 정답 순서 */
export function gradeOrder(q: QuizQuestion, sequence: string[]): QuizResult {
  const want = q.choices ?? [];
  const parts = want.map((w, i) => sequence[i] === w);
  return { verdict: sequence.length === want.length && parts.every(Boolean) ? "right" : "wrong", parts };
}

export function gradePredict(q: QuizQuestion, picked: (string | undefined)[]): QuizResult {
  const parts = (q.predict ?? []).map((p, i) => picked[i] === p.answer);
  return { verdict: parts.length && parts.every(Boolean) ? "right" : "wrong", parts };
}

/** 화면 입력 한 가지 모양으로 받는 채점 */
export type QuizInput = { text?: string; blanks?: string[]; picked?: string; sequence?: string[]; parts?: (string | undefined)[] };

export function gradeQuestion(q: QuizQuestion, input: QuizInput): QuizResult {
  switch (q.type) {
    case "write":
      return gradeWrite(q, input.text ?? "");
    case "blank":
      return gradeBlank(q, input.blanks ?? []);
    case "choice":
      return gradeChoice(q, input.picked);
    case "order":
      return gradeOrder(q, input.sequence ?? []);
    case "predict":
      return gradePredict(q, input.parts ?? []);
  }
}

/** 모범 답안을 그대로 넣은 입력 (데이터 점검·"정답 보기"용) */
export function modelInput(q: QuizQuestion): QuizInput {
  switch (q.type) {
    case "write":
      return { text: q.answers?.[0] ?? (q.lines ?? []).map((l) => l[0]).join("\n") };
    case "blank":
      return { blanks: (q.blanks ?? []).map((b) => b[0]) };
    case "choice":
      return { picked: q.answer };
    case "order":
      return { sequence: q.choices ?? [] };
    case "predict":
      return { parts: (q.predict ?? []).map((p) => p.answer) };
  }
}
