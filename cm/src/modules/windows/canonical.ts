/** 한 줄의 "의미": 별칭·대소문자·매개변수 순서·위치 인자·따옴표 차이를 없앤 표기 */
import { IGNORED } from "./catalog";
import { NATIVE } from "./native";
import { type Command, type Expr, parse, type Pipe, type Stmt } from "./parser";
import type { Ps } from "./runtime";

/** 순서가 상관없는 목록 매개변수 */
const SETS = /^(name|members|fullaccess|changeaccess|readaccess|noaccess|subjects|initiatorids|includegroup|includepattern)$/;
/** 채점과 달리, 한 줄 비교에서는 다시 시작·관리 도구 포함 여부를 구분한다 */
const SKIP = (p: string) => IGNORED.has(p) && !/^(restart|includemanagementtools|passthru|computername|credential|server|norebootoncompletion)$/.test(p);

export function canonicalLine(ps: Ps, line: string): string {
  try {
    return stmts(ps, parse(line));
  } catch {
    return line.trim().replace(/\s+/g, " ").toLowerCase();
  }
}
const stmts = (ps: Ps, l: Stmt[]): string => l.map((s) => stmt(ps, s)).join("; ");

function stmt(ps: Ps, s: Stmt): string {
  switch (s.t) {
    case "pipe": {
      const items = s.items.map((p) => pipe(ps, p));
      // 출력만 버리는 | Out-Null 은 없는 것과 같다
      if (items.length > 1 && items.at(-1) === "out-null") items.pop();
      return items.join(" | ");
    }
    case "assign":
      return ex(ps, s.to) === "$null" ? stmt(ps, s.value) : `${ex(ps, s.to)} ${s.op} ${stmt(ps, s.value)}`;
    case "if":
      return s.arms.map((a) => `if (${stmt(ps, a.cond)}) {${stmts(ps, a.body)}}`).join(" else") + (s.other ? ` else {${stmts(ps, s.other)}}` : "");
    case "foreach":
      return `foreach ($${s.name.toLowerCase()} in ${stmt(ps, s.of)}) {${stmts(ps, s.body)}}`;
    case "for":
      return `for (${[s.init, s.cond, s.step].map((x) => (x ? stmt(ps, x) : "")).join("; ")}) {${stmts(ps, s.body)}}`;
    case "while":
      return `${s.post ? "do" : "while"}${s.until ? "!" : ""} (${stmt(ps, s.cond)}) {${stmts(ps, s.body)}}`;
    case "func":
      return `function ${s.name.toLowerCase()}(${s.params.map((p) => p.name.toLowerCase()).join(",")}) {${stmts(ps, s.body)}}`;
    case "try":
      return `try {${stmts(ps, s.body)}} catch {${stmts(ps, s.handler ?? [])}} finally {${stmts(ps, s.last ?? [])}}`;
    case "flow":
      return `${s.kind} ${s.value ? stmt(ps, s.value) : ""}`.trim();
  }
}
const pipe = (ps: Ps, p: Pipe) => (p.t === "expr" ? ex(ps, p.e) : command(ps, p));

function command(ps: Ps, c: Command): string {
  const tail = c.redirs.map((r) => ` ${r.op} ${r.to ? ex(ps, r.to) : "&1"}`).join("");
  const name = ex(ps, c.name);
  const def = ps.funcs.has(name) ? undefined : ps.lookup(name);
  if (!def) {
    const exe = name.replace(/\.(exe|com)$/, "");
    const args = c.args.map((a) => ("param" in a ? `-${a.param.toLowerCase()}${a.value ? ":" + ex(ps, a.value) : ""}` : ex(ps, a.value)));
    return [exe, ...(exe in NATIVE ? args.map((a) => a.replace(/^-(?=\w$)/, "/")) : args)].join(" ") + tail;
  }
  const named: [string, string][] = [];
  const free: string[] = [];
  const set = (p: string) => (SETS.test(p) && !/^(where|select|sort)/i.test(def.name) ? (e: Expr) => (e.t === "array" ? e.items.map((x) => ex(ps, x)).sort().join(",") : ex(ps, e)) : (e: Expr) => ex(ps, e, SECRET.test(p) || /securestring/i.test(def.name)));
  for (let i = 0; i < c.args.length; i++) {
    const a = c.args[i];
    if (!("param" in a)) {
      free.push("");
      named.push([`#${free.length - 1}`, String(i)]);
      continue;
    }
    let p;
    try {
      p = ps.param(def, a.param);
    } catch {
      p = { name: a.param, flag: !c.args[i + 1] || "param" in c.args[i + 1] };
    }
    const key = p.name.toLowerCase();
    if (a.value) named.push([key, p.flag && /^\$true$/i.test(ex(ps, a.value)) ? "" : set(key)(a.value)]);
    else if (p.flag) named.push([key, ""]);
    else {
      const next = c.args[++i];
      named.push([key, next && !("param" in next) ? set(key)(next.value) : ""]);
    }
  }
  const used = new Set(named.map(([k]) => k));
  const slots = def.params.filter((p) => p.pos >= 0 && !used.has(p.name.toLowerCase())).sort((a, b) => a.pos - b.pos);
  const out = named.map(([k, v]): [string, string] => {
    if (!k.startsWith("#")) return [k, v];
    const p = slots.shift()?.name.toLowerCase() ?? "~";
    return [p, set(p)((c.args[Number(v)] as { value: Expr }).value)];
  });
  return [def.name.toLowerCase(), ...out.filter(([k]) => !SKIP(k)).map(([k, v]) => (v ? `-${k} ${v}` : `-${k}`)).sort()].join(" ") + tail;
}
const SECRET = /password|secret|presharedkey|psk/i;

