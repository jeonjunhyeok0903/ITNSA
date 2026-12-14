/** Cisco IOS 장비 시뮬레이터 */
import type { Fact, Simulator } from "@/core/types";
import { ALIASES, EXEC_PRIV, EXEC_USER, identity, MODES } from "./commands";
import { child, cloneSection, has, removeMatching, section, setLine, valueOf, type Section } from "./config";
import { Grammar, expandVlans, formatVlans, tokenize, type Match, type MatchContext, type MatchError } from "./grammar";
import { HELP } from "./help";
import { getProfile, type Platform, type Profile } from "./profile";
import { runShow } from "./show";

interface Def {
  pattern: string;
  store: boolean;
  both: boolean;
  enter?: string;
  handler?: string;
}
interface Ctx {
  mode: string;
  targets: Section[];
  /** 프롬프트를 바꿔야 할 때 (subif, if-range) */
  prompt?: string;
}
interface Pending {
  prompt: string;
  hide?: boolean;
  /** 다음 줄이 이 질문의 답으로 볼 수 있는지 (정답 스크립트 실행용) */
  accepts(line: string): boolean;
  /** 답이 아니면 기본값으로 넘길 수 있는지 */
  skippable: boolean;
  run(answer: string): string;
}

// ---------- 문법 준비 (플랫폼·장비 종류마다 한 번만) ----------

const cache = new Map<string, Grammar<Def>>();

