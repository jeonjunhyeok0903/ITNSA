/** Linux(Debian 13) 시뮬레이터 */
import type { Fact, Problem, ScreenApp, Simulator } from "@/core/types";
import { canonicalLine, commandNames, isQueryLine } from "./canonical";
import { lineStatements } from "./conf";
import { PACKAGES } from "./packages";
import { Incomplete, parse, SyntaxErr, type List } from "./parser";
import { EOF, Shell, type Ask, type Question, type Run } from "./shell";
import { COMMAND_NAMES, System } from "./system";
import { dirname, normalize } from "./vfs";

const squash = (s: string) => s.trim().replace(/\s+/g, " ");
const QUIET_CODES = new Set([0, 3]);

export class LinuxSim implements Simulator {
  readonly sys: System;
  readonly sh: Shell;
  failed = false;
  private buf = "";
  private gen: Run | null = null;
  private question: Question | null = null;
  private app: ScreenApp | null = null;
  private out = "";
  private erred = false;
  private learned = new Set<string>();

  constructor(env: Problem["env"] = {}) {
    this.sys = new System(env);
    this.sh = new Shell(this.sys);
  }

  banner() {
    return `Linux ${this.sys.hostname} 6.12.57+deb13-amd64 #1 SMP PREEMPT_DYNAMIC Debian x86_64\n\n${this.sys.fs.readOr("/etc/motd").trim()}\nLast login: ${new Date().toString().slice(0, 24)} on tty1`;
  }
  prompt(): string {
    this.sync();
    if (this.question) return this.question.prompt;
    if (this.buf) return "> ";
    const user = this.sh.vars.get("USER")!;
    const home = this.sh.vars.get("HOME")!;
    const cwd = this.sh.cwd === home ? "~" : this.sh.cwd.startsWith(home + "/") && home !== "/" ? "~" + this.sh.cwd.slice(home.length) : this.sh.cwd;
    return `${user}@${this.sys.hostname.split(".")[0]}:${cwd}${user === "root" ? "#" : "$"} `;
  }
  get hideInput() {
    return !!this.question?.hidden;
  }
  get screen(): ScreenApp | null {
    this.sync();
    return this.app;
  }
  /** 여러 줄 명령을 입력하는 중이거나 질문에 답하는 중 */
  get pending() {
    return !!this.buf || !!this.gen;
  }

  exec(line: string): string {
    this.sync();
    if (this.question) return this.pump(line);
    if (!this.buf && line.trim()) this.sh.history.push(line);
    this.failed = this.erred = false;
    const text = this.buf ? `${this.buf}\n${line}` : line;
    let list: List;
    try {
      list = parse(text);
      // "\" 로 끝나는 줄
      if (/(^|[^\\])(\\\\)*\\$/.test(line)) throw new Incomplete();
    } catch (e) {
      if (e instanceof Incomplete) {
        this.buf = text;
        return "";
      }
      this.buf = "";
      this.failed = true;
      if (e instanceof SyntaxErr) return `-bash: ${e.message}\n`;
      throw e;
    }
    this.buf = "";
    if (this.learned.size && this.learned.has(canonicalLine(this.sh, text))) {
      this.sys.note(canonicalLine(this.sh, text), squash(text), "실행한 명령");
      return "";
    }
    const out = (s: string) => void (this.out += s);
    this.gen = this.sh.run(list, {
      in: { text: "", pos: 0, tty: true },
      out,
      err: (s) => {
        this.erred = true;
        out(s);
      },
      tty: true,
    });
    return this.pump("");
  }

  /** 명령을 질문·편집기·끝 중 하나가 나올 때까지 진행한다 */
  private pump(input: string): string {
    this.question = null;
    const r = this.gen!.next(input);
    if (r.done) {
      this.gen = null;
      this.failed = this.erred && !QUIET_CODES.has(r.value);
      if (this.sh.loggedOut) {
        this.sh.loggedOut = false;
        const back = this.sh.userStack.pop();
        if (back) {
          this.sh.vars.set("USER", back[0]);
          this.sh.vars.set("HOME", back[1]);
          this.sh.cwd = back[2];
        } else this.out += "logout\n(훈련기에서는 다시 로그인한 상태로 이어집니다)\n";
      }
    } else this.wait(r.value);
    const out = this.out;
    this.out = "";
    // clear 명령은 화면을 지우라는 신호만 남긴다
    return out.includes("\f") ? "\f" : out;
  }
  private wait(a: Ask) {
    if ("screen" in a) this.app = a.screen;
    else this.question = a;
  }
  /** 편집기가 닫혔으면 기다리던 명령을 이어서 실행한다 */
  private sync() {
    if (!this.app?.done) return;
    this.app = null;
    if (this.gen) this.late += this.pump("");
  }
  private late = "";
  /** 편집기를 닫은 뒤 실행된 명령의 출력 */
  resume(): string {
    this.sync();
    const s = this.late;
    this.late = "";
    return s;
  }

