/** GUI 클릭 순서 퀴즈: 보기 만들기와 채점 */
import type { GuiStep, Problem } from "./types";

/** 화면과 오답 노트에 쓰는 한 단계의 글 */
export const guiText = (s: GuiStep): string => (s.click !== undefined ? s.click : `${s.field ?? "값"}: ${s.input}`);
export const guiAnswer = (s: GuiStep): string => s.click ?? s.input ?? "";

const CHOICES = 6;
const squash = (s: string) => s.trim().replace(/\s+/g, " ");
/** 암호 칸은 대소문자까지 같아야 한다 */
const SECRET = /암호|비밀|password|PSK/i;

export function sameGui(step: GuiStep, value: string): boolean {
  const [a, b] = [squash(guiAnswer(step)), squash(value)];
  if (step.click === undefined && SECRET.test(step.field ?? "")) return a === b;
  return a.toLowerCase() === b.toLowerCase();
}

export function shuffle<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 클릭 단계의 보기. 문제에 choices가 있으면 먼저 쓰고, 모자라면
 * 같은 문제의 뒤 단계 → 같은 화면 이름의 다른 문제 → 나머지 문제 순으로 채운다.
 */
export function guiChoices(problem: Problem, index: number, pool: readonly Problem[], random: () => number = Math.random): string[] {
  const steps = problem.gui ?? [];
  const step = steps[index];
  if (step?.click === undefined) return [];
  const answer = step.click;
  const clicks = (list: readonly GuiStep[]) => list.flatMap((s) => (s.click === undefined ? [] : [s.click]));
  const others = pool.filter((p) => p.type === "gui" && p.id !== problem.id).flatMap((p) => p.gui ?? []);
  // 바로 앞에서 이미 누른 항목은 정답처럼 보일 수 있어 뺀다
  const before = new Set(clicks(steps.slice(Math.max(0, index - 2), index)).map((s) => s.toLowerCase()));
  const picked = new Map([[answer.toLowerCase(), answer]]);
  const take = (list: string[]) => {
    for (const c of list) if (picked.size < CHOICES && !picked.has(c.toLowerCase()) && !before.has(c.toLowerCase())) picked.set(c.toLowerCase(), c);
  };
  if (step.choices) for (const c of step.choices) picked.set(c.toLowerCase(), c);
  const sameScreen = (s: GuiStep) => s.screen !== undefined && s.screen === step.screen;
  take(shuffle(clicks(steps.slice(index + 1)), random).slice(0, 3));
  take(shuffle(clicks(others.filter(sameScreen)), random));
  take(shuffle(clicks(others), random));
  return shuffle([...picked.values()], random);
}

/** 화면 이름은 바뀔 때만 적어도 된다 */
export function guiScreen(problem: Problem, index: number): string {
  for (let i = index; i >= 0; i--) {
    const s = problem.gui?.[i]?.screen;
    if (s) return s;
  }
  return "바탕 화면";
}