function grammarFor(p: Profile, mode: string): Grammar<Def> {
  const key = `${p.platform}/${p.model}/${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const g = new Grammar<Def>();
  const src = mode === "user" ? EXEC_USER : mode === "priv" ? EXEC_USER + EXEC_PRIV : MODES[mode].commands;
  for (const raw of src.split("\n")) {
    let text = raw.trim();
    if (!text) continue;
    const def: Def = { pattern: "", store: false, both: false };
    let ok = true;
    for (;;) {
      const m = text.match(/^(cml|pt|router|switch|l3|store|both):\s+|^>(\S+)\s+|^@(\S+)\s+/);
      if (!m) break;
      text = text.slice(m[0].length);
      if (m[2]) def.enter = m[2];
      else if (m[3]) def.handler = m[3];
      else if (m[1] === "store") def.store = true;
      else if (m[1] === "both") def.both = true;
      else if (m[1] === "cml" || m[1] === "pt") ok &&= p.platform === m[1];
      else if (m[1] === "router") ok &&= p.kind === "router";
      else if (m[1] === "switch") ok &&= p.kind !== "router";
      else if (m[1] === "l3") ok &&= p.kind !== "l2switch";
    }
    if (text.includes("trunk encapsulation") && !p.needsEncap) ok = false;
    if (!ok) continue;
    def.pattern = text;
    g.add(text, def);
  }
  cache.set(key, g);
  return g;
}

// ---------- 줄 정규화 ----------

const REDIST_KEYS = ["metric", "metric-type", "subnets", "tag", "route-map", "include-connected", "match"];

function sortOptions(line: string, start: RegExp, keys: string[]): string {
  const head = line.match(start);
  if (!head) return line;
  const groups: string[][] = [];
  for (const t of line.slice(head[0].length).trim().split(" ").filter(Boolean)) {
    if (keys.includes(t) || !groups.length) groups.push([t]);
    else groups.at(-1)!.push(t);
  }
  groups.sort((a, b) => keys.indexOf(a[0]) - keys.indexOf(b[0]));
  return [head[0].trim(), ...groups.map((x) => x.join(" "))].join(" ");
}

const PORTS: Record<string, number> = {
  www: 80, ftp: 21, "ftp-data": 20, telnet: 23, smtp: 25, domain: 53, pop3: 110, tftp: 69, snmp: 161, snmptrap: 162, ntp: 123, syslog: 514,
  bootps: 67, bootpc: 68, isakmp: 500, "non500-isakmp": 4500, bgp: 179, rip: 520, tacacs: 49, ldap: 389,
};
function normalizeAce(text: string): string {
  if (text.startsWith("remark")) return text;
  return text
    .replace(/\b0\.0\.0\.0 255\.255\.255\.255\b/g, "any")
    .replace(/(^|\s)(\d+(?:\.\d+){3}) 0\.0\.0\.0(?=\s|$)/g, "$1host $2")
    .replace(/^((?:permit|deny)) (\d+(?:\.\d+){3})$/, "$1 host $2")
    .replace(/\b(eq|neq|gt|lt) (\S+)/g, (_, op, p) => `${op} ${PORTS[p] ?? p}`)
    .replace(/\brange (\S+) (\S+)/g, (_, a, b) => `range ${PORTS[a] ?? a} ${PORTS[b] ?? b}`);
}

const maskOf = (bits: number) => [0, 1, 2, 3].map((i) => 256 - 2 ** (8 - Math.min(8, Math.max(0, bits - i * 8)))).join(".");

function normalize(line: string, mode: string): string {
  for (const [re, to] of ALIASES) line = line.replace(re, to);
  line = sortOptions(line, /^redistribute (?:connected|static|isis|rip(?: (?!metric|subnets|tag|route-map)\S+)?|\S+ \S+)/, REDIST_KEYS);
  line = sortOptions(line, /^default-information originate/, ["always", "metric", "metric-type", "route-map"]);
  line = sortOptions(line, /^ntp server \S+/, ["version", "key", "source", "prefer"]);
  line = sortOptions(line, /^transport (?:input|output)/, ["all", "none", "ssh", "telnet"]);
  if (mode.startsWith("nacl-")) line = line.replace(/^(\d+ )?([\s\S]*)$/, (_, n = "", t) => n + normalizeAce(t));
  if (/^access-list \d+ /.test(line)) line = line.replace(/^(access-list \d+ )(.*)$/, (_, h, t) => h + normalizeAce(t));
  if (mode === "dhcp") line = line.replace(/^(network \S+) \/(\d+)$/, (_, h, n) => `${h} ${maskOf(+n)}`);
  if (/^route-map /.test(line) && mode === "config") {
    const [, name, act, seq] = line.match(/^route-map (\S+)(?: (permit|deny))?(?: (\d+))?$/) ?? [];
    if (name) line = `route-map ${name} ${act ?? "permit"} ${seq ?? 10}`;
  }
  return line;
}

const squash = (s: string) => s.trim().replace(/\s+/g, " ");
const IF_TYPES = ["GigabitEthernet", "FastEthernet", "Ethernet", "Serial", "Loopback", "Vlan", "Port-channel", "Tunnel", "Null", "Dialer", "Virtual-Template"];
const SUB_VLANS = /^(ip dhcp snooping vlan|ip arp inspection vlan) /;

type Handler = (d: IosDevice, m: Match<Def>, no: boolean, ctx: Ctx, line: string) => string | void;

export class IosDevice implements Simulator {
  readonly profile: Profile;
  root!: Section;
  startup: Section | null = null;
  level: "user" | "priv" = "user";
  rsa = 0;
  startedAt = Date.now();
  clockOffset = 0;
  history: string[] = [];
  failed = false;

  private ctx: Ctx[] = [];
  private pending: Pending | null = null;
  private learned = new Set<string>();

  constructor(platform: Platform, device?: string, opts: { hostname?: string; interfaces?: string[] } = {}) {
    this.profile = getProfile(platform, device, opts.interfaces);
    this.root = this.factory(opts.hostname);
  }

  private factory(hostname = this.profile.hostname): Section {
    const p = this.profile;
    const root = section("", "config", [`hostname ${hostname}`]);
    root.lines[0].id = "hostname";
    if (p.kind === "l3switch" && p.platform === "cml") setLine(root, "ip routing", "ip routing");
    for (const name of p.physical) root.children.push(section(`interface ${name}`, "if", p.kind === "router" ? ["shutdown"] : []));
    if (p.kind !== "router" || p.platform === "pt") root.children.push(section("interface Vlan1", "if", ["shutdown"]));
    root.children.push(section("line console 0", "line"), section("line aux 0", "line"), section("line vty 0 4", "line"));
    if (p.kind !== "router") root.children.push(section("line vty 5 15", "line"));
    return root;
  }

  // ---------- 화면 ----------

  get hostname() {
    return valueOf(this.root, "hostname") ?? "Router";
  }

  prompt(): string {
    if (this.pending) return this.pending.prompt;
    const c = this.ctx.at(-1);
    if (c) return `${this.hostname}(${c.prompt ?? MODES[c.mode].prompt})#`;
    return this.hostname + (this.level === "priv" ? "#" : ">");
  }

  banner(): string {
    return "\nPress RETURN to get started.\n";
  }

  get hideInput() {
    return !!this.pending?.hide;
  }
  get inConfig() {
    return this.ctx.length > 0;
  }
  get kind() {
    return this.profile.kind;
  }

  // ---------- 인터페이스 이름 ----------

  readonly ifTypes = IF_TYPES;

  ifName(text: string): string | null {
    const m = text.match(/^([a-z-]*[a-z])([\d/]+)(\.\d+)?$/i);
    if (!m) return null;
    const [, t, num, sub = ""] = m;
    for (const type of IF_TYPES.filter((x) => x.toLowerCase().startsWith(t.toLowerCase()))) {
      const name = type + num;
      if (["GigabitEthernet", "FastEthernet", "Ethernet", "Serial"].includes(type)) {
        if (this.profile.physical.includes(name) && (!sub || this.kind === "router")) return name + sub;
      } else if (/^\d+$/.test(num)) {
        if (type === "Vlan" && (+num < 1 || +num > 4094)) continue;
        return type + +num + (type === "Port-channel" ? sub : "");
      }
    }
    return null;
  }

  /** "g0/1 - 4 , g0/7" → 인터페이스 이름 목록 */
  ifRange(text: string): string[] | null {
    const out: string[] = [];
    for (const part of text.replace(/\s+/g, "").split(",")) {
      const m = part.match(/^([a-z-]*[a-z])([\d/]*?)(\d+)(?:-(?:[a-z-]*[a-z])?(?:[\d/]*\/)?(\d+))?$/i);
      if (!m) return null;
      for (let n = +m[3]; n <= +(m[4] ?? m[3]); n++) {
        const name = this.ifName(m[1] + m[2] + n);
        if (!name) return null;
        out.push(name);
      }
    }
    return out.length ? out : null;
  }

  interface(name: string, create = false): Section | undefined {
    const header = `interface ${name}`;
    const old = child(this.root, header);
    if (old || !create) return old;
    const s = section(header, "if", name.startsWith("Vlan") && this.profile.sviShutdown ? ["shutdown"] : []);
    this.root.children.push(s);
    return s;
  }

  vlans(): { id: number; name: string }[] {
    const list = this.root.children
      .filter((c) => c.mode === "vlan")
      .map((c) => ({ id: +c.header.slice(5), name: valueOf(c, "name") ?? `VLAN${c.header.slice(5).padStart(4, "0")}` }));
    return [{ id: 1, name: "default" }, ...list].sort((a, b) => a.id - b.id);
  }
  ensureVlan(id: number): Section | null {
    if (id === 1) return null;
    const old = child(this.root, `vlan ${id}`);
    if (old) return old;
    const s = section(`vlan ${id}`, "vlan");
    this.root.children.push(s);
    return s;
  }

  // ---------- 해석 ----------

  private grammar(mode: string) {
    return grammarFor(this.profile, mode);
  }

  /** 설정 모드에서 줄을 해석. 하위 모드에서 안 되면 상위 → 전역 순으로 찾는다 (IOS와 같음) */
  private resolve(line: string, no: boolean): { m: Match<Def>; depth: number } | MatchError {
    let best: MatchError | null = null;
    for (let i = this.ctx.length - 1; i >= 0; i--) {
      const r = this.grammar(this.ctx[i].mode).parse(line, this, no);
      if (r.ok) return { m: r, depth: i };
      if (!best || r.depth > best.depth) best = r;
    }
    return best!;
  }

  private splitNo(line: string): { no: boolean; body: string; offset: number } {
    const m = line.match(/^(\s*)(no|default)\s+(?=\S)/i);
    return m ? { no: true, body: line.slice(m[0].length), offset: m[0].length } : { no: false, body: line, offset: 0 };
  }

  private stripComment(line: string): string {
    if (/^\s*!/.test(line)) return "";
    return /^\s*(description|banner|remark)/i.test(line) ? line : line.replace(/\s+!\s.*$/, "");
  }

  canonical(raw: string): string {
    const line = this.stripComment(raw);
    if (this.pending) return line.trim().toLowerCase();
    if (!line.trim()) return "";
    const viaDo = line.match(/^\s*do\s+(.*)$/i);
    if (this.inConfig && !viaDo) {
      const { no, body } = this.splitNo(line);
      const r = this.resolve(body, no);
      if ("kind" in r) return squash(line).toLowerCase();
      const ctx = this.ctx[r.depth];
      let text = normalize(r.m.canon, ctx.mode);
      if (r.m.def?.handler === "ifrange") text = `interface range ${this.ifRange(r.m.toks[2])?.join(",") ?? r.m.toks[2]}`;
      if (r.m.def?.handler === "banner") text = this.readBanner(r.m.toks.slice(2).join(" ")).done ? `banner ${r.m.toks[1]} ${this.readBanner(r.m.toks[2]).text}` : text;
      if (text === "end") return "end";
      return (no ? "no " : "") + text;
    }
    const r = this.grammar(this.level).parse(viaDo ? viaDo[1] : line, this);
    const text = r.ok ? r.canon : squash(viaDo ? viaDo[1] : line).toLowerCase();
    const same: Record<string, string> = { write: "copy running-config startup-config", "write memory": "copy running-config startup-config", configure: "configure terminal" };
    return (viaDo ? "do " : "") + (same[text] ?? text);
  }

  isQuery(line: string): boolean {
    if (this.pending) return false;
    const m = line.match(/^\s*(do\s+)?(sh\w*|ping|dir|terminal)\b/i);
    return !!m && (!this.inConfig || !!m[1]);
  }

  learn(lines: string[]) {
    for (const l of lines) this.learned.add(squash(l).toLowerCase());
  }

  // ---------- 실행 ----------

  settle(next: string | null) {
    while (this.pending?.skippable && (next === null || !this.pending.accepts(next.trim()))) this.exec("");
  }

  ask(p: Pending): string {
    this.pending = p;
    return "";
  }

  exec(raw: string): string {
    this.failed = false;
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      return p.run(raw);
    }
    const line = this.stripComment(raw);
    if (!line.trim()) return "";
    this.history.push(line.trim());
    return this.inConfig ? this.execConfig(line) : this.execExec(line, this.level, this.prompt().length);
  }

  private error(e: MatchError, line: string, indent: number): string {
    this.failed = true;
    if (e.kind === "incomplete") return "% Incomplete command.\n";
    if (e.kind === "ambiguous") return `% Ambiguous command:  "${line.trim()}"\n`;
    return `${" ".repeat(indent + e.col)}^\n% Invalid input detected at '^' marker.\n`;
  }
  invalid(col: number): string {
    return this.error({ ok: false, kind: "invalid", col, depth: 0 }, "", this.prompt().length);
  }

  private execExec(line: string, level: "user" | "priv", indent: number): string {
    const pipe = line.match(/^(.*?)\s*\|\s*(i\w*|e\w*|b\w*|s\w*)\s+(.+)$/i);
    const cmd = pipe ? pipe[1] : line;
    const r = this.grammar(level).parse(cmd, this);
    if (!r.ok) {
      if (this.learned.has(squash(line).toLowerCase())) return "";
      const toks = tokenize(cmd);
      if (r.kind === "invalid" && r.depth === 0 && toks.length === 1 && !this.inConfig) {
        this.failed = true;
        const t = toks[0].text;
        const lookup = !this.root.lines.some((l) => l.text === "no ip domain-lookup");
        return lookup
          ? `Translating "${t}"...domain server (255.255.255.255)\n% Unknown command or computer name, or unable to find computer address\n`
          : `Translating "${t}"\n\n% Unknown command or computer name, or unable to find computer address\n`;
      }
      return this.error(r, cmd, indent);
    }
    const out = EXEC[r.def!.handler!](this, r, cmd);
    if (!pipe) return out;
    const op = pipe[2][0].toLowerCase();
    let re: RegExp;
    try {
      re = new RegExp(pipe[3].trim());
    } catch {
      return "% Failed to compile regular expression.\n";
    }
    const lines = out.replace(/\n$/, "").split("\n");
    if (op === "i") return lines.filter((l) => re.test(l)).join("\n") + "\n";
    if (op === "e") return lines.filter((l) => !re.test(l)).join("\n") + "\n";
    if (op === "b") {
      const at = lines.findIndex((l) => re.test(l));
      return at < 0 ? "" : lines.slice(at).join("\n") + "\n";
    }
    const picked: string[] = [];
    let on = false;
    for (const l of lines) {
      if (!/^\s/.test(l)) on = re.test(l);
      if (on && l !== "!") picked.push(l);
    }
    return picked.join("\n") + "\n";
  }

  private execConfig(line: string): string {
    const indent = this.prompt().length;
    const viaDo = line.match(/^(\s*do\s+)(.*)$/i);
    if (viaDo) {
      const out = this.execExec(viaDo[2], "priv", indent + viaDo[1].length);
      return out;
    }
    if (/^\s*end\s*$/i.test(line)) {
      this.ctx = [];
      return this.configured();
    }
    const { no, body, offset } = this.splitNo(line);
    const r = this.resolve(body, no);
    const raw = MODES[this.ctx.at(-1)!.mode].raw;
    if ("kind" in r) {
      if (raw || this.learned.has(squash(line).toLowerCase())) {
        for (const t of this.ctx.at(-1)!.targets) {
          if (no) removeMatching(t, squash(body));
          else setLine(t, squash(line), squash(line));
        }
        return "";
      }
      return this.error(r, line, indent + offset);
    }
    const { m, depth } = r;
    // 'no'는 어떤 설정인지 알 수 있는 데까지는 쳐야 한다
    const nameable = /^(neighbor|username|standby|vrrp|access-list|ip nat inside source|ip route|ipv6 route|area|snmp-server|crypto map|aaa|banner|ip ssh|ntp|encapsulation|network|redistribute|monitor session|switchport port-security|ip dhcp|ip prefix-list|passive-interface|vlan|interface|frame-relay map|track) ?\S*/;
    if (no && !m.def && !m.keyed && !nameable.test(m.canon)) return this.error({ ok: false, kind: "incomplete", col: 0, depth: 0 }, line, indent);
    this.ctx.length = depth + 1; // 상위 모드 명령을 치면 그 모드로 돌아간다
    const ctx = this.ctx[depth];
    const handler = m.def?.handler ? CONFIG[m.def.handler] : undefined;
    const out = handler?.(this, m, no, ctx, line);
    if (out !== undefined) return out;
    if (m.def?.enter && !no) {
      this.enter(m.def.enter, normalize(m.canon, ctx.mode));
      return "";
    }
    for (const t of ctx.targets) this.apply(t, m, no, ctx.mode);
    return "";
  }

  configured(): string {
    return this.profile.platform === "pt" ? "\n%SYS-5-CONFIG_I: Configured from console by console\n" : "";
  }

  /** 하위 설정 모드로 들어간다 (섹션이 없으면 만든다) */
  enter(mode: string, header: string, prompt?: string) {
    const parent = this.ctx.at(-1)!;
    const targets = parent.targets.map((p) => {
      const old = child(p, header) ?? (mode === "cmap" ? p.children.find((c) => c.header.startsWith(header + " ")) : undefined);
      if (old) return old;
      const s = section(header, mode);
      p.children.push(s);
      return s;
    });
    this.ctx.push({ mode, targets, prompt });
  }
  enterAt(mode: string, targets: Section[], prompt?: string) {
    this.ctx.push({ mode, targets, prompt });
  }
  leave() {
    this.ctx.pop();
  }
  leaveAll() {
    this.ctx = [];
  }
  startConfig() {
    this.ctx = [{ mode: "config", targets: [this.root] }];
  }

  /** 기본 동작: 줄을 섹션에 저장·교체·삭제 */
  apply(t: Section, m: Match<Def>, no: boolean, mode: string) {
    const line = normalize(m.canon, mode);
    const key = normalize(m.key, mode);
    const id = identity(line, key);
    const def = m.def;
    if (!no) {
      if (def?.store && line === key) t.lines = t.lines.filter((l) => l.id !== id);
      else if (!DEFAULTS.has(line)) setLine(t, line, id);
      else t.lines = t.lines.filter((l) => l.id !== id);
      return;
    }
    if (def && (def.store || def.both)) {
      setLine(t, `no ${key}`, id);
      return;
    }
    const keep = (c: Section) => c.mode === "if" && this.profile.physical.includes(c.header.slice(10));
    const n = removeMatching(t, line, keep);
    if (!n && m.keyed && key !== "ip address") t.lines = t.lines.filter((l) => l.id !== id);
  }

  ctrlZ(line: string): string | null {
    if (!this.inConfig || this.pending) return null;
    const out = line.trim() ? this.exec(line) : "";
    this.ctx = [];
    return out + this.configured();
  }

  interrupt() {
    if (this.pending) this.pending = null;
    else this.ctx = [];
  }

  // ---------- 도움말·자동완성 ----------

  private helpSource(line: string): { body: string; mode: string; extra: string[] } {
    if (!this.inConfig) return { body: line, mode: this.level, extra: [] };
    const viaDo = line.match(/^\s*do\s+/i);
    if (viaDo) return { body: line.slice(viaDo[0].length), mode: "priv", extra: [] };
    const { no, body } = this.splitNo(line);
    return { body, mode: this.ctx.at(-1)!.mode, extra: no ? [] : ["default", "do", "end", "no"] };
  }

  private options(line: string, withRoot: boolean) {
    const { body, mode, extra } = this.helpSource(line);
    let r = this.grammar(mode).options(body, this);
    const empty = "ok" in r || (!r.items.length && !r.cr);
    if (withRoot && this.inConfig && mode !== "config" && mode !== "priv" && empty) r = this.grammar("config").options(body, this);
    if (!("ok" in r) && !/\s/.test(body.trim()) && !/\S\s+$/.test(body))
      r.items.push(...extra.filter((e) => e.startsWith(body.trim().toLowerCase())).map((text) => ({ text, kw: true })));
    return r;
  }

  help(line: string): string | null {
    if (this.pending || /^\s*(banner|description|remark)\s/i.test(line)) return null;
    const partial = /\S$/.test(line);
    const r = this.options(line, true);
    if ("ok" in r) {
      this.failed = false;
      return r.kind === "ambiguous" ? `% Ambiguous command:  "${line.trim()}"\n` : "% Unrecognized command\n";
    }
    const items = r.items.sort((a, b) => Number(a.kw) - Number(b.kw) || a.text.toLowerCase().localeCompare(b.text.toLowerCase()));
    if (!items.length && !r.cr) return "% Unrecognized command\n";
    if (partial) {
      const w = Math.max(...items.map((i) => i.text.length)) + 2;
      const per = Math.max(1, Math.floor(78 / w));
      const rows: string[] = [];
      for (let i = 0; i < items.length; i += per) rows.push(items.slice(i, i + per).map((x) => x.text.padEnd(w)).join("").trimEnd());
      return rows.join("\n") + "\n";
    }
    const w = Math.max(4, ...items.map((i) => i.text.length)) + 2;
    const rows = items.map((i) => `  ${i.text.padEnd(w)}${HELP[i.text] ?? ""}`.trimEnd());
    if (r.cr) rows.push("  <cr>");
    const title = line.trim() ? "" : this.inConfig ? "Configure commands:\n" : "Exec commands:\n";
    return title + rows.join("\n") + "\n";
  }

  complete(line: string): { line: string } {
    if (this.pending || !/\S$/.test(line)) return { line };
    const r = this.options(line, true);
    if ("ok" in r) return { line };
    const words = r.items.filter((i) => i.kw).map((i) => i.text);
    const partial = line.match(/\S+$/)![0];
    const exact = words.find((w) => w.toLowerCase() === partial.toLowerCase());
    const pick = exact ?? (words.length === 1 ? words[0] : null);
    if (!pick) return { line };
    return { line: line.slice(0, line.length - partial.length) + pick + (IF_TYPES.includes(pick) ? "" : " ") };
  }

  // ---------- 저장·재시작 ----------

  signature(s: Section = this.root): string {
    return JSON.stringify([s.header, s.lines.map((l) => l.text).sort(), s.children.map((c) => this.signature(c)).sort()]);
  }
  saveStartup() {
    this.startup = cloneSection(this.root);
  }
  restart() {
    this.root = this.startup ? cloneSection(this.startup) : this.factory();
    this.level = "user";
    this.ctx = [];
    this.startedAt = Date.now();
  }

  readBanner(rest: string): { text: string; done: boolean; delim: string } {
    const delim = rest.startsWith("^C") ? "^C" : rest[0];
    const body = rest.slice(delim.length);
    const end = body.indexOf(delim);
    return end >= 0 ? { text: body.slice(0, end).trim(), done: true, delim } : { text: body, done: false, delim };
  }

  // ---------- 채점용 상태 ----------

  facts(): Fact[] {
    const out: Fact[] = [];
    const walk = (s: Section, path: string) => {
      const group = path || "전역 설정";
      const ordered = s.mode.startsWith("nacl-");
      s.lines.forEach((l, n) => {
        if (!path && l.text.startsWith("ip prefix-list ")) {
          const [, name, rest] = l.text.match(/^ip prefix-list (\S+) (?:seq \d+ )?(.*)$/)!;
          out.push({ key: `pl|${name}|${rest}`, group: `ip prefix-list ${name}`, text: `ip prefix-list ${name} ${rest}`, order: { n, cls: rest.split(" ")[0] } });
          return;
        }
        const text = ordered ? l.text.replace(/^\d+ /, "") : l.text;
        out.push({ key: `${path}|${text}`, group, text, order: ordered && !text.startsWith("remark") ? { n, cls: text.split(" ")[0] } : undefined });
      });
      for (const c of s.children) {
        const p = path ? `${path} › ${c.header}` : c.header;
        if (c.mode !== "if" && c.mode !== "line") out.push({ key: `#${p}`, group: p, text: c.header });
        else if (c.mode === "if" && !this.profile.physical.includes(c.header.slice(10)) && c.header !== "interface Vlan1") out.push({ key: `#${p}`, group: p, text: c.header });
        walk(c, p);
      }
    };
    walk(this.root, "");
    if (this.rsa) out.push({ key: `rsa|${this.rsa}`, group: "전역 설정", text: `crypto key generate rsa modulus ${this.rsa}` });
    if (this.startup && this.signature(this.startup) === this.signature()) out.push({ key: "saved", group: "저장", text: "copy running-config startup-config" });
    return out;
  }
}

