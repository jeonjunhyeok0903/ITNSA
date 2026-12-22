/** 한 줄씩 입력하는 훈련(따라치기·빈칸·오답 복습)의 진행 상태 */
import { applyItem, expandItems, isTrivial, sameLine, simAt, type Item, type SimFactory } from "./engine";
import type { Problem, Simulator } from "./types";

export type DrillOutcome = { kind: "right" | "query" | "blank"; output: string } | { kind: "wrong" };

/** 생략해도 되는 이동 명령 */
const NAV = /^\s*(exit|end|!|exit-(address-family|af-interface|af-topology))\s*$/i;

export class DrillSession {
  readonly items: Item[];
  readonly sim: Simulator;
  index: number;
  /** 한 번이라도 틀렸거나 정답을 본 줄 */
  readonly missed = new Set<number>();

  /** from~to 줄만 훈련한다 (기본: 전체) */
  constructor(problem: Problem, make: SimFactory, from = 0, private to = Infinity) {
    this.items = expandItems(problem.answer);
    this.to = Math.min(to, this.items.length);
    this.sim = simAt(problem, make, from);
    this.index = from;
    this.skipTrivial();
  }

  get item(): Item | null {
    return this.index < this.to ? this.items[this.index] : null;
  }
  get done() {
    return this.item === null;
  }
  /** 실제로 입력해야 하는 줄 수 */
  get total() {
    return this.items.slice(0, this.to).filter((i) => !isTrivial(i)).length;
  }
  get finished() {
    return this.items.slice(0, this.index).filter((i) => !isTrivial(i)).length;
  }

  /** 파일을 작성하는 단계면 프롬프트 대신 보여줄 글자 */
  get filePrompt(): string | undefined {
    const it = this.item;
    return it?.kind === "file" ? `${it.file} ${String(it.line).padStart(3)} │ ` : undefined;
  }

  submit(line: string): DrillOutcome {
    const it = this.item;
    if (!it) return { kind: "query", output: this.sim.exec(line) };
    if (sameLine(this.sim, it, line)) return { kind: "right", output: this.accept(line) };
    // exit·end를 건너뛰고 다음 명령을 바로 친 경우
    if (it.kind === "cmd" && NAV.test(it.text)) {
      let next = this.index;
      while (next < this.to && this.items[next].kind === "cmd" && NAV.test(this.items[next].text)) next++;
      const target = this.items[next];
      if (next < this.to && target.kind === "cmd" && target.text.trim() && sameLine(this.sim, target, line)) {
        while (this.index < next) applyItem(this.sim, this.items, this.index++);
        return { kind: "right", output: this.accept(line) };
      }
    }
    if (!line.trim()) return { kind: "blank", output: "" };
    if (it.kind === "cmd" && this.sim.isQuery(line)) return { kind: "query", output: this.sim.exec(line) };
    this.missed.add(this.index);
    return { kind: "wrong" };
  }

  private accept(line: string): string {
    const it = this.items[this.index];
    const output = it.kind === "cmd" ? this.sim.exec(line) : applyItem(this.sim, this.items, this.index);
    this.index++;
    this.skipTrivial();
    return output;
  }

  private skipTrivial() {
    while (this.item && isTrivial(this.item)) {
      applyItem(this.sim, this.items, this.index);
      this.index++;
    }
    const it = this.item;
    this.sim.settle(it?.kind === "cmd" ? it.text : null);
  }
}
