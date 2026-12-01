import type { StudySession } from "./types";

/** 미분류 필터를 뜻하는 주소 값 (?c=__none) */
export const NO_CATEGORY = "__none";

export function cleanCategory(c: unknown): string {
  return typeof c === "string" ? c.replace(/\s+/g, " ").trim().slice(0, 30) : "";
}

/** 쓰고 있는 카테고리 목록 (주제가 많은 순) */
export function categoriesOf(sessions: Pick<StudySession, "category">[]): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const s of sessions) if (s.category) m.set(s.category, (m.get(s.category) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"));
}

/** ?c= 값에 맞는 주제인지 */
export function inCategory(s: Pick<StudySession, "category">, c: string | undefined) {
  if (!c) return true;
  if (c === NO_CATEGORY) return !s.category;
  return s.category === c;
}
