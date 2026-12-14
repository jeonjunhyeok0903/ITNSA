/** Linux(Debian 13) 시뮬레이터 */
import { Repl, squash } from "@/cm/core/repl";
import type { Fact, Problem, Simulator } from "@/cm/core/types";
import { canonicalLine, commandNames, isQueryLine } from "./canonical";
import { lineStatements } from "./conf";
import { PACKAGES } from "./packages";
import { Incomplete, parse, SyntaxErr, type List } from "./parser";
import { Shell } from "./shell";
import { COMMAND_NAMES, System } from "./system";
import { dirname, normalize } from "./vfs";

const QUIET_CODES = new Set([0, 3]);

export class LinuxSim extends Repl<number> implements Simulator {
  readonly sys: System;
  readonly sh: Shell;
  private erred = false;
  private learned = new Set<string>();

  constructor(env: Problem["env"] = {}) {
    super();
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
  protected submit(line: string): string {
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
    return this.start(this.sh.run(list, {
      in: { text: "", pos: 0, tty: true },
      out,
      err: (s) => {
        this.erred = true;
        out(s);
      },
      tty: true,
    }));
  }

  protected finish(status: number) {
    this.failed = this.erred && !QUIET_CODES.has(status);
    if (!this.sh.loggedOut) return;
    this.sh.loggedOut = false;
    const back = this.sh.userStack.pop();
    if (back) {
      this.sh.vars.set("USER", back[0]);
      this.sh.vars.set("HOME", back[1]);
      this.sh.cwd = back[2];
    } else this.out += "logout\n(훈련기에서는 다시 로그인한 상태로 이어집니다)\n";
  }
  protected knows(name: string) {
    return this.sys.hasCommand(name);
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
