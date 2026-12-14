/** bash 문법 해석 (자주 쓰는 부분만). 문자열 → 문법 트리 */

export type Part =
  | { t: "lit"; v: string; q: boolean }
  | { t: "var"; name: string; op?: string; arg?: Word; arg2?: Word; q: boolean }
  | { t: "cmd"; list: List; q: boolean }
  | { t: "arith"; src: string; q: boolean };
export type Word = Part[];

export interface Redir {
  fd: number | "&";
  op: ">" | ">>" | "<" | "<<" | "<<<" | ">&";
  target: Word;
}
export type Command = (
  | { t: "simple"; assigns: { name: string; value: Word; append: boolean }[]; words: Word[] }
  | { t: "group"; body: List; sub: boolean }
  | { t: "if"; branches: { cond: List; body: List }[]; other?: List }
  | { t: "for"; name: string; words: Word[] | null; body: List }
  | { t: "while"; cond: List; body: List; until: boolean }
  | { t: "case"; word: Word; arms: { patterns: Word[]; body: List }[] }
  | { t: "func"; name: string; body: Command }
  | { t: "arith"; src: string }
) & { redirs: Redir[] };
export interface Pipeline {
  neg: boolean;
  cmds: Command[];
}
export interface AndOr {
  first: Pipeline;
  rest: { op: "&&" | "||"; pipe: Pipeline }[];
  background: boolean;
}
export type List = AndOr[];

/** 아직 덜 입력됨 (다음 줄을 더 받아야 함) */
export class Incomplete extends Error {}
export class SyntaxErr extends Error {}

const META = /[\s;&|<>()]/;
const RESERVED = new Set(["then", "else", "elif", "fi", "do", "done", "esac", "}", "in"]);

export function parse(src: string): List {
  const p = new Parser(src);
  const list = p.list([]);
  if (p.i < src.length) throw new SyntaxErr(`syntax error near unexpected token \`${p.near()}'`);
  if (p.heredocs.length) throw new Incomplete();
  return list;
}
export const parseWord = (src: string, quoted = false): Word => new Parser(src).wholeWord(quoted);

class Parser {
  i = 0;
  heredocs: { redir: Redir; delim: string; raw: boolean; strip: boolean }[] = [];
  constructor(private s: string) {}

