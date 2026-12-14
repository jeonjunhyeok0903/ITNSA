/** PowerShell 실행기: 식 계산, 파이프라인, 매개변수 연결 */
import type { Question, Run } from "@/cm/core/repl";
import { ALIASES, CATALOG, type CmdletDef, needs, PARAM_ALIASES, type ParamDef } from "./catalog";
import { HANDLERS } from "./handlers";
import { NATIVE } from "./native";
import { type Arg, type Command, type Expr, parse, type Stmt } from "./parser";
import type { Win } from "./system";
import { Block, format, like, list, num, Obj, Opaque, plain, PsError, Secure, str, truthy, unwrap, type Val } from "./value";

class Flow extends Error {
  constructor(
    readonly kind: string,
    readonly value: Val[] = [],
  ) {
    super(kind);
  }
}

/** cmdlet 한 번의 호출. 매개변수를 이름으로 꺼내 쓴다 */
export class Call {
  constructor(
    readonly ps: Ps,
    readonly def: CmdletDef,
    readonly bound: Map<string, Val>,
    /** 파이프라인으로 들어온 값 (없으면 undefined) */
    readonly input: Val[] | undefined,
    readonly src: string,
  ) {}
  get sys() {
    return this.ps.sys;
  }
  val = (name: string): Val => this.bound.get(name.toLowerCase()) ?? null;
  has = (name: string) => this.bound.has(name.toLowerCase());
  s = (name: string) => plain(this.val(name));
  list = (name: string) => list(this.val(name)).map(plain);
  on = (name: string) => this.has(name) && truthy(this.val(name)) && !/^(false|0)$/i.test(str(this.val(name)));
  set(name: string, v: Val) {
    this.bound.set(name.toLowerCase(), v);
  }
  /** 실제로 입력된 매개변수 [이름, 값] */
  params(): [string, Val][] {
    return [...this.bound].map(([k, v]) => [this.def.params.find((p) => p.name.toLowerCase() === k)?.name ?? k, v]);
  }
  fail(message: string, kind?: string): never {
    throw new PsError(`${this.def.name} : ${message}`, kind);
  }
}
export type Handler = (c: Call) => Run<Val[] | void> | Val[] | void;

export class Ps {
  vars = new Map<string, Val>();
  funcs = new Map<string, Extract<Stmt, { t: "func" }>>();
  history: string[] = [];
  /** 정답에서 배운 cmdlet·매개변수 */
  learned = new Map<string, CmdletDef>();
  /** 역할 없이도 쓰게 허용한 cmdlet */
  unlocked = new Set<string>();
  natives = new Set<string>();
  erred = false;

  constructor(
    readonly sys: Win,
    readonly print: (s: string) => void,
  ) {}

  *ask(q: Question): Run<string> {
    return yield q;
  }
  error(e: PsError, src: string) {
    this.erred = true;
    const line = src.split("\n")[0].slice(0, 100);
    this.print(`${e.message}\nAt line:1 char:1\n+ ${line}\n+ ${"~".repeat(Math.min(line.length, 60))}\n    + CategoryInfo          : ${e.kind}: (:) [], Exception\n    + FullyQualifiedErrorId : ${e.kind}\n\n`);
  }

  /** 맨 바깥에서 한 번 입력한 내용 실행 */
  *top(stmts: Stmt[], src: string): Run<void> {
    try {
      yield* this.each(stmts, (v) => this.print(format(v)), src);
    } catch (e) {
      if (!(e instanceof Flow)) throw e;
      if (e.kind === "throw") this.error(new PsError(plain(unwrap(e.value)), "OperationStopped"), src);
      else this.print(format(e.value));
    }
  }
  private *each(stmts: Stmt[], sink: (v: Val[]) => void, src = ""): Run<void> {
    for (const s of stmts) {
      try {
        sink(yield* this.stmt(s, sink));
      } catch (e) {
        if (!(e instanceof PsError) || this.trying) throw e;
        this.error(e, src || (s.t === "pipe" && s.items[0].t === "cmd" ? s.items[0].src : ""));
      }
    }
  }
  private trying = 0;
  *body(stmts: Stmt[]): Run<Val[]> {
    const out: Val[] = [];
    yield* this.each(stmts, (v) => void out.push(...v));
    return out;
  }
  *block(b: Block, args: Val[] = [], it?: Val): Run<Val[]> {
    const saved = this.vars.get("_");
    if (it !== undefined) this.vars.set("_", it);
    b.params.forEach((p, i) => this.vars.set(p.name.toLowerCase(), args[i] ?? null));
    if (args.length) this.vars.set("args", args);
    try {
      return yield* this.body(b.body);
    } finally {
      if (it !== undefined) this.vars.set("_", saved ?? null);
    }
  }