/** 기본값이라 설정에 남지 않는 줄 */
const DEFAULTS = new Set([
  "duplex auto", "speed auto", "negotiation auto", "media-type rj45", "switchport trunk allowed vlan all", "switchport access vlan 1", "switchport trunk native vlan 1",
  "switchport mode dynamic auto", "vtp mode server", "ip http authentication enable", "encapsulation hdlc",
]);

const isL2Port = (d: IosDevice, s: Section) =>
  d.kind !== "router" && /^interface (Gig|Fast|Port)/.test(s.header) && !has(s, "no switchport");
const link = (d: IosDevice, name: string, up: boolean) =>
  up
    ? d.profile.platform === "pt"
      ? `\n%LINK-5-CHANGED: Interface ${name}, changed state to up\n\n%LINEPROTO-5-UPDOWN: Line protocol on Interface ${name}, changed state to up\n`
      : `*%LINK-3-UPDOWN: Interface ${name}, changed state to up\n*%LINEPROTO-5-UPDOWN: Line protocol on Interface ${name}, changed state to up\n`
    : `${d.profile.platform === "pt" ? "\n" : "*"}%LINK-5-CHANGED: Interface ${name}, changed state to administratively down\n`;

// ---------- 설정 명령 처리기 (undefined를 돌려주면 기본 동작으로 이어진다) ----------