  near() {
    const m = this.s.slice(this.i).match(/^(\n|&&|\|\||;;|[;&|()<>]|[^\s;&|()<>]+)/);
    return m ? (m[0] === "\n" ? "newline" : m[0]) : "newline";
  }
  private has = (t: string) => this.s.startsWith(t, this.i);
  private blank() {
    for (;;) {
      const c = this.s[this.i];
      if (c === " " || c === "\t") this.i++;
      else if (c === "\\" && this.s[this.i + 1] === "\n") {
        this.i += 2;
        if (this.i >= this.s.length) throw new Incomplete();
      } else if (c === "#" && (this.i === 0 || /[\s;&|()]/.test(this.s[this.i - 1]))) {
        while (this.i < this.s.length && this.s[this.i] !== "\n") this.i++;
      } else return;
    }
  }
  private newline() {
    this.i++;
    for (const h of this.heredocs.splice(0)) {
      let body = "";
      for (;;) {
        if (this.i >= this.s.length) throw new Incomplete();
        let end = this.s.indexOf("\n", this.i);
        if (end < 0) end = this.s.length;
        let line = this.s.slice(this.i, end);
        this.i = end + 1;
        if (h.strip) line = line.replace(/^\t+/, "");
        if (line === h.delim) break;
        if (this.i > this.s.length) throw new Incomplete();
        body += line + "\n";
      }
      h.redir.target = h.raw ? [{ t: "lit", v: body, q: true }] : new Parser(body).heredocBody();
    }
  }
  private skip() {
    for (;;) {
      this.blank();
      if (this.s[this.i] === "\n") this.newline();
      else return;
    }
  }
  /** 예약어 확인용으로 다음 단어를 그대로 본다 */
  private peek(): string {
    return this.s.slice(this.i).match(/^[^\s;&|<>()'"$`\\]+/)?.[0] ?? "";
  }
  private keyword(w: string) {
    this.skip();
    if (this.peek() !== w) {
      if (this.i >= this.s.length) throw new Incomplete();
      throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
    }
    this.i += w.length;
  }

  list(stop: string[]): List {
    const out: List = [];
    for (;;) {
      this.skip();
      if (this.i >= this.s.length) {
        if (stop.length) throw new Incomplete();
        return out;
      }
      const w = this.peek();
      if (stop.includes(w) || (this.s[this.i] === ")" && stop.includes(")")) || (this.has(";;") && stop.includes(";;"))) return out;
      if (RESERVED.has(w) || /[;&|)]/.test(this.s[this.i])) throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
      const item = this.andOr();
      out.push(item);
      this.blank();
      if (this.has(";;")) continue;
      if (this.s[this.i] === ";") this.i++;
      else if (this.s[this.i] === "&") {
        this.i++;
        item.background = true;
      } else if (this.i < this.s.length && this.s[this.i] !== "\n" && !(this.s[this.i] === ")" && stop.includes(")")))
        throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
    }
  }
  private andOr(): AndOr {
    const node: AndOr = { first: this.pipeline(), rest: [], background: false };
    for (;;) {
      this.blank();
      const op = this.has("&&") ? "&&" : this.has("||") ? "||" : null;
      if (!op) return node;
      this.i += 2;
      this.skip();
      if (this.i >= this.s.length) throw new Incomplete();
      node.rest.push({ op, pipe: this.pipeline() });
    }
  }
  private pipeline(): Pipeline {
    this.blank();
    let neg = false;
    if (this.peek() === "!") {
      neg = true;
      this.i++;
      this.blank();
    }
    const cmds = [this.command()];
    for (;;) {
      this.blank();
      if (this.s[this.i] !== "|" || this.s[this.i + 1] === "|") return { neg, cmds };
      this.i++;
      if (this.s[this.i] === "&") {
        this.i++;
        cmds.at(-1)!.redirs.push({ fd: 2, op: ">&", target: [{ t: "lit", v: "1", q: false }] });
      }
      this.skip();
      if (this.i >= this.s.length) throw new Incomplete();
      cmds.push(this.command());
    }
  }

  private command(): Command {
    const node = this.bare();
    for (;;) {
      this.blank();
      const r = this.redir();
      if (!r) return node;
      node.redirs.push(r);
    }
  }
  private bare(): Command {
    const redirs: Redir[] = [];
    if (this.has("((")) {
      const end = this.s.indexOf("))", this.i);
      if (end < 0) throw new Incomplete();
      const src = this.s.slice(this.i + 2, end);
      this.i = end + 2;
      return { t: "arith", src, redirs };
    }
    if (this.s[this.i] === "(") {
      this.i++;
      const body = this.list([")"]);
      this.i++;
      return { t: "group", body, sub: true, redirs };
    }
    const w = this.peek();
    const fn = this.s.slice(this.i).match(/^(?:function\s+([\w-]+)\s*(?:\(\s*\))?|([\w-]+)\s*\(\s*\))\s*/);
    if (fn) {
      this.i += fn[0].length;
      this.skip();
      if (this.i >= this.s.length) throw new Incomplete();
      return { t: "func", name: fn[1] ?? fn[2], body: this.command(), redirs };
    }
    switch (w) {
      case "{": {
        this.i++;
        const body = this.list(["}"]);
        this.i++;
        return { t: "group", body, sub: false, redirs };
      }
      case "if": {
        this.i += 2;
        const branches = [];
        let other: List | undefined;
        for (;;) {
          const cond = this.list(["then"]);
          this.keyword("then");
          const body = this.list(["elif", "else", "fi"]);
          branches.push({ cond, body });
          const k = this.peek();
          this.i += k.length;
          if (k === "elif") continue;
          if (k === "else") {
            other = this.list(["fi"]);
            this.i += 2;
          }
          return { t: "if", branches, other, redirs };
        }
      }
      case "while":
      case "until": {
        this.i += 5;
        const cond = this.list(["do"]);
        return { t: "while", cond, body: this.doBlock(), until: w === "until", redirs };
      }
      case "for": {
        this.i += 3;
        this.blank();
        const name = this.peek();
        if (!name) {
          if (this.i >= this.s.length) throw new Incomplete();
          throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
        }
        this.i += name.length;
        this.skip();
        let words: Word[] | null = null;
        if (this.peek() === "in") {
          this.i += 2;
          words = [];
          for (;;) {
            this.blank();
            const x = this.word();
            if (!x) break;
            words.push(x);
          }
        }
        if (this.s[this.i] === ";") this.i++;
        return { t: "for", name, words, body: this.doBlock(), redirs };
      }
      case "case": {
        this.i += 4;
        this.blank();
        const word = this.word();
        if (!word) throw new Incomplete();
        this.keyword("in");
        const arms: { patterns: Word[]; body: List }[] = [];
        for (;;) {
          this.skip();
          if (this.i >= this.s.length) throw new Incomplete();
          if (this.peek() === "esac") {
            this.i += 4;
            return { t: "case", word, arms, redirs };
          }
          if (this.s[this.i] === "(") this.i++;
          const patterns: Word[] = [];
          for (;;) {
            this.blank();
            const p = this.word();
            if (p) patterns.push(p);
            this.blank();
            if (this.s[this.i] === "|") this.i++;
            else if (this.s[this.i] === ")") break;
            else if (this.i >= this.s.length) throw new Incomplete();
            else throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
          }
          this.i++;
          const body = this.list([";;", "esac"]);
          if (this.has(";;")) this.i += 2;
          arms.push({ patterns, body });
        }
      }
    }
    return this.simple();
  }
  private doBlock(): List {
    this.keyword("do");
    const body = this.list(["done"]);
    this.i += 4;
    return body;
  }

  private simple(): Command {
    const node: Command & { t: "simple" } = { t: "simple", assigns: [], words: [], redirs: [] };
    for (;;) {
      this.blank();
      const r = this.redir();
      if (r) {
        node.redirs.push(r);
        continue;
      }
      if (!node.words.length) {
        const m = this.s.slice(this.i).match(/^([A-Za-z_]\w*)(\+?)=/);
        if (m) {
          this.i += m[0].length;
          node.assigns.push({ name: m[1], append: m[2] === "+", value: this.word() ?? [] });
          continue;
        }
      }
      // [[ … ]] 안에서는 && || < > ( ) 도 인자
      if (node.words.length && lit(node.words[0]) === "[[") {
        const op = this.s.slice(this.i).match(/^(&&|\|\||[<>()])/);
        if (op) {
          this.i += op[0].length;
          node.words.push([{ t: "lit", v: op[0], q: false }]);
          continue;
        }
      }
      const w = this.word();
      if (!w) break;
      node.words.push(w);
    }
    if (!node.words.length && !node.assigns.length && !node.redirs.length) {
      if (this.i >= this.s.length) throw new Incomplete();
      throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
    }
    return node;
  }

  private redir(): Redir | null {
    const m = this.s.slice(this.i).match(/^(\d?)(<<<|<<-?|>>|>&|>\||>|<&|<)|^&(>>?)/);
    if (!m) return null;
    this.i += m[0].length;
    if (m[3]) return { fd: "&", op: m[3] as ">" | ">>", target: this.needWord() };
    const op = m[2];
    const fd = m[1] ? Number(m[1]) : op.startsWith("<") ? 0 : 1;
    if (op === "<<" || op === "<<-") {
      this.blank();
      const from = this.i;
      const w = this.needWord();
      const raw = /['"\\]/.test(this.s.slice(from, this.i));
      const redir: Redir = { fd, op: "<<", target: [] };
      this.heredocs.push({ redir, delim: lit(w), raw, strip: op === "<<-" });
      return redir;
    }
    return { fd, op: (op === ">|" ? ">" : op === "<&" ? "<" : op) as Redir["op"], target: this.needWord() };
  }
  private needWord(): Word {
    this.blank();
    const w = this.word();
    if (!w) throw new SyntaxErr(`syntax error near unexpected token \`${this.near()}'`);
    return w;
  }

  word(): Word | null {
    const parts: Word = [];
    const from = this.i;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (META.test(c)) break;
      this.atom(parts, false);
    }
    return this.i > from ? parts : null;
  }
  wholeWord(quoted: boolean): Word {
    const parts: Word = [];
    while (this.i < this.s.length) this.atom(parts, quoted);
    return parts;
  }
  heredocBody(): Word {
    const parts: Word = [];
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === "\\" && /[$`\\\n]/.test(this.s[this.i + 1] ?? "")) {
        if (this.s[this.i + 1] !== "\n") add(parts, this.s[this.i + 1], true);
        this.i += 2;
      } else if (c === "$" || c === "`") this.dollar(parts, true);
      else {
        add(parts, c, true);
        this.i++;
      }
    }
    return parts;
  }

  private atom(parts: Word, inQuote: boolean) {
    const c = this.s[this.i];
    if (inQuote) {
      if (c === "$" || c === "`") return this.dollar(parts, true);
      if (c === "\\" && /[$`"\\]/.test(this.s[this.i + 1] ?? "")) {
        add(parts, this.s[this.i + 1], true);
        this.i += 2;
        return;
      }
      add(parts, c, true);
      this.i++;
      return;
    }
    if (c === "'") {
      const end = this.s.indexOf("'", this.i + 1);
      if (end < 0) throw new Incomplete();
      add(parts, this.s.slice(this.i + 1, end), true);
      this.i = end + 1;
      return;
    }
    if (c === '"') {
      this.i++;
      add(parts, "", true);
      for (;;) {
        if (this.i >= this.s.length) throw new Incomplete();
        const d = this.s[this.i];
        if (d === '"') {
          this.i++;
          return;
        }
        if (d === "\\" && this.s[this.i + 1] === "\n") this.i += 2;
        else this.atom(parts, true);
      }
    }
    if (c === "\\") {
      if (this.i + 1 >= this.s.length) throw new Incomplete();
      if (this.s[this.i + 1] !== "\n") add(parts, this.s[this.i + 1], true);
      this.i += 2;
      return;
    }
    if (c === "$" || c === "`") return this.dollar(parts, false);
    add(parts, c, false);
    this.i++;
  }

  private dollar(parts: Word, q: boolean) {
    if (this.s[this.i] === "`") {
      const end = this.s.indexOf("`", this.i + 1);
      if (end < 0) throw new Incomplete();
      parts.push({ t: "cmd", list: parse(this.s.slice(this.i + 1, end)), q });
      this.i = end + 1;
      return;
    }
    if (this.has("$((")) {
      let depth = 2;
      let j = this.i + 3;
      for (; j < this.s.length && depth > 0; j++) depth += this.s[j] === "(" ? 1 : this.s[j] === ")" ? -1 : 0;
      if (depth) throw new Incomplete();
      parts.push({ t: "arith", src: this.s.slice(this.i + 3, j - 2), q });
      this.i = j;
      return;
    }
    if (this.has("$(")) {
      this.i += 2;
      const list = this.list([")"]);
      this.i++;
      parts.push({ t: "cmd", list, q });
      return;
    }
    if (!q && this.has("$'")) {
      const m = this.s.slice(this.i + 2).match(/^((?:\\[\s\S]|[^'\\])*)'/);
      if (!m) throw new Incomplete();
      add(parts, unescape(m[1]), true);
      this.i += 2 + m[0].length;
      return;
    }
    if (this.has("${")) {
      let depth = 1;
      let j = this.i + 2;
      for (; j < this.s.length && depth > 0; j++) depth += this.s[j] === "{" ? 1 : this.s[j] === "}" ? -1 : 0;
      if (depth) throw new Incomplete();
      const src = this.s.slice(this.i + 2, j - 1);
      this.i = j;
      const m = src.match(/^(#?)([A-Za-z_]\w*|[0-9@*#?$!]+)(\[[^\]]*\])?(:?[-=+?]|##?|%%?|\/\/?|\^\^?|,,?|:)?([\s\S]*)$/);
      if (!m) throw new SyntaxErr(`\${${src}}: bad substitution`);
      if (m[1]) parts.push({ t: "var", name: m[2], op: "len", q });
      else if (m[4]?.startsWith("/")) {
        const k = m[5].indexOf("/");
        parts.push({ t: "var", name: m[2], op: m[4], arg: parseWord(k < 0 ? m[5] : m[5].slice(0, k)), arg2: parseWord(k < 0 ? "" : m[5].slice(k + 1)), q });
      } else parts.push({ t: "var", name: m[2], op: m[4], arg: m[4] ? parseWord(m[5]) : undefined, q });
      return;
    }
    const m = this.s.slice(this.i).match(/^\$([A-Za-z_]\w*|[0-9@*#?$!])/);
    if (!m) {
      add(parts, "$", q);
      this.i++;
      return;
    }
    parts.push({ t: "var", name: m[1], q });
    this.i += m[0].length;
  }
}

function add(parts: Word, v: string, q: boolean) {
  const last = parts.at(-1);
  if (last?.t === "lit" && last.q === q) last.v += v;
  else parts.push({ t: "lit", v, q });
}
/** 글자만으로 된 단어의 값 (변수 등은 빈 글자) */
export const lit = (w: Word) => w.map((p) => (p.t === "lit" ? p.v : "")).join("");

/** \n \t \x41 같은 표기를 실제 글자로 (echo -e, printf, $'…') */
export function unescape(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{1,2}|0?[0-7]{1,3}|[\s\S])/g, (all, e: string) => {
    if (e[0] === "x" && e.length > 1) return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", "\\": "\\", "'": "'", '"': '"' }[e] ?? all;
  });
}