  *stmt(s: Stmt, sink?: (v: Val[]) => void): Run<Val[]> {
    switch (s.t) {
      case "pipe":
        return yield* this.pipe(s);
      case "assign": {
        const v = unwrap(yield* this.stmt(s.value));
        if (s.op === "=") yield* this.assign(s.to, v);
        else yield* this.assign(s.to, binary(s.op[0], yield* this.ev(s.to), v));
        return [];
      }
      case "if":
        for (const a of s.arms) if (truthy(unwrap(yield* this.stmt(a.cond)))) return yield* this.body(a.body);
        return s.other ? yield* this.body(s.other) : [];
      case "foreach": {
        const out: Val[] = [];
        for (const v of yield* this.stmt(s.of)) {
          this.vars.set(s.name.toLowerCase(), v);
          if (!(yield* this.loop(s.body, out))) break;
        }
        return out;
      }
      case "for": {
        const out: Val[] = [];
        if (s.init) yield* this.stmt(s.init);
        for (let i = 0; i < 100000 && (!s.cond || truthy(unwrap(yield* this.stmt(s.cond)))); i++) {
          if (!(yield* this.loop(s.body, out))) break;
          if (s.step) yield* this.stmt(s.step);
        }
        return out;
      }
      case "while": {
        const out: Val[] = [];
        for (let i = 0; i < 100000; i++) {
          if (!(s.post && i === 0) && truthy(unwrap(yield* this.stmt(s.cond))) === !!s.until) break;
          if (!(yield* this.loop(s.body, out))) break;
        }
        return out;
      }
      case "func":
        this.funcs.set(s.name.toLowerCase(), s);
        return [];
      case "try": {
        let out: Val[] = [];
        this.trying++;
        try {
          out = yield* this.body(s.body);
          this.trying--;
        } catch (e) {
          this.trying--;
          if (!(e instanceof PsError) && !(e instanceof Flow && e.kind === "throw")) throw e;
          this.vars.set("_", new Obj("ErrorRecord", { Exception: new Obj("Exception", { Message: e instanceof Flow ? plain(unwrap(e.value)) : e.message }) }, undefined, e.message));
          if (s.handler) out = yield* this.body(s.handler);
        }
        if (s.last) out.push(...(yield* this.body(s.last)));
        return out;
      }
      case "flow": {
        if (s.kind === "param") return [];
        const v = s.value ? yield* this.stmt(s.value) : [];
        sink?.([]);
        throw new Flow(s.kind, v);
      }
    }
  }
  /** 반복문 몸통 한 번. break를 만나면 false */
  private *loop(body: Stmt[], out: Val[]): Run<boolean> {
    try {
      out.push(...(yield* this.body(body)));
    } catch (e) {
      if (e instanceof Flow && e.kind === "break") return false;
      if (!(e instanceof Flow && e.kind === "continue")) throw e;
    }
    return true;
  }
  private *assign(to: Expr, v: Val): Run<void> {
    if (to.t === "cast") return yield* this.assign(to.of, v);
    if (to.t === "var") this.vars.set(to.name.toLowerCase(), v);
    else if (to.t === "array") to.items.forEach((x, i) => x.t === "var" && this.vars.set(x.name.toLowerCase(), list(v)[i] ?? null));
    else if (to.t === "member" || to.t === "index") {
      const o = yield* this.ev(to.of);
      const k = str(yield* this.ev(to.t === "member" ? to.name : to.at));
      if (o instanceof Obj) {
        o.props[o.keyOf(k) ?? k] = v;
        // $g.AutoFailbackType = 1 처럼 실제 설정을 바꾸는 대입
        if (o.type !== "Hashtable" && o.type !== "PSObject") this.sys.record("속성 변경", `${str(o)}.${k} = ${plain(v)}`);
      } else if (Array.isArray(o)) o[Number(k)] = v;
      else if (o instanceof Opaque) this.sys.record("속성 변경", `${o.expr}.${k} = ${plain(v)}`);
    }
  }