/** exact면 대소문자를 구분한다 (암호) */
function ex(ps: Ps, e: Expr, exact = false): string {
  const low = (s: string) => (exact ? s : s.toLowerCase());
  switch (e.t) {
    case "str":
      return low(e.v);
    case "num":
      return String(e.v);
    case "interp":
      return e.parts.map((p) => ex(ps, p, exact)).join("");
    case "var":
      return `$${e.name.toLowerCase()}`;
    case "array":
      return e.items.map((x) => ex(ps, x, exact)).join(",");
    case "sub": {
      const s = stmts(ps, e.body);
      // ("글자") 처럼 값 하나만 감싼 괄호는 벗긴다
      const b = e.body[0];
      const single = e.body.length === 1 && b.t === "pipe" && b.items.length === 1 && b.items[0].t === "expr";
      return single && e.kind === "(" ? s : `${e.kind === "@(" ? (single ? "" : "@(") : "("}${s}${e.kind === "@(" && single ? "" : ")"}`;
    }
    case "hash":
      return `@{${e.pairs.map(([k, v]) => `${ex(ps, k)}=${stmts(ps, v)}`).sort().join(";")}}`;
    case "block":
      return `{${stmts(ps, e.body)}}`;
    case "member":
      return `${ex(ps, e.of)}${e.isStatic ? "::" : "."}${ex(ps, e.name)}${e.args ? `(${e.args.map((a) => ex(ps, a, exact)).join(",")})` : ""}`;
    case "index":
      return `${ex(ps, e.of)}[${ex(ps, e.at)}]`;
    case "cast":
      return `[${e.type}]${ex(ps, e.of)}`;
    case "type":
      return `[${e.name.toLowerCase()}]`;
    case "un":
      return `${e.op} ${ex(ps, e.of, exact)}`;
    case "bin":
      return `(${ex(ps, e.a, exact)} ${e.op.replace(/^-[ci](?=(eq|ne|like|match|contains)$)/, "-")} ${ex(ps, e.b, exact)})`;
  }
}

const QUERY_VERB = /^(Get|Test|Find|Show|Measure|Select|Sort|Where|Group|Format|Out|Write|Resolve|Compare|Join|Split|ConvertTo|ConvertFrom)$/;
const QUERY_NATIVE = /^(hostname|whoami|ver|winver|systeminfo|tasklist|ping|tracert|arp|netstat|nslookup|gpupdate|gpresult|dcdiag|klist|nltest|dsquery)$/;
/** 조회만 하는 줄인지 */
export function isQueryLine(ps: Ps, line: string): boolean {
  let l: Stmt[];
  try {
    l = parse(line);
  } catch {
    return false;
  }
  return (
    l.length > 0 &&
    l.every(
      (s) =>
        s.t === "pipe" &&
        s.items.every((p) => {
          if (p.t === "expr") return /^(var|str|num|member)$/.test(p.e.t);
          if (p.redirs.length) return false;
          const n = ex(ps, p.name);
          const def = ps.lookup(n);
          if (def) return (QUERY_VERB.test(def.verb) && !/^(Out-File|Get-Credential|Get-Certificate|ConvertTo-WebApplication)$/.test(def.name)) || /^(Clear-Host|Set-Location|Import-Module|Clear-DnsClientCache)$/.test(def.name);
          const args = p.args.map((a) => ("param" in a ? `-${a.param}` : ex(ps, a.value))).join(" ");
          return QUERY_NATIVE.test(n) || (n === "ipconfig") || (/^(netsh|net)$/.test(n) && /\bshow\b|^(user|share|view|localgroup|start|use)?$/i.test(args));
        }),
    )
  );
}

/** 줄 안에 나오는 모든 명령 */
export function commandsIn(line: string): Command[] {
  const out: Command[] = [];
  const seen = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach(seen);
    const o = x as Record<string, unknown>;
    if (o.t === "cmd") out.push(o as unknown as Command);
    Object.values(o).forEach(seen);
  };
  try {
    seen(parse(line));
  } catch {
    return [];
  }
  return out;
}