const CONFIG: Record<string, Handler> = {
  exitConfig: (d) => {
    d.leaveAll();
    return d.configured();
  },
  exit: (d) => {
    d.leave();
    return "";
  },

  interface: (d, m, no) => {
    const name = m.toks[1];
    if (no) {
      if (d.profile.physical.includes(name)) {
        d.failed = true;
        return "% Removal of physical interfaces is not permitted.\n";
      }
      removeMatching(d.root, `interface ${name}`);
      return "";
    }
    if (name.startsWith("Vlan") && d.kind === "router" && d.profile.platform === "cml") return d.invalid(10);
    const made = !d.interface(name);
    const s = d.interface(name, true)!;
    d.enterAt("if", [s], name.includes(".") ? "config-subif" : undefined);
    return made && /^(Loopback|Tunnel)/.test(name) ? link(d, name, true) : "";
  },
  ifrange: (d, m, no, _c, line) => {
    const names = no ? null : d.ifRange(m.toks[2]);
    if (!names) return d.invalid(line.length - m.toks[2].length);
    d.enterAt("if", names.map((n) => d.interface(n, true)!), "config-if-range");
    return "";
  },
  line: (d, m, no) => {
    if (no) return "";
    const [, type, a, b = a] = m.toks;
    if (type !== "vty") {
      d.enterAt("line", [child(d.root, `line ${type} 0`)!]);
      return "";
    }
    const all = () => d.root.children.filter((c) => c.header.startsWith("line vty"));
    const pos = (c: Section) => c.header.match(/(\d+)(?: (\d+))?$/)!.slice(1).map((x, i, arr) => +(x ?? arr[0]));
    // 범위가 기존 구간과 어긋나면 구간을 나눈다 (0 4 / 5 15 처럼)
    const covered = new Set(all().flatMap((c) => { const [x, y] = pos(c); return Array.from({ length: y - x + 1 }, (_, i) => x + i); }));
    const fresh = Array.from({ length: +b - +a + 1 }, (_, i) => +a + i).filter((n) => !covered.has(n));
    if (fresh.length) d.root.children.push(section(`line vty ${fresh[0]} ${fresh.at(-1)}`, "line"));
    for (const c of all()) {
      const [x, y] = pos(c);
      const cuts = [x, +a, +b + 1].filter((n, i, arr) => n >= x && n <= y && arr.indexOf(n) === i).sort((p, q) => p - q);
      if (cuts.length < 2) continue;
      const parts = cuts.map((s, i) => ({ ...cloneSection(c), header: `line vty ${s}${(cuts[i + 1] ?? y + 1) - 1 === s ? "" : ` ${(cuts[i + 1] ?? y + 1) - 1}`}` }));
      d.root.children.splice(d.root.children.indexOf(c), 1, ...parts);
    }
    d.enterAt("line", all().filter((c) => { const [x, y] = pos(c); return x >= +a && y <= +b; }));
    return "";
  },

  shutdown: (d, _m, no, ctx) => {
    let out = "";
    for (const t of ctx.targets) {
      const was = has(t, "shutdown");
      if (no) t.lines = t.lines.filter((l) => l.text !== "shutdown");
      else setLine(t, "shutdown", "shutdown");
      if (was === no && ctx.targets.length === 1) out += link(d, t.header.slice(10), no);
    }
    return out;
  },

  l3: (d, m, no, ctx, line) => {
    if (no) return;
    for (const t of ctx.targets) {
      if (isL2Port(d, t)) return d.invalid(line.search(/\S/) + line.trim().search(/\s/) + 1);
      if (t.header.includes(".") && !valueOf(t, "encapsulation")) {
        d.failed = true;
        return "\n% Configuring IP routing on a LAN subinterface is only allowed if that\nsubinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,\nor ISL vLAN.\n";
      }
    }
    const [, , ip, mask] = m.toks;
    if (!mask || !/^\d/.test(mask)) return;
    const bits = num(mask);
    if ((~bits >>> 0) & ((~bits >>> 0) + 1)) {
      d.failed = true;
      return `Bad mask 0x${bits.toString(16).toUpperCase()} for address ${ip}\n`;
    }
    for (const other of d.root.children) {
      if (other.mode !== "if" || ctx.targets.includes(other)) continue;
      const v = valueOf(other, "ip address")?.split(" ");
      if (!v?.[1]) continue;
      const both = num(mask) & num(v[1]);
      if ((num(ip) & both) === (num(v[0]) & both)) {
        d.failed = true;
        return `% ${ipStr(num(ip) & num(mask))} overlaps with ${other.header.slice(10)}\n`;
      }
    }
  },

  switchport: (d, _m, no, ctx) => {
    for (const t of ctx.targets) {
      if (no) {
        t.lines = t.lines.filter((l) => !l.text.startsWith("switchport"));
        setLine(t, "no switchport", "switchport");
      } else t.lines = t.lines.filter((l) => l.id !== "switchport" && !(has(t, "no switchport") && l.text.startsWith("ip address")));
    }
    return "";
  },
  trunkmode: (d, _m, no, ctx) => {
    if (no || !d.profile.needsEncap || ctx.targets.every((t) => /^(dot1q|isl)/.test(valueOf(t, "switchport trunk encapsulation") ?? ""))) return;
    d.failed = true;
    return 'Command rejected: An interface whose trunk encapsulation is "Auto" can not be configured to "trunk" mode.\n';
  },
  accessvlan: (d, m, no, ctx) => {
    if (no) return;
    const id = +m.toks[3];
    if (id === 1 || child(d.root, `vlan ${id}`)) return;
    d.ensureVlan(id);
    for (const t of ctx.targets) d.apply(t, m, false, "if");
    return `% ${m.toks[1] === "voice" ? "Voice" : "Access"} VLAN does not exist. Creating vlan ${id}\n`;
  },
  allowed: (_d, m, no, ctx) => {
    const op = m.toks[4];
    if (no || !["add", "remove", "except"].includes(op)) return;
    const id = "switchport trunk allowed vlan";
    const list = expandVlans(m.toks[5]);
    for (const t of ctx.targets) {
      const cur = valueOf(t, id);
      const now = cur === undefined ? expandVlans("1-4094") : cur === "none" ? [] : expandVlans(cur);
      const next = op === "add" ? [...now, ...list] : (op === "remove" ? now : expandVlans("1-4094")).filter((v) => !list.includes(v));
      const text = next.length ? formatVlans(next) : "none";
      if (text === "1-4094") t.lines = t.lines.filter((l) => l.id !== id);
      else setLine(t, `${id} ${text}`, id);
    }
    return "";
  },
  channel: (d, m, no, ctx) => {
    if (no) return;
    const name = `Port-channel${m.toks[1]}`;
    const made = !d.interface(name);
    const po = d.interface(name, true)!;
    if (made && ctx.targets.some((t) => has(t, "no switchport"))) setLine(po, "no switchport", "switchport");
    for (const t of ctx.targets) d.apply(t, m, false, "if");
    return made ? `Creating a port-channel interface Port-channel ${m.toks[1]}\n` : "";
  },
  encap: (d, _m, no, ctx, line) => {
    if (no || ctx.targets.every((t) => t.header.includes("."))) return;
    return d.invalid(line.search(/\S/) + line.trim().search(/\s/) + 1);
  },
  vlanset: (_d, m, no, ctx) => {
    const id = m.canon.match(SUB_VLANS)![1];
    const list = expandVlans(m.toks.at(-1)!);
    for (const t of ctx.targets) {
      const now = expandVlans(valueOf(t, id) ?? "0").filter((v) => v > 0);
      const next = no ? now.filter((v) => !list.includes(v)) : [...now, ...list];
      if (next.length) setLine(t, `${id} ${formatVlans(next)}`, id);
      else t.lines = t.lines.filter((l) => l.id !== id);
    }
    return "";
  },

  vlan: (d, m, no) => {
    if (has(d.root, "vtp mode client")) {
      d.failed = true;
      return "VTP VLAN configuration not allowed when device is in CLIENT mode.\n";
    }
    const ids = expandVlans(m.toks[1]).filter((v) => v < 1002 || v > 1005);
    if (no) {
      d.root.children = d.root.children.filter((c) => c.mode !== "vlan" || !ids.includes(+c.header.slice(5)));
      return "";
    }
    const targets = ids.map((v) => d.ensureVlan(v)).filter((s): s is Section => s !== null);
    d.enterAt("vlan", targets.length ? targets : [section("vlan 1", "vlan")]);
    return "";
  },
  vtp: (d, m, no, ctx) => {
    const [, what, value] = m.toks;
    const old = valueOf(d.root, `vtp ${what}`);
    d.apply(ctx.targets[0], m, no, "config");
    if (no) return "";
    if (what === "mode") return (old ?? "server") === value ? `Device mode already VTP ${value.toUpperCase()}.\n` : `Setting device to VTP ${value.toUpperCase()} mode.\n`;
    if (what === "domain") return old === value ? `Domain name already set to ${value}.\n` : `Changing VTP domain name from ${old ?? "NULL"} to ${value}\n`;
    if (what === "password") return `Setting device VTP password to ${value}\n`;
    if (what === "pruning") return "Pruning switched on\n";
    return "";
  },

  username: (d, m, no) => {
    if (no) return;
    const name = m.toks[1];
    const id = `username ${name}`;
    const parse = (text: string) => {
      const r: Record<string, string> = {};
      const s = text.match(/(?:algorithm-type (\S+) )?(secret|password) ([\s\S]*)$/);
      if (s) r.secret = (s[1] ? `algorithm-type ${s[1]} ` : "") + `${s[2]} ${s[3].replace(/^0 /, "")}`;
      const head = s ? text.slice(0, s.index) : text;
      r.privilege = head.match(/privilege (\d+)/)?.[1] ?? "";
      r.view = head.match(/view (\S+)/)?.[1] ?? "";
      return r;
    };
    const old = parse(valueOf(d.root, id) ?? "");
    const now = parse(m.toks.slice(2).join(" "));
    const privilege = now.privilege || old.privilege;
    const view = now.view || old.view;
    const secret = now.secret || old.secret;
    setLine(d.root, [id, privilege && `privilege ${privilege}`, view && `view ${view}`, secret].filter(Boolean).join(" "), id);
    return "";
  },
  rsa: (d, m) => {
    const name = `${d.hostname}.${valueOf(d.root, "ip domain-name") ?? ""}`;
    if (!m.toks.includes("label")) {
      if (d.hostname === d.profile.hostname) {
        d.failed = true;
        return `% Please define a hostname other than ${d.profile.hostname}.\n`;
      }
      if (!valueOf(d.root, "ip domain-name")) {
        d.failed = true;
        return "% Please define a domain-name first.\n";
      }
    }
    const make = (bits: number) => {
      const had = d.rsa;
      d.rsa = bits;
      return `% Generating ${bits} bit RSA keys, keys will be non-exportable...\n[OK] (elapsed time was 0 seconds)\n${had ? "" : `\n*%SSH-5-ENABLED: SSH ${bits >= 768 ? "1.99" : "1.5"} has been enabled\n`}`;
    };
    const i = m.toks.indexOf("modulus");
    if (i >= 0) return `The name for the keys will be: ${name}\n\n% The key modulus size is ${m.toks[i + 1]} bits\n` + make(+m.toks[i + 1]);
    d.ask({
      prompt: "How many bits in the modulus [512]: ",
      accepts: (l) => /^\d*$/.test(l),
      skippable: true,
      run: (a) => {
        const bits = a.trim() ? +a : 512;
        if (!(bits >= 360 && bits <= 4096)) {
          d.failed = true;
          return "% A decimal number between 360 and 4096.\n";
        }
        return make(bits);
      },
    });
    return `The name for the keys will be: ${name}\nChoose the size of the key modulus in the range of 360 to 4096 for your\n  General Purpose Keys. Choosing a key modulus greater than 512 may take\n  a few minutes.\n\n`;
  },
  rsazero: (d) => {
    const had = d.rsa;
    d.rsa = 0;
    return had ? "% All RSA keys will be removed.\n" : "% No Signature RSA Keys found in configuration.\n";
  },

  banner: (d, m, no) => {
    const id = `banner ${m.toks[1]}`;
    if (no) {
      d.root.lines = d.root.lines.filter((l) => l.id !== id);
      return "";
    }
    const first = d.readBanner(m.toks.slice(2).join(" "));
    const store = (text: string) => setLine(d.root, `${id} ${text.trim()}`, id);
    if (first.done) {
      store(first.text);
      return "";
    }
    const lines = [first.text];
    const more = (): string =>
      d.ask({
        prompt: "",
        accepts: () => true,
        skippable: false,
        run: (l) => {
          const end = l.indexOf(first.delim);
          lines.push(end >= 0 ? l.slice(0, end) : l);
          if (end < 0) return more();
          store(lines.join("\n"));
          return "";
        },
      });
    more();
    return `Enter TEXT message.  End with the character '${first.delim}'.\n`;
  },

  passive: (_d, m, no, ctx) => {
    const name = m.toks[1];
    const id = `passive-interface ${name}`;
    for (const t of ctx.targets) {
      const all = has(t, "passive-interface default");
      if (name === "default") t.lines = t.lines.filter((l) => !/^(no )?passive-interface/.test(l.text));
      if (!no && !(all && name !== "default")) setLine(t, id, id);
      else if (no && all && name !== "default") setLine(t, `no ${id}`, id);
      else t.lines = t.lines.filter((l) => l.id !== id);
    }
    return "";
  },
  login: (d, m, no, ctx) => {
    if (no || m.canon !== "login") return;
    for (const t of ctx.targets) d.apply(t, m, false, "line");
    const miss = ctx.targets.filter((t) => !valueOf(t, "password"));
    return miss.map((t) => `% Login disabled on line ${t.header.includes("vty") ? 2 : 0}, until 'password' is set\n`).slice(0, 1).join("");
  },

  acl: (d, m, no) => {
    const n = m.toks[1];
    const type = +n < 100 || (+n >= 1300 && +n < 2000) ? "standard" : "extended";
    const header = `ip access-list ${type} ${n}`;
    if (no) {
      // 번호 ACL은 한 줄만 지워도 목록 전체가 지워진다
      d.root.children = d.root.children.filter((c) => c.header !== header);
      return "";
    }
    let s = child(d.root, header);
    if (!s) d.root.children.push((s = section(header, type === "standard" ? "nacl-std" : "nacl-ext")));
    addAce(s, null, normalizeAce(m.toks.slice(2).join(" ")));
    return "";
  },
  ace: (d, m, no, ctx) => {
    const seq = /^\d+$/.test(m.toks[0]) ? +m.toks[0] : null;
    const text = normalizeAce(m.toks.slice(seq === null ? 0 : 1).join(" "));
    for (const t of ctx.targets) {
      if (no) t.lines = t.lines.filter((l) => l.text.replace(/^\d+ /, "") !== text);
      else if (!addAce(t, seq, text)) {
        d.failed = true;
        return "% Duplicate sequence number\n";
      }
    }
    return "";
  },
  prefixlist: (d, m, no) => {
    const name = m.toks[2];
    const i = m.toks[3] === "seq" ? 5 : 3;
    const text = m.toks.slice(i).join(" ");
    const mine = d.root.lines.filter((l) => l.text.startsWith(`ip prefix-list ${name} seq `));
    const seqOf = (t: string) => +t.split(" ")[4];
    if (no) {
      d.root.lines = d.root.lines.filter((l) => !(mine.includes(l) && l.text.split(" ").slice(5).join(" ") === text));
      return "";
    }
    const seq = i === 5 ? +m.toks[4] : (Math.floor(Math.max(0, ...mine.map((l) => seqOf(l.text))) / 5) + 1) * 5;
    const id = `ip prefix-list ${name} seq ${seq}`;
    setLine(d.root, `${id} ${text}`, id);
    const others = d.root.lines.filter((l) => !l.text.startsWith(`ip prefix-list ${name} seq `));
    const sorted = d.root.lines.filter((l) => l.text.startsWith(`ip prefix-list ${name} seq `)).sort((a, b) => seqOf(a.text) - seqOf(b.text));
    d.root.lines = [...others, ...sorted];
    return "";
  },
};

