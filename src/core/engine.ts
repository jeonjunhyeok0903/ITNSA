/** 훈련·채점 엔진. 시뮬레이터가 무엇이든 같은 방식으로 동작한다. */
import type { Fact, Problem, Simulator, Step } from "./types";

/** 정답 스크립트를 "한 줄 입력" 단위로 펼친 것 */
export interface Item {
  index: number;
  step: number;
  kind: "cmd" | "file";
  text: string;
  file?: string;
  line?: number;
  append?: boolean;
  /** 파일 단계의 마지막 줄 (여기서 실제 파일이 써진다) */
  last?: boolean;
}

export type SimFactory = (problem: Problem) => Simulator;

const contentLines = (c: string | string[]) => (Array.isArray(c) ? c : c.replace(/\r/g, "").replace(/\n$/, "").split("\n"));

export function expandItems(steps: Step[] = []): Item[] {
  const items: Item[] = [];
  steps.forEach((s, step) => {
    if (typeof s === "string") {
      for (const text of s.replace(/\r/g, "").split("\n")) items.push({ index: items.length, step, kind: "cmd", text });
      return;
    }
    const lines = contentLines(s.content);
    lines.forEach((text, i) =>
      items.push({ index: items.length, step, kind: "file", text, file: s.file, line: i + 1, append: s.append, last: i === lines.length - 1 }),
    );
  });
  return items;
}

