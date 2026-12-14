/** PowerShell 문법 → 트리. 대회에서 쓰는 범위(파이프라인, 식, 블록, 함수)를 다룬다. */

export type Expr =
  | { t: "str"; v: string; bare?: boolean; secret?: boolean }
  | { t: "interp"; parts: Expr[]; bare?: boolean }
  | { t: "num"; v: number; src: string }
  | { t: "var"; name: string }
  | { t: "array"; items: Expr[] }
  | { t: "sub"; body: Stmt[]; kind: "(" | "$(" | "@(" }
  | { t: "hash"; pairs: [Expr, Stmt[]][] }
  | { t: "block"; body: Stmt[]; params: Param[]; src: string }
  | { t: "member"; of: Expr; name: Expr; args?: Expr[]; isStatic?: boolean }
  | { t: "index"; of: Expr; at: Expr }
  | { t: "cast"; type: string; of: Expr }
  | { t: "type"; name: string }
  | { t: "un"; op: string; of: Expr }
  | { t: "bin"; op: string; a: Expr; b: Expr };

export interface Param {
  name: string;
  def?: Expr;
}
/** 명령 인자: 매개변수 이름이거나 값 */
export type Arg = { param: string; value?: Expr } | { value: Expr };
export interface Command {
  t: "cmd";
  name: Expr;
  args: Arg[];
  redirs: { op: string; to: Expr | null }[];
  /** 원문 (외부 명령 기록용) */
  src: string;
}
export type Pipe = { t: "expr"; e: Expr } | Command;
export type Stmt =
  | { t: "pipe"; items: Pipe[] }
  | { t: "assign"; to: Expr; op: string; value: Stmt }
  | { t: "if"; arms: { cond: Stmt; body: Stmt[] }[]; other?: Stmt[] }
  | { t: "foreach"; name: string; of: Stmt; body: Stmt[] }
  | { t: "for"; init?: Stmt; cond?: Stmt; step?: Stmt; body: Stmt[] }
  | { t: "while"; cond: Stmt; body: Stmt[]; until?: boolean; post?: boolean }
  | { t: "func"; name: string; params: Param[]; body: Stmt[] }
  | { t: "try"; body: Stmt[]; handler?: Stmt[]; last?: Stmt[] }
  | { t: "flow"; kind: string; value?: Stmt };

/** 아직 입력이 끝나지 않음 → `>> ` 프롬프트 */
export class Incomplete extends Error {}
export class PsSyntax extends Error {}

const BINARY: Record<string, number> = { "-or": 1, "-xor": 1, "-and": 2, "-band": 3, "-bor": 3, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6, "-f": 7, "..": 8 };
for (const op of ["eq", "ne", "gt", "ge", "lt", "le", "like", "notlike", "match", "notmatch", "contains", "notcontains", "in", "notin", "replace", "split", "join", "is", "isnot", "as"])
  for (const p of ["", "c", "i"]) BINARY[`-${p}${op}`] = 4;
