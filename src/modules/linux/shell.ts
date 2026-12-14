/** bash 실행기. 질문하거나 편집기를 여는 명령이 있어 전부 제너레이터로 돈다. */
import type { ScreenApp } from "@/core/types";
import { lit, parse, type AndOr, type Command, type List, type Part, type Pipeline, type Redir, SyntaxErr, type Word } from "./parser";
import type { System } from "./system";
import { FsError, normalize } from "./vfs";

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
export type Cmd = (c: Ctx) => Run | number | void;

export const EOF = "\x04";

interface Stdin {
  text: string;
  pos: number;
  tty: boolean;
}
export interface Io {
  in: Stdin;
  out: (s: string) => void;
  err: (s: string) => void;
  tty: boolean;
}

export class Ctx {
  constructor(
    readonly sh: Shell,
    readonly name: string,
    public args: string[],
    readonly io: Io,
  ) {}
  get sys() {
    return this.sh.sys;
  }
  get fs() {
    return this.sh.sys.fs;
  }
  out = (s: string) => this.io.out(s);
  line = (s = "") => this.io.out(s + "\n");
  /** 오류를 출력하고 종료 코드를 돌려준다 */
  fail(msg: string, code = 1): number {
    this.io.err(`${this.name}: ${msg}\n`);
    return code;
  }
  raw(msg: string, code = 1): number {
    this.io.err(msg + "\n");
    return code;
  }
  path = (p: string) => normalize(p, this.sh.cwd);
  get piped() {
    return !this.io.in.tty;
  }
  /** 파이프로 들어온 나머지 전부. 터미널이면 Ctrl+D까지 입력받는다 */
  *stdin(): Run<string> {
    if (this.piped) {
      const s = this.io.in;
      const rest = s.text.slice(s.pos);
      s.pos = s.text.length;
      return rest;
    }
    let all = "";
    for (;;) {
      const l = yield { prompt: "" };
      if (l === EOF) return all;
      all += l + "\n";
    }
  }
  /** 한 줄 읽기. 파이프가 끝났으면 null */
  readLine(): string | null {
    const s = this.io.in;
    if (s.pos >= s.text.length) return null;
    let end = s.text.indexOf("\n", s.pos);
    if (end < 0) end = s.text.length;
    const l = s.text.slice(s.pos, end);
    s.pos = end + 1;
    return l;
  }
  *ask(q: Question): Run<string> {
    if (this.piped) return this.readLine() ?? q.def ?? "";
    const a = yield q;
    return a === EOF ? (q.def ?? "") : a;
  }
  /** 옵션 분리. spec의 글자 뒤에 ':'가 있으면 값을 받는 옵션 */
  opts(spec: string, long: Record<string, string> = {}): { o: Record<string, string>; rest: string[]; bad?: string } {
    const o: Record<string, string> = {};
    const rest: string[] = [];
    const takes = (c: string) => spec[spec.indexOf(c) + 1] === ":";
    let bad: string | undefined;
    for (let i = 0; i < this.args.length; i++) {
      const a = this.args[i];
      if (a === "--") {
        rest.push(...this.args.slice(i + 1));
        break;
      }
      if (a.startsWith("--")) {
        const [k, v] = [a.slice(2).split("=")[0], a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined];
        const key = long[k];
        if (key === undefined) {
          bad ??= a;
          continue;
        }
        const c = key.replace(":", "");
        o[c] = key.endsWith(":") ? (v ?? this.args[++i] ?? "") : (v ?? "1");
      } else if (a.length > 1 && a[0] === "-") {
        for (let j = 1; j < a.length; j++) {
          const c = a[j];
          if (!spec.includes(c) || c === ":") {
            bad ??= c;
            continue;
          }
          if (takes(c)) {
            o[c] = j + 1 < a.length ? a.slice(j + 1) : (this.args[++i] ?? "");
            break;
          }
          o[c] = "1";
        }
      } else rest.push(a);
    }
    return { o, rest, bad };
  }
}

class Flow extends Error {
  constructor(
    readonly kind: "break" | "continue" | "return" | "exit",
    readonly value: number,
  ) {
    super(kind);
  }
}
class TooLong extends Error {}

interface Ch {
  c: string;
  q: boolean;
}