/** 파일 줄 중 외울 필요가 없는 줄 (빈 줄·주석) */
export function isTrivial(item: Item): boolean {
  return item.kind === "file" && /^\s*(#.*|\/\/.*|;.*)?$/.test(item.text);
}

export function applyItem(sim: Simulator, items: Item[], i: number): string {
  const it = items[i];
  if (it.kind === "cmd") {
    sim.settle(it.text);
    return sim.exec(it.text);
  }
  if (it.last) {
    sim.settle(null);
    const lines = items.filter((x) => x.step === it.step).map((x) => x.text);
    sim.writeFile?.(it.file!, lines.join("\n") + "\n", it.append);
  }
  return "";
}

export function runSteps(sim: Simulator, steps: Step[] = []): { item: Item; output: string }[] {
  const items = expandItems(steps);
  const failed: { item: Item; output: string }[] = [];
  items.forEach((item, i) => {
    const output = applyItem(sim, items, i);
    if (item.kind === "cmd" && sim.failed) failed.push({ item, output });
  });
  sim.settle(null);
  return failed;
}

/** 문제의 시작 상태까지 준비된 시뮬레이터 */
export function startSim(problem: Problem, make: SimFactory): Simulator {
  const sim = make(problem);
  runSteps(sim, problem.setup);
  const cmds = expandItems(problem.answer).filter((i) => i.kind === "cmd").map((i) => i.text);
  // 정답에만 있고 시뮬레이터가 모르는 명령을 찾아 등록해 두면, 지원 범위 밖의 문제도 외울 수 있다
  sim.learn(unknownLines(problem, make, cmds));
  return sim;
}

const unknownCache = new WeakMap<Problem, string[]>();
function unknownLines(problem: Problem, make: SimFactory, cmds: string[]): string[] {
  if (!cmds.length) return [];
  const hit = unknownCache.get(problem);
  if (hit) return hit;
  const lines = checkAnswer(problem, make).map((f) => f.item.text);
  unknownCache.set(problem, lines);
  return lines;
}

/** 정답 스크립트 중 시뮬레이터가 거부하는 줄 (문제 가져오기 검증용) */
export function checkAnswer(problem: Problem, make: SimFactory) {
  const sim = make(problem);
  runSteps(sim, problem.setup);
  return runSteps(sim, problem.answer);
}

/** index번째 줄을 입력하기 직전 상태 */
export function simAt(problem: Problem, make: SimFactory, index: number): Simulator {
  const sim = startSim(problem, make);
  const items = expandItems(problem.answer);
  for (let i = 0; i < index; i++) applyItem(sim, items, i);
  if (items[index]) sim.settle(items[index].kind === "cmd" ? items[index].text : null);
  return sim;
}

const squash = (s: string) => s.trim().replace(/\s+/g, " ");

/** 한 줄 훈련에서 입력이 정답과 같은 뜻인지 */
export function sameLine(sim: Simulator, item: Item, input: string): boolean {
  if (item.kind === "file") return squash(input) === squash(item.text);
  if (squash(input) === squash(item.text)) return true;
  return sim.canonical(input) === sim.canonical(item.text);
}

export type LineStatus = "ok" | "missing" | "wrong" | "order" | "none";
export interface LineResult {
  item: Item;
  status: LineStatus;
  /** 어느 설정 아래인지 (interface … 등) */
  group: string;
  /** 틀렸을 때 사용자가 넣은 비슷한 설정 */
  got?: string;
  /** 줄의 일부만 되어 있을 때, 아직 없는 설정 */
  lacks?: string[];
}
export interface GradeResult {
  lines: LineResult[];
  score: number;
  total: number;
  /** 정답에 없는 추가 설정 (감점 없음) */
  extra: Fact[];
}

const toMap = (facts: Fact[]) => new Map(facts.map((f) => [f.key, f]));

/** 앞쪽 단어가 얼마나 같은지 (틀린 값 짝짓기용) */
function likeness(a: string, b: string): number {
  const x = a.toLowerCase().split(/\s+/);
  const y = b.toLowerCase().split(/\s+/);
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n / Math.max(x.length, y.length);
}

/**
 * 정답 스크립트를 새 장비에 실행한 상태와 사용자 상태를 비교한다.
 * 결과는 "정답 스크립트의 줄" 단위 — 각 줄이 만든 변화가 사용자 상태에도 있으면 정답.
 */
export function grade(problem: Problem, make: SimFactory, user: Simulator): GradeResult {
  const items = expandItems(problem.answer);
  const ref = startSim(problem, make);
  const base = toMap(ref.facts());
  const cause = new Map<string, number>(); // fact key → 만든 줄
  const removedBy = new Map<string, number>();
  let prev = base;
  let from = 0; // 여러 줄에 걸친 명령(heredoc, 대화형)의 첫 줄
  const diff = (i: number) => {
    const now = toMap(ref.facts());
    // 확인 질문에 Enter만 친 줄이 만든 변화는 그 질문을 띄운 명령의 몫
    let at = from;
    while (at > 0 && items[at].kind === "cmd" && !items[at].text.trim()) at--;
    const block = items.slice(from, i + 1);
    const owner = (f: Fact) => (block.length > 1 && block[0].kind === "cmd" ? (block.find((x) => linesUp(ref, x, f))?.index ?? at) : at);
    for (const [k, f] of now) if (!prev.has(k)) cause.set(k, owner(f));
    for (const k of prev.keys()) if (!now.has(k)) removedBy.set(k, at);
    prev = now;
  };
  for (let i = 0; i < items.length; i++) {
    if (items[i].kind === "file") {
      if (!items[i].last) continue;
      if (ref.pending) ref.settle(null);
      from = i;
    } else if (ref.pending) {
      ref.settle(items[i].text);
      if (!ref.pending) {
        diff(i - 1);
        from = i;
      }
    } else from = i;
    applyItem(ref, items, i);
    if (!ref.pending) diff(i);
  }
  ref.settle(null);
  const expected = prev;
  const mine = toMap(user.facts());

  const need = new Map<number, { fact: Fact; remove: boolean }[]>();
  const addNeed = (i: number, fact: Fact, remove: boolean) => {
    const list = need.get(i) ?? [];
    list.push({ fact, remove });
    need.set(i, list);
  };
  for (const [k, f] of expected) {
    if (base.has(k)) continue;
    const at = cause.get(k) ?? items.length - 1;
    if (items[at].kind === "file") {
      // 파일 단계가 만든 사실은 그 내용이 적힌 줄에 배정
      const stepItems = items.filter((x) => x.step === items[at].step);
      const taken = (x: Item) => need.get(x.index)?.some((n) => n.fact.text === f.text) ?? false;
      const same = stepItems.filter((x) => factsOfLine(ref, x).includes(f.text));
      const line = same.find((x) => !taken(x)) ?? same[0];
      if (line) addNeed(line.index, f, false);
    } else addNeed(at, f, false);
  }
  for (const [k, f] of base) if (!expected.has(k)) addNeed(removedBy.get(k) ?? items.length - 1, f, true);

  const extra = [...mine].filter(([k]) => !expected.has(k) && !base.has(k)).map(([, f]) => f);
  const unused = new Set(extra);
  const bad = orderErrors(expected, mine);

  const lines = items.map((item): LineResult => {
    const needs = need.get(item.index);
    if (!needs) return { item, status: "none", group: item.file ?? "" };
    const group = needs[0].fact.group;
    const miss = needs.filter((n) => (n.remove ? mine.has(n.fact.key) : !mine.has(n.fact.key)));
    if (!miss.length) return { item, status: needs.some((n) => bad.has(n.fact.key)) ? "order" : "ok", group };
    let best: Fact | undefined;
    let paired: Fact | undefined;
    let bestLike = 0.3;
    for (const n of miss) {
      if (n.remove) continue;
      for (const e of unused) {
        const like = e.group === n.fact.group ? likeness(e.text, n.fact.text) : 0;
        if (like > bestLike) [best, bestLike, paired] = [e, like, n.fact];
      }
    }
    if (best) unused.delete(best);
    const lacks = miss.length < needs.length ? miss.filter((n) => !n.remove && n.fact !== paired).map((n) => n.fact.text) : [];
    return { item, status: best ? "wrong" : "missing", group, got: best?.text, lacks: lacks.length ? lacks : undefined };
  });
  const scored = lines.filter((l) => l.status !== "none");
  return { lines, score: scored.filter((l) => l.status === "ok").length, total: scored.length, extra: [...unused] };
}

/** heredoc으로 쓴 파일의 내용처럼, 명령에 딸린 줄이 만든 사실인지 */
function linesUp(sim: Simulator, item: Item, f: Fact): boolean {
  const file = f.group.split(" › ")[0];
  return file.startsWith("/") && factsOfLine(sim, { ...item, file }).includes(f.text);
}

interface LineFacts {
  lineFacts?(file: string, line: string): string[];
}
function factsOfLine(sim: Simulator, item: Item): string[] {
  return (sim as LineFacts).lineFacts?.(item.file!, item.text) ?? [squash(item.text)];
}

function orderErrors(expected: Map<string, Fact>, mine: Map<string, Fact>): Set<string> {
  const bad = new Set<string>();
  const groups = new Map<string, Fact[]>();
  for (const f of expected.values()) if (f.order && mine.get(f.key)?.order) groups.set(f.group, [...(groups.get(f.group) ?? []), f]);
  for (const list of groups.values()) {
    list.sort((a, b) => a.order!.n - b.order!.n);
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].order!.cls === list[j].order!.cls) continue;
        if (mine.get(list[i].key)!.order!.n > mine.get(list[j].key)!.order!.n) bad.add(list[j].key);
      }
  }
  return bad;
}