const UNITS: Record<string, number> = { kb: 2 ** 10, mb: 2 ** 20, gb: 2 ** 30, tb: 2 ** 40, pb: 2 ** 50 };
const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0", a: "", b: "\b", e: "\x1b" };
const WORD_END = /[\s;|&(){}"'`,]/;

export function parse(src: string): Stmt[] {
  const p = new Parser(src);
  const list = p.stmts("");
  if (p.i < src.length) throw new PsSyntax(`Unexpected token '${src[p.i]}' in expression or statement.`);
  return list;
}

class Parser {
  i = 0;
  constructor(readonly s: string) {}

  /** 빈칸·주석·줄 이음을 건너뛴다. nl이면 줄바꿈도 */
  ws(nl = false) {
    for (;;) {
      const c = this.s[this.i];
      if (c === " " || c === "\t" || c === "\r" || (nl && c === "\n")) this.i++;
      else if (c === "`" && /^`[ \t\r]*\n/.test(this.s.slice(this.i))) this.i = this.s.indexOf("\n", this.i) + 1;
      else if (c === "`" && /^`[ \t\r]*$/.test(this.s.slice(this.i))) throw new Incomplete();
      else if (this.s.startsWith("<#", this.i)) {
        const e = this.s.indexOf("#>", this.i);
        if (e < 0) throw new Incomplete();
        this.i = e + 2;
      } else if (c === "#") while (this.i < this.s.length && this.s[this.i] !== "\n") this.i++;
      else return;
    }
  }
  eat(x: string): boolean {
    if (!this.s.startsWith(x, this.i)) return false;
    this.i += x.length;
    return true;
  }
  need(x: string) {
    this.ws(true);
    if (this.i >= this.s.length) throw new Incomplete();
    if (!this.eat(x)) throw new PsSyntax(`Missing '${x}' in statement or expression.`);
  }
  match(re: RegExp): RegExpMatchArray | null {
    const m = this.s.slice(this.i).match(re);
    if (m) this.i += m[0].length;
    return m;
  }

  stmts(end: "" | ")" | "}"): Stmt[] {
    const out: Stmt[] = [];
    for (;;) {
      this.ws(true);
      while (this.eat(";")) this.ws(true);
      if (this.i >= this.s.length) {
        if (end) throw new Incomplete();
        return out;
      }
      if (this.s[this.i] === end) {
        this.i++;
        return out;
      }
      if (/[)}]/.test(this.s[this.i])) throw new PsSyntax(`Unexpected token '${this.s[this.i]}' in expression or statement.`);
      out.push(this.stmt());
      this.ws();
      const c = this.s[this.i];
      if (c !== undefined && c !== ";" && c !== "\n" && c !== end && !this.blockEnded()) throw new PsSyntax(`Unexpected token '${this.s.slice(this.i).match(/^\S+/)?.[0] ?? c}' in expression or statement.`);
    }
  }
  /** `if {…}` 처럼 } 로 끝난 문장 뒤에는 구분자가 없어도 된다 */
  private blockEnded = () => /}\s*$/.test(this.s.slice(0, this.i));
  private body(): Stmt[] {
    this.need("{");
    return this.stmts("}");
  }
  private paren(): Stmt {
    this.need("(");
    this.ws(true);
    const s = this.stmt();
    this.need(")");
    return s;
  }
  private keyword(re: RegExp) {
    return this.match(new RegExp(`^(${re.source})(?![\\w-])`, "i"))?.[1].toLowerCase();
  }
  private tryKeyword(word: string): boolean {
    const at = this.i;
    this.ws(true);
    if (this.keyword(new RegExp(word))) return true;
    this.i = at;
    return false;
  }

  params(): Param[] {
    const out: Param[] = [];
    this.need("(");
    for (;;) {
      this.ws(true);
      if (this.eat(")")) return out;
      while (this.s[this.i] === "[") {
        this.bracket();
        this.ws(true);
      }
      const m = this.match(/^\$(\w+)/);
      if (!m) {
        if (this.i >= this.s.length) throw new Incomplete();
        throw new PsSyntax("Missing ')' in function parameter list.");
      }
      const p: Param = { name: m[1] };
      this.ws(true);
      if (this.eat("=")) {
        this.ws(true);
        p.def = this.expr();
        this.ws(true);
      }
      out.push(p);
      this.eat(",");
    }
  }
  /** [ … ] 안의 글자 */
  private bracket(): string {
    let depth = 0;
    const from = this.i;
    for (; this.i < this.s.length; this.i++) {
      if (this.s[this.i] === "[") depth++;
      if (this.s[this.i] === "]" && !--depth) return this.s.slice(from + 1, this.i++);
    }
    throw new Incomplete();
  }

  stmt(): Stmt {
    const k = this.keyword(/if|foreach|for|while|do|function|filter|try|return|break|continue|throw|exit|param/);
    switch (k) {
      case "if": {
        const arms = [{ cond: this.paren(), body: this.body() }];
        let other: Stmt[] | undefined;
        while (this.tryKeyword("elseif")) arms.push({ cond: this.paren(), body: this.body() });
        if (this.tryKeyword("else")) other = this.body();
        return { t: "if", arms, other };
      }
      case "foreach": {
        this.need("(");
        this.ws(true);
        const m = this.match(/^\$(\w+)\s+in\s+/i);
        if (!m) throw new PsSyntax("Missing variable name after foreach.");
        const of = this.stmt();
        this.need(")");
        return { t: "foreach", name: m[1], of, body: this.body() };
      }
      case "for": {
        this.need("(");
        const part = (end: string) => {
          this.ws(true);
          const s = this.s[this.i] === end ? undefined : this.stmt();
          this.need(end);
          return s;
        };
        return { t: "for", init: part(";"), cond: part(";"), step: part(")"), body: this.body() };
      }
      case "while":
        return { t: "while", cond: this.paren(), body: this.body() };
      case "do": {
        const body = this.body();
        this.ws(true);
        const w = this.keyword(/while|until/);
        if (!w) throw this.i >= this.s.length ? new Incomplete() : new PsSyntax("Missing while or until keyword in do loop.");
        return { t: "while", cond: this.paren(), body, until: w === "until", post: true };
      }
      case "function":
      case "filter": {
        this.ws();
        const name = this.match(/^[\w:-]+/)?.[0];
        if (!name) throw new PsSyntax("Missing function name.");
        this.ws(true);
        let params = this.s[this.i] === "(" ? this.params() : [];
        this.need("{");
        this.ws(true);
        if (this.keyword(/param/)) params = this.params();
        return { t: "func", name, params, body: this.stmts("}") };
      }
      case "try": {
        const body = this.body();
        let handler: Stmt[] | undefined;
        let last: Stmt[] | undefined;
        while (this.tryKeyword("catch")) {
          this.ws(true);
          while (this.s[this.i] === "[") {
            this.bracket();
            this.ws(true);
          }
          handler = this.body();
        }
        if (this.tryKeyword("finally")) last = this.body();
        if (!handler && !last) {
          this.ws(true);
          throw this.i >= this.s.length ? new Incomplete() : new PsSyntax("The Try statement is missing its Catch or Finally block.");
        }
        return { t: "try", body, handler, last };
      }
      case "param":
        this.params();
        return { t: "flow", kind: "param" };
      case "return":
      case "break":
      case "continue":
      case "throw":
      case "exit": {
        this.ws();
        const done = this.i >= this.s.length || /[;\n})]/.test(this.s[this.i]);
        return { t: "flow", kind: k, value: done ? undefined : this.stmt() };
      }
    }
    return this.pipeline();
  }

  private pipeline(): Stmt {
    const first = this.element();
    if (first.t === "expr" && /^(var|member|index|cast|array)$/.test(first.e.t)) {
      this.ws();
      const op = this.match(/^(=(?!=)|\+=|-=|\*=|\/=)/)?.[1];
      if (op) {
        this.ws(true);
        if (this.i >= this.s.length) throw new Incomplete();
        return { t: "assign", to: first.e, op, value: this.stmt() };
      }
    }
    const items = [first];
    for (;;) {
      this.ws();
      if (this.s[this.i] !== "|") {
        // 다음 줄이 | 로 시작하는 이어 쓰기
        const m = this.s.slice(this.i).match(/^\s*\n\s*\|/);
        if (!m) break;
        this.i += m[0].length - 1;
      }
      this.i++;
      this.ws(true);
      if (this.i >= this.s.length) throw new Incomplete();
      items.push(this.element());
    }
    return { t: "pipe", items };
  }

  private element(): Pipe {
    const rest = this.s.slice(this.i);
    if (/^(["'$@([{]|[-+!]?(\d|\$|\()|-not\b|-join\b|-split\b|!|,|\.\d)/i.test(rest) && !/^\d+[\w-]*[a-z][\w.-]*/i.test(rest.replace(/^\d+(\.\d+)?(kb|mb|gb|tb)\b/i, ""))) return { t: "expr", e: this.expr() };
    return this.command();
  }

  private command(): Command {
    const from = this.i;
    let name: Expr;
    if (this.eat("&") || /^\.\s/.test(this.s.slice(this.i))) {
      if (this.s[this.i] === ".") this.i++;
      this.ws();
      name = this.primary();
    } else name = this.word();
    const args: Arg[] = [];
    const redirs: Command["redirs"] = [];
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === undefined || /[;\n|)}]/.test(c)) break;
      if (c === "&") {
        this.i++;
        continue;
      }
      const r = this.match(/^([\d*]?)(>>|>)(&\d)?/);
      if (r) {
        this.ws();
        redirs.push({ op: r[1] + r[2], to: r[3] ? null : this.argument() });
        continue;
      }
      if (this.match(/^--%/)) {
        const m = this.match(/^[^\n]*/)!;
        args.push({ value: { t: "str", v: m[0].trim(), bare: true } });
        break;
      }
      const m = this.s.slice(this.i).match(/^[-–]([A-Za-z_?][\w]*)(:?)(?=[\s;|)},$'"(@]|$)/);
      if (m) {
        this.i += m[0].length;
        if (m[2]) {
          this.ws();
          args.push({ param: m[1], value: this.argument() });
        } else args.push({ param: m[1] });
        continue;
      }
      args.push({ value: this.argument() });
    }
    return { t: "cmd", name, args, redirs, src: this.s.slice(from, this.i).trim() };
  }

  /** 인자 하나. 쉼표로 이으면 배열 */
  private argument(): Expr {
    const items = [this.argItem()];
    for (;;) {
      const at = this.i;
      this.ws();
      if (!this.eat(",")) {
        this.i = at;
        break;
      }
      this.ws(true);
      if (this.i >= this.s.length) throw new Incomplete();
      items.push(this.argItem());
    }
    return items.length > 1 ? { t: "array", items } : items[0];
  }
  private argItem(): Expr {
    const c = this.s[this.i];
    const rest = this.s.slice(this.i);
    if (c === "(" || c === "{" || rest.startsWith("@{") || rest.startsWith("@(") || rest.startsWith('@"') || rest.startsWith("@'") || /^@\w/.test(rest)) return this.postfix(this.primary());
    // $x.Name, "문자열" 뒤에 바로 글자가 붙지 않는 경우
    if (c === '"' || c === "'" || c === "$") {
      const at = this.i;
      const e = this.postfix(this.primary());
      const n = this.s[this.i];
      if (n === undefined || WORD_END.test(n) || n === ">") return e;
      this.i = at;
    }
    if (c === "[" && /^\[[\w.[\]]+\](::|[$("'@{])/.test(rest)) return this.expr();
    return this.word();
  }

  /** 따옴표 없는 낱말. 중간에 변수나 따옴표가 섞일 수 있다 */
  private word(): Expr {
    const parts: Expr[] = [];
    let cur = "";
    const flush = () => {
      if (cur) parts.push({ t: "str", v: cur });
      cur = "";
    };
    for (; this.i < this.s.length; ) {
      const c = this.s[this.i];
      if (c === "`") {
        const n = this.s[this.i + 1];
        if (n === undefined || n === "\n" || n === "\r") break;
        cur += ESC[n] ?? n;
        this.i += 2;
      } else if (c === '"') {
        flush();
        parts.push(this.dq());
      } else if (c === "'") {
        cur += this.sq();
      } else if (c === "$" && /^\$[\w({]/.test(this.s.slice(this.i))) {
        flush();
        parts.push(this.dollar(true));
      } else if (WORD_END.test(c)) break;
      else {
        cur += c;
        this.i++;
      }
    }
    flush();
    if (!parts.length) {
      if (this.i >= this.s.length) throw new Incomplete();
      throw new PsSyntax(`Unexpected token '${this.s[this.i]}' in expression or statement.`);
    }
    if (parts.length === 1 && parts[0].t === "str") {
      const v = parts[0].v;
      const m = v.match(/^(-?\d+(?:\.\d+)?)(kb|mb|gb|tb|pb)?$/i);
      if (m) return { t: "num", v: Number(m[1]) * (m[2] ? UNITS[m[2].toLowerCase()] : 1), src: v };
      return { t: "str", v, bare: true };
    }
    return { t: "interp", parts, bare: true };
  }

  private sq(): string {
    let out = "";
    for (this.i++; this.i < this.s.length; this.i++) {
      if (this.s[this.i] !== "'") out += this.s[this.i];
      else if (this.s[this.i + 1] === "'") {
        out += "'";
        this.i++;
      } else {
        this.i++;
        return out;
      }
    }
    throw new Incomplete();
  }
  private dq(): Expr {
    this.i++;
    const parts: Expr[] = [];
    let cur = "";
    for (; this.i < this.s.length; ) {
      const c = this.s[this.i];
      if (c === '"') {
        if (this.s[this.i + 1] !== '"') {
          this.i++;
          return joinParts(parts, cur);
        }
        cur += '"';
        this.i += 2;
      } else if (c === "`") {
        const n = this.s[this.i + 1] ?? "";
        cur += ESC[n] ?? n;
        this.i += 2;
      } else if (c === "$" && /^\$[\w({]/.test(this.s.slice(this.i))) {
        if (cur) parts.push({ t: "str", v: cur });
        cur = "";
        parts.push(this.dollar(false));
      } else {
        cur += c;
        this.i++;
      }
    }
    throw new Incomplete();
  }
  /** $이름, ${이름}, $(…) */
  private dollar(member: boolean): Expr {
    if (this.eat("$(")) return { t: "sub", body: this.stmts(")"), kind: "$(" };
    const m = this.match(/^\$(?:\{([^}]+)\}|((?:env|global|script|local|using):\w+|\w+|\?|\^|\$))/i);
    if (!m) throw new PsSyntax("Variable reference is not valid.");
    let e: Expr = { t: "var", name: (m[1] ?? m[2]).replace(/^(global|script|local|using):/i, "") };
    if (member) while (/^\.[A-Za-z_]\w*/.test(this.s.slice(this.i))) e = { t: "member", of: e, name: { t: "str", v: this.match(/^\.(\w+)/)![1] } };
    return e;
  }

  // ── 식 ────────────────────────────────────────────────────

  expr(min = 0): Expr {
    let a = this.unary();
    for (;;) {
      const at = this.i;
      this.ws();
      const m = this.s.slice(this.i).match(/^(\.\.|[+*/%]|-[A-Za-z]+\b|-)/);
      const op = m?.[1].toLowerCase();
      if (!op || !(op in BINARY) || BINARY[op] <= min) {
        this.i = at;
        break;
      }
      if (/^[+\-*/]=/.test(this.s.slice(this.i))) {
        this.i = at;
        break;
      }
      this.i += op.length;
      this.ws(true);
      if (this.i >= this.s.length) throw new Incomplete();
      a = { t: "bin", op, a, b: this.expr(BINARY[op]) };
    }
    return a;
  }
  private unary(): Expr {
    this.ws();
    const m = this.match(/^(-not\b|!|-join\b|-split\b|-bnot\b|\+\+|--|-(?=[\d$(])|\+(?=[\d$(]))/i);
    if (m) {
      this.ws();
      return { t: "un", op: m[1].toLowerCase().replace("!", "-not"), of: this.unary() };
    }
    if (this.eat(",")) return { t: "array", items: [this.unary()] };
    const first = this.postfix(this.primary());
    const items = [first];
    for (;;) {
      const at = this.i;
      this.ws();
      if (!this.eat(",")) {
        this.i = at;
        break;
      }
      this.ws(true);
      if (this.i >= this.s.length) throw new Incomplete();
      items.push(this.postfix(this.primary()));
    }
    return items.length > 1 ? { t: "array", items } : first;
  }
  private postfix(e: Expr): Expr {
    for (;;) {
      const rest = this.s.slice(this.i);
      if (/^\.[A-Za-z_$"'(]/.test(rest)) {
        this.i++;
        const name: Expr = this.match(/^(?=["'$(])/) ? this.primary() : { t: "str", v: this.match(/^\w+/)![0] };
        e = { t: "member", of: e, name, args: this.s[this.i] === "(" ? this.callArgs() : undefined };
      } else if (/^::\w/.test(rest)) {
        this.i += 2;
        const name = this.match(/^\w+/)![0];
        e = { t: "member", of: e, name: { t: "str", v: name }, args: this.s[this.i] === "(" ? this.callArgs() : undefined, isStatic: true };
      } else if (rest[0] === "[" && e.t !== "str" && e.t !== "num") {
        this.i++;
        this.ws(true);
        const at = this.expr();
        this.need("]");
        e = { t: "index", of: e, at };
      } else if (/^(\+\+|--)/.test(rest) && e.t === "var") {
        this.i += 2;
        return { t: "un", op: `post${rest.slice(0, 2)}`, of: e };
      } else return e;
    }
  }
  private callArgs(): Expr[] {
    this.i++;
    this.ws(true);
    if (this.eat(")")) return [];
    const e = this.expr();
    this.need(")");
    return e.t === "array" ? e.items : [e];
  }
  private primary(): Expr {
    const rest = this.s.slice(this.i);
    if (!rest) throw new Incomplete();
    const here = rest.match(/^@(["'])[ \t\r]*(\n|$)/);
    if (here) {
      const end = rest.indexOf(`\n${here[1]}@`, here[0].length - 1);
      if (end < 0) throw new Incomplete();
      const text = rest.slice(here[0].length, Math.max(end, here[0].length));
      this.i += end + 3;
      if (here[1] === "'") return { t: "str", v: text };
      // 안쪽 큰따옴표는 그대로 두고 변수만 푼다
      return new Parser(`"${text.replace(/"/g, '""')}"`).dq();
    }
    switch (rest[0]) {
      case "'":
        return { t: "str", v: this.sq() };
      case '"':
        return this.dq();
      case "$":
        return this.dollar(false);
      case "(": {
        this.i++;
        return { t: "sub", body: this.stmts(")"), kind: "(" };
      }
      case "@":
        if (this.eat("@(")) return { t: "sub", body: this.stmts(")"), kind: "@(" };
        if (this.eat("@{")) return this.hash();
        if (/^@\w/.test(rest)) {
          this.i++;
          return { t: "un", op: "splat", of: { t: "var", name: this.match(/^\w+/)![0] } };
        }
        break;
      case "{": {
        const from = this.i++;
        this.ws(true);
        const params = this.keyword(/param/) ? this.params() : [];
        const body = this.stmts("}");
        return { t: "block", body, params, src: this.s.slice(from + 1, this.i - 1).trim() };
      }
      case "[": {
        const type = this.bracket();
        const n = this.s.slice(this.i);
        if (/^\s*(?:[$("'@{[\d]|-\d)/.test(n) && !/^\s*::/.test(n)) {
          this.ws();
          return { t: "cast", type: type.toLowerCase(), of: this.postfix(this.primary()) };
        }
        return { t: "type", name: type };
      }
    }
    const n = this.match(/^(0x[\da-f]+|\d+(?:\.\d+)?|\.\d+)(kb|mb|gb|tb|pb)?/i);
    if (n) return { t: "num", v: Number(n[1]) * (n[2] ? UNITS[n[2].toLowerCase()] : 1), src: n[0] };
    throw new PsSyntax(`Unexpected token '${rest.match(/^\S+/)?.[0] ?? rest[0]}' in expression or statement.`);
  }
  private hash(): Expr {
    const pairs: [Expr, Stmt[]][] = [];
    for (;;) {
      this.ws(true);
      while (this.eat(";")) this.ws(true);
      if (this.i >= this.s.length) throw new Incomplete();
      if (this.eat("}")) return { t: "hash", pairs };
      const m = this.match(/^[A-Za-z_][\w-]*/);
      const key: Expr = m ? { t: "str", v: m[0] } : this.primary();
      this.need("=");
      this.ws(true);
      pairs.push([key, [this.stmt()]]);
    }
  }
}

function joinParts(parts: Expr[], cur: string): Expr {
  if (cur || !parts.length) parts.push({ t: "str", v: cur });
  return parts.length === 1 && parts[0].t === "str" ? parts[0] : { t: "interp", parts };
}
