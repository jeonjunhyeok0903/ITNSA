/** 파일·문자열 기본 명령과 셸 내장 명령 */
import { Nano, Vim } from "./editor";
import { unescape } from "./parser";
import { EOF, globRe, type Cmd, type Ctx, type Run } from "./shell";
import { applyMode, basename, dirname, FsError, modeString, type Node } from "./vfs";

const toLines = (s: string) => (s === "" ? [] : s.replace(/\n$/, "").split("\n"));
const human = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)}M` : n >= 1024 ? `${(n / 1024).toFixed(1)}K` : String(n));
const size = (n: Node) => (n.type === "dir" ? 4096 : n.type === "link" ? n.target!.length : new TextEncoder().encode(n.gen ? n.gen() : n.content).length);
const day = (d: Date) => `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]} ${String(d.getDate()).padStart(2)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** 인자로 준 파일들(없으면 표준 입력)의 내용 */
function* inputs(c: Ctx, files: string[]): Run<{ name: string; text: string }[] | null> {
  if (!files.length) return [{ name: "-", text: yield* c.stdin() }];
  const out: { name: string; text: string }[] = [];
  let bad = false;
  for (const f of files) {
    if (f === "-") out.push({ name: f, text: yield* c.stdin() });
    else
      try {
        out.push({ name: f, text: c.fs.read(c.path(f)) });
      } catch (e) {
        bad = true;
        c.fail(`${f}: ${(e as Error).message}`);
      }
  }
  return bad && !out.length ? null : out;
}

/** grep·sed의 정규식을 JS 정규식으로 */
export function toRegex(src: string, extended: boolean, flags = ""): RegExp {
  let s = src.replace(/\[\[:(\w+):\]\]/g, (_, k) => ({ space: "\\s", digit: "\\d", alpha: "[A-Za-z]", alnum: "[A-Za-z0-9]", upper: "[A-Z]", lower: "[a-z]", blank: "[ \\t]", punct: "[!-/:-@\\[-`{-~]" })[k as "space"] ?? "");
  s = s.replace(/\[:(\w+):\]/g, (_, k) => ({ space: "\\s", digit: "\\d", alpha: "A-Za-z", alnum: "A-Za-z0-9", upper: "A-Z", lower: "a-z", blank: " \\t" })[k as "space"] ?? "");
  if (!extended) s = s.replace(/\\([(){}+?|])|\[[^\]]*\]|([(){}+?|])/g, (m, esc, bare) => esc ?? (bare ? `\\${bare}` : m));
  s = s.replace(/\\</g, "\\b(?=\\w)").replace(/\\>/g, "\\b(?<=\\w)");
  s = s.replace(/^(\(?)\*/, "$1\\*");
  return new RegExp(s, flags);
}

function* edit(c: Ctx, kind: "vim" | "nano", path: string | undefined, at = 0): Run {
  const full = path ? c.path(path) : "";
  const node = full ? c.fs.get(full) : null;
  if (node?.type === "dir") return c.raw(kind === "vim" ? `"${path}" is a directory` : `${path} is a directory`);
  if (c.piped) return c.fail("Warning: Input is not from a terminal");
  const file = { path: path ?? "", text: node ? c.fs.read(full) : null, save: (name: string, text: string) => void c.fs.write(c.path(name), text), read: (name: string) => c.fs.read(c.path(name)), dirOk: (name: string) => c.fs.isDir(dirname(c.path(name))) };
  const app = kind === "vim" ? new Vim(file, at, /set\s+(nu|number)|\bnu\b/.test(c.fs.readOr("/etc/vim/vimrc").replace(/^\s*".*$/gm, "") + c.fs.readOr("/root/.vimrc"))) : new Nano(file, at);
  while (!app.done) yield { screen: app };
  return 0;
}

const ls: Cmd = (c) => {
  const { o, rest } = c.opts("laAhdRrtSin1FCZ", { all: "a", color: "Z", human: "h" });
  const names = rest.length ? rest : ["."];
  let status = 0;
  const show = (list: [string, Node][], total: boolean) => {
    if (o.t) list.sort((a, b) => b[1].mtime.getTime() - a[1].mtime.getTime());
    if (o.r) list.reverse();
    if (o.l || o.n) {
      if (total) c.line(`total ${list.reduce((a, [, n]) => a + Math.ceil(size(n) / 1024), 0)}`);
      const w = Math.max(1, ...list.map(([, n]) => String(size(n)).length));
      for (const [name, n] of list) c.line(`${modeString(n)} ${n.type === "dir" ? (n.children!.size + 2) : 1} ${n.owner} ${n.group} ${(o.h ? human(size(n)) : String(size(n))).padStart(w)} ${day(n.mtime)} ${name}${n.type === "link" ? ` -> ${n.target}` : ""}`);
    } else if (list.length) c.line(list.map(([name, n]) => name + (o.F && n.type === "dir" ? "/" : "")).join(c.io.tty && !o["1"] ? "  " : "\n"));
  };
  const files: [string, Node][] = [];
  const dirs: string[] = [];
  for (const n of names) {
    const node = c.fs.get(c.path(n), !(o.l || o.d) || n.endsWith("/"));
    if (!node) status = c.fail(`cannot access '${n}': No such file or directory`, 2);
    else if (node.type === "dir" && !o.d) dirs.push(n);
    else files.push([n, node]);
  }
  show(files, false);
  const visit = (d: string, title: boolean, first: boolean) => {
    if (title) c.line(`${first ? "" : "\n"}${d}:`);
    const at = c.path(d);
    const all = c.fs.list(at).filter((x) => o.a || o.A || !x.startsWith("."));
    const list = all.map((x) => [x, c.fs.get(`${at}/${x}`, false)!] as [string, Node]);
    const self = c.fs.get(at)!;
    show(o.a ? [[".", self], ["..", self], ...list] : list, true);
    if (o.R) for (const [x, n] of list) if (n.type === "dir") visit(`${d.replace(/\/$/, "")}/${x}`, true, false);
  };
  dirs.forEach((d, i) => visit(d, names.length > 1 || !!o.R, i === 0 && !files.length));
  return status;
};

const copy: Cmd = (c) => {
  const move = c.name === "mv";
  const { o, rest } = c.opts("rRafivpnuTdL", { recursive: "r", preserve: "p" });
  if (rest.length < 2) return c.fail(rest.length ? `missing destination file operand after '${rest[0]}'` : "missing file operand");
  const dest = rest.pop()!;
  const intoDir = c.fs.isDir(c.path(dest));
  if (rest.length > 1 && !intoDir) return c.fail(`target '${dest}': ${c.fs.exists(c.path(dest)) ? "Not a directory" : "No such file or directory"}`);
  let s = 0;
  for (const src of rest) {
    const from = c.path(src);
    const n = c.fs.get(from, !move && !o.a && !o.d);
    if (!n) {
      s = c.fail(`cannot stat '${src}': No such file or directory`);
      continue;
    }
    if (!move && n.type === "dir" && !(o.r || o.R || o.a)) {
      s = c.fail(`-r not specified; omitting directory '${src}'`);
      continue;
    }
    const to = intoDir ? `${c.path(dest)}/${basename(from)}` : c.path(dest);
    if (from === to) {
      s = c.fail(`'${src}' and '${to}' are the same file`);
      continue;
    }
    if (!c.fs.isDir(dirname(to))) {
      s = c.fail(`cannot ${move ? "move" : "create regular file"} '${src}'${move ? ` to '${dest}'` : ""}: No such file or directory`);
      continue;
    }
    const copyInto = (path: string, node: Node) => {
      const old = c.fs.get(path, false);
      if (node.type === "dir" && old?.type === "dir") {
        for (const [k, ch] of node.children!) copyInto(`${path}/${k}`, ch);
        return;
      }
      if (old?.type === "file" && node.type === "file") {
        c.fs.write(path, node.gen ? node.gen() : node.content, false, node.opaque);
        if (o.p || o.a || move) Object.assign(old, { mode: node.mode, owner: node.owner, group: node.group });
        return;
      }
      const made = c.fs.clone(node);
      if (!(o.p || o.a || move)) {
        const reset = (x: Node) => {
          x.owner = x.group = "root";
          x.children?.forEach(reset);
        };
        reset(made);
      }
      if (old) c.fs.remove(path);
      c.fs.put(path, made);
    };
    copyInto(to, n);
    if (move) c.fs.remove(from);
    if (o.v) c.line(move ? `renamed '${src}' -> '${to}'` : `'${src}' -> '${to}'`);
  }
  return s;
};

const chown: Cmd = (c) => {
  const { o, rest } = c.opts("RhvfL", { recursive: "R", reference: "r:" });
  const spec = rest.shift();
  if (!spec || !rest.length) return c.fail(`missing operand${spec ? ` after '${spec}'` : ""}`);
  let [owner, group] = c.name === "chgrp" ? ["", spec] : spec.split(/[:.]/);
  if (owner && !c.sys.user(owner) && !/^\d+$/.test(owner)) return c.fail(`invalid user: '${spec}'`);
  if (group === "" && c.name === "chown") group = c.sys.groupName(c.sys.user(owner)?.gid ?? 0);
  if (group && !c.sys.groups.has(group) && !/^\d+$/.test(group)) return c.fail(`invalid group: '${spec}'`);
  owner = /^\d+$/.test(owner) ? (c.sys.users.find((u) => u.uid === Number(owner))?.name ?? owner) : owner;
  if (/^\d+$/.test(group ?? "")) group = c.sys.groupName(Number(group));
  return eachNode(c, rest, !!o.R, (n) => {
    if (owner) n.owner = owner;
    if (group) n.group = group;
  });
};
function eachNode(c: Ctx, paths: string[], deep: boolean, fn: (n: Node) => void): number {
  let s = 0;
  for (const p of paths) {
    if (!c.fs.get(c.path(p))) {
      s = c.fail(`cannot access '${p}': No such file or directory`);
      continue;
    }
    if (deep) for (const [, n] of c.fs.walk(c.path(p))) fn(n);
    else fn(c.fs.get(c.path(p))!);
  }
  return s;
}

const grep: Cmd = function* (c) {
  const { o, rest } = c.opts("EFGivnclrRqwoxhHsA:B:C:e:m:aP", { color: "Z", invert: "v" });
  const pat = o.e ?? rest.shift();
  if (pat === undefined) return c.raw("Usage: grep [OPTION]... PATTERNS [FILE]...", 2);
  const ext = !!o.E || !!o.P || c.name === "egrep";
  let re: RegExp;
  try {
    const base = o.F || c.name === "fgrep" ? new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : toRegex(pat, ext);
    re = new RegExp(o.x ? `^(?:${base.source})$` : o.w ? `\\b(?:${base.source})\\b` : base.source, (o.i ? "i" : "") + "g");
  } catch {
    return c.fail("Invalid regular expression", 2);
  }
  let files = rest;
  let status = 0;
  if (o.r || o.R) {
    files = [];
    for (const r of rest.length ? rest : ["."]) for (const [p, n] of c.fs.walk(c.path(r))) if (n.type === "file") files.push(r.startsWith("/") ? p : p.replace(c.sh.cwd + "/", ""));
  }
  const list: { name: string; text: string }[] = [];
  if (!files.length) list.push({ name: "(standard input)", text: yield* c.stdin() });
  for (const f of files)
    try {
      list.push({ name: f, text: c.fs.read(c.path(f)) });
    } catch (e) {
      status = 2;
      if (!o.s) c.fail(`${f}: ${(e as Error).message}`);
    }
  let hit = false;
  const named = (files.length > 1 || o.r || o.R || o.H) && !o.h;
  const after = Number(o.A ?? o.C ?? 0);
  const before = Number(o.B ?? o.C ?? 0);
  for (const { name, text } of list) {
    const ls = toLines(text);
    const match = ls.map((l) => (l.search(re) >= 0) !== !!o.v);
    const n = match.filter(Boolean).length;
    if (n) hit = true;
    if (o.q) continue;
    if (o.l) {
      if (n) c.line(name);
      continue;
    }
    if (o.c) {
      c.line(`${named ? name + ":" : ""}${n}`);
      continue;
    }
    ls.forEach((l, i) => {
      const near = match.slice(Math.max(0, i - after), i + before + 1).some(Boolean);
      if (!match[i] && !near) return;
      const pre = `${named ? name + (match[i] ? ":" : "-") : ""}${o.n ? `${i + 1}${match[i] ? ":" : "-"}` : ""}`;
      if (o.o) for (const m of l.matchAll(re)) c.line(pre + m[0]);
      else c.line(pre + l);
    });
  }
  return status || (hit ? 0 : 1);
};

// ── sed ───────────────────────────────────────────────────────

interface SedAddr {
  n?: number;
  last?: boolean;
  re?: RegExp;
}
interface SedCmd {
  a?: SedAddr;
  b?: SedAddr;
  not: boolean;
  op: string;
  re?: RegExp;
  to?: string;
  flags?: string;
  text?: string;
  body?: SedCmd[];
  active?: boolean;
}
function parseSed(src: string, ext: boolean): SedCmd[] {
  let i = 0;
  const until = (d: string) => {
    let s = "";
    while (i < src.length && src[i] !== d) {
      if (src[i] === "[" && d !== "[") {
        const end = src.indexOf("]", i + 2);
        if (end > 0 && !src.slice(i, end).includes("\n")) {
          s += src.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
      if (src[i] === "\\" && src[i + 1] === d) {
        s += d;
        i += 2;
      } else if (src[i] === "\\") {
        s += src.slice(i, i + 2);
        i += 2;
      } else s += src[i++];
    }
    i++;
    return s;
  };
  const addr = (): SedAddr | undefined => {
    const m = src.slice(i).match(/^\d+/);
    if (m) {
      i += m[0].length;
      return { n: Number(m[0]) };
    }
    if (src[i] === "$") {
      i++;
      return { last: true };
    }
    if (src[i] === "/" || (src[i] === "\\" && src[i + 1] !== "\n")) {
      if (src[i] === "\\") i++;
      const d = src[i++];
      const re = until(d);
      const ci = src[i] === "I";
      if (ci) i++;
      return { re: toRegex(re, ext, ci ? "i" : "") };
    }
  };
  const block = (): SedCmd[] => {
    const out: SedCmd[] = [];
    for (;;) {
      while (/[\s;]/.test(src[i] ?? "")) i++;
      if (i >= src.length) return out;
      if (src[i] === "}") {
        i++;
        return out;
      }
      const cmd: SedCmd = { not: false, op: "" };
      cmd.a = addr();
      if (cmd.a && src[i] === ",") {
        i++;
        cmd.b = addr();
      }
      while (src[i] === " ") i++;
      if (src[i] === "!") {
        cmd.not = true;
        i++;
      }
      while (src[i] === " ") i++;
      cmd.op = src[i++] ?? "";
      if (cmd.op === "{") cmd.body = block();
      else if (cmd.op === "s" || cmd.op === "y") {
        const d = src[i++];
        const re = until(d);
        cmd.to = until(d);
        cmd.flags = src.slice(i).match(/^[gpiIm\d]*/)![0];
        i += cmd.flags.length;
        if (cmd.op === "s") cmd.re = toRegex(re, ext, (/[iI]/.test(cmd.flags) ? "i" : "") + "g");
        else cmd.text = re;
      } else if ("aic".includes(cmd.op)) {
        const m = src.slice(i).match(/^\s*(\\\n)?\s*([^\n]*(?:\\\n[^\n]*)*)/)!;
        i += m[0].length;
        cmd.text = m[2].replace(/^\\(?=\s)/, "").replace(/\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\t/g, "\t");
      } else if (!"dpqnN=D".includes(cmd.op) || !cmd.op) throw new Error(`-e expression #1, char ${i}: unknown command: \`${cmd.op}'`);
      out.push(cmd);
    }
  };
  return block();
}
function runSed(cmds: SedCmd[], text: string, quiet: boolean): string {
  const lines = toLines(text);
  let out = "";
  const hit = (a: SedAddr, l: string, n: number) => (a.re ? a.re.test(l) : a.last ? n === lines.length : a.n === n);
  const reset = (list: SedCmd[]) => list.forEach((c) => ((c.active = false), c.body && reset(c.body)));
  reset(cmds);
  for (let n = 1; n <= lines.length; n++) {
    let l = lines[n - 1];
    let del = false;
    let quit = false;
    let after = "";
    const run = (list: SedCmd[]) => {
      for (const c of list) {
        let on = true;
        if (c.a && c.b) {
          if (c.active) {
            if (hit(c.b, l, n) || (c.b.n !== undefined && n >= c.b.n)) c.active = false;
          } else if ((on = hit(c.a, l, n))) c.active = !(c.b.n !== undefined && c.b.n <= n);
        } else if (c.a) on = hit(c.a, l, n);
        if (on === c.not) continue;
        switch (c.op) {
          case "{": run(c.body!); break;
          case "d": del = true; return;
          case "p": out += l + "\n"; break;
          case "q": quit = true; return;
          case "=": out += n + "\n"; break;
          case "a": after += c.text + "\n"; break;
          case "i": out += c.text + "\n"; break;
          case "c": if (!c.b || !c.active) out += c.text + "\n"; del = true; return;
          case "y": l = [...l].map((ch) => { const k = c.text!.indexOf(ch); return k < 0 ? ch : c.to![k]; }).join(""); break;
          case "s": {
            let k = 0;
            const only = Number(c.flags!.match(/\d+/)?.[0] ?? 0);
            let did = false;
            l = l.replace(c.re!, (...m) => {
              k++;
              if (only ? k < only || (k > only && !c.flags!.includes("g")) : k > 1 && !c.flags!.includes("g")) return m[0];
              did = true;
              return c.to!.replace(/\\(\d|n|t|&|[\s\S])|&/g, (all, e) => (all === "&" ? m[0] : /\d/.test(e) ? (typeof m[Number(e)] === "string" || e === "0" ? (m[Number(e)] ?? "") : "") : e === "n" ? "\n" : e === "t" ? "\t" : e));
            });
            if (did && c.flags!.includes("p")) out += l + "\n";
          }
        }
        if (del || quit) return;
      }
    };
    run(cmds);
    if (!del && !quiet) out += l + "\n";
    out += after;
    if (quit) break;
  }
  return out;
}
const sed: Cmd = function* (c) {
  const exprs: string[] = [];
  const files: string[] = [];
  let quiet = false;
  let ext = false;
  let inPlace: string | null = null;
  for (let i = 0; i < c.args.length; i++) {
    const a = c.args[i];
    if (a === "-e" || a === "--expression") exprs.push(c.args[++i] ?? "");
    else if (/^--in-place/.test(a)) inPlace = a.split("=")[1] ?? "";
    else if (a === "-i" || /^-i\./.test(a)) inPlace = a.slice(2);
    else if (/^-[nErsi]+$/.test(a)) {
      quiet ||= a.includes("n");
      ext ||= /[Er]/.test(a);
      if (a.includes("i")) inPlace = "";
    } else if (!exprs.length && !files.length && !c.args.includes("-e")) exprs.push(a);
    else files.push(a);
  }
  if (!exprs.length) return c.raw("Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...");
  let cmds: SedCmd[];
  try {
    cmds = parseSed(exprs.join("\n"), ext);
  } catch (e) {
    return c.fail((e as Error).message);
  }
  if (inPlace === null) {
    const list = yield* inputs(c, files);
    if (!list) return 2;
    c.out(runSed(cmds, list.map((x) => x.text).join(""), quiet));
    return 0;
  }
  let s = 0;
  for (const f of files) {
    const n = c.fs.get(c.path(f));
    if (!n) {
      s = c.fail(`can't read ${f}: No such file or directory`, 2);
      continue;
    }
    const text = c.fs.read(c.path(f));
    if (inPlace) c.fs.write(c.path(f + inPlace), text);
    c.fs.write(c.path(f), runSed(cmds, text, quiet));
  }
  return s;
};

// ── awk (한 줄 명령에서 흔히 쓰는 부분) ─────────────────────────

const awk: Cmd = function* (c) {
  const { o, rest } = c.opts("F:v:");
  const prog = rest.shift() ?? "";
  const list = yield* inputs(c, rest);
  if (!list) return 2;
  const vars: Record<string, string> = {};
  if (o.v) vars[o.v.split("=")[0]] = o.v.slice(o.v.indexOf("=") + 1);
  const rules = [...prog.matchAll(/([^{}]*)(?:\{([^{}]*)\})?/g)].filter((m) => m[0].trim()).map((m) => ({ when: m[1].trim(), body: m[2] }));
  const sep = o.F ? (o.F === "|" ? "|" : o.F.length === 1 ? o.F : new RegExp(o.F)) : /\s+/;
  let NR = 0;
  let f: string[] = [];
  const value = (e: string): string => {
    const out: string[] = [];
    for (const t of e.match(/"(?:\\.|[^"\\])*"|\$NF|\$\(?\w+\)?|[A-Za-z_]\w*|[\d.]+/g) ?? []) {
      if (t[0] === '"') out.push(unescape(t.slice(1, -1)));
      else if (t === "$NF") out.push(f.at(-1) ?? "");
      else if (t[0] === "$") out.push(f[Number(t.replace(/\D/g, ""))] ?? "");
      else if (t === "NR") out.push(String(NR));
      else if (t === "NF") out.push(String(f.length - 1));
      else out.push(/^[\d.]+$/.test(t) ? t : (vars[t] ?? ""));
    }
    return out.join("");
  };
  const test = (w: string): boolean => {
    if (!w) return true;
    if (w.includes("&&")) return w.split("&&").every((x) => test(x.trim()));
    if (w.includes("||")) return w.split("||").some((x) => test(x.trim()));
    let m = w.match(/^(!?)\/(.*)\/$/);
    if (m) return toRegex(m[2], true).test(f[0]) !== !!m[1];
    m = w.match(/^(.+?)\s*(!?~)\s*\/(.*)\/$/);
    if (m) return toRegex(m[3], true).test(value(m[1])) === (m[2] === "~");
    m = w.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
    if (m) {
      const [a, b] = [value(m[1]), value(m[3])];
      const num = a !== "" && b !== "" && !isNaN(Number(a)) && !isNaN(Number(b));
      const d = num ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0;
      return { "==": d === 0, "!=": d !== 0, ">": d > 0, "<": d < 0, ">=": d >= 0, "<=": d <= 0 }[m[2]]!;
    }
    return !!value(w) && value(w) !== "0";
  };
  const act = (body: string | undefined) => {
    for (const st of (body ?? "print").split(";").map((x) => x.trim()).filter(Boolean)) {
      const p = st.match(/^print\b\s*(.*)$/);
      if (p) c.line(p[1] ? p[1].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(value).join(" ") : f[0]);
    }
  };
  for (const { text } of list)
    for (const l of toLines(text)) {
      NR++;
      const s = o.F ? l : l.trim();
      f = [l, ...(s ? s.split(sep) : [])];
      for (const r of rules) if (r.when !== "BEGIN" && r.when !== "END" && test(r.when)) act(r.body);
    }
  for (const r of rules) if (r.when === "END") act(r.body);
  return 0;
};

// ── test / [ / [[ ─────────────────────────────────────────────

const test: Cmd = (c) => {
  const a = [...c.args];
  const end = { "[": "]", "[[": "]]" }[c.name];
  if (end && a.pop() !== end) return c.raw(`-bash: ${c.name}: missing \`${end}'`, 2);
  let i = 0;
  const or = (): boolean => {
    let v = and();
    while (a[i] === "-o" || a[i] === "||") {
      i++;
      v = and() || v;
    }
    return v;
  };
  const and = (): boolean => {
    let v = not();
    while (a[i] === "-a" || a[i] === "&&") {
      i++;
      v = not() && v;
    }
    return v;
  };
  const not = (): boolean => {
    if (a[i] === "!" && a.length > i + 1) {
      i++;
      return !not();
    }
    if (a[i] === "(") {
      i++;
      const v = or();
      i++;
      return v;
    }
    const [x, op, y] = a.slice(i);
    if (op !== undefined && /^(=|==|!=|=~|<|>|-eq|-ne|-lt|-le|-gt|-ge|-nt|-ot)$/.test(op)) {
      i += 3;
      const n = (s: string) => c.sh.arith(s || "0");
      switch (op) {
        case "=": case "==": return c.name === "[[" ? globRe(y).test(x) : x === y;
        case "!=": return c.name === "[[" ? !globRe(y).test(x) : x !== y;
        case "=~": return toRegex(y, true).test(x);
        case "<": return x < y;
        case ">": return x > y;
        case "-eq": return n(x) === n(y);
        case "-ne": return n(x) !== n(y);
        case "-lt": return n(x) < n(y);
        case "-le": return n(x) <= n(y);
        case "-gt": return n(x) > n(y);
        case "-ge": return n(x) >= n(y);
      }
      return false;
    }
    if (/^-[a-zA-Z]$/.test(x ?? "") && op !== undefined) {
      i += 2;
      const node = c.fs.get(c.path(op));
      switch (x) {
        case "-n": return op !== "";
        case "-z": return op === "";
        case "-e": case "-r": case "-w": return !!node;
        case "-f": return node?.type === "file";
        case "-d": return node?.type === "dir";
        case "-L": case "-h": return c.fs.get(c.path(op), false)?.type === "link";
        case "-s": return !!node && size(node) > 0;
        case "-x": return !!node && (node.mode & 0o111) !== 0;
        case "-b": return node?.type === "dev";
        case "-v": return c.sh.vars.has(op);
      }
      return false;
    }
    i++;
    return !!x;
  };
  return or() ? 0 : 1;
};

const echo: Cmd = (c) => {
  let nl = true;
  let esc = false;
  const a = [...c.args];
  while (a.length && /^-[neE]+$/.test(a[0])) {
    const f = a.shift()!;
    if (f.includes("n")) nl = false;
    if (f.includes("e")) esc = true;
  }
  const s = a.join(" ");
  c.out((esc ? unescape(s) : s) + (nl ? "\n" : ""));
};
const printf: Cmd = (c) => {
  const [fmt = "", ...a] = c.args;
  const f = unescape(fmt);
  const uses = /%[-0]?\d*(?:\.\d+)?[sdiqx]/.test(f);
  do {
    c.out(
      f.replace(/%(%|([-0]?)(\d*)(?:\.\d+)?([sdiqxb]))/g, (_, all, flag, w, t) => {
        if (all === "%") return "%";
        let v = a.shift() ?? "";
        if (t === "d" || t === "i") v = String(parseInt(v || "0", 10) || 0);
        if (t === "x") v = Number(v).toString(16);
        if (t === "b") v = unescape(v);
        return flag === "-" ? v.padEnd(Number(w)) : v.padStart(Number(w), flag === "0" ? "0" : " ");
      }),
    );
  } while (uses && a.length);
};

const find: Cmd = function* (c) {
  const paths: string[] = [];
  const a = [...c.args];
  while (a.length && !/^[-!(]/.test(a[0])) paths.push(a.shift()!);
  const tests: ((p: string, n: Node, depth: number) => boolean)[] = [];
  let exec: string[] | null = null;
  let del = false;
  let neg = false;
  const add = (f: (p: string, n: Node, depth: number) => boolean) => {
    const no = neg;
    neg = false;
    tests.push((p, n, d) => f(p, n, d) !== no);
  };
  while (a.length) {
    const x = a.shift()!;
    if (x === "!" || x === "-not") neg = true;
    else if (x === "-name" || x === "-iname") {
      const re = new RegExp(globRe(a.shift() ?? "").source, x === "-iname" ? "i" : "");
      add((p) => re.test(basename(p)));
    } else if (x === "-type") {
      const t = { f: "file", d: "dir", l: "link", b: "dev" }[a.shift() ?? "f"];
      add((_, n) => n.type === t);
    } else if (x === "-user") {
      const u = a.shift();
      add((_, n) => n.owner === u);
    } else if (x === "-group") {
      const g = a.shift();
      add((_, n) => n.group === g);
    } else if (x === "-perm") {
      const m = a.shift() ?? "0";
      const v = parseInt(m.replace(/^[-/]/, ""), 8);
      add((_, n) => (m[0] === "-" ? (n.mode & v) === v : m[0] === "/" ? (n.mode & v) !== 0 : (n.mode & 0o7777) === v));
    } else if (x === "-maxdepth" || x === "-mindepth") {
      const n = Number(a.shift());
      add((_, __, d) => (x === "-maxdepth" ? d <= n : d >= n));
    } else if (x === "-exec") {
      exec = [];
      while (a.length && a[0] !== ";" && a[0] !== "+") exec.push(a.shift()!);
      a.shift();
    } else if (x === "-delete") del = true;
    else if (/^-(size|mtime|mmin|newer|ctime)$/.test(x)) a.shift();
  }
  let s = 0;
  for (const p of paths.length ? paths : ["."]) {
    const root = c.path(p);
    if (!c.fs.get(root)) {
      s = c.fail(`'${p}': No such file or directory`);
      continue;
    }
    for (const [path, n] of [...c.fs.walk(root)]) {
      const rel = path === root ? p : p.replace(/\/$/, "") + path.slice(root === "/" ? 0 : root.length);
      const depth = path === root ? 0 : path.slice(root === "/" ? 0 : root.length).split("/").length - 1;
      if (!tests.every((t) => t(path, n, depth))) continue;
      if (exec) yield* c.sh.call(exec.map((x) => x.replace("{}", rel)), c.io);
      else if (del) c.fs.remove(path);
      else c.line(rel);
    }
  }
  return s;
};

const tar: Cmd = (c) => {
  let a = [...c.args];
  if (a[0] && !a[0].startsWith("-")) a[0] = "-" + a[0];
  c.args = a;
  const { o, rest } = c.opts("cxtzjJvf:C:pP", { file: "f:" });
  if (!o.f) return c.fail("Refusing to read archive contents from terminal (missing -f option?)", 2);
  const base = c.path(o.C ?? ".");
  if (o.c) {
    const list: [string, Node][] = [];
    for (const r of rest) for (const [p, n] of c.fs.walk(r.startsWith("/") ? r : `${base}/${r}`)) list.push([p.startsWith(base + "/") ? p.slice(base.length + 1) : p.slice(1), n]);
    if (!list.length) return c.fail("Cowardly refusing to create an empty archive", 2);
    c.fs.write(c.path(o.f), JSON.stringify(list.filter(([, n]) => n.type === "file").map(([p, n]) => [p, n.content])), false, true);
    if (o.v) list.forEach(([p]) => c.line(p));
    return 0;
  }
  let files: [string, string][] = [];
  const text = c.fs.read(c.path(o.f));
  try {
    files = JSON.parse(text);
  } catch {
    return c.fail("This does not look like a tar archive", 2);
  }
  if (!c.fs.isDir(base)) return c.fail(`${o.C}: Cannot open: No such file or directory`, 2);
  for (const [p, t] of files) {
    if (o.v || o.t) c.line(p);
    if (o.x) {
      c.fs.mkdir(dirname(`${base}/${p}`), true);
      c.fs.write(`${base}/${p}`, t);
    }
  }
};

/** 내용에서 만든 가짜 해시 (같은 내용이면 같은 값) */
const digest = (s: string, len: number) => {
  let h = 0x811c9dc5;
  let out = "";
  for (let r = 0; out.length < len; r++) {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    h = Math.imul(h ^ r, 16777619) >>> 0;
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, len);
};
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

const perLine = (fn: (c: Ctx, o: Record<string, string>, lines: string[]) => string[], spec: string): Cmd =>
  function* (c) {
    const { o, rest } = c.opts(spec);
    const list = yield* inputs(c, rest);
    if (!list) return 1;
    c.out(fn(c, o, list.flatMap((x) => toLines(x.text))).map((l) => l + "\n").join(""));
    return 0;
  };
const ranges = (spec: string) => spec.split(",").map((r) => (r.includes("-") ? [Number(r.split("-")[0] || 1), Number(r.split("-")[1] || Infinity)] : [Number(r), Number(r)]));

const headTail: Cmd = function* (c) {
  const a = c.args.map((x) => (/^-\d+$/.test(x) ? `-n${x.slice(1)}` : x));
  c.args = a;
  const { o, rest } = c.opts("n:c:fqF", { lines: "n:" });
  const list = yield* inputs(c, rest);
  if (!list) return 1;
  const n = o.n ?? "10";
  list.forEach(({ name, text }, i) => {
    if (list.length > 1) c.line(`${i ? "\n" : ""}==> ${name} <==`);
    const l = toLines(text);
    const k = Number(n.replace("+", ""));
    c.out((c.name === "head" ? (k < 0 ? l.slice(0, k) : l.slice(0, k)) : n.startsWith("+") ? l.slice(k - 1) : l.slice(-Math.abs(k) || l.length)).map((x) => x + "\n").join(""));
  });
  return 0;
};

export const CORE: Record<string, Cmd> = {
  ":": () => 0,
  true: () => 0,
  false: () => 1,
  ls,
  dir: ls,
  cd: (c) => {
    const to = c.args[0] === "-" ? (c.sh.vars.get("OLDPWD") ?? c.sh.cwd) : (c.args[0] ?? c.sh.vars.get("HOME")!);
    const { path, node } = safeLocate(c, c.path(to));
    if (!node) return c.raw(`-bash: cd: ${to}: No such file or directory`);
    if (node.type !== "dir") return c.raw(`-bash: cd: ${to}: Not a directory`);
    c.sh.vars.set("OLDPWD", c.sh.cwd);
    c.sh.cwd = path;
    if (c.args[0] === "-") c.line(path);
  },
  pwd: (c) => c.line(c.sh.cwd),
  cat: function* (c) {
    const { o, rest } = c.opts("nAbsEvT");
    const list = yield* inputs(c, rest);
    if (!list) return 1;
    const text = list.map((x) => x.text).join("");
    c.out(o.n || o.b ? toLines(text).map((l, i) => `${String(i + 1).padStart(6)}\t${l}\n`).join("") : o.A ? text.replace(/\t/g, "^I").replace(/\n/g, "$\n") : text);
    return list.length < rest.length ? 1 : 0;
  },
  tac: perLine((_, __, l) => l.reverse(), ""),
  echo,
  printf,
  mkdir: (c) => {
    const { o, rest, bad } = c.opts("pvm:", { parents: "p", mode: "m:" });
    if (bad) return c.fail(`invalid option -- '${bad}'`);
    if (!rest.length) return c.fail("missing operand");
    let s = 0;
    for (const r of rest)
      try {
        c.fs.mkdir(c.path(r), !!o.p);
        if (o.m) c.fs.get(c.path(r))!.mode = applyMode(0o755, o.m, true) ?? 0o755;
        if (o.v) c.line(`mkdir: created directory '${r}'`);
      } catch (e) {
        s = c.fail(`cannot create directory '${r}': ${(e as Error).message}`);
      }
    return s;
  },
  rmdir: (c) => {
    for (const r of c.args.filter((x) => !x.startsWith("-"))) {
      const n = c.fs.get(c.path(r));
      if (!n) return c.fail(`failed to remove '${r}': No such file or directory`);
      if (n.type !== "dir" || n.children!.size) return c.fail(`failed to remove '${r}': ${n.type === "dir" ? "Directory not empty" : "Not a directory"}`);
      c.fs.remove(c.path(r));
    }
  },
  touch: (c) => {
    if (!c.args.length) return c.fail("missing file operand");
    for (const r of c.args.filter((x) => !x.startsWith("-")))
      try {
        c.fs.write(c.path(r), "", true);
      } catch (e) {
        if ((e as Error).message !== "Is a directory") return c.fail(`cannot touch '${r}': ${(e as Error).message}`);
      }
  },
  rm: (c) => {
    const { o, rest } = c.opts("rRfivd", { recursive: "r", force: "f" });
    if (!rest.length && !o.f) return c.fail("missing operand");
    let s = 0;
    for (const r of rest) {
      const p = c.path(r);
      const n = c.fs.get(p, false);
      if (!n) {
        if (!o.f) s = c.fail(`cannot remove '${r}': No such file or directory`);
      } else if (n.type === "dir" && !o.r && !o.R) s = c.fail(`cannot remove '${r}': Is a directory`);
      else if (p === "/") s = c.fail("it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe");
      else c.fs.remove(p);
    }
    return s;
  },
  unlink: (c) => {
    if (c.args.length !== 1) return c.fail(c.args.length ? `extra operand '${c.args[1]}'` : "missing operand");
    const p = c.path(c.args[0]);
    const n = c.fs.get(p, false);
    if (!n) return c.fail(`cannot unlink '${c.args[0]}': No such file or directory`);
    if (n.type === "dir") return c.fail(`cannot unlink '${c.args[0]}': Is a directory`);
    c.fs.remove(p);
  },
  cp: copy,
  mv: copy,
  install: (c) => {
    const { o, rest } = c.opts("dm:o:g:D");
    const targets = o.d ? rest : [rest.at(-1)!];
    if (o.d) for (const r of rest) c.fs.mkdir(c.path(r), true);
    else {
      const to = c.fs.isDir(c.path(rest[1])) ? `${c.path(rest[1])}/${basename(rest[0])}` : c.path(rest[1]);
      const src = c.fs.need(c.path(rest[0]));
      c.fs.write(to, src.content, false, src.opaque);
      targets[0] = to;
    }
    for (const t of targets) {
      const n = c.fs.get(c.path(t))!;
      n.mode = applyMode(0o755, o.m ?? "755", !!o.d) ?? 0o755;
      if (o.o) n.owner = o.o;
      if (o.g) n.group = o.g;
    }
  },
  ln: (c) => {
    const { o, rest } = c.opts("sfnvrT", { symbolic: "s", force: "f" });
    if (!rest.length) return c.fail("missing file operand");
    const [target, dest = "."] = rest;
    let to = c.path(dest);
    if (c.fs.isDir(to) && !(o.n && c.fs.get(to, false)?.type === "link")) to = `${to}/${basename(target)}`;
    const old = c.fs.get(to, false);
    if (old) {
      if (!o.f) return c.fail(`failed to create ${o.s ? "symbolic" : "hard"} link '${dest}': File exists`);
      c.fs.remove(to);
    }
    if (o.s) c.fs.symlink(target, to);
    else {
      const n = c.fs.get(c.path(target));
      if (!n) return c.fail(`failed to access '${target}': No such file or directory`);
      c.fs.put(to, c.fs.clone(n));
    }
  },
  chmod: (c) => {
    const deep = c.args.some((a) => /^-[vf]*R[vf]*$|^--recursive$/.test(a));
    const rest = c.args.filter((a) => !/^-([Rvf]+|-recursive)$/.test(a));
    const spec = rest.shift();
    if (!spec || !rest.length) return c.fail(`missing operand${spec ? ` after '${spec}'` : ""}`);
    if (applyMode(0, spec, false) === null) return c.fail(`invalid mode: '${spec}'`);
    return eachNode(c, rest, deep, (n) => void (n.mode = applyMode(n.mode, spec, n.type === "dir")!));
  },
  chown,
  chgrp: chown,
  grep,
  egrep: grep,
  fgrep: grep,
  sed,
  awk,
  gawk: awk,
  cut: perLine((_, o, lines) => {
    const d = o.d ?? "\t";
    return lines.map((l) => {
      if (o.c) return ranges(o.c).map(([a, b]) => l.slice(a - 1, b)).join("");
      const f = l.split(d);
      return f.length === 1 ? l : ranges(o.f ?? "1").flatMap(([a, b]) => f.slice(a - 1, b)).join(d);
    });
  }, "d:f:c:s"),
  sort: perLine((_, o, l) => {
    const key = (x: string) => (o.k ? (x.trim().split(o.t ?? /\s+/)[parseInt(o.k) - 1] ?? "") : x);
    l.sort((a, b) => (o.n || o.h ? parseFloat(key(a) || "0") - parseFloat(key(b) || "0") : key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    if (o.r) l.reverse();
    return o.u ? [...new Set(l)] : l;
  }, "nrut:k:hfbV"),
  uniq: perLine((_, o, l) => {
    const g: [string, number][] = [];
    for (const x of l) if (g.at(-1)?.[0] === x) g.at(-1)![1]++;
      else g.push([x, 1]);
    return g.filter(([, n]) => (!o.d || n > 1) && (!o.u || n === 1)).map(([x, n]) => (o.c ? `${String(n).padStart(7)} ${x}` : x));
  }, "cdui"),
  nl: perLine((_, __, l) => l.map((x, i) => `${String(i + 1).padStart(6)}\t${x}`), "ba:"),
  rev: perLine((_, __, l) => l.map((x) => [...x].reverse().join("")), ""),
  column: perLine((_, __, l) => l, "ts:"),
  wc: function* (c) {
    const { o, rest } = c.opts("lwcm");
    const list = yield* inputs(c, rest);
    if (!list) return 1;
    for (const { name, text } of list) {
      const v = [(text.match(/\n/g) ?? []).length, text.split(/\s+/).filter(Boolean).length, text.length];
      const pick = o.l || o.w || o.c || o.m ? [o.l && v[0], o.w && v[1], (o.c || o.m) && v[2]].filter((x) => typeof x === "number") : v;
      c.line(pick.join(" ") + (name === "-" ? "" : ` ${name}`));
    }
    return 0;
  },
  head: headTail,
  tail: headTail,
  tr: function* (c) {
    const del = c.args[0] === "-d";
    const squeeze = c.args[0] === "-s";
    const a = c.args.filter((x) => !/^-[dsc]$/.test(x));
    const set = (s = "") => unescape(s).replace(/\[:(\w+):\]/g, (_, k) => ({ upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", lower: "abcdefghijklmnopqrstuvwxyz", digit: "0123456789", space: " \t\n" })[k as "upper"] ?? "").replace(/(.)-(.)/g, (_, x: string, y: string) => Array.from({ length: y.charCodeAt(0) - x.charCodeAt(0) + 1 }, (_, i) => String.fromCharCode(x.charCodeAt(0) + i)).join(""));
    const [from, to] = [set(a[0]), set(a[1])];
    const text = yield* c.stdin();
    let out = [...text].flatMap((ch) => { const i = from.indexOf(ch); return i < 0 ? [ch] : del ? [] : [to ? (to[i] ?? to.at(-1)!) : ch]; }).join("");
    if (squeeze) out = out.replace(/([\s\S])\1+/g, (m, ch) => ((to || from).includes(ch) ? ch : m));
    c.out(out);
    return 0;
  },
  tee: function* (c) {
    const { o, rest } = c.opts("ai", { append: "a" });
    const text = yield* c.stdin();
    c.out(text);
    for (const f of rest)
      try {
        c.fs.write(c.path(f), text, !!o.a);
      } catch (e) {
        return c.fail(`${f}: ${(e as Error).message}`);
      }
    return 0;
  },
  find,
  xargs: function* (c) {
    const a = [...c.args];
    let per = Infinity;
    let sub = "";
    while (a[0]?.startsWith("-")) {
      const f = a.shift()!;
      if (f === "-I") sub = a.shift()!;
      else if (f === "-n") per = Number(a.shift());
    }
    const words = (yield* c.stdin()).split(sub ? "\n" : /\s+/).filter(Boolean);
    const cmd = a.length ? a : ["echo"];
    let s = 0;
    if (sub) for (const w of words) s = yield* c.sh.call(cmd.map((x) => x.split(sub).join(w)), c.io);
    else for (let i = 0; i < Math.max(1, words.length); i += per) s = yield* c.sh.call([...cmd, ...words.slice(i, i + per)], c.io);
    return s;
  },
  stat: (c) => {
    const { o, rest } = c.opts("c:");
    for (const r of rest) {
      const n = c.fs.need(c.path(r), false);
      const oct = n.mode.toString(8).padStart(3, "0");
      if (o.c) c.line(o.c.replace(/%a/g, oct).replace(/%A/g, modeString(n)).replace(/%U/g, n.owner).replace(/%G/g, n.group).replace(/%n/g, r).replace(/%s/g, String(size(n))));
      else c.line(`  File: ${r}\n  Size: ${size(n)}\nAccess: (${oct.padStart(4, "0")}/${modeString(n)})  Uid: ( ${n.owner})   Gid: ( ${n.group})`);
    }
  },
  file: (c) => c.args.forEach((f) => { const n = c.fs.need(c.path(f)); c.line(`${f}: ${n.type === "dir" ? "directory" : n.content ? "ASCII text" : "empty"}`); }),
  diff: (c) => {
    const [a, b] = c.args.filter((x) => !x.startsWith("-")).map((f) => toLines(c.fs.read(c.path(f))));
    const onlyA = a.filter((x) => !b.includes(x));
    const onlyB = b.filter((x) => !a.includes(x));
    onlyA.forEach((x) => c.line(`< ${x}`));
    if (onlyA.length && onlyB.length) c.line("---");
    onlyB.forEach((x) => c.line(`> ${x}`));
    return onlyA.length || onlyB.length ? 1 : 0;
  },
  which: (c) => {
    let s = 0;
    for (const a of c.args) if (c.sys.hasCommand(a)) c.line(`/usr/bin/${a}`);
      else s = 1;
    return s;
  },
  type: (c) => c.args.forEach((a) => (c.sys.hasCommand(a) ? c.line(`${a} is /usr/bin/${a}`) : c.raw(`-bash: type: ${a}: not found`))),
  command: function* (c) {
    if (c.args[0] === "-v") return c.sys.hasCommand(c.args[1]) ? (c.line(`/usr/bin/${c.args[1]}`), 0) : 1;
    return yield* c.sh.call(c.args, c.io);
  },
  test,
  "[": test,
  "[[": test,
  export: (c) => {
    for (const a of c.args) {
      const i = a.indexOf("=");
      const k = i < 0 ? a : a.slice(0, i);
      if (i >= 0) c.sh.vars.set(k, a.slice(i + 1));
      c.sh.exported.add(k);
    }
    if (!c.args.length) for (const k of c.sh.exported) c.line(`declare -x ${k}="${c.sh.vars.get(k) ?? ""}"`);
  },
  declare: () => 0,
  unset: (c) => c.args.forEach((a) => c.sh.vars.delete(a)),
  set: (c) => {
    if (c.args[0] === "--") c.sh.args = c.args.slice(1);
    else if (c.args.length && !/^[-+]/.test(c.args[0])) c.sh.args = c.args;
    else if (!c.args.length) for (const [k, v] of c.sh.vars) c.line(`${k}=${v}`);
  },
  shift: (c) => void c.sh.args.splice(0, Number(c.args[0] ?? 1)),
  read: function* (c) {
    const { o, rest } = c.opts("rsp:a:n:t:");
    const l: string | null = c.piped ? c.readLine() : yield { prompt: o.p ?? "", hidden: !!o.s };
    if (l === null || l === EOF) return 1;
    const names = rest.length ? rest : ["REPLY"];
    const w = l.trim().split(/\s+/);
    names.forEach((n, i) => c.sh.vars.set(n, i === names.length - 1 ? w.slice(i).join(" ") : (w[i] ?? "")));
    return 0;
  },
  source: function* (c) {
    const f = c.args[0];
    if (!f) return c.raw("-bash: source: filename argument required", 2);
    const n = c.fs.get(c.path(f));
    if (!n) return c.raw(`-bash: ${f}: No such file or directory`);
    return yield* c.sh.source(c.fs.read(c.path(f)), c.io);
  },
  bash: function* (c) {
    const a = c.args.filter((x) => !/^-[xelui]+$/.test(x));
    if (a[0] === "-c") return yield* c.sh.script(a[1] ?? "", a.slice(3), c.io);
    if (!a.length) return c.piped ? yield* c.sh.script(yield* c.stdin(), [], c.io) : 0;
    const n = c.fs.get(c.path(a[0]));
    if (!n) return c.raw(`bash: ${a[0]}: No such file or directory`, 127);
    return yield* c.sh.script(c.fs.read(c.path(a[0])), a.slice(1), c.io);
  },
  exec: function* (c) {
    return c.args.length && c.args[0] !== "bash" ? yield* c.sh.call(c.args, c.io) : 0;
  },
  sudo: function* (c) {
    const { o, rest } = splitSudo(c.args);
    if (!rest.length) return o.i || o.s ? 0 : c.raw("usage: sudo -h | -K | -k | -V\nusage: sudo [-u user] command");
    if (o.u && !c.sys.user(o.u)) return c.fail(`unknown user ${o.u}`);
    return yield* c.sh.call(rest, c.io);
  },
  su: function* (c) {
    const { o, rest } = c.opts("lc:s:", { command: "c:", login: "l" });
    const u = c.sys.user(rest.filter((x) => x !== "-")[0] ?? "root");
    if (!u) return c.fail(`user ${rest.at(-1)} does not exist or the user entry does not contain all the required fields`);
    if (o.c) return yield* c.sh.script(o.c, [], c.io);
    const saved = [c.sh.vars.get("USER")!, c.sh.vars.get("HOME")!, c.sh.cwd] as const;
    c.sh.vars.set("USER", u.name);
    c.sh.vars.set("HOME", u.home);
    if ((c.args[0] === "-" || o.l) && c.fs.isDir(u.home)) c.sh.cwd = u.home;
    c.sh.userStack.push(saved);
    return 0;
  },
  time: function* (c) {
    return yield* c.sh.call(c.args, c.io);
  },
  nohup: function* (c) {
    return yield* c.sh.call(c.args, c.io);
  },
  watch: function* (c) {
    const a = [...c.args];
    while (a[0]?.startsWith("-")) if (a.shift() === "-n") a.shift();
    return yield* c.sh.call(a, c.io);
  },
  wait: () => 0,
  trap: () => 0,
  ulimit: (c) => c.line("unlimited"),
  umask: (c) => (c.args.length ? undefined : c.line("0022")),
  history: (c) => c.sh.history.forEach((h, i) => c.line(`${String(i + 1).padStart(5)}  ${h}`)),
  clear: (c) => c.out("\f"),
  reset: (c) => c.out("\f"),
  alias: (c) => {
    if (!c.args.length) for (const [k, v] of c.sh.aliases) c.line(`alias ${k}='${v}'`);
    for (const a of c.args) if (a.includes("=")) c.sh.aliases.set(a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1));
  },
  unalias: (c) => c.args.forEach((a) => c.sh.aliases.delete(a)),
  sleep: () => 0,
  sync: () => 0,
  date: (c) => {
    const d = new Date();
    const f = c.args.find((a) => a.startsWith("+"));
    const p = (n: number, w = 2) => String(n).padStart(w, "0");
    const map: Record<string, string> = { Y: String(d.getFullYear()), m: p(d.getMonth() + 1), d: p(d.getDate()), H: p(d.getHours()), M: p(d.getMinutes()), S: p(d.getSeconds()), y: p(d.getFullYear() % 100), F: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, T: `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`, s: String(Math.floor(d.getTime() / 1000)) };
    c.line(f ? f.slice(1).replace(/%(\w)/g, (a, k) => map[k] ?? a) : `${d.toString().slice(0, 24)} ${c.fs.get("/etc/localtime", false)?.target?.includes("Seoul") ? "KST" : "UTC"}`);
  },
  cal: (c) => c.line("cal은 지원하지 않습니다."),
  seq: (c) => {
    const { o, rest } = c.opts("ws:f:");
    const [a, step, b] = rest.length === 1 ? [1, 1, Number(rest[0])] : rest.length === 2 ? [Number(rest[0]), 1, Number(rest[1])] : rest.map(Number);
    const out: string[] = [];
    for (let n = a; step > 0 ? n <= b : n >= b; n += step) out.push(String(n));
    const w = Math.max(...out.map((x) => x.length));
    if (out.length) c.line(out.map((x) => (o.w ? x.padStart(w, "0") : x)).join(o.s ?? "\n"));
  },
  expr: (c) => {
    const v = c.sh.arith(c.args.join(" "));
    c.line(String(v));
    return v ? 0 : 1;
  },
  basename: (c) => {
    const b = basename(c.args[0] ?? "");
    c.line(c.args[1] && b.endsWith(c.args[1]) ? b.slice(0, -c.args[1].length) : b);
  },
  dirname: (c) => c.line(dirname(c.args[0] ?? ".")),
  realpath: (c) => c.line(safeLocate(c, c.path(c.args.at(-1) ?? ".")).path),
  readlink: (c) => {
    const n = c.fs.get(c.path(c.args.at(-1) ?? ""), false);
    if (c.args[0] === "-f") c.line(safeLocate(c, c.path(c.args[1])).path);
    else if (n?.type === "link") c.line(n.target!);
    else return 1;
  },
  mktemp: (c) => {
    const p = `/tmp/tmp.${digest(String(c.sh.history.length) + Math.random(), 10)}`;
    if (c.args.includes("-d")) c.fs.mkdir(p);
    else c.fs.write(p, "");
    c.line(p);
  },
  truncate: (c) => {
    const { o, rest } = c.opts("s:c");
    for (const r of rest) if (o.s === "0" || !c.fs.exists(c.path(r))) c.fs.write(c.path(r), "");
  },
  fallocate: (c) => void c.fs.write(c.path(c.args.at(-1)!), "", false, true),
  dd: (c) => {
    const a = Object.fromEntries(c.args.map((x) => [x.split("=")[0], x.slice(x.indexOf("=") + 1)]));
    if (a.of && !a.of.startsWith("/dev/")) c.fs.write(c.path(a.of), "", false, true);
    c.io.err(`${a.count ?? 1}+0 records in\n${a.count ?? 1}+0 records out\n`);
  },
  tar,
  gzip: (c) => {
    for (const f of c.args.filter((x) => !x.startsWith("-"))) {
      const n = c.fs.need(c.path(f));
      c.fs.write(c.path(f + ".gz"), n.content, false, n.opaque);
      c.fs.remove(c.path(f));
    }
  },
  gunzip: (c) => {
    for (const f of c.args.filter((x) => !x.startsWith("-"))) {
      c.fs.write(c.path(f.replace(/\.gz$/, "")), c.fs.read(c.path(f)));
      c.fs.remove(c.path(f));
    }
  },
  zcat: (c) => c.args.forEach((f) => c.out(c.fs.read(c.path(f)))),
  md5sum: (c) => c.args.forEach((f) => c.line(`${digest(c.fs.read(c.path(f)), 32)}  ${f}`)),
  sha256sum: (c) => c.args.forEach((f) => c.line(`${digest(c.fs.read(c.path(f)), 64)}  ${f}`)),
  base64: function* (c) {
    const { o, rest } = c.opts("dw:");
    const list = yield* inputs(c, rest);
    if (!list) return 1;
    const t = list.map((x) => x.text).join("");
    try {
      c.out(o.d ? new TextDecoder().decode(Uint8Array.from(atob(t.trim()), (ch) => ch.charCodeAt(0))) : b64(t) + "\n");
    } catch {
      return c.fail("invalid input");
    }
    return 0;
  },
  less: function* (c) {
    const list = yield* inputs(c, c.args.filter((a) => !a.startsWith("-")));
    if (!list) return 1;
    list.forEach((x) => c.out(x.text));
    return 0;
  },
  man: (c) => c.raw(`${c.args[0] ?? ""}: 이 훈련기에는 매뉴얼이 없습니다.`, 16),
  help: (c) => c.line("자주 쓰는 명령: ls cd cat echo mkdir cp mv rm chmod chown grep sed find tar\n편집기: vim nano   패키지: apt install   서비스: systemctl\n디스크: lsblk fdisk mkfs mount   네트워크: ip ss ping\nTab을 누르면 명령과 경로가 자동 완성됩니다."),
  env: (c) => [...c.sh.exported].forEach((k) => c.line(`${k}=${c.sh.vars.get(k) ?? ""}`)),
  printenv: (c) => (c.args[0] ? c.line(c.sh.vars.get(c.args[0]) ?? "") : [...c.sh.exported].forEach((k) => c.line(`${k}=${c.sh.vars.get(k) ?? ""}`))),
  getent: (c) => {
    const text = c.fs.readOr(`/etc/${c.args[0]}`);
    const l = toLines(text).filter((x) => !c.args[1] || x.split(/[:\s]/).includes(c.args[1]));
    l.forEach((x) => c.line(x));
    return l.length ? 0 : 2;
  },
  tree: (c) => {
    const root = c.args.find((a) => !a.startsWith("-")) ?? ".";
    c.line(root);
    const visit = (p: string, pre: string) => c.fs.list(p).forEach((n, i, all) => {
      const last = i === all.length - 1;
      c.line(`${pre}${last ? "└── " : "├── "}${n}`);
      if (c.fs.get(`${p}/${n}`, false)?.type === "dir") visit(`${p}/${n}`, pre + (last ? "    " : "│   "));
    });
    visit(c.path(root), "");
  },
  vim: function* (c) {
    const at = c.args.find((a) => /^\+\d*$/.test(a));
    return yield* edit(c, "vim", c.args.find((a) => !/^[-+]/.test(a)), at ? Number(at.slice(1)) || Infinity : 0);
  },
  vi: function* (c) {
    return yield* edit(c, "vim", c.args.find((a) => !/^[-+]/.test(a)));
  },
  nano: function* (c) {
    const at = c.args.find((a) => /^\+\d+$/.test(a));
    return yield* edit(c, "nano", c.args.find((a) => !/^[-+]/.test(a)), at ? Number(at.slice(1)) : 0);
  },
  visudo: function* (c) {
    return yield* edit(c, "nano", c.args[0] === "-f" ? c.args[1] : "/etc/sudoers");
  },
  crontab: function* (c) {
    const { o, rest } = c.opts("elru:i");
    const user = o.u ?? c.sh.vars.get("USER")!;
    const p = `/var/spool/cron/crontabs/${user}`;
    if (o.l) {
      if (!c.fs.exists(p)) return c.raw(`no crontab for ${user}`);
      c.out(c.fs.read(p));
      return 0;
    }
    if (o.r) {
      if (c.fs.exists(p)) c.fs.remove(p);
      return 0;
    }
    if (o.e) {
      if (!c.fs.exists(p)) c.fs.write(p, "# m h  dom mon dow   command\n");
      const r = yield* edit(c, "nano", p);
      c.line("crontab: installing new crontab");
      return r;
    }
    c.fs.write(p, rest[0] && rest[0] !== "-" ? c.fs.read(c.path(rest[0])) : yield* c.stdin());
    return 0;
  },
};

function safeLocate(c: Ctx, path: string) {
  try {
    return c.fs.locate(path);
  } catch (e) {
    if (e instanceof FsError) return { path, node: null };
    throw e;
  }
}
/** sudo 옵션과 실행할 명령을 나눈다 */
export function splitSudo(args: string[]): { o: Record<string, string>; rest: string[] } {
  const o: Record<string, string> = {};
  let i = 0;
  for (; i < args.length && args[i].startsWith("-"); i++) {
    if (/^-[ugph]$/.test(args[i])) o[args[i][1]] = args[++i];
    else for (const ch of args[i].slice(1)) o[ch] = "1";
  }
  return { o, rest: args.slice(i) };
}