export class Shell {
  vars = new Map<string, string>([
    ["HOME", "/root"],
    ["USER", "root"],
    ["LOGNAME", "root"],
    ["SHELL", "/bin/bash"],
    ["PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"],
    ["LANG", "ko_KR.UTF-8"],
    ["TERM", "xterm-256color"],
    ["EDITOR", "vim"],
  ]);
  exported = new Set(["HOME", "USER", "PATH", "LANG", "SHELL", "TERM"]);
  aliases = new Map<string, string>([
    ["ll", "ls -l"],
    ["la", "ls -la"],
    ["l", "ls -CF"],
  ]);
  funcs = new Map<string, Command>();
  cwd = "/root";
  status = 0;
  args: string[] = [];
  history: string[] = [];
  /** su로 바꾸기 전 사용자 */
  userStack: (readonly [user: string, home: string, cwd: string])[] = [];
  /** exit로 로그아웃을 시도했는지 */
  loggedOut = false;
  private steps = 0;
  private locals: Map<string, string | undefined>[] = [];

  constructor(readonly sys: System) {
    sys.sh = this;
  }

  /** 한 줄(또는 여러 줄 묶음)을 실행한다 */
  *run(list: List, io: Io): Run {
    this.steps = 0;
    try {
      return yield* this.list(list, io);
    } catch (e) {
      if (e instanceof Flow) {
        if (e.kind === "exit") this.loggedOut = true;
        return (this.status = e.value);
      }
      if (e instanceof TooLong) {
        io.err("반복이 너무 길어 멈췄습니다.\n");
        return (this.status = 130);
      }
      throw e;
    }
  }

  *list(list: List, io: Io): Run {
    for (const item of list) this.status = yield* this.andOr(item, io);
    return this.status;
  }
  private *andOr(a: AndOr, io: Io): Run {
    let s = yield* this.pipeline(a.first, io);
    for (const r of a.rest) if (r.op === "&&" ? s === 0 : s !== 0) s = yield* this.pipeline(r.pipe, io);
    return a.background ? 0 : s;
  }
  private *pipeline(p: Pipeline, io: Io): Run {
    let s = 0;
    let input = io.in;
    for (let i = 0; i < p.cmds.length; i++) {
      const last = i === p.cmds.length - 1;
      let buf = "";
      s = yield* this.command(p.cmds[i], last ? { ...io, in: input } : { in: input, out: (t) => (buf += t), err: io.err, tty: false });
      input = { text: buf, pos: 0, tty: false };
    }
    this.status = p.neg ? Number(s === 0) : s;
    return this.status;
  }

  private *command(c: Command, io: Io): Run {
    if (++this.steps > 30000) throw new TooLong();
    let opened: { io: Io; close(): void } | null;
    try {
      opened = yield* this.redirect(c.redirs, io);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      io.err(`-bash: ${e.message}\n`);
      return (this.status = 1);
    }
    try {
      return yield* this.compound(c, opened.io);
    } finally {
      opened.close();
    }
  }

  private *redirect(redirs: Redir[], base: Io): Run<{ io: Io; close(): void }> {
    const io = { ...base };
    const closers: (() => void)[] = [];
    for (const r of redirs) {
      if (r.op === "<<" || r.op === "<<<") {
        const text = (yield* this.text(r.target, io)) + (r.op === "<<<" ? "\n" : "");
        io.in = { text, pos: 0, tty: false };
        continue;
      }
      const name = (yield* this.fields(r.target, io)).join(" ");
      if (r.op === "<") {
        try {
          io.in = { text: this.sys.fs.read(normalize(name, this.cwd)), pos: 0, tty: false };
        } catch (e) {
          throw new FsError(`${name}: ${(e as Error).message}`);
        }
        continue;
      }
      if (r.op === ">&") {
        if (name === "1") io.err = io.out;
        else if (name === "2") io.out = io.err;
        continue;
      }
      const path = normalize(name, this.cwd);
      let buf = "";
      if (path !== "/dev/null") {
        try {
          this.sys.fs.write(path, "", r.op === ">>");
        } catch (e) {
          throw new FsError(`${name}: ${(e as Error).message}`);
        }
        closers.push(() => buf && this.sys.fs.write(path, buf, true));
      }
      const sink = (s: string) => void (buf += s);
      if (r.fd === 2) io.err = sink;
      else if (r.fd === "&") io.out = io.err = sink;
      else {
        io.out = sink;
        io.tty = false;
      }
    }
    return { io, close: () => closers.forEach((f) => f()) };
  }