  interrupt() {
    this.buf = "";
    this.question = null;
    this.app = null;
    try {
      this.gen?.return(130);
    } catch {
      // 정리 중 오류는 무시한다
    }
    this.gen = null;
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
      const q = this.question;
      if (next !== null && this.answers(q, next)) return;
      this.pump(q.def ?? (q.prompt === "" ? EOF : ""));
    }
    if (next === null && this.gen) this.interrupt();
  }
  /** 다음 정답 줄이 이 질문의 답으로 보이는지 */
  private answers(q: Question, next: string): boolean {
    if (q.accepts) return q.accepts.test(next.trim());
    const w = next.trim().split(/\s+/);
    return !(w.length > 1 && this.sys.hasCommand(w[0]));
  }

  canonical(line: string): string {
    if (this.buf || this.question) return squash(line);
    return canonicalLine(this.sh, line);
  }
  isQuery(line: string): boolean {
    return !this.buf && !this.question && isQueryLine(line);
  }
  facts(): Fact[] {
    this.sync();
    return this.sys.facts();
  }
  lineFacts(file: string, line: string): string[] {
    return lineStatements(file, line);
  }

  learn(lines: string[]) {
    const E = this.sys.extra;
    for (const line of lines) {
      const { argv } = commandNames(line);
      let found = false;
      for (const [name, ...args] of argv) {
        if (!name || name.includes("/")) continue;
        if (!this.sys.hasCommand(name)) {
          E.cmds.add(name);
          found = true;
        }
        if (/^apt(-get)?$/.test(name) && args.includes("install"))
          for (const p of args.filter((a) => !a.startsWith("-") && a !== "install" && !a.includes("/")))
            if (!(p in PACKAGES)) {
              E.pkgs.add(p);
              found = true;
            }
        if (name === "systemctl")
          for (const u of args.slice(1).filter((a) => !a.startsWith("-")))
            if (!this.sys.unit(u)) {
              E.units.add(u.replace(/\.service$/, ""));
              found = true;
            }
      }
      if (!found && argv.length) this.learned.add(canonicalLine(this.sh, line));
    }
  }

  readFile(path: string): string | null {
    const n = this.sys.fs.get(path);
    return n && n.type === "file" ? this.sys.fs.read(path) : null;
  }
  writeFile(path: string, content: string, append = false) {
    const at = normalize(path, this.sh.cwd);
    if (!this.sys.fs.isDir(dirname(at))) this.sys.fs.mkdir(dirname(at), true);
    // 편집기로 열어 저장한 것과 같게, 끝에 줄바꿈이 없던 파일은 줄을 나눈 뒤 덧붙인다
    const old = append ? this.sys.fs.readOr(at) : "";
    this.sys.fs.write(at, (old && !old.endsWith("\n") ? "\n" : "") + content, append);
  }

  addDisk(size: string): string {
    return this.sys.disks.add(size);
  }

  complete(line: string): { line: string; output?: string } {
    if (this.question) return { line };
    const last = line.match(/(?:[^\s\\'"=]|\\.)*$/)![0];
    const head = line.slice(0, line.length - last.length);
    const first = /(^|[|;&(]\s*|\bsudo\s+)$/.test(head);
    let list: string[];
    if (first && !last.includes("/")) list = COMMAND_NAMES.filter((n) => n.startsWith(last) && this.sys.hasCommand(n)).map((n) => n + " ");
    else if (/\bapt(-get)?\s+(install|remove|purge|show)\s/.test(head) && !last.includes("/")) list = Object.keys(PACKAGES).filter((n) => n.startsWith(last)).sort().map((n) => n + " ");
    else if (/\bsystemctl\s+(--now\s+)?[a-z-]+\s/.test(head)) list = [...this.sys.units.keys()].filter((n) => n.startsWith(last)).sort().map((n) => n + (n.endsWith("@") ? "" : " "));
    else if (/\bsystemctl\s+$/.test(head)) list = ["daemon-reload", "disable", "enable", "is-active", "is-enabled", "mask", "reload", "restart", "start", "status", "stop", "unmask"].filter((n) => n.startsWith(last)).map((n) => n + " ");
    else {
      const dir = last.includes("/") ? last.slice(0, last.lastIndexOf("/") + 1) : "";
      const base = last.slice(dir.length);
      const at = normalize(dir.replace(/^~(?=\/|$)/, this.sh.vars.get("HOME")!) || ".", this.sh.cwd);
      const onlyDir = /\bcd\s+$/.test(head);
      list = this.sys.fs.isDir(at)
        ? this.sys.fs
            .list(at)
            .filter((n) => n.startsWith(base) && (base.startsWith(".") || !n.startsWith(".")))
            .filter((n) => !onlyDir || this.sys.fs.isDir(`${at}/${n}`))
            .map((n) => dir + n + (this.sys.fs.isDir(`${at}/${n}`) ? "/" : " "))
        : [];
    }
    if (!list.length) return { line };
    if (list.length === 1) return { line: head + list[0] };
    let common = list[0];
    for (const x of list) while (!x.startsWith(common)) common = common.slice(0, -1);
    if (common.length > last.length) return { line: head + common };
    return { line, output: list.slice(0, 200).map((x) => x.trim().replace(/^.*\/(?=[^/]+\/?$)/, "")).join("  ") };
  }
}

export const createLinux = (problem: Problem): Simulator => new LinuxSim(problem.env);
export const LINUX_DEVICES = [{ id: "debian", label: "Debian 13" }];
