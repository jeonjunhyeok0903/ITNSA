/** 빈칸 만들기: 명령 일부 단어를 가린다 */
export type BlankLevel = 1 | 2 | 3;
export const BLANK_LABEL: Record<BlankLevel, string> = { 1: "한 단어", 2: "절반", 3: "첫 단어만 보임" };

export interface BlankToken {
  text: string;
  hidden: boolean;
}

/** 공백을 유지한 채 단어로 나눈다 */
const split = (line: string) => line.match(/\s+|\S+/g) ?? [];

export function makeBlanks(line: string, level: BlankLevel, random: () => number = Math.random): BlankToken[] {
  const parts = split(line);
  const words = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.trim() && !/^[{}();|&]+$/.test(p));
  const hide = new Set<number>();
  if (words.length === 1) hide.add(words[0].i);
  else if (words.length) {
    const pool = words.slice(1).map((w) => w.i); // 첫 단어는 단서로 남긴다
    const count = level === 1 ? 1 : level === 2 ? Math.max(1, Math.round(words.length / 2)) : pool.length;
    while (hide.size < Math.min(count, pool.length)) hide.add(pool[Math.floor(random() * pool.length)]);
  }
  return parts.map((text, i) => ({ text, hidden: hide.has(i) }));
}

/** 입력과 정답을 단어별로 비교 (오답 표시용) */
export function diffWords(expected: string, got: string): { text: string; ok: boolean }[] {
  const b = got.trim().split(/\s+/);
  return expected
    .trim()
    .split(/\s+/)
    .map((text, i) => ({ text, ok: (b[i] ?? "").toLowerCase() === text.toLowerCase() }));
}