  *pipe(s: Extract<Stmt, { t: "pipe" }>): Run<Val[]> {
    let cur: Val[] | undefined;
    for (const it of s.items) {
      if (it.t === "expr") {
        const v = yield* this.ev(it.e);
        cur = Array.isArray(v) ? v : v === null ? [] : [v];
      } else cur = yield* this.command(it, cur);
    }
    return cur ?? [];
  }

  // ── 명령 ──────────────────────────────────────────────────

  lookup(name: string): CmdletDef | undefined {
    const n = (ALIASES[name.toLowerCase()] ?? name).toLowerCase();
    return this.learned.get(n) ?? CATALOG.get(n);
  }
  /** 필요한 역할이 없어서 쓸 수 없는지 */
  locked(def: CmdletDef): boolean {
    const need = needs(def.name);
    return !!need && !this.unlocked.has(def.name.toLowerCase()) && !need.some((f) => this.sys.features.has(f.toLowerCase()));
  }
  knows(name: string): boolean {
    const n = name.toLowerCase().replace(/\.(exe|msc)$/, "");
    const def = this.lookup(n);
    return def ? !this.locked(def) : this.funcs.has(n) || n in NATIVE || this.natives.has(n);
  }

  *command(c: Command, input?: Val[]): Run<Val[]> {
    const head = yield* this.ev(c.name);
    let out: Val[];
    if (head instanceof Block) out = yield* this.invoke(head, yield* this.values(c.args), input);
    else out = yield* this.byName(str(head), c, input);
    for (const r of c.redirs) {
      if (!r.to) continue;
      const to = yield* this.ev(r.to);
      if (r.op.startsWith("2")) continue;
      if (to !== null) this.sys.write(this.sys.path(str(to)), format(out), r.op.endsWith(">>"));
      out = [];
    }
    return out;
  }
  private *values(args: Arg[]): Run<Val[]> {
    const out: Val[] = [];
    for (const a of args) if (a.value) out.push(yield* this.ev(a.value));
    return out;
  }
  private *invoke(b: Block, args: Val[], input?: Val[]): Run<Val[]> {
    if (input) this.vars.set("input", input);
    try {
      return yield* this.block(b, args);
    } catch (e) {
      if (e instanceof Flow && e.kind === "return") return e.value;
      throw e;
    }
  }

  *byName(name: string, c: Command, input?: Val[]): Run<Val[]> {
    const low = name.toLowerCase();
    const fn = this.funcs.get(low);
    if (fn) {
      const args: Val[] = [];
      const named = new Map<string, Val>();
      for (let i = 0; i < c.args.length; i++) {
        const a = c.args[i];
        if (!("param" in a)) {
          args.push(yield* this.ev(a.value));
          continue;
        }
        const next = c.args[i + 1];
        named.set(a.param.toLowerCase(), a.value ? yield* this.ev(a.value) : next && !("param" in next) ? yield* this.ev((i++, next.value)) : true);
      }
      const saved = new Map(this.vars);
      const free = fn.params.filter((p) => !named.has(p.name.toLowerCase()));
      for (const p of fn.params) this.vars.set(p.name.toLowerCase(), named.get(p.name.toLowerCase()) ?? args[free.indexOf(p)] ?? (p.def ? yield* this.ev(p.def) : null));
      this.vars.set("args", args.slice(free.length));
      try {
        return yield* this.invoke(new Block(fn.body, [], ""), [], input);
      } finally {
        this.vars = saved;
      }
    }
    const def = this.lookup(low);
    if (def && !this.locked(def)) return yield* this.cmdlet(def, c, input);
    const exe = low.replace(/^.*[\\/]/, "").replace(/\.(exe|com|msc|cmd)$/, "");
    if (exe in NATIVE || this.natives.has(exe)) {
      const args: string[] = [];
      for (const a of c.args) {
        if ("param" in a) args.push(`-${a.param}${a.value ? ":" + str(yield* this.ev(a.value)) : ""}`);
        else args.push(list(yield* this.ev(a.value)).map(str).join(","));
      }
      const run = NATIVE[exe];
      const call = { ps: this, sys: this.sys, name: exe, args, input, print: this.print };
      const r = run ? run(call) : this.sys.record("실행한 명령", [exe, ...args].join(" "));
      const v = r && typeof r === "object" && "next" in r ? yield* r : r;
      return v ?? [];
    }
    if (/\.ps1$/i.test(low)) {
      const src = this.sys.read(this.sys.path(name));
      if (src !== null) return yield* this.body(parse(src));
    }
    throw new PsError(
      `${name} : The term '${name}' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was included, verify that the path is correct and try again.${def ? `\n(필요한 역할이 설치되지 않았습니다: ${needs(def.name)!.slice(0, 2).join(" 또는 ")})` : ""}`,
      "ObjectNotFound",
    );
  }