  private *compound(c: Command, io: Io): Run {
    switch (c.t) {
      case "simple":
        return yield* this.simple(c, io);
      case "group": {
        if (!c.sub) return yield* this.list(c.body, io);
        const [cwd, vars] = [this.cwd, new Map(this.vars)];
        try {
          return yield* this.list(c.body, io);
        } catch (e) {
          if (e instanceof Flow && e.kind === "exit") return (this.status = e.value);
          throw e;
        } finally {
          [this.cwd, this.vars] = [cwd, vars];
        }
      }
      case "if":
        for (const b of c.branches) if ((yield* this.list(b.cond, io)) === 0) return yield* this.list(b.body, io);
        return c.other ? yield* this.list(c.other, io) : (this.status = 0);
      case "for": {
        const words: string[] = [];
        if (c.words) for (const w of c.words) words.push(...(yield* this.fields(w, io)));
        else words.push(...this.args);
        let s = 0;
        for (const w of words) {
          this.vars.set(c.name, w);
          const r = yield* this.loopBody(c.body, io);
          if (r === null) break;
          s = r;
        }
        return (this.status = s);
      }
      case "while": {
        let s = 0;
        while (((yield* this.list(c.cond, io)) === 0) !== c.until) {
          const r = yield* this.loopBody(c.body, io);
          if (r === null) break;
          s = r;
          if (++this.steps > 30000) throw new TooLong();
        }
        return (this.status = s);
      }
      case "case": {
        const v = yield* this.text(c.word, io);
        for (const arm of c.arms)
          for (const p of arm.patterns) if (globRe(yield* this.pattern(p, io)).test(v)) return yield* this.list(arm.body, io);
        return (this.status = 0);
      }
      case "func":
        this.funcs.set(c.name, c.body);
        return 0;
      case "arith":
        return Number(this.arith(c.src) === 0);
    }
  }
  private *loopBody(body: List, io: Io): Run<number | null> {
    try {
      return yield* this.list(body, io);
    } catch (e) {
      if (!(e instanceof Flow) || (e.kind !== "break" && e.kind !== "continue")) throw e;
      if (e.value > 1) throw new Flow(e.kind, e.value - 1);
      return e.kind === "break" ? null : 0;
    }
  }

  private *simple(c: Command & { t: "simple" }, io: Io): Run {
    const argv: string[] = [];
    for (const w of c.words) argv.push(...(yield* this.fields(w, io)));
    const assigned: [string, string][] = [];
    const before = this.status;
    this.status = 0;
    for (const a of c.assigns) assigned.push([a.name, (a.append ? (this.vars.get(a.name) ?? "") : "") + (yield* this.text(a.value, io))]);
    if (!argv.length) {
      for (const [k, v] of assigned) this.vars.set(k, v);
      return this.status;
    }
    this.status = before;
    const saved = assigned.map(([k]) => [k, this.vars.get(k)] as const);
    for (const [k, v] of assigned) this.vars.set(k, v);
    const alias = c.words[0].every((p) => p.t === "lit" && !p.q) ? this.aliases.get(argv[0]) : undefined;
    if (alias) argv.splice(0, 1, ...alias.split(/\s+/));
    try {
      return (this.status = yield* this.call(argv, io));
    } finally {
      for (const [k, v] of saved) if (v === undefined) this.vars.delete(k);
      else this.vars.set(k, v);
    }
  }

