/**
 * IOS 명령 문법 엔진.
 *
 * 명령은 짧은 패턴 문자열로 정의한다:
 *   "ip address # <ip> <mask> [secondary]"
 *   "switchport mode # { access | trunk | dynamic { auto | desirable } }"
 *
 *   단어         키워드 (고유하게 구분되면 약어 허용)
 *   <type:이름>  값. num은 <num:1-4094>처럼 범위를 쓴다
 *   [ … ]        생략 가능     { a | b }  택일     { a | b }*  0번 이상     <word>+  1번 이상
 *   #            여기까지가 "같은 설정"의 식별자. 다시 입력하면 값이 바뀐다 (없으면 줄 전체)
 */

export type ParamType =
  | "ip" | "num" | "word" | "line" | "if" | "ifrange" | "mac" | "vlans" | "prefix" | "ip6" | "ip6prefix" | "asn" | "time" | "ifonly";

interface Edge {
  kw?: string;
  param?: ParamType;
  label: string;
  lo: number;
  hi: number;
  to: GNode;
}
interface GNode {
  edges: Edge[];
  eps: { to: GNode; mark?: boolean }[];
  accept?: unknown;
}
const node = (): GNode => ({ edges: [], eps: [] });

type Ast =
  | { t: "kw"; text: string }
  | { t: "param"; type: ParamType; label: string; lo: number; hi: number; many: boolean }
  | { t: "seq"; items: Ast[] }
  | { t: "opt"; body: Ast }
  | { t: "alt"; options: Ast[]; loop: boolean }
  | { t: "mark" };

const LABEL: Record<ParamType, string> = {
  ip: "A.B.C.D", num: "<0-4294967295>", word: "WORD", line: "LINE", if: "IFNAME", ifonly: "IFNAME", ifrange: "IFNAME", mac: "H.H.H",
  vlans: "WORD", prefix: "A.B.C.D/nn", ip6: "X:X:X:X::X", ip6prefix: "X:X:X:X::X/<0-128>", asn: "<1-4294967295>", time: "hh:mm:ss",
};