  /** 줄여 쓴 매개변수 이름을 찾는다 */
  param(def: CmdletDef, name: string): ParamDef {
    const n = name.toLowerCase();
    const exact = def.params.find((p) => p.name.toLowerCase() === n);
    if (exact) return exact;
    const ali = PARAM_ALIASES[n]?.toLowerCase();
    const byAlias = ali && def.params.find((p) => p.name.toLowerCase() === ali);
    if (byAlias) return byAlias;
    const hits = def.params.filter((p) => p.name.toLowerCase().startsWith(n));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw new PsError(`${def.name} : Parameter cannot be processed because the parameter name '${name}' is ambiguous. Possible matches include: ${hits.map((h) => "-" + h.name).join(" ")}.`, "InvalidArgument");
    throw new PsError(`${def.name} : A parameter cannot be found that matches parameter name '${name}'.`, "InvalidArgument");
  }

  *cmdlet(def: CmdletDef, c: Command, input?: Val[]): Run<Val[]> {
    const bound = new Map<string, Val>();
    const free: Val[] = [];
    const put = (p: ParamDef, v: Val) => {
      if (bound.has(p.name.toLowerCase())) throw new PsError(`${def.name} : Cannot bind parameter because parameter '${p.name}' is specified more than once.`, "InvalidArgument");
      bound.set(p.name.toLowerCase(), v);
    };
    for (let i = 0; i < c.args.length; i++) {
      const a = c.args[i];
      if ("param" in a) {
        const p = this.param(def, a.param);
        if (a.value) put(p, yield* this.ev(a.value));
        else if (p.flag) put(p, true);
        else {
          const next = c.args[++i];
          if (!next || "param" in next) throw new PsError(`${def.name} : Missing an argument for parameter '${p.name}'. Specify a parameter of type 'System.String' and try again.`, "InvalidArgument");
          put(p, yield* this.ev(next.value));
        }
      } else if (a.value.t === "un" && a.value.op === "splat") {
        const h = yield* this.ev(a.value.of);
        if (h instanceof Obj) for (const [k, v] of Object.entries(h.props)) put(this.param(def, k), v);
      } else free.push(yield* this.ev(a.value));
    }
    const slots = def.params.filter((p) => p.pos >= 0 && !bound.has(p.name.toLowerCase())).sort((a, b) => a.pos - b.pos);
    for (const v of free) {
      const p = slots.shift();
      if (!p) {
        if (def.name === "Write-Host" || def.name === "Write-Output") {
          const k = def.params[0].name.toLowerCase();
          bound.set(k, [...list(bound.get(k)), v]);
          continue;
        }
        throw new PsError(`${def.name} : A positional parameter cannot be found that accepts argument '${str(v)}'.`, "InvalidArgument");
      }
      bound.set(p.name.toLowerCase(), v);
    }
    const silent = /^(silentlycontinue|ignore|0)$/i.test(str(bound.get("erroraction") ?? ""));
    const handler = HANDLERS[def.name.toLowerCase()];
    try {
      // 파이프라인을 통째로 받는 cmdlet
      if (!input || WHOLE.test(def.name)) return yield* this.call(def, bound, input, c.src, handler);
      const out: Val[] = [];
      for (const v of input) out.push(...(yield* this.call(def, this.fromPipe(def, bound, v), [v], c.src, handler)));
      return out;
    } catch (e) {
      if (e instanceof PsError && silent) return [];
      throw e;
    }
  }
  /** 파이프라인 값을 ^ 표시가 있는 매개변수에 연결한다 */
  private fromPipe(def: CmdletDef, bound: Map<string, Val>, v: Val): Map<string, Val> {
    const b = new Map(bound);
    const open = def.params.filter((p) => p.pipe && !b.has(p.name.toLowerCase()));
    if (v instanceof Obj) {
      let hit = false;
      for (const p of open) {
        const k = v.keyOf(p.name);
        if (k) {
          b.set(p.name.toLowerCase(), v.props[k]);
          hit = true;
        }
      }
      if (hit) return b;
      if (v.type === "Hashtable" || v.type === "PSObject") return b;
    }
    if (open[0] && !b.has(open[0].name.toLowerCase())) b.set(open[0].name.toLowerCase(), v);
    return b;
  }
  private *call(def: CmdletDef, bound: Map<string, Val>, input: Val[] | undefined, src: string, handler?: Handler): Run<Val[]> {
    const missing = def.params.filter((p) => p.must && !bound.has(p.name.toLowerCase()) && !p.flag);
    if (missing.length) {
      this.print(`\ncmdlet ${def.name} at command pipeline position 1\nSupply values for the following parameters:\n`);
      for (const p of missing) {
        const hidden = /password/i.test(p.name);
        const v = yield* this.ask({ prompt: `${p.name}: `, hidden, accepts: ANSWER, def: hidden ? "Skill39**" : "" });
        if (!v) throw new PsError(`${def.name} : Cannot bind argument to parameter '${p.name}' because it is an empty string.`, "InvalidData");
        if (hidden && (yield* this.ask({ prompt: `Confirm ${p.name}: `, hidden, accepts: ANSWER, def: v })) !== v) throw new PsError(`${def.name} : The passwords do not match.`, "InvalidData");
        bound.set(p.name.toLowerCase(), hidden ? new Secure(v) : v);
      }
    }
    const call = new Call(this, def, bound, input, src);
    const r = handler ? handler(call) : this.sys.generic(call);
    const out = r && "next" in r ? yield* r : r;
    return out ?? [];
  }

