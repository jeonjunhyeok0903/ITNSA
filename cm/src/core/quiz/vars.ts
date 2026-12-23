/** 문제 속 값({{EXT_IF}} 등)을 토폴로지 값으로 바꾼다 */
import type { QuizQuestion, Topology } from "./types";

/** 시드가 같으면 같은 순서가 나오는 난수 (mulberry32) */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pickOne = <T>(list: T[], rng: () => number): T => list[Math.floor(rng() * list.length)];

export function shuffle<T>(list: T[], rng: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 토폴로지 값. randomize면 변형 묶음마다 하나씩 골라 덮어쓴다(기본값 묶음도 후보) */
export function topologyValues(topo: Topology | undefined, randomize: boolean, rng: () => number): Record<string, string> {
  const out = { ...(topo?.default ?? {}) };
  if (!randomize || !topo?.variants) return out;
  for (const group of topo.variants) {
    if (group.length) Object.assign(out, pickOne(group, rng));
  }
  return out;
}

/** 문제 하나에 쓸 값: 문제의 기본값 ← 토폴로지 값 (배열 변수는 randomize일 때만 고름) */
export function questionValues(q: QuizQuestion, topo: Record<string, string>, randomize: boolean, rng: () => number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(q.variables ?? {})) {
    if (k in topo) out[k] = topo[k];
    else if (Array.isArray(v)) out[k] = randomize ? pickOne(v, rng) : v[0];
    else out[k] = v;
  }
  // 변수 목록에 적지 않았어도 글에 나온 토폴로지 이름은 바꾼다
  return { ...topo, ...out };
}

const VAR = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export function fill(text: string, values: Record<string, string>): string {
  return text.replace(VAR, (all, name: string) => (name in values ? values[name] : all));
}

/** 글 속 {{이름}} 목록 */
export const varsIn = (text: string) => [...text.matchAll(VAR)].map((m) => m[1]);

/** 문제 전체(글·정답·보기·해설)에 값을 넣은 복사본 */
export function instantiate(q: QuizQuestion, values: Record<string, string>): QuizQuestion {
  const f = (s: string) => fill(s, values);
  const fl = (a?: string[]) => a?.map(f);
  const e = q.explanation;
  return {
    ...q,
    prompt: f(q.prompt),
    context: q.context && f(q.context),
    answers: fl(q.answers),
    lines: q.lines?.map((l) => l.map(f)),
    wrong: q.wrong?.map((w) => ({ answer: f(w.answer), why: f(w.why) })),
    keywords: fl(q.keywords),
    choices: fl(q.choices),
    answer: q.answer && f(q.answer),
    blanks: q.blanks?.map((b) => b.map(f)),
    predict: q.predict?.map((p) => ({ label: f(p.label), choices: p.choices.map(f), answer: f(p.answer) })),
    explanation: { model: e.model && f(e.model), lines: fl(e.lines), pitfalls: fl(e.pitfalls), verify: fl(e.verify), help: fl(e.help) },
  };
}