  /** 이름으로 명령 하나를 실행한다 (sudo·xargs·find -exec에서도 쓴다) */
  *call(argv: string[], io: Io): Run {
    const [name, ...args] = argv;
    const fn = this.funcs.get(name);
    if (fn) return yield* this.callFunc(fn, args, io);
    const ctx = new Ctx(this, name.replace(/^\/(usr\/)?s?bin\//, ""), args, io);
    switch (ctx.name) {
      case "exit":
      case "logout":
        throw new Flow("exit", Number(args[0] ?? this.status));
      case "return":
        throw new Flow("return", Number(args[0] ?? this.status));
      case "break":
      case "continue":
        throw new Flow(ctx.name, Number(args[0] ?? 1));
      case "local":
        for (const a of args) {
          const [k, ...v] = a.split("=");
          const frame = this.locals.at(-1);
          if (frame && !frame.has(k)) frame.set(k, this.vars.get(k));
          this.vars.set(k, v.join("="));
        }
        return 0;
      case "eval":
        return yield* this.source(args.join(" "), io);
    }
    try {
      const cmd = this.sys.command(ctx.name);
      if (cmd) {
        const r = cmd(ctx);
        return (typeof r === "object" ? yield* r : r) ?? 0;
      }
      if (name.includes("/")) {
        const path = normalize(name, this.cwd);
        const node = this.sys.fs.get(path);
        if (!node) return ctx.raw(`-bash: ${name}: No such file or directory`, 127);
        if (node.type === "dir") return ctx.raw(`-bash: ${name}: Is a directory`, 126);
        if (!(node.mode & 0o111)) return ctx.raw(`-bash: ${name}: Permission denied`, 126);
        return yield* this.script(this.sys.fs.read(path), args, io);
      }
    } catch (e) {
      if (e instanceof FsError) return ctx.fail(e.message);
      throw e;
    }
    return ctx.raw(`-bash: ${name}: command not found`, 127);
  }
  private *callFunc(body: Command, args: string[], io: Io): Run {
    const saved = this.args;
    this.args = args;
    this.locals.push(new Map());
    try {
      return yield* this.command(body, io);
    } catch (e) {
      if (e instanceof Flow && e.kind === "return") return e.value;
      throw e;
    } finally {
      this.args = saved;
      for (const [k, v] of this.locals.pop()!) if (v === undefined) this.vars.delete(k);
      else this.vars.set(k, v);
    }
  }
  /** 지금 셸에서 내용을 실행 (source, eval) */
  *source(text: string, io: Io): Run {
    let list: List;
    try {
      list = parse(text);
    } catch (e) {
      io.err(`-bash: ${e instanceof SyntaxErr ? e.message : "syntax error: unexpected end of file"}\n`);
      return 2;
    }
    return yield* this.list(list, io);
  }
  /** 새 셸에서 스크립트 실행 */
  *script(text: string, args: string[], io: Io): Run {
    const saved = [this.args, this.cwd, this.vars] as const;
    this.args = args;
    this.vars = new Map(this.vars);
    try {
      return yield* this.source(text, io);
    } catch (e) {
      if (e instanceof Flow && e.kind !== "break" && e.kind !== "continue") return e.value;
      throw e;
    } finally {
      [this.args, this.cwd, this.vars] = saved;
    }
  }

  // ── 확장 ───────────────────────────────────────────────

  /** 나누기·파일 이름 확장 없이 글자 하나로 */
  *text(w: Word, io: Io): Run<string> {
    let out = "";
    for (const p of tilde(w, this.vars.get("HOME")!)) out += p.t === "lit" ? p.v : yield* this.value(p, io);
    return out;
  }
  /** 패턴으로 쓸 글자: 따옴표 안의 * ? [ 는 이스케이프 */
  private *pattern(w: Word, io: Io): Run<string> {
    let out = "";
    for (const p of w) {
      const v = p.t === "lit" ? p.v : yield* this.value(p, io);
      out += p.q ? v.replace(/[*?[\]\\]/g, "\\$&") : v;
    }
    return out;
  }
  /** 단어 하나 → 인자 여러 개 */
  *fields(word: Word, io: Io): Run<string[]> {
    const out: string[] = [];
    for (const w of braces(word)) {
      const list: Ch[][] = [];
      let cur: Ch[] | null = null;
      for (const p of tilde(w, this.vars.get("HOME")!)) {
        if (p.t === "lit") {
          cur ??= [];
          for (const c of p.v) cur.push({ c, q: p.q });
          continue;
        }
        if (p.t === "var" && p.name === "@" && p.q && !p.op) {
          this.args.forEach((a, i) => {
            if (i > 0 || !cur) {
              if (cur) list.push(cur);
              cur = [];
            }
            for (const c of a) cur!.push({ c, q: true });
          });
          continue;
        }
        const v: string = yield* this.value(p, io);
        if (p.q) {
          cur ??= [];
          for (const c of v) cur.push({ c, q: true });
          continue;
        }
        for (const c of v) {
          if (/\s/.test(c)) {
            if (cur) list.push(cur);
            cur = null;
          } else (cur ??= []).push({ c, q: false });
        }
      }
      if (cur) list.push(cur);
      for (const f of list) out.push(...this.glob(f));
    }
    return out;
  }
  private *value(p: Exclude<Part, { t: "lit" }>, io: Io): Run<string> {
    if (p.t === "arith") return String(this.arith(p.src));
    if (p.t === "cmd") {
      let buf = "";
      const saved = [this.cwd, new Map(this.vars)] as const;
      try {
        this.status = yield* this.list(p.list, { in: io.in, out: (s) => void (buf += s), err: io.err, tty: false });
      } catch (e) {
        if (!(e instanceof Flow && e.kind === "exit")) throw e;
      }
      [this.cwd, this.vars] = saved;
      return buf.replace(/\n+$/, "");
    }
    const v = this.get(p.name);
    const s = v ?? "";
    const arg = p.arg ? yield* this.text(p.arg, io) : "";
    const pat = p.arg && p.op && /[#%/]/.test(p.op) ? yield* this.pattern(p.arg, io) : "";
    const empty = p.op?.startsWith(":") ? !s : v === undefined;
    switch (p.op) {
      case undefined: return s;
      case "len": return String(p.name === "@" || p.name === "*" ? this.args.length : s.length);
      case ":-": case "-": return empty ? arg : s;
      case ":=": case "=": if (empty) this.vars.set(p.name, arg); return empty ? arg : s;
      case ":+": case "+": return empty ? "" : arg;
      case ":?": case "?": return s;
      case "#": case "##": {
        for (let i = 0; i <= s.length; i++) {
          const n = p.op === "#" ? i : s.length - i;
          if (globRe(pat).test(s.slice(0, n))) return s.slice(n);
        }
        return s;
      }
      case "%": case "%%": {
        for (let i = 0; i <= s.length; i++) {
          const n = p.op === "%" ? s.length - i : i;
          if (globRe(pat).test(s.slice(n))) return s.slice(0, n);
        }
        return s;
      }
      case "/": case "//": return s.replace(new RegExp(globRe(pat).source.slice(1, -1), p.op === "//" ? "g" : ""), () => "\u0000").split("\u0000").join(yield* this.text(p.arg2!, io));
      case "^^": return s.toUpperCase();
      case "^": return s.slice(0, 1).toUpperCase() + s.slice(1);
      case ",,": return s.toLowerCase();
      case ",": return s.slice(0, 1).toLowerCase() + s.slice(1);
      case ":": {
        const [from, len] = arg.split(":").map((x) => this.arith(x));
        return len === undefined ? s.slice(from) : len < 0 ? s.slice(from, len) : s.substr(from, len);
      }
    }
    return s;
  }
  get(name: string): string | undefined {
    if (/^\d+$/.test(name)) return name === "0" ? "-bash" : this.args[Number(name) - 1];
    switch (name) {
      case "?": return String(this.status);
      case "#": return String(this.args.length);
      case "@": case "*": return this.args.join(" ");
      case "$": return "1234";
      case "!": return "1235";
      case "PWD": return this.cwd;
      case "RANDOM": return String(Math.floor(Math.random() * 32768));
      case "HOSTNAME": return this.sys.hostname;
      case "UID": case "EUID": return "0";
    }
    return this.vars.get(name);
  }

  private glob(f: Ch[]): string[] {
    const plain = f.map((x) => x.c).join("");
    if (!f.some((x) => !x.q && "*?[".includes(x.c))) return [plain];
    const pat = f.map((x) => (x.q && "*?[]\\".includes(x.c) ? "\\" + x.c : x.c)).join("");
    const segs = pat.split("/").filter((s, i) => s || i === 0);
    let found = [pat.startsWith("/") ? "/" : ""];
    if (pat.startsWith("/")) segs.shift();
    for (const seg of segs) {
      const next: string[] = [];
      for (const base of found) {
        const at = normalize(base || ".", this.cwd);
        const join = (n: string) => (base === "" || base.endsWith("/") ? base + n : `${base}/${n}`);
        if (!/[*?[]/.test(seg)) {
          if (this.sys.fs.get(normalize(seg, at), false)) next.push(join(seg.replace(/\\(.)/g, "$1")));
        } else if (this.sys.fs.isDir(at)) {
          const re = globRe(seg);
          for (const n of this.sys.fs.list(at)) if (re.test(n) && (!n.startsWith(".") || seg.startsWith("."))) next.push(join(n));
        }
      }
      found = next;
    }
    return found.length ? found : [plain];
  }

  // ── 산술 ───────────────────────────────────────────────

  arith(src: string): number {
    const toks = src.match(/\d+#\w+|0x[\da-fA-F]+|\d+|[A-Za-z_]\w*|\$\{?\w+\}?|\*\*|\+\+|--|[-+*/%]=|<<|>>|[<>=!]=|&&|\|\||[-+*/%<>=!()?:&|^~,]/g) ?? [];
    let i = 0;
    const num = (name: string): number => {
      const v = this.get(name.replace(/[${}]/g, "")) ?? "0";
      return /^-?\d+$/.test(v) ? parseInt(v, 10) : v && v !== name ? this.arith(v) : 0;
    };
    const prim = (): number => {
      const t = toks[i++];
      if (t === undefined) return 0;
      if (t === "(") {
        const v = expr(0);
        i++;
        return v;
      }
      if (t === "-") return -prim();
      if (t === "+") return prim();
      if (t === "!") return Number(!prim());
      if (t === "~") return ~prim();
      if (t === "++" || t === "--") {
        const n = toks[i++];
        const v = num(n) + (t === "++" ? 1 : -1);
        this.vars.set(n, String(v));
        return v;
      }
      if (t.includes("#")) return parseInt(t.split("#")[1], Number(t.split("#")[0]));
      if (/^0x/.test(t)) return parseInt(t, 16);
      if (/^\d/.test(t)) return parseInt(t, t.length > 1 && t[0] === "0" ? 8 : 10);
      const next = toks[i];
      if (next === "++" || next === "--") {
        i++;
        const v = num(t);
        this.vars.set(t, String(v + (next === "++" ? 1 : -1)));
        return v;
      }
      if (next === "=" || /^[-+*/%]=$/.test(next ?? "")) {
        i++;
        const r = expr(0);
        const v = next === "=" ? r : calc(next![0], num(t), r);
        this.vars.set(t, String(v));
        return v;
      }
      return num(t);
    };
    const PREC: Record<string, number> = { ",": 1, "||": 3, "&&": 4, "|": 5, "^": 6, "&": 7, "==": 8, "!=": 8, "<": 9, ">": 9, "<=": 9, ">=": 9, "<<": 10, ">>": 10, "+": 11, "-": 11, "*": 12, "/": 12, "%": 12, "**": 13 };
    const expr = (min: number): number => {
      let a = prim();
      for (;;) {
        const op = toks[i];
        if (op === "?" && min <= 2) {
          i++;
          const x = expr(0);
          i++;
          const y = expr(2);
          a = a ? x : y;
          continue;
        }
        const p = PREC[op];
        if (!p || p < min) return a;
        i++;
        a = calc(op, a, expr(op === "**" ? p : p + 1));
      }
    };
    return expr(0);
  }
}

function calc(op: string, a: number, b: number): number {
  switch (op) {
    case "+": return a + b;
    case "-": return a - b;
    case "*": return a * b;
    case "/": return b ? Math.trunc(a / b) : 0;
    case "%": return b ? a % b : 0;
    case "**": return a ** b;
    case "<": return Number(a < b);
    case ">": return Number(a > b);
    case "<=": return Number(a <= b);
    case ">=": return Number(a >= b);
    case "==": return Number(a === b);
    case "!=": return Number(a !== b);
    case "&&": return Number(!!a && !!b);
    case "||": return Number(!!a || !!b);
    case "&": return a & b;
    case "|": return a | b;
    case "^": return a ^ b;
    case "<<": return a << b;
    case ">>": return a >> b;
  }
  return b;
}

/** 셸 패턴(* ? [..]) → 전체 일치 정규식 */
export function globRe(pat: string): RegExp {
  let re = "";
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === "\\" && i + 1 < pat.length) re += pat[++i].replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    else if (c === "*") re += "[\\s\\S]*";
    else if (c === "?") re += "[\\s\\S]";
    else if (c === "[") {
      const end = pat.indexOf("]", i + 2);
      if (end < 0) re += "\\[";
      else {
        re += "[" + pat.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\") + "]";
        i = end;
      }
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

function tilde(w: Word, home: string): Word {
  const p = w[0];
  if (p?.t !== "lit" || p.q || !/^~(\/|$)/.test(p.v) || (p.v === "~" && w.length > 1 && !lit([w[1]]).startsWith("/"))) return w;
  return [{ ...p, v: home + p.v.slice(1) }, ...w.slice(1)];
}

type Atom = Ch | Exclude<Part, { t: "lit" }>;
const isCh = (a: Atom): a is Ch => "c" in a;

/** {a,b} 와 {1..5} 확장 */
export function braces(w: Word): Word[] {
  if (!w.some((p) => p.t === "lit" && !p.q && p.v.includes("{"))) return [w];
  const atoms: Atom[] = w.flatMap((p): Atom[] => (p.t === "lit" ? (p.v ? [...p.v].map((c) => ({ c, q: p.q })) : [{ c: "", q: true }]) : [p]));
  return expandBraces(atoms).map((list) => {
    const out: Word = [];
    for (const a of list) {
      if (!isCh(a)) {
        out.push(a);
        continue;
      }
      const last = out.at(-1);
      if (last?.t === "lit" && last.q === a.q) last.v += a.c;
      else out.push({ t: "lit", v: a.c, q: a.q });
    }
    return out;
  });
}
function expandBraces(atoms: Atom[]): Atom[][] {
  const is = (a: Atom, c: string) => isCh(a) && !a.q && a.c === c;
  for (let i = 0; i < atoms.length; i++) {
    if (!is(atoms[i], "{")) continue;
    let depth = 0;
    let end = -1;
    const cuts: number[] = [];
    for (let j = i; j < atoms.length; j++) {
      if (is(atoms[j], "{")) depth++;
      else if (is(atoms[j], "}") && --depth === 0) {
        end = j;
        break;
      } else if (depth === 1 && is(atoms[j], ",")) cuts.push(j);
    }
    if (end < 0) continue;
    const head = atoms.slice(0, i);
    const tail = atoms.slice(end + 1);
    const inner = atoms.slice(i + 1, end);
    let choices: Atom[][] | null = null;
    if (cuts.length) {
      const marks = [i, ...cuts, end];
      choices = marks.slice(1).flatMap((m, k) => expandBraces(atoms.slice(marks[k] + 1, m)));
    } else {
      const seq = inner.every(isCh) ? (inner as Ch[]).map((x) => x.c).join("").match(/^(-?\d+|[a-zA-Z])\.\.(-?\d+|[a-zA-Z])(?:\.\.(-?\d+))?$/) : null;
      if (seq) choices = sequence(seq[1], seq[2], Math.abs(Number(seq[3] ?? 1)) || 1).map((s) => [...s].map((c) => ({ c, q: true })));
    }
    if (!choices) continue;
    const tails = expandBraces(tail);
    return choices.flatMap((c) => tails.map((t) => [...head, ...c, ...t]));
  }
  return [atoms];
}
function sequence(a: string, b: string, step: number): string[] {
  const numeric = /\d/.test(a) && /\d/.test(b);
  const [x, y] = numeric ? [Number(a), Number(b)] : [a.charCodeAt(0), b.charCodeAt(0)];
  const pad = numeric && (/^-?0\d/.test(a) || /^-?0\d/.test(b)) ? Math.max(a.length, b.length) : 0;
  const out: string[] = [];
  for (let n = x; x <= y ? n <= y : n >= y; n += x <= y ? step : -step) out.push(numeric ? String(n).padStart(pad, "0") : String.fromCharCode(n));
  return out.slice(0, 5000);
}

/** 비교용 옵션 정리: "-aG x" → ["-a", "-G x"], 나머지는 순서대로 */
export function splitOptions(args: string[], how: { flagsOnly: boolean; words: boolean }): { pairs: string[]; rest: string[] } {
  const pairs: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!/^-./.test(a)) {
      rest.push(a);
      continue;
    }
    const opts = a.startsWith("--") ? [a.replace(/=.*/s, "")] : how.words || a.length === 2 || !/^-[A-Za-z]+$/.test(a) ? [a] : [...a.slice(1)].map((c) => "-" + c);
    pairs.push(...opts.slice(0, -1));
    const last = opts.at(-1)!;
    if (a.startsWith("--") && a.includes("=")) pairs.push(`${last} ${a.slice(a.indexOf("=") + 1)}`);
    else if (!how.flagsOnly && i + 1 < args.length && !/^-./.test(args[i + 1])) pairs.push(`${last} ${args[++i]}`);
    else pairs.push(last);
  }
  return { pairs, rest };
}