  // ── 식 ────────────────────────────────────────────────────

  variable(name: string): Val {
    const n = name.toLowerCase();
    if (n === "true") return true;
    if (n === "false") return false;
    if (n === "null") return null;
    if (n === "pwd") return this.sys.cwd;
    if (n === "home") return "C:\\Users\\Administrator";
    if (n === "psversiontable") return new Obj("Hashtable", { PSVersion: "5.1.26100.1", PSEdition: "Desktop" });
    if (n.startsWith("env:")) return this.sys.env(n.slice(4));
    return this.vars.get(n) ?? null;
  }
  *ev(e: Expr): Run<Val> {
    switch (e.t) {
      case "str":
        return e.v;
      case "num":
        return e.v;
      case "interp": {
        let s = "";
        for (const p of e.parts) s += str(yield* this.ev(p));
        return s;
      }
      case "var":
        return this.variable(e.name);
      case "array": {
        const out: Val[] = [];
        for (const x of e.items) out.push(yield* this.ev(x));
        return out;
      }
      case "sub": {
        const v = yield* this.body(e.body);
        return e.kind === "@(" ? v : unwrap(v);
      }
      case "hash": {
        const o: Record<string, Val> = {};
        for (const [k, v] of e.pairs) o[str(yield* this.ev(k))] = unwrap(yield* this.body(v));
        return new Obj("Hashtable", o);
      }
      case "block":
        return new Block(e.body, e.params, e.src);
      case "type":
        return new Opaque(`[${e.name}]`);
      case "cast": {
        const v = yield* this.ev(e.of);
        if (/^(int|int32|int64|long|double|decimal)$/.test(e.type)) return e.type.startsWith("d") ? num(v) : Math.round(num(v));
        if (e.type === "string") return str(v);
        if (e.type === "bool") return truthy(v);
        if (/^(array|string\[\]|object\[\])$/.test(e.type)) return list(v);
        if (e.type === "pscustomobject" && v instanceof Obj) return new Obj("PSObject", v.props);
        return v;
      }
      case "un": {
        if (e.op === "splat") return yield* this.ev(e.of);
        const v = yield* this.ev(e.of);
        if (e.op === "-not") return !truthy(v);
        if (e.op === "-join") return list(v).map(str).join("");
        if (e.op === "-split") return str(v).trim().split(/\s+/);
        if (e.op === "-") return -num(v);
        if (/\+\+|--/.test(e.op)) {
          yield* this.assign(e.of, num(v) + (e.op.includes("+") ? 1 : -1));
          return null;
        }
        return v;
      }
      case "bin": {
        const a = yield* this.ev(e.a);
        if (e.op === "-and" && !truthy(a)) return false;
        if (e.op === "-or" && truthy(a)) return true;
        return binary(e.op, a, yield* this.ev(e.b));
      }
      case "index": {
        const o = yield* this.ev(e.of);
        const at = yield* this.ev(e.at);
        if (o instanceof Obj) return o.get(str(at));
        if (o instanceof Opaque) return new Opaque(`${o.expr}[${str(at)}]`);
        const arr: Val[] = Array.isArray(o) ? o : typeof o === "string" ? [...o] : [o];
        const pick = (i: number) => arr[i < 0 ? arr.length + i : i] ?? null;
        return Array.isArray(at) ? at.map((i) => pick(num(i))) : pick(num(at));
      }
      case "member": {
        const o = yield* this.ev(e.of);
        const name = str(yield* this.ev(e.name));
        if (!e.args) return this.member(o, name);
        const args: Val[] = [];
        for (const a of e.args) args.push(yield* this.ev(a));
        return this.method(o, name, args);
      }
    }
  }
  private member(o: Val, name: string): Val {
    const n = name.toLowerCase();
    if (o instanceof Obj) {
      const v = o.get(name);
      if (v !== null || o.keyOf(name)) return v;
      if (n === "count") return o.type === "Hashtable" ? Object.keys(o.props).length : 1;
      if (n === "keys") return Object.keys(o.props);
      if (n === "values") return Object.values(o.props);
      return null;
    }
    if (o instanceof Opaque) return new Opaque(`${o.expr}.${name}`);
    if (n === "count" || (n === "length" && Array.isArray(o))) return list(o).length;
    if (n === "length") return str(o).length;
    if (Array.isArray(o)) return o.map((x) => this.member(x, name));
    return null;
  }
  private method(o: Val, name: string, args: Val[]): Val {
    const n = name.toLowerCase();
    if (typeof o === "string" || typeof o === "number") {
      const s = String(o);
      const [a, b] = args.map(str);
      switch (n) {
        case "tolower": return s.toLowerCase();
        case "toupper": return s.toUpperCase();
        case "trim": return s.trim();
        case "replace": return s.split(a).join(b);
        case "split": return s.split(a);
        case "substring": return s.slice(num(args[0]), args[1] === undefined ? undefined : num(args[0]) + num(args[1]));
        case "startswith": return s.startsWith(a);
        case "endswith": return s.endsWith(a);
        case "contains": return s.includes(a);
        case "padleft": return s.padStart(num(args[0]), b || " ");
        case "padright": return s.padEnd(num(args[0]), b || " ");
        case "tostring": return typeof o === "number" && /^[Dd]\d+$/.test(a ?? "") ? s.padStart(Number(a.slice(1)), "0") : typeof o === "number" && /^0+$/.test(a ?? "") ? s.padStart(a.length, "0") : s;
      }
    }
    if (o instanceof Obj) {
      if (n === "getenumerator") return Object.entries(o.props).map(([k, v]) => new Obj("DictionaryEntry", { Key: k, Value: v, Name: k }));
      if (n === "containskey") return !!o.keyOf(str(args[0]));
      if (n === "clone") return new Obj(o.type, { ...o.props }, o.view, o.id);
      if (n === "add" && o.type === "Hashtable") {
        o.props[str(args[0])] = args[1];
        return null;
      }
      if (n === "tostring") return str(o);
    }
    const expr = `${str(o)}.${name}(${args.map(plain).join(", ")})`;
    if (o === null) throw new PsError("You cannot call a method on a null-valued expression.", "InvalidOperation");
    // 정적 메서드·날짜 계산은 값만 만들고, 나머지는 설정을 바꾸는 것으로 보고 기록한다
    if (!(o instanceof Opaque) && !(o instanceof Obj && /^(DateTime|Exception|ErrorRecord)$/.test(o.type)) && !/^(get|to|new|is)/.test(n)) this.sys.record("메서드 호출", expr);
    else if (o instanceof Opaque && !o.expr.startsWith("[") && !/^(get|to|is|add(hours|days|minutes))/.test(n)) this.sys.record("메서드 호출", expr);
    return new Opaque(expr);
  }
}
/** 질문의 답으로 볼 수 있는 입력 (다음 cmdlet이 아닌 것) */
export const ANSWER = /^(?![A-Za-z]+-[A-Za-z]{2,}\b)\S+$/;
/** 한 객체씩이 아니라 들어온 값 전체를 한 번에 다루는 cmdlet */
const WHOLE = /^(Where|ForEach|Select|Sort|Group|Measure)-Object$|^Format-|^Out-|^(Set|Add)-Content$|^Export-Csv$|^Get-Member$|^Invoke-Command$/;

