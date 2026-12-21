/** 셸 시뮬레이터의 공통 뼈대. 실행 도중 질문하거나 편집기를 여는 명령을 제너레이터로 돌린다. */
import type { ScreenApp } from "./types";

/** 명령이 사용자에게 바라는 것: 한 줄 입력, 또는 전체 화면 프로그램이 끝날 때까지 기다리기 */
export interface Question {
  prompt: string;
  hidden?: boolean;
  /** 이 질문의 답으로 볼 수 있는 입력. 정답 스크립트가 답을 생략했는지 판단할 때 쓴다 */
  accepts?: RegExp;
  def?: string;
}
export type Ask = Question | { screen: ScreenApp };
export type Run<T = number> = Generator<Ask, T, string>;

/** Ctrl+D로 입력을 끝냈다는 표시 */
export const EOF = "\x04";
export const squash = (s: string) => s.trim().replace(/\s+/g, " ");

export abstract class Repl<R> {
  failed = false;
  /** 여러 줄 명령의 지금까지 입력한 부분 */
  protected buf = "";
  protected question: Question | null = null;
  /** 실행 중 쌓인 출력 */
  protected out = "";
  private gen: Run<R> | null = null;
  private app: ScreenApp | null = null;
  private late = "";

  /** 한 줄(또는 이어지는 줄)을 입력받아 실행한다 */
  protected abstract submit(line: string): string;
  /** 명령이 끝났을 때 */
  protected abstract finish(result: R): void;
  /** 이 이름의 명령이 있는지 (답이 아니라 다음 명령인지 판단) */
  protected abstract knows(name: string): boolean;

  get hideInput() {
    return !!this.question?.hidden;
  }
  get screen(): ScreenApp | null {
    this.sync();
    return this.app;
  }
  get pending() {
    return !!this.buf || !!this.gen;
  }

  exec(line: string): string {
    this.sync();
    return this.question ? this.pump(line) : this.submit(line);
  }
  protected start(gen: Run<R>): string {
    this.gen = gen;
    return this.pump("");
  }
  /** 명령을 질문·편집기·끝 중 하나가 나올 때까지 진행한다 */
  private pump(input: string): string {
    this.question = null;
    const r = this.gen!.next(input);
    if (r.done) {
      this.gen = null;
      this.finish(r.value);
    } else if ("screen" in r.value) this.app = r.value.screen;
    else this.question = r.value;
    const out = this.out;
    this.out = "";
    // clear 명령은 화면을 지우라는 신호만 남긴다
    return out.includes("\f") ? "\f" : out;
  }
  /** 편집기가 닫혔으면 기다리던 명령을 이어서 실행한다 */
  protected sync() {
    if (!this.app?.done) return;
    this.app = null;
    if (this.gen) this.late += this.pump("");
  }
  /** 편집기를 닫은 뒤 실행된 명령의 출력 */
  resume(): string {
    this.sync();
    const s = this.late;
    this.late = "";
    return s;
  }

  interrupt() {
    const gen = this.gen;
    this.buf = "";
    this.question = this.app = this.gen = null;
    try {
      gen?.return(undefined as R);
    } catch {
      // 정리 중 오류는 무시한다
    }
  }
  eof(): string | null {
    return this.question ? this.pump(EOF) : null;
  }

  settle(next: string | null) {
    if (this.app) {
      (this.app as { done: boolean }).done = true;
      this.sync();
    }
    if (next === null) this.buf = "";
    for (let i = 0; this.question && i < 100; i++) {
      const q: Question = this.question;
      if (next !== null && this.answers(q, next)) return;
      this.pump(q.def ?? (q.prompt === "" ? EOF : ""));
    }
    if (next === null && this.gen) this.interrupt();
  }
  /** 다음 정답 줄이 이 질문의 답으로 보이는지 */
  private answers(q: Question, next: string): boolean {
    if (q.accepts) return q.accepts.test(next.trim());
    const w = next.trim().split(/\s+/);
    return !(w.length > 1 && this.knows(w[0]));
  }
}
