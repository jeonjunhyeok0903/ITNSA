/** PowerShell 값과 화면 출력 */
import type { Param, Stmt } from "./parser";

export type Val = string | number | boolean | null | Val[] | Obj | Block | Secure | Opaque;

export class Obj {
  constructor(
    readonly type: string,
    readonly props: Record<string, Val>,
    /** 표로 보여줄 열 */
    readonly view?: string[],
    /** 채점·파이프라인에서 이 객체를 가리키는 이름 */
    readonly id?: string,
  ) {}
  keyOf = (name: string) => Object.keys(this.props).find((k) => k.toLowerCase() === name.toLowerCase());
  get(name: string): Val {
    const k = this.keyOf(name);
    return k === undefined ? null : this.props[k];
  }
}
export class Block {
  constructor(
    readonly body: Stmt[],
    readonly params: Param[],
    readonly src: string,
  ) {}
}
export class Secure {
  constructor(readonly plain: string) {}
}
/** 시뮬레이터가 실제 값을 만들지 않는 결과. 어떤 식에서 나왔는지만 기억한다 */
export class Opaque {
  constructor(readonly expr: string) {}
}

/** 멈추는 오류. 문장 단위로 잡아 빨간 글씨로 출력한다 */
export class PsError extends Error {
  constructor(
    message: string,
    readonly kind = "NotSpecified",
  ) {
    super(message);
  }
}

export const truthy = (v: Val): boolean => (Array.isArray(v) ? (v.length === 1 ? truthy(v[0]) : v.length > 0) : v !== null && v !== false && v !== 0 && v !== "");
export const list = (v: Val | undefined): Val[] => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
export const unwrap = (v: Val[]): Val => (v.length === 0 ? null : v.length === 1 ? v[0] : v);

/** 문자열로 바꾸기 ("$x" 안에 들어갈 때) */
export function str(v: Val): string {
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (Array.isArray(v)) return v.map(str).join(" ");
  if (v instanceof Obj) return v.id ?? (v.type === "Hashtable" ? "System.Collections.Hashtable" : `@{${Object.entries(v.props).map(([k, x]) => `${k}=${str(x)}`).join("; ")}}`);
  if (v instanceof Block) return v.src;
  if (v instanceof Secure) return "System.Security.SecureString";
  if (v instanceof Opaque) return v.expr;
  return String(v);
}
/** 채점용 표기. 암호는 원문으로, 배열은 쉼표로 */
export function plain(v: Val): string {
  if (v instanceof Secure) return v.plain;
  if (Array.isArray(v)) return v.map(plain).join(", ");
  if (v instanceof Obj && v.type === "Hashtable") return `{${Object.entries(v.props).map(([k, x]) => `${k}=${plain(x)}`).sort().join("; ")}}`;
  if (v instanceof Obj && v.type === "PSCredential") return str(v.get("UserName"));
  return str(v);
}
export const num = (v: Val): number => {
  const m = str(v).trim().match(/^(-?[\d.]+)\s*(kb|mb|gb|tb)?$/i);
  return m ? Number(m[1]) * { "": 1, kb: 2 ** 10, mb: 2 ** 20, gb: 2 ** 30, tb: 2 ** 40 }[(m[2] ?? "").toLowerCase()]! : Number(str(v)) || 0;
};

export const like = (s: string, pattern: string) => new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, ".")}$`, "i").test(s);

// ── 출력 ──────────────────────────────────────────────────────

const width = (s: string) => [...s].reduce((n, c) => n + (/[ᄀ-ᇿ⺀-꓏가-힣＀-｠]/.test(c) ? 2 : 1), 0);
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - width(s)));
const cell = (v: Val) => (Array.isArray(v) ? `{${v.map(str).join(", ")}}` : str(v));

export function table(rows: Obj[], cols: string[]): string {
  const data = rows.map((r) => cols.map((c) => cell(r.get(c))));
  const w = cols.map((c, i) => Math.max(width(c), ...data.map((d) => width(d[i]))));
  const line = (d: string[]) => d.map((x, i) => pad(x, w[i])).join(" ").trimEnd();
  return `\n${line(cols)}\n${line(cols.map((c) => "-".repeat(c.length)))}\n${data.map(line).join("\n")}\n\n`;
}
export function listing(rows: Obj[], cols?: string[]): string {
  return (
    rows
      .map((r) => {
        const ks = cols ?? Object.keys(r.props);
        const w = Math.max(...ks.map(width), 0);
        return `\n${ks.map((k) => `${pad(k, w)} : ${cell(r.get(k))}`).join("\n")}\n`;
      })
      .join("") + "\n"
  );
}
/** 파이프라인 끝에 남은 값을 화면 글자로 */
export function format(vals: Val[]): string {
  let out = "";
  for (let i = 0; i < vals.length; ) {
    const v = vals[i];
    if (!(v instanceof Obj)) {
      if (Array.isArray(v)) out += format(v);
      else if (v !== null) out += str(v) + "\n";
      i++;
      continue;
    }
    if (v.type === "text") {
      out += str(v.get("text"));
      i++;
      continue;
    }
    const same: Obj[] = [];
    for (; i < vals.length; i++) {
      const x = vals[i];
      if (!(x instanceof Obj) || x.type !== v.type) break;
      same.push(x);
    }
    const cols = v.view ?? Object.keys(v.props);
    out += v.type === "Hashtable" ? table(Object.entries(v.props).map(([k, x]) => new Obj("pair", { Name: k, Value: x })), ["Name", "Value"]) : v.view || cols.length <= 4 ? table(same, cols) : listing(same);
  }
  return out;
}
export const text = (s: string) => new Obj("text", { text: s });