function compare(a: Val, b: Val): number {
  if (typeof a === "number" || typeof b === "number") return num(a) - num(b);
  const [x, y] = [str(a).toLowerCase(), str(b).toLowerCase()];
  return x < y ? -1 : x > y ? 1 : 0;
}
export function binary(op: string, a: Val, b: Val): Val {
  const name = op.replace(/^-[ci](?=(eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|notcontains|in|notin|replace|split)$)/, "-");
  // 왼쪽이 배열이면 비교 연산은 걸러내기
  if (Array.isArray(a) && /^-(eq|ne|gt|ge|lt|le|like|notlike|match|notmatch)$/.test(name)) return a.filter((x) => truthy(binary(name, x, b)));
  if ((a instanceof Opaque || b instanceof Opaque) && /^-(eq|like|match|contains|gt|ge|lt|le)$/.test(name)) return true;
  switch (name) {
    case "+":
      if (Array.isArray(a)) return [...a, ...list(b)];
      if (a instanceof Obj && b instanceof Obj) return new Obj(a.type, { ...a.props, ...b.props });
      return typeof a === "number" || (a === null && typeof b === "number") ? num(a) + num(b) : str(a) + str(b);
    case "-": return num(a) - num(b);
    case "*": return typeof a === "string" ? a.repeat(num(b)) : num(a) * num(b);
    case "/": return num(a) / num(b);
    case "%": return num(a) % num(b);
    case "..": {
      const [x, y] = [num(a), num(b)];
      return Array.from({ length: Math.abs(y - x) + 1 }, (_, i) => (x <= y ? x + i : x - i));
    }
    case "-eq": return compare(a, b) === 0;
    case "-ne": return compare(a, b) !== 0;
    case "-gt": return compare(a, b) > 0;
    case "-ge": return compare(a, b) >= 0;
    case "-lt": return compare(a, b) < 0;
    case "-le": return compare(a, b) <= 0;
    case "-like": return like(str(a), str(b));
    case "-notlike": return !like(str(a), str(b));
    case "-match": return new RegExp(str(b), "i").test(str(a));
    case "-notmatch": return !new RegExp(str(b), "i").test(str(a));
    case "-contains": return list(a).some((x) => compare(x, b) === 0);
    case "-notcontains": return !list(a).some((x) => compare(x, b) === 0);
    case "-in": return list(b).some((x) => compare(x, a) === 0);
    case "-notin": return !list(b).some((x) => compare(x, a) === 0);
    case "-and": return truthy(a) && truthy(b);
    case "-or": return truthy(a) || truthy(b);
    case "-xor": return truthy(a) !== truthy(b);
    case "-replace": {
      const [re, to = ""] = list(b).map(str);
      return str(a).replace(new RegExp(re, "gi"), to);
    }
    case "-split": return str(a).split(new RegExp(str(b), "i"));
    case "-join": return list(a).map(str).join(str(b));
    case "-f": {
      const args = list(b);
      return str(a).replace(/\{(\d+)(?::([^}]+))?\}/g, (_, i, f) => {
        const v = args[Number(i)] ?? null;
        if (/^[Dd]\d+$/.test(f ?? "")) return str(v).padStart(Number(f.slice(1)), "0");
        if (/^0+$/.test(f ?? "")) return str(v).padStart(f.length, "0");
        if (/^[NnFf]\d*$/.test(f ?? "")) return num(v).toFixed(Number(f.slice(1) || 2));
        return str(v);
      });
    }
    case "-is": case "-isnot": case "-as": return name === "-as" ? a : true;
    case "-band": return num(a) & num(b);
    case "-bor": return num(a) | num(b);
  }
  return null;
}