function addAce(s: Section, seq: number | null, text: string): boolean {
  const seqOf = (t: string) => +t.split(" ")[0];
  if (s.lines.some((l) => l.text.replace(/^\d+ /, "") === text)) return true;
  if (seq !== null && s.lines.some((l) => seqOf(l.text) === seq)) return false;
  const n = seq ?? Math.max(0, ...s.lines.map((l) => seqOf(l.text))) + 10;
  s.lines.push({ text: `${n} ${text}`, id: `ace ${n}` });
  s.lines.sort((a, b) => seqOf(a.text) - seqOf(b.text));
  return true;
}

export const num = (ip: string) => ip.split(".").reduce((a, o) => ((a << 8) | +o) >>> 0, 0);
export const ipStr = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");

// ---------- EXEC 명령 처리기 ----------

const EXEC: Record<string, (d: IosDevice, m: Match<Def>, line: string) => string> = {
  enable: (d) => {
    const secret = d.root.lines.find((l) => l.id === "enable secret" || l.id === "enable password")?.text.split(" ").at(-1);
    if (!secret || d.level === "priv") {
      d.level = "priv";
      return "";
    }
    let tries = 0;
    const ask = (): string =>
      d.ask({
        prompt: "Password: ",
        hide: true,
        accepts: (l) => l === secret,
        skippable: false,
        run: (a) => {
          if (a.trim() === secret) {
            d.level = "priv";
            return "";
          }
          if (++tries < 3) return ask();
          d.failed = true;
          return "% Bad secrets\n\n";
        },
      });
    return ask();
  },
  disable: (d) => {
    d.level = "user";
    return "";
  },
  logout: (d) => {
    d.level = "user";
    return `\n\n${d.hostname} con0 is now available\n\nPress RETURN to get started.\n\n`;
  },
  conf: (d, m) => {
    const start = () => {
      d.startConfig();
      return "Enter configuration commands, one per line.  End with CNTL/Z.\n";
    };
    if (m.toks[1]) return start();
    return d.ask({ prompt: "Configuring from terminal, memory, or network [terminal]? ", accepts: (l) => /^t?/.test(l) && l.length < 9, skippable: true, run: start });
  },
  copy: (d, m) => {
    const [, from, to] = m.toks;
    if (from === "running-config" && to === "startup-config")
      return d.ask({
        prompt: "Destination filename [startup-config]? ",
        accepts: (l) => l === "" || l === "startup-config",
        skippable: true,
        run: () => {
          d.saveStartup();
          return "Building configuration...\n[OK]\n";
        },
      });
    return d.ask({ prompt: `Destination filename [${to.replace(/^\w+:/, "") || to}]? `, accepts: (l) => !l.includes(" "), skippable: true, run: () => "Copy complete (시뮬레이터: 파일은 실제로 저장되지 않습니다)\n" });
  },
  write: (d, m) => {
    if (m.toks[1] === "erase") return EXEC.erase(d, m, "");
    if (m.toks[1] === "terminal") return runShow(d, ["show", "running-config"]);
    d.saveStartup();
    return "Building configuration...\n[OK]\n";
  },
  erase: (d, m) =>
    d.ask(
      m.toks[0] === "delete"
        ? { prompt: `Delete ${m.toks[1]}? [confirm]`, accepts: (l) => /^y?(es)?$/i.test(l), skippable: true, run: () => "" }
        : {
            prompt: "Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]",
            accepts: (l) => /^y?(es)?$/i.test(l),
            skippable: true,
            run: () => {
              d.startup = null;
              return "[OK]\nErase of nvram: complete\n";
            },
          },
    ),
  reload: (d) => {
    const go = () =>
      d.ask({
        prompt: "Proceed with reload? [confirm]",
        accepts: (l) => /^y?(es)?$/i.test(l),
        skippable: true,
        run: (a) => {
          if (/^n/i.test(a)) return "";
          d.restart();
          return `\n${d.profile.model} 다시 시작 중...\n\nPress RETURN to get started.\n\n`;
        },
      });
    const dirty = !d.startup || d.signature(d.startup) !== d.signature();
    if (!dirty) return go();
    return d.ask({
      prompt: "System configuration has been modified. Save? [yes/no]: ",
      accepts: (l) => /^(y|yes|n|no)$/i.test(l),
      skippable: true,
      run: (a) => {
        if (/^y/i.test(a)) d.saveStartup();
        return go();
      },
    });
  },
  clockset: (d, m) => {
    const [, , time, a, b, year] = m.toks;
    const [day, month] = /^\d/.test(a) ? [a, b] : [b, a];
    const t = Date.parse(`${month} ${day}, ${year} ${time}`);
    if (!Number.isNaN(t)) d.clockOffset = t - Date.now();
    return "";
  },
  ping: (d, m) => {
    const ip = m.toks[1] === "ip" && m.toks[2] ? m.toks[2] : m.toks[1];
    const mine = d.root.children.some((c) => c.mode === "if" && !has(c, "shutdown") && valueOf(c, "ip address")?.startsWith(ip + " "));
    return `\nType escape sequence to abort.\nSending 5, 100-byte ICMP Echos to ${ip}, timeout is 2 seconds:\n${mine ? "!!!!!" : "....."}\nSuccess rate is ${mine ? "100 percent (5/5), round-trip min/avg/max = 1/1/1 ms" : "0 percent (0/5)"}\n${mine ? "" : "(시뮬레이터: 다른 장비와는 연결되어 있지 않습니다)\n"}`;
  },
  trace: (_d, m) => `\nType escape sequence to abort.\nTracing the route to ${m.toks[1]}\n\n  1  *  *  *\n(시뮬레이터: 다른 장비와는 연결되어 있지 않습니다)\n`,
  remote: (_d, m) => `Trying ${m.toks[1].split(" ").at(-1)} ...\n% Connection refused by remote host\n`,
  noop: () => "",
  show: (d, m) => runShow(d, m.toks),
};