const ALT_END = ["|", "}", "}*"];
function parsePattern(src: string): Ast {
  const toks = src.match(/<[^>]+>\+?|\}\*|[{}[\]|#]|[^\s{}[\]|<>]+/g) ?? [];
  let i = 0;
  const seq = (end: string[]): Ast => {
    const items: Ast[] = [];
    while (i < toks.length && !end.includes(toks[i])) {
      const t = toks[i++];
      if (t === "[") {
        items.push({ t: "opt", body: seq(["]"]) });
        i++;
      } else if (t === "{") {
        const options = [seq(ALT_END)];
        while (toks[i] === "|") {
          i++;
          options.push(seq(ALT_END));
        }
        items.push({ t: "alt", options, loop: toks[i++] === "}*" });
      } else if (t === "#") items.push({ t: "mark" });
      else if (t[0] === "<") {
        const many = t.endsWith("+");
        const [type, label = ""] = t.slice(1, many ? -2 : -1).split(/:(.*)/s);
        const r = type === "num" ? label.match(/^(\d+)-(\d+)/) : null;
        items.push({
          t: "param", type: type as ParamType, many,
          label: r ? `<${r[1]}-${r[2]}>` : label || LABEL[type as ParamType],
          lo: r ? +r[1] : 0, hi: r ? +r[2] : 4294967295,
        });
      } else items.push({ t: "kw", text: t });
    }
    return { t: "seq", items };
  };
  return seq([]);
}

/** a를 지나 end로 가는 시작 노드를 만든다 */
function build(a: Ast, end: GNode): GNode {
  switch (a.t) {
    case "kw":
      return { edges: [{ kw: a.text, label: a.text, lo: 0, hi: 0, to: end }], eps: [] };
    case "param": {
      const after = a.many ? node() : end;
      const start: GNode = { edges: [{ param: a.type, label: a.label, lo: a.lo, hi: a.hi, to: after }], eps: [] };
      if (a.many) after.eps.push({ to: end }, { to: start });
      return start;
    }
    case "seq":
      return a.items.reduceRight((next, item) => build(item, next), end);
    case "opt":
      return { edges: [], eps: [{ to: build(a.body, end) }, { to: end }] };
    case "alt": {
      if (!a.loop) return { edges: [], eps: a.options.map((o) => ({ to: build(o, end) })) };
      const hub = node();
      hub.eps = [{ to: end }, ...a.options.map((o) => ({ to: build(o, hub) }))];
      return hub;
    }
    case "mark":
      return { edges: [], eps: [{ to: end, mark: true }] };
  }
}

export interface Token {
  text: string;
  col: number;
}
export function tokenize(line: string): Token[] {
  return [...line.matchAll(/\S+/g)].map((m) => ({ text: m[0], col: m.index }));
}

/** 값 해석에 필요한 장비 정보 */
export interface MatchContext {
  /** 인터페이스 이름 정규화. 없는 인터페이스면 null */
  ifName(text: string): string | null;
  /** 자동완성·도움말에 보여줄 인터페이스 종류 */
  ifTypes: string[];
}

interface State {
  at: GNode;
  canon: string[];
  mark: number;
}

function closure(states: State[]): State[] {
  const out: State[] = [];
  const seen = new Map<GNode, State>();
  const visit = (s: State) => {
    if (seen.has(s.at)) return;
    seen.set(s.at, s);
    out.push(s);
    for (const e of s.at.eps) visit({ at: e.to, canon: s.canon, mark: e.mark ? s.canon.length : s.mark });
  };
  states.forEach(visit);
  return out;
}

const isIp = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split(".").every((o) => +o <= 255);

export function normalizeIp6(s: string): string | null {
  if (!/^[0-9a-f:.]+$/i.test(s) || !s.includes(":") || /:::/.test(s) || (s.match(/::/g)?.length ?? 0) > 1) return null;
  const [l, r] = s.toUpperCase().split("::");
  const left = l ? l.split(":") : [];
  const right = r ? r.split(":") : [];
  const fill = 8 - left.length - right.length;
  if (s.includes("::") ? fill < 1 : fill !== 0) return null;
  const all = [...left, ...Array<string>(s.includes("::") ? fill : 0).fill("0"), ...right];
  if (all.some((h) => !/^[0-9A-F]{1,4}$/.test(h))) return null;
  const n = all.map((h) => h.replace(/^0+(?=.)/, ""));
  let best = [-1, 0];
  for (let i = 0; i < 8; i++) {
    let j = i;
    while (j < 8 && n[j] === "0") j++;
    if (j - i > best[1] && j - i > 1) best = [i, j - i];
  }
  return best[0] < 0 ? n.join(":") : `${n.slice(0, best[0]).join(":")}::${n.slice(best[0] + best[1]).join(":")}`;
}

export function expandVlans(s: string): number[] {
  const set = new Set<number>();
  for (const part of s.split(",")) {
    const [a, b = a] = part.split("-").map(Number);
    for (let v = a; v <= b && v <= 4094; v++) set.add(v);
  }
  return [...set].sort((a, b) => a - b);
}
export function formatVlans(list: number[]): string {
  const out: string[] = [];
  const v = [...new Set(list)].sort((a, b) => a - b);
  for (let i = 0; i < v.length; ) {
    let j = i;
    while (v[j + 1] === v[j] + 1) j++;
    if (j - i >= 2) out.push(`${v[i]}-${v[j]}`);
    else for (let k = i; k <= j; k++) out.push(String(v[k]));
    i = j + 1;
  }
  return out.join(",");
}

/** 값 하나를 해석. 먹은 토큰 수와 정규화된 글자를 돌려준다 */
function matchParam(e: Edge, toks: Token[], i: number, line: string, ctx: MatchContext): { used: number; canon: string } | null {
  const t = toks[i].text;
  const one = (canon: string | null) => (canon === null ? null : { used: 1, canon });
  switch (e.param!) {
    case "ip":
      return one(isIp(t) ? t : null);
    case "num":
      return one(/^\d{1,10}$/.test(t) && +t >= e.lo && +t <= e.hi ? String(+t) : null);
    case "word":
      return one(t);
    case "line":
      return { used: toks.length - i, canon: line.slice(toks[i].col).trimEnd() };
    case "mac": {
      const h = t.replace(/[.:-]/g, "").toLowerCase();
      return one(/^[0-9a-f]{12}$/.test(h) && /[.:-]/.test(t) ? `${h.slice(0, 4)}.${h.slice(4, 8)}.${h.slice(8)}` : null);
    }
    case "vlans":
      return one(/^\d+([-,]\d+)*$/.test(t) && expandVlans(t).every((v) => v >= 1 && v <= 4094) ? formatVlans(expandVlans(t)) : null);
    case "prefix":
      return one(/^[\d.]+\/\d+$/.test(t) && isIp(t.split("/")[0]) && +t.split("/")[1] <= 32 ? t : null);
    case "ip6":
      return one(normalizeIp6(t));
    case "ip6prefix": {
      const [a, len] = t.split("/");
      const n = normalizeIp6(a);
      return one(n && /^\d+$/.test(len ?? "") && +len <= 128 ? `${n}/${len}` : null);
    }
    case "asn":
      return one(/^(\d+|\d+\.\d+)$/.test(t) && +t > 0 ? t : null);
    case "time":
      return one(/^\d{1,2}:\d{2}(:\d{2})?$/.test(t) ? t : null);
    case "if":
    case "ifonly": {
      if (/^[a-z-]+$/i.test(t) && toks[i + 1] && /^\d/.test(toks[i + 1].text)) {
        const two = ctx.ifName(t + toks[i + 1].text);
        if (two) return { used: 2, canon: two };
      }
      return one(ctx.ifName(t));
    }
    case "ifrange":
      return { used: toks.length - i, canon: line.slice(toks[i].col).trim() };
  }
}

export interface Match<D> {
  ok: true;
  def: D | null;
  canon: string;
  toks: string[];
  /** 식별자 부분 (# 앞까지) */
  key: string;
  /** 식별자까지는 다 친 상태인지 (부분 입력일 때 의미 있음) */
  keyed: boolean;
}
export interface MatchError {
  ok: false;
  kind: "invalid" | "incomplete" | "ambiguous";
  col: number;
  /** 몇 단어까지 맞았는지 */
  depth: number;
}

export class Grammar<D> {
  private root = node();
  private roots: { start: GNode; def: D }[] = [];

  add(pattern: string, def: D) {
    const end: GNode = { edges: [], eps: [], accept: def };
    const start = build(parsePattern(pattern), end);
    this.roots.push({ start, def });
    this.root.eps.push({ to: start });
  }

  /** 다른 문법의 명령을 이어 붙인다 (do 등) */
  include(other: Grammar<D>) {
    this.root.eps.push({ to: other.root });
  }

  private step(states: State[], toks: Token[], i: number, line: string, ctx: MatchContext): { states: State[]; used: number } | "ambiguous" | null {
    const t = toks[i].text.toLowerCase();
    const edges = states.flatMap((s) => s.at.edges.map((e) => ({ s, e })));
    const go = (list: { s: State; e: Edge }[], canon: string, used = 1) => ({
      states: list.map(({ s, e }) => ({ at: e.to, canon: [...s.canon, canon], mark: s.mark })),
      used,
    });
    const kws = edges.filter(({ e }) => e.kw !== undefined);
    const exact = kws.filter(({ e }) => e.kw!.toLowerCase() === t);
    if (exact.length) return go(exact, exact[0].e.kw!);
    const params = edges.filter(({ e }) => e.param !== undefined);
    const strict = params.filter(({ e }) => !["word", "line", "ifrange"].includes(e.param!));
    const loose = params.filter(({ e }) => ["word", "line", "ifrange"].includes(e.param!));
    const tryParams = (list: typeof params) => {
      const hits = list.map((x) => ({ x, m: matchParam(x.e, toks, i, line, ctx) })).filter((h) => h.m !== null);
      if (!hits.length) return null;
      const { canon, used } = hits[0].m!;
      return go(hits.filter((h) => h.m!.used === used && h.m!.canon === canon).map((h) => h.x), canon, used);
    };
    const s = tryParams(strict);
    if (s) return s;
    const prefix = kws.filter(({ e }) => e.kw!.toLowerCase().startsWith(t));
    const names = new Set(prefix.map(({ e }) => e.kw));
    if (names.size === 1) return go(prefix, prefix[0].e.kw!);
    if (names.size > 1 && !loose.length) return "ambiguous";
    return tryParams(loose);
  }

  private walk(line: string, toks: Token[], ctx: MatchContext): { states: State[] } | MatchError {
    let states = closure([{ at: this.root, canon: [], mark: -1 }]);
    for (let i = 0; i < toks.length; ) {
      const next = this.step(states, toks, i, line, ctx);
      if (next === null) return { ok: false, kind: "invalid", col: toks[i].col, depth: i };
      if (next === "ambiguous") return { ok: false, kind: "ambiguous", col: toks[i].col, depth: i };
      states = closure(next.states);
      i += next.used;
    }
    return { states };
  }

  /** partial=true면 끝까지 안 쳐도 인정 ("no ip address" 처럼 지울 때) */
  parse(line: string, ctx: MatchContext, partial = false): Match<D> | MatchError {
    const toks = tokenize(line);
    if (!toks.length) return { ok: false, kind: "incomplete", col: 0, depth: 0 };
    const w = this.walk(line, toks, ctx);
    if (!("states" in w)) return w;
    const hit = w.states.find((s) => s.at.accept !== undefined);
    if (!hit && !partial) return { ok: false, kind: "incomplete", col: line.length, depth: toks.length };
    const s = hit ?? w.states.find((x) => x.mark >= 0) ?? w.states[0];
    const canon = s.canon.join(" ");
    return { ok: true, def: hit ? (hit.at.accept as D) : null, canon, toks: s.canon, key: s.mark >= 0 ? s.canon.slice(0, s.mark).join(" ") : canon, keyed: s.mark >= 0 };
  }

  /** 다음에 올 수 있는 단어들. prefix가 있으면 그것으로 시작하는 것만 */
  options(line: string, ctx: MatchContext): { items: { text: string; kw: boolean }[]; cr: boolean } | MatchError {
    const toks = tokenize(line);
    const partial = toks.length && !/\s$/.test(line) ? toks.pop()!.text.toLowerCase() : "";
    const w = this.walk(line, toks, ctx);
    if (!("states" in w)) return w;
    const map = new Map<string, boolean>();
    for (const s of w.states)
      for (const e of s.at.edges) {
        if (e.param === "if" || e.param === "ifrange") {
          for (const t of ctx.ifTypes) if (t.toLowerCase().startsWith(partial)) map.set(t, true);
          continue;
        }
        if (e.kw !== undefined ? e.kw.toLowerCase().startsWith(partial) : !partial) map.set(e.label, e.kw !== undefined);
      }
    return {
      items: [...map].map(([text, kw]) => ({ text, kw })).sort((a, b) => Number(a.kw) - Number(b.kw) || a.text.toLowerCase().localeCompare(b.text.toLowerCase())),
      cr: !partial && w.states.some((s) => s.at.accept !== undefined),
    };
  }
}
