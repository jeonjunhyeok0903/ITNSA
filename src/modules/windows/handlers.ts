/** 상태를 따로 다뤄야 하는 cmdlet들. 여기 없는 것은 System.generic이 표를 보고 처리한다 */
import { ALIASES, CATALOG, FEATURES, IGNORED, needs, NOUNS } from "./catalog";
import { parse } from "./parser";
import { ANSWER, binary, type Call, type Handler } from "./runtime";
import { type Disk, type Nic, type Part, regPath, size } from "./system";
import { Block, format, like, list, listing, num, Obj, Opaque, plain, Secure, str, table, text, truthy, type Val } from "./value";

const objs = (v: Val[] | undefined) => (v ?? []).filter((x): x is Obj => x instanceof Obj);
const props = (c: Call, name: string) => c.list(name);
const getProp = (v: Val, name: string): Val => (v instanceof Obj ? v.get(name) : v instanceof Opaque ? new Opaque(`${v.expr}.${name}`) : /^length$/i.test(name) ? str(v).length : null);

/** {…} 또는 "Name -eq 'x'" 조건으로 거르기 */
function* filter(c: Call, rows: Val[], f: Val) {
  if (f === null || str(f) === "*") return rows;
  const src = (f instanceof Block ? f.src : str(f)).replace(/(^|[\s(])\$?([A-Za-z]\w*)(\s+-(?:eq|ne|like|notlike|gt|ge|lt|le|match)\b)/gi, "$1$_.$2$3");
  const out: Val[] = [];
  for (const r of rows) if ((yield* c.ps.block(new Block(parse(src), [], src), [], r)).some(truthy)) out.push(r);
  return out;
}

// ── 객체 다루기 ───────────────────────────────────────────────

const OPS = ["EQ", "NE", "Like", "NotLike", "Match", "NotMatch", "Contains", "In", "GT", "LT", "GE", "LE"];
const objects: Record<string, Handler> = {
  "where-object": function* (c) {
    const out: Val[] = [];
    const test = c.val("FilterScript") ?? c.val("Property");
    for (const v of c.input ?? []) {
      if (test instanceof Block) {
        if ((yield* c.ps.block(test, [], v)).some(truthy)) out.push(v);
        continue;
      }
      const p = getProp(v, str(test));
      const op = OPS.find((o) => c.has(o));
      if (op ? truthy(binary(`-${op.toLowerCase()}`, p, c.val(op))) : v instanceof Opaque || truthy(p)) out.push(v);
    }
    return out;
  },
  "foreach-object": function* (c) {
    const out: Val[] = [];
    const run = function* (b: Val, it?: Val) {
      if (b instanceof Block) out.push(...(yield* c.ps.block(b, [], it)));
    };
    yield* run(c.val("Begin"));
    for (const v of c.input ?? []) {
      const p = c.val("Process") ?? c.val("MemberName");
      if (p instanceof Block) yield* run(p, v);
      else out.push(...list(getProp(v, str(p))));
    }
    yield* run(c.val("End"));
    return out;
  },
  "select-object": function* (c) {
    let rows = c.input ?? [];
    if (c.on("Unique")) rows = rows.filter((r, i) => rows.findIndex((x) => plain(x).toLowerCase() === plain(r).toLowerCase()) === i);
    if (c.has("Skip")) rows = rows.slice(num(c.val("Skip")));
    if (c.has("First")) rows = rows.slice(0, num(c.val("First")));
    if (c.has("Last")) rows = rows.slice(-num(c.val("Last")));
    if (c.has("ExpandProperty")) return rows.flatMap((r) => list(getProp(r, c.s("ExpandProperty"))));
    if (!c.has("Property")) return rows;
    const out: Val[] = [];
    for (const r of rows) {
      const o: Record<string, Val> = {};
      for (const p of list(c.val("Property"))) {
        if (p instanceof Obj) {
          const name = str(p.get("Name") ?? p.get("N") ?? p.get("Label") ?? p.get("L"));
          const e = p.get("Expression") ?? p.get("E");
          o[name] = e instanceof Block ? (yield* c.ps.block(e, [], r))[0] ?? null : getProp(r, str(e));
        } else if (r instanceof Obj) for (const k of Object.keys(r.props).filter((x) => like(x, str(p)))) o[k] = r.props[k];
        if (!(p instanceof Obj) && !/[*?]/.test(str(p)) && !(str(p) in o)) {
          const k = Object.keys(o).find((x) => x.toLowerCase() === str(p).toLowerCase());
          if (!k) o[str(p)] = getProp(r, str(p));
        }
      }
      out.push(new Obj("PSObject", o));
    }
    return out;
  },
  "sort-object": (c) => {
    const keys = props(c, "Property");
    const val = (v: Val) => (keys.length ? keys.map((k) => getProp(v, k)) : [v]);
    const cmp = (a: Val, b: Val) => (typeof a === "number" && typeof b === "number" ? a - b : str(a).localeCompare(str(b)));
    let rows = [...(c.input ?? [])].sort((a, b) => val(a).map((x, i) => cmp(x, val(b)[i])).find((n) => n) ?? 0);
    if (c.on("Descending")) rows.reverse();
    if (c.on("Unique")) rows = rows.filter((r, i) => !i || val(r).map(str).join("|") !== val(rows[i - 1]).map(str).join("|"));
    return rows;
  },
  "group-object": (c) => {
    const g = new Map<string, Val[]>();
    for (const v of c.input ?? []) {
      const k = str(getProp(v, c.s("Property")));
      g.set(k, [...(g.get(k) ?? []), v]);
    }
    return [...g].map(([Name, v]) => new Obj("GroupInfo", { Count: v.length, Name, Group: v }, ["Count", "Name", "Group"]));
  },
  "measure-object": (c) => {
    const n = (c.input ?? []).map((v) => num(c.has("Property") ? getProp(v, c.s("Property")) : v));
    const sum = n.reduce((a, b) => a + b, 0);
    return [new Obj("Measure", { Count: n.length, Average: c.on("Average") ? sum / (n.length || 1) : null, Sum: c.on("Sum") ? sum : null, Maximum: c.on("Maximum") ? Math.max(...n) : null, Minimum: c.on("Minimum") ? Math.min(...n) : null, Property: c.s("Property") || null })];
  },
  "format-table": (c) => {
    const rows = objs(c.input);
    if (!rows.length) return c.input;
    const cols = props(c, "Property");
    return [text(table(rows, cols.length ? cols.flatMap((k) => (/[*?]/.test(k) ? Object.keys(rows[0].props).filter((x) => like(x, k)) : [k])) : (rows[0].view ?? Object.keys(rows[0].props))))];
  },
  "format-list": (c) => {
    const rows = objs(c.input);
    const cols = props(c, "Property").filter((x) => x !== "*");
    return rows.length ? [text(listing(rows, cols.length ? cols : undefined))] : c.input;
  },
  "out-null": () => [],
  "out-string": (c) => [format(c.input ?? [])],
  "out-host": (c) => c.input,
  "out-file": (c) => {
    c.sys.write(c.sys.path(c.s("FilePath")), format(c.input ?? list(c.val("InputObject"))), c.on("Append"));
  },
  "write-output": (c) => list(c.val("InputObject")),
  "write-host": (c) => c.ps.print(list(c.val("Object")).map(str).join(" ") + (c.on("NoNewline") ? "" : "\n")),
  "read-host": function* (c) {
    const hidden = c.on("AsSecureString");
    const v = yield* c.ps.ask({ prompt: c.has("Prompt") ? `${c.s("Prompt")}: ` : "", hidden });
    return [hidden ? new Secure(v) : v];
  },
  "convertto-securestring": (c) => {
    if (!c.on("AsPlainText")) c.fail("Input string was not in a correct format.", "InvalidArgument");
    if (!c.on("Force")) c.fail("The system cannot protect plain text input. To suppress this warning and convert the plain text to a SecureString, reissue the command specifying the Force parameter.", "InvalidArgument");
    return [new Secure(c.s("String"))];
  },
  "get-credential": function* (c) {
    let user = c.s("Credential") || c.s("UserName");
    c.ps.print("\ncmdlet Get-Credential at command pipeline position 1\nSupply values for the following parameters:\n");
    if (!user) user = yield* c.ps.ask({ prompt: "User: " });
    const pw = yield* c.ps.ask({ prompt: `Password for user ${user}: `, hidden: true, accepts: ANSWER, def: "Skill39**" });
    return [new Obj("PSCredential", { UserName: user, Password: new Secure(pw) }, ["UserName", "Password"], user)];
  },
  "new-object": (c) => {
    const t = c.s("TypeName");
    const args = list(c.val("ArgumentList"));
    if (/pscredential$/i.test(t)) return [new Obj("PSCredential", { UserName: str(args[0] ?? null), Password: args[1] ?? null }, ["UserName", "Password"], str(args[0] ?? null))];
    const p = c.val("Property");
    if (/^psobject$/i.test(t)) return [new Obj("PSObject", p instanceof Obj ? p.props : {})];
    return [new Opaque(`(New-Object ${t}${args.length ? ` ${args.map(plain).join(", ")}` : ""})`)];
  },
  "get-date": (c) => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const f = c.s("Format");
    if (f) return [f.replace(/yyyy/g, String(d.getFullYear())).replace(/MM/g, p(d.getMonth() + 1)).replace(/dd/g, p(d.getDate())).replace(/HH/g, p(d.getHours())).replace(/mm/g, p(d.getMinutes())).replace(/ss/g, p(d.getSeconds()))];
    return [new Obj("DateTime", { DateTime: d.toString().slice(0, 24), Year: d.getFullYear(), Month: d.getMonth() + 1, Day: d.getDate() }, ["DateTime"], "(Get-Date)")];
  },
  "start-sleep": () => [],
  "import-module": () => [],
  "get-module": (c) => [...new Set([...c.sys.features].map((f) => ({ dns: "DnsServer", dhcp: "DhcpServer", "ad-domain-services": "ActiveDirectory", "web-server": "WebAdministration", "hyper-v": "Hyper-V" })[f]).filter((x): x is string => !!x))].map((Name) => new Obj("Module", { ModuleType: "Manifest", Version: "2.0.0.0", Name }, ["ModuleType", "Version", "Name"])),
  "get-command": (c) => {
    const want = c.s("Name") || (c.has("Noun") || c.has("Verb") ? `${c.s("Verb") || "*"}-${c.s("Noun") || "*"}` : "*");
    const hits = [...CATALOG.values()].filter((d) => like(d.name, want) && !c.ps.locked(d));
    if (!hits.length) c.fail(`The term '${want}' is not recognized as the name of a cmdlet, function, script file, or operable program.`, "ObjectNotFound");
    return hits.map((d) => new Obj("Command", { CommandType: "Cmdlet", Name: d.name }, ["CommandType", "Name"]));
  },
  "get-help": (c) => {
    const n = c.s("Name");
    const d = n && c.ps.lookup(n);
    if (!d) return [text(n ? `Get-Help could not find ${n} in a help file in this session.\n` : "Get-Help <cmdlet 이름> 으로 매개변수를 볼 수 있습니다. 이름을 모르면 Get-Command *dns* 처럼 찾으세요.\n")];
    const ps = d.params.filter((p) => !IGNORED.has(p.name.toLowerCase())).map((p) => {
      const name = p.pos >= 0 ? `[-${p.name}]` : `-${p.name}`;
      const s = p.flag ? name : `${name} <값>`;
      return p.must ? s : `[${s}]`;
    });
    const need = needs(d.name);
    return [text(`\nNAME\n    ${d.name}\n\nSYNTAX\n    ${d.name} ${ps.join(" ")}\n${need ? `\n필요한 역할\n    ${need.slice(0, 2).join(" 또는 ")}\n` : ""}\n`)];
  },
  "get-member": (c) => objs(c.input).slice(0, 1).flatMap((o) => Object.entries(o.props).map(([Name, v]) => new Obj("Member", { Name, MemberType: "Property", Definition: `${typeof v} ${Name}` }, ["Name", "MemberType", "Definition"]))),
  "get-alias": (c) => Object.entries(ALIASES).filter(([k]) => !c.has("Name") || like(k, c.s("Name"))).map(([k, v]) => new Obj("Alias", { CommandType: "Alias", Name: `${k} -> ${v}` }, ["CommandType", "Name"])),
  "get-history": (c) => c.ps.history.map((h, i) => new Obj("History", { Id: i + 1, CommandLine: h }, ["Id", "CommandLine"])),
  "clear-host": (c) => c.ps.print("\f"),
  "get-variable": (c) => [...c.ps.vars].filter(([k]) => !c.has("Name") || like(k, c.s("Name"))).map(([Name, Value]) => new Obj("Variable", { Name, Value }, ["Name", "Value"])),
  "set-variable": (c) => void c.ps.vars.set(c.s("Name").toLowerCase(), c.val("Value")),
  "remove-variable": (c) => void c.ps.vars.delete(c.s("Name").toLowerCase()),
  "new-timespan": (c) => {
    const p = (n: string) => String(c.has(n) ? num(c.val(n)) : 0).padStart(2, "0");
    const d = c.has("Days") ? `${num(c.val("Days"))}.` : "";
    return [`${d}${p("Hours")}:${p("Minutes")}:${p("Seconds")}`];
  },
  "get-random": (c) => {
    const l = c.input ?? list(c.val("InputObject"));
    return [l.length ? l[Math.floor(Math.random() * l.length)] : Math.floor(Math.random() * (num(c.val("Maximum")) || 2 ** 31))];
  },
  "join-path": (c) => [`${c.s("Path").replace(/\\$/, "")}\\${c.s("ChildPath").replace(/^\\/, "")}`],
  "split-path": (c) => [c.on("Leaf") ? c.s("Path").replace(/^.*\\/, "") : c.s("Path").replace(/\\[^\\]*$/, "")],
  "get-psdrive": (c) => c.sys.disks.flatMap((d) => d.parts).filter((p) => p.letter).map((p) => new Obj("PSDrive", { Name: p.letter!, "Used (GB)": 10, "Free (GB)": Math.round(p.size / 2 ** 30), Provider: "FileSystem", Root: `${p.letter}:\\` }, ["Name", "Used (GB)", "Free (GB)", "Provider", "Root"])),
  "invoke-command": function* (c) {
    const b = c.val("ScriptBlock");
    if (!c.has("ComputerName") && !c.has("Session")) return b instanceof Block ? yield* c.ps.block(b, list(c.val("ArgumentList"))) : [];
    // 다른 장비에서 실행하는 명령은 내용만 기록한다
    c.sys.record(`${c.s("ComputerName") || "원격"} 에서 실행`, b instanceof Block ? b.src : c.s("FilePath"));
  },
};

// ── 파일 ──────────────────────────────────────────────────────

const isReg = (p: string) => /^(HK\w+:|Registry::|Microsoft\.PowerShell\.Core\\Registry::|HKEY_)/i.test(p);
const isOther = (p: string) => /^(IIS|AD|Cert|WSMan|RDS|Function|Variable|Env):/i.test(p);
const paths = (c: Call, name = "Path") => (c.input?.[0] instanceof Obj && c.input[0].get("FullName") ? [str(c.input[0].get("FullName"))] : c.list(name));
const item = (c: Call, p: string): Obj => {
  const f = c.sys.file(p)!;
  const name = f.path.replace(/\\$/, "").replace(/^.*\\/, "") || f.path;
  return new Obj("FileItem", { Mode: f.dir ? "d-----" : "-a----", LastWriteTime: new Date().toLocaleString("en-US"), Length: f.dir ? "" : f.content.length, Name: name, FullName: f.path, Extension: name.match(/\.\w+$/)?.[0] ?? "" }, ["Mode", "LastWriteTime", "Length", "Name"], f.path);
};
const lost = (c: Call, p: string): never => c.fail(`Cannot find path '${p}' because it does not exist.`, "ObjectNotFound");
const expand = (c: Call, p: string) => {
  const at = c.sys.path(p);
  if (!/[*?]/.test(at)) return [at];
  const dir = at.replace(/\\[^\\]*$/, "");
  return c.sys.children(dir).map((f) => f.path).filter((x) => like(x, at));
};

const files: Record<string, Handler> = {
  "get-childitem": (c) => {
    const [raw = c.sys.cwd] = paths(c);
    if (isOther(raw)) return [new Opaque(`(Get-ChildItem ${raw})`)];
    const at = c.sys.path(raw);
    const glob = /[*?]/.test(at);
    const dir = glob ? at.replace(/\\[^\\]*$/, "") : at;
    if (!c.sys.exists(dir)) lost(c, at);
    const pat = c.s("Filter") || c.s("Include") || (glob ? at.replace(/^.*\\/, "") : "*");
    if (!glob && !c.sys.isDir(at)) return [item(c, at)];
    return (c.on("Recurse") ? c.sys.under(dir) : c.sys.children(dir)).filter((f) => like(f.path.replace(/^.*\\/, ""), pat) && !(c.on("File") && f.dir) && !(c.on("Directory") && !f.dir)).map((f) => item(c, f.path));
  },
  "set-location": (c) => {
    const p = c.s("Path") || "C:\\Users\\Administrator";
    if (isReg(p) || isOther(p)) {
      c.sys.cwd = p;
      return;
    }
    const at = c.sys.path(p);
    if (!c.sys.isDir(at)) lost(c, at);
    c.sys.cwd = c.sys.file(at)?.path ?? at;
  },
  "push-location": (c) => void (c.has("Path") && (c.sys.cwd = c.sys.path(c.s("Path")))),
  "pop-location": () => [],
  "get-location": (c) => [new Obj("PathInfo", { Path: c.sys.cwd }, ["Path"], c.sys.cwd)],
  "new-item": (c) => {
    const out: Val[] = [];
    for (const raw of c.list("Path")) {
      const p = c.has("Name") ? `${raw.replace(/\\$/, "")}\\${c.s("Name")}` : raw;
      if (isReg(p)) {
        c.sys.record("레지스트리 키", regPath(p));
        continue;
      }
      if (isOther(p)) {
        c.sys.recordCall(c);
        continue;
      }
      const at = c.sys.path(p);
      if (c.sys.exists(at)) {
        if (!c.on("Force")) c.fail(`An item with the specified name ${at} already exists.`, "ResourceExists");
      } else if (/^dir/i.test(c.s("ItemType"))) c.sys.mkdir(at);
      else if (/^(symboliclink|junction|hardlink)$/i.test(c.s("ItemType"))) c.sys.recordCall(c);
      else c.sys.write(at, c.has("Value") ? c.s("Value") + "\n" : "");
      if (c.sys.file(at)) out.push(item(c, at));
    }
    return out;
  },
  "remove-item": (c) => {
    for (const raw of paths(c)) {
      if (isReg(raw) || isOther(raw)) {
        c.sys.recordCall(c);
        continue;
      }
      const hits = expand(c, raw);
      for (const at of hits) {
        if (!c.sys.file(at)) lost(c, at);
        for (const f of c.sys.under(at)) c.sys.files.delete(f.path.toLowerCase());
        c.sys.files.delete(at.toLowerCase());
      }
    }
  },
  "copy-item": (c) => copy(c, false),
  "move-item": (c) => copy(c, true),
  "rename-item": (c) => {
    const at = c.sys.path(paths(c)[0]);
    if (!c.sys.file(at)) lost(c, at);
    c.set("Destination", at.replace(/[^\\]*$/, c.s("NewName")));
    c.set("Path", at);
    return copy(c, true);
  },
  "get-item": (c) => {
    const raw = paths(c)[0];
    if (isReg(raw) || isOther(raw)) return [new Opaque(`(Get-Item ${raw})`)];
    const at = c.sys.path(raw);
    if (!c.sys.file(at)) lost(c, at);
    return [item(c, at)];
  },
  "test-path": (c) => paths(c).map((p) => (isReg(p) ? [...c.sys.registry.values()].some((r) => r.path.toLowerCase() === regPath(p).toLowerCase()) : c.sys.exists(c.sys.path(p)))),
  "get-content": (c) => {
    const at = c.sys.path(paths(c)[0]);
    const s = c.sys.read(at);
    if (s === null) return lost(c, at);
    if (c.on("Raw")) return [s];
    let l: Val[] = s.replace(/\n$/, "").split("\n");
    if (c.has("TotalCount")) l = l.slice(0, num(c.val("TotalCount")));
    if (c.has("Tail")) l = l.slice(-num(c.val("Tail")));
    return s ? l : [];
  },
  "set-content": (c) => put(c, false),
  "add-content": (c) => put(c, true),
  "clear-content": (c) => c.sys.write(c.sys.path(c.s("Path")), ""),
  "set-itemproperty": (c) => prop(c),
  "new-itemproperty": (c) => prop(c),
  "get-itemproperty": (c) => {
    const p = c.s("Path");
    if (!isReg(p)) return [new Opaque(`(Get-ItemProperty ${p})`)];
    const hit = [...c.sys.registry.values()].filter((r) => r.path.toLowerCase() === regPath(p).toLowerCase());
    return [new Obj("RegistryKey", Object.fromEntries(hit.map((r) => [r.name, r.v])))];
  },
  "remove-itemproperty": (c) => void c.sys.registry.delete(`${regPath(c.s("Path"))}|${c.s("Name")}`.toLowerCase()),
  "import-csv": (c) => {
    const at = c.sys.path(c.s("Path"));
    const s = c.sys.read(at);
    if (s === null) return lost(c, at);
    const split = (l: string) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"'));
    const rows = s.replace(/\r/g, "").split("\n").filter((l) => l.trim());
    const head = c.has("Header") ? c.list("Header") : split(rows.shift() ?? "");
    return rows.map((r) => new Obj("PSObject", Object.fromEntries(split(r).map((v, i) => [head[i] ?? `H${i}`, v]))));
  },
  "export-csv": (c) => {
    const rows = objs(c.input);
    const cols = Object.keys(rows[0]?.props ?? {});
    c.sys.write(c.sys.path(c.s("Path")), [cols, ...rows.map((r) => cols.map((k) => str(r.props[k])))].map((l) => l.map((x) => `"${x}"`).join(",")).join("\n") + "\n", c.on("Append"));
  },
  "get-acl": (c) => [new Opaque(`(Get-Acl ${c.s("Path")})`)],
  "invoke-webrequest": (c) => {
    if (c.has("OutFile")) c.sys.write(c.sys.path(c.s("OutFile")), "");
    else return [new Opaque(`(Invoke-WebRequest ${c.s("Uri")})`)];
  },
};
function put(c: Call, append: boolean) {
  const v = c.input ?? list(c.val("Value"));
  const s = v.map((x) => (x instanceof Obj ? format([x]) : str(x))).join("\n");
  for (const p of c.list("Path")) c.sys.write(c.sys.path(p), s + (c.on("NoNewline") ? "" : "\n"), append);
}
function prop(c: Call) {
  const p = c.s("Path");
  if (!isReg(p)) return void c.sys.recordCall(c);
  const v = c.val("Value");
  c.sys.setReg(p, c.s("Name") || "(default)", v);
}
function copy(c: Call, move: boolean) {
  for (const raw of paths(c)) {
    const from = expand(c, raw);
    if (c.has("ToSession") || c.has("FromSession") || raw.startsWith("\\\\")) {
      c.sys.recordCall(c);
      continue;
    }
    if (!from.length || !c.sys.exists(from[0])) lost(c, c.sys.path(raw));
    for (const f of from) {
      const to = c.sys.path(c.s("Destination") || ".");
      const name = f.replace(/^.*\\/, "");
      const at = c.sys.isDir(to) ? `${to.replace(/\\$/, "")}\\${name}` : to;
      if (to.startsWith("\\\\")) {
        c.sys.recordCall(c);
        continue;
      }
      const src = c.sys.file(f)!;
      if (src.dir) c.sys.mkdir(at);
      else c.sys.write(at, src.content);
      if (src.dir && (c.on("Recurse") || move)) for (const x of c.sys.under(f)) (x.dir ? c.sys.mkdir(at + x.path.slice(f.length)) : c.sys.write(at + x.path.slice(f.length), x.content));
      if (move) {
        for (const x of c.sys.under(f)) c.sys.files.delete(x.path.toLowerCase());
        c.sys.files.delete(f.toLowerCase());
      }
    }
  }
}

// ── 컴퓨터·네트워크 ───────────────────────────────────────────

const restart = (c: Call) => {
  c.sys.reboot();
  c.ps.print("\n(다시 시작했습니다)\n\n");
};
const nicObj = (n: Nic) => new Obj("NetAdapter", { Name: n.name, InterfaceDescription: "Intel(R) 82574L Gigabit Network Connection", ifIndex: n.index, Status: n.up ? "Up" : "Disabled", MacAddress: n.mac, LinkSpeed: "1 Gbps", InterfaceAlias: n.name, InterfaceIndex: n.index }, ["Name", "InterfaceDescription", "ifIndex", "Status", "MacAddress", "LinkSpeed"], n.name);
const ip4 = (s: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split(".").every((x) => Number(x) < 256);
const netOf = (ip: string, mask: string) => {
  const m = mask.split(".").map(Number);
  return ip.split(".").map((x, i) => Number(x) & m[i]).join(".");
};

const computer: Record<string, Handler> = {
  "rename-computer": (c) => {
    const n = c.s("NewName");
    if (/[^\w-]/.test(n) || n.length > 63) c.fail(`Skip computer '${c.sys.hostname}' with new name '${n}' because the new name is not valid.`, "InvalidArgument");
    c.sys.nextName = n;
    if (c.on("Restart")) restart(c);
    else c.ps.print(`WARNING: The changes will take effect after you restart the computer ${c.sys.hostname}.\n`);
  },
  "restart-computer": restart,
  "stop-computer": (c) => c.ps.print("(훈련기에서는 전원을 끄지 않습니다)\n"),
  "add-computer": (c) => {
    if (c.has("WorkgroupName")) {
      c.sys.domain = undefined;
      c.sys.workgroup = c.s("WorkgroupName");
      return;
    }
    const d = c.s("DomainName");
    if (c.sys.domain) c.fail(`Cannot add computer '${c.sys.hostname}' to domain '${d}' because it is already in that domain.`, "InvalidOperation");
    c.sys.domain = { name: d, netbios: d.split(".")[0].toUpperCase(), dc: false };
    if (c.has("OUPath")) c.sys.record("컴퓨터", `도메인 가입 위치 ${c.s("OUPath")}`);
    if (c.has("NewName")) c.sys.nextName = c.s("NewName");
    if (c.on("Restart")) restart(c);
    else c.ps.print(`WARNING: The changes will take effect after you restart the computer ${c.sys.hostname}.\n`);
  },
  "get-computerinfo": (c) => [new Obj("ComputerInfo", { CsName: c.sys.hostname, CsDomain: c.sys.domain?.name ?? c.sys.workgroup, WindowsProductName: "Windows Server 2025 Datacenter", OsVersion: "10.0.26100", TimeZone: c.sys.timezone })],
  "set-timezone": (c) => {
    c.sys.timezone = c.s("Id") || c.s("Name");
  },
  "get-timezone": (c) => [new Obj("TimeZone", { Id: c.sys.timezone, DisplayName: c.sys.timezone === "Korea Standard Time" ? "(UTC+09:00) Seoul" : c.sys.timezone })],

  "get-netadapter": (c) => c.sys.nic(c).map(nicObj),
  "rename-netadapter": (c) => {
    c.sys.nic(c)[0].name = c.s("NewName");
  },
  "enable-netadapter": (c) => c.sys.nic(c).forEach((n) => (n.up = true)),
  "disable-netadapter": (c) => c.sys.nic(c).forEach((n) => (n.up = false)),
  "restart-netadapter": () => [],
  "new-netipaddress": (c) => {
    const [n] = c.sys.nic(c);
    if (!c.has("InterfaceAlias") && !c.has("InterfaceIndex")) c.fail("Invalid parameter InterfaceIndex, InterfaceAlias", "InvalidArgument");
    const ip = c.s("IPAddress");
    if (!ip4(ip) && !ip.includes(":")) c.fail("Invalid parameter IPAddress", "InvalidArgument");
    if (n.addrs.some((a) => a.ip === ip)) c.fail(`Instance MSFT_NetIPAddress already exists`, "InvalidArgument");
    if (c.has("DefaultGateway")) {
      if (n.gateway) c.fail("Instance DefaultGateway already exists", "InvalidArgument");
      n.gateway = c.s("DefaultGateway");
    }
    if (n.dhcp && !ip.includes(":")) Object.assign(n, { dhcp: false, addrs: [] });
    n.addrs.push({ ip, prefix: c.has("PrefixLength") ? num(c.val("PrefixLength")) : 32 });
    return [new Obj("NetIPAddress", { IPAddress: ip, InterfaceIndex: n.index, InterfaceAlias: n.name, AddressFamily: ip.includes(":") ? "IPv6" : "IPv4", PrefixLength: n.addrs.at(-1)!.prefix, PrefixOrigin: "Manual", AddressState: "Tentative" })];
  },
  "set-netipaddress": (c) => {
    for (const n of c.sys.nic(c)) for (const a of n.addrs) if (!c.has("IPAddress") || a.ip === c.s("IPAddress")) a.prefix = num(c.val("PrefixLength"));
  },
  "remove-netipaddress": (c) => {
    for (const n of c.sys.nic(c)) {
      n.addrs = n.addrs.filter((a) => c.has("IPAddress") && a.ip !== c.s("IPAddress"));
      if (c.has("DefaultGateway")) n.gateway = undefined;
    }
  },
  "get-netipaddress": (c) => c.sys.nic(c).flatMap((n) => n.addrs.filter((a) => !c.has("IPAddress") || like(a.ip, c.s("IPAddress"))).map((a) => new Obj("NetIPAddress", { IPAddress: a.ip, InterfaceIndex: n.index, InterfaceAlias: n.name, AddressFamily: a.ip.includes(":") ? "IPv6" : "IPv4", PrefixLength: a.prefix }))),
  "get-netipconfiguration": (c) => c.sys.nic(c).map((n) => new Obj("NetIPConfiguration", { InterfaceAlias: n.name, InterfaceIndex: n.index, IPv4Address: n.addrs.map((a) => a.ip), IPv4DefaultGateway: n.gateway ?? "", DNSServer: n.dns })),
  "set-netipinterface": (c) => {
    if (/^enabled$/i.test(c.s("Dhcp"))) c.sys.nic(c).forEach((n) => Object.assign(n, { dhcp: true, addrs: [] }));
    if (c.has("Forwarding") || c.has("InterfaceMetric") || c.has("NlMtuBytes")) c.sys.recordCall(c);
  },
  "set-dnsclientserveraddress": (c) => {
    for (const n of c.sys.nic(c)) n.dns = c.on("ResetServerAddresses") ? [] : c.list("ServerAddresses").flatMap((x) => x.split(/[,\s]+/)).filter(Boolean);
  },
  "get-dnsclientserveraddress": (c) => c.sys.nic(c).map((n) => new Obj("DnsClientServerAddress", { InterfaceAlias: n.name, InterfaceIndex: n.index, AddressFamily: "IPv4", ServerAddresses: n.dns }, ["InterfaceAlias", "InterfaceIndex", "AddressFamily", "ServerAddresses"])),
  "clear-dnsclientcache": () => [],
  "register-dnsclient": () => [],
  "new-netroute": (c) => {
    if (!c.has("InterfaceAlias") && !c.has("InterfaceIndex")) c.fail("Invalid parameter InterfaceIndex, InterfaceAlias", "InvalidArgument");
    const [n] = c.sys.nic(c);
    c.set("InterfaceAlias", n.name);
    c.bound.delete("interfaceindex");
    return [c.sys.create("netroute", c)];
  },
  "test-connection": (c) => {
    const h = c.s("ComputerName");
    const ok = answer(c, h);
    if (c.on("Quiet")) return [ok];
    if (!ok) c.fail(`Testing connection to computer '${h}' failed: Error due to lack of resources (훈련기에는 상대 장비가 없습니다)`, "ResourceUnavailable");
    return [1, 2, 3, 4].map(() => new Obj("PingStatus", { Source: c.sys.hostname, Destination: h, "Bytes": 32, "Time(ms)": 0 }, ["Source", "Destination", "Bytes", "Time(ms)"]));
  },
  "test-netconnection": (c) => {
    const h = c.s("ComputerName") || "internetbeacon.msedge.net";
    return [new Obj("NetConnection", { ComputerName: h, RemoteAddress: resolve(c, h) ?? h, InterfaceAlias: c.sys.nics[0].name, PingSucceeded: answer(c, h) })];
  },
  "resolve-dnsname": (c) => {
    const type = (c.s("Type") || "A").toUpperCase();
    const hit = dnsFind(c, c.s("Name"), type);
    if (!hit.length) c.fail(`${c.s("Name")} : DNS name does not exist`, "ResourceUnavailable");
    return hit;
  },
};
const resolve = (c: Call, name: string): string | undefined => (ip4(name) ? name : /^(localhost|127\.0\.0\.1)$/i.test(name) || name.toLowerCase() === c.sys.hostname.toLowerCase() ? "127.0.0.1" : dnsFind(c, name, "A").map((o) => str(o.get("IPAddress"))).find(Boolean));
const answer = (c: Call, name: string) => {
  const ip = resolve(c, name);
  return !!ip && (ip.startsWith("127.") || c.sys.nics.some((n) => n.addrs.some((a) => a.ip === ip)));
};
/** 서버에 등록된 레코드에서 찾기 */
export function dnsFind(c: Pick<Call, "sys">, name: string, type: string): Obj[] {
  const q = name.toLowerCase().replace(/\.$/, "");
  const full = ip4(q) ? q.split(".").reverse().join(".") + ".in-addr.arpa" : q;
  const want = ip4(q) ? "PTR" : type;
  const out: Obj[] = [];
  for (const e of c.sys.all("dnsrecord")) {
    const zone = str(c.sys.prop(e, "ZoneName")).toLowerCase();
    const host = str(c.sys.prop(e, "HostName")).toLowerCase();
    if ((host === "@" ? zone : `${host}.${zone}`) !== full) continue;
    const t = str(c.sys.prop(e, "RecordType")).toUpperCase();
    const data = str(c.sys.prop(e, "RecordData"));
    if (t === want || want === "ANY") out.push(new Obj("DnsRecord", { Name: full, Type: t, TTL: 3600, Section: "Answer", IPAddress: /^A/.test(t) ? data : null, NameHost: /^A/.test(t) ? null : data }, ["Name", "Type", "TTL", "Section", /^A/.test(t) ? "IPAddress" : "NameHost"]));
    else if (t === "CNAME") out.push(new Obj("DnsRecord", { Name: full, Type: t, TTL: 3600, Section: "Answer", NameHost: data }, ["Name", "Type", "TTL", "Section", "NameHost"]), ...dnsFind(c, data, type));
  }
  return out;
}

// ── 역할·서비스 ───────────────────────────────────────────────

const featureResult = (ok: boolean, names: string[], reboot = false) => [new Obj("FeatureOperationResult", { Success: ok, "Restart Needed": reboot ? "Yes" : "No", "Exit Code": names.length ? (reboot ? "SuccessRestartRequired" : "Success") : "NoChangeNeeded", "Feature Result": names }, ["Success", "Restart Needed", "Exit Code", "Feature Result"])];
const pickFeatures = (c: Call) =>
  c.list("Name").map((raw) => {
    const n = c.sys.featureName(raw);
    if (!n) c.fail(`ArgumentNotValid: The role, role service, or feature name is not valid: '${raw}'. The name was not found.`, "InvalidArgument");
    return n;
  });
const services = (c: Call) =>
  (c.has("DisplayName") && !c.has("Name") ? c.list("DisplayName") : c.list("Name")).flatMap((n) => {
    const hit = [...c.sys.services.values()].filter((s) => like(s.name, n) || like(s.title, n));
    if (!hit.length) c.fail(`Cannot find any service with service name '${n}'.`, "ObjectNotFound");
    return hit;
  });
const roles: Record<string, Handler> = {
  "install-windowsfeature": (c) => {
    const names = pickFeatures(c);
    const fresh = names.filter((n) => c.sys.installFeature(n));
    if (c.on("IncludeAllSubFeature")) c.sys.record("역할", `${names.join(", ")} 하위 기능 모두 포함`);
    const reboot = fresh.some((n) => /^(Hyper-V|Failover-Clustering|BitLocker)$/i.test(n));
    c.ps.print(format(featureResult(true, fresh.map((n) => FEATURES[n] ?? n), reboot)));
    if (reboot && !c.on("Restart")) c.ps.print("WARNING: You must restart this server to finish the installation process.\n");
    if (reboot && c.on("Restart")) restart(c);
  },
  "uninstall-windowsfeature": (c) => {
    const names = pickFeatures(c);
    names.forEach((n) => c.sys.removeFeature(n));
    return featureResult(true, names.map((n) => FEATURES[n] ?? n), true);
  },
  "get-windowsfeature": (c) =>
    Object.entries(FEATURES)
      .filter(([k]) => !c.has("Name") || c.list("Name").some((n) => like(k, n)))
      .map(([Name, title]) => new Obj("Feature", { "Display Name": `[${c.sys.features.has(Name.toLowerCase()) ? "X" : " "}] ${title}`, Name, "Install State": c.sys.features.has(Name.toLowerCase()) ? "Installed" : "Available", Installed: c.sys.features.has(Name.toLowerCase()) }, ["Display Name", "Name", "Install State"], Name)),
  "get-service": (c) => (c.has("Name") || c.has("DisplayName") ? services(c) : [...c.sys.services.values()]).sort((a, b) => a.name.localeCompare(b.name)).map((s) => new Obj("Service", { Status: s.running ? "Running" : "Stopped", Name: s.name, DisplayName: s.title, StartType: s.start }, ["Status", "Name", "DisplayName"], s.name)),
  "start-service": (c) => {
    for (const s of services(c)) {
      if (s.start === "Disabled") c.fail(`Service '${s.title} (${s.name})' cannot be started due to the following error: Cannot start service ${s.name} on computer '.'.`, "OpenError");
      s.running = true;
    }
  },
  "stop-service": (c) => services(c).forEach((s) => (s.running = false)),
  "restart-service": (c) => services(c).forEach((s) => (s.running = true)),
  "set-service": (c) => {
    for (const s of services(c)) {
      if (c.has("StartupType")) s.start = (/^auto/i.test(c.s("StartupType")) ? "Automatic" : /^dis/i.test(c.s("StartupType")) ? "Disabled" : "Manual");
      if (c.has("Status")) s.running = /^run/i.test(c.s("Status"));
    }
  },
  "get-process": () => ["svchost", "lsass", "explorer", "powershell"].map((ProcessName, i) => new Obj("Process", { Handles: 300 + i, Id: 800 + i * 112, ProcessName }, ["Handles", "Id", "ProcessName"])),
  "stop-process": () => [],
  "enable-psremoting": () => [],
  "set-executionpolicy": (c) => void c.sys.record("PowerShell", `실행 정책 ${c.s("ExecutionPolicy")}`),
  "get-executionpolicy": () => ["RemoteSigned"],
  "get-eventlog": () => [],
  "get-winevent": () => [],
};

// ── AD ────────────────────────────────────────────────────────

function* promote(c: Call, kind: "forest" | "replica" | "child") {
  if (c.sys.domain?.dc) c.fail("The specified server is already a domain controller.", "NotSpecified");
  if (!c.on("Force")) {
    const a = yield* c.ps.ask({ prompt: `\nThe target server will be configured as a domain controller and restarted when this operation is complete.\nDo you want to continue with this operation?\n[Y] Yes  [A] Yes to All  [N] No  [L] No to All  [S] Suspend  [?] Help (default is "Y"): `, accepts: /^[yanls]?$/i, def: "" });
    if (/^[nl]/i.test(a)) return;
  }
  const name = kind === "child" ? `${c.s("NewDomainName").replace(new RegExp(`\\.${c.s("ParentDomainName").replace(/\./g, "\\.")}$`, "i"), "")}.${c.s("ParentDomainName")}` : c.s("DomainName");
  if (kind === "forest" && !name.includes(".")) c.fail("Verification of prerequisites for Domain Controller promotion failed. The specified argument 'DomainName' was not recognized. (한 단어 도메인은 쓸 수 없습니다)", "NotSpecified");
  if (kind === "replica" && c.sys.domain && c.sys.domain.name.toLowerCase() !== name.toLowerCase()) c.fail(`Verification of user credential permissions failed. An Active Directory domain controller for the domain "${name}" could not be contacted.`);
  const netbios = c.s("DomainNetbiosName") || c.s("NewDomainNetbiosName") || name.split(".")[0].toUpperCase();
  c.sys.domain = { name, netbios: netbios.toUpperCase(), dc: true, parent: kind === "child" ? c.s("ParentDomainName") : undefined };
  c.sys.record("컴퓨터", `${{ forest: "새 포리스트", replica: "추가 도메인 컨트롤러", child: "자식 도메인" }[kind]} ${name}`);
  const dsrm = c.val("SafeModeAdministratorPassword");
  c.sys.record("컴퓨터", `DSRM 암호 ${plain(dsrm)}`);
  for (const k of ["ForestMode", "DomainMode", "SiteName", "ReplicationSourceDC", "DatabasePath", "LogPath", "SysvolPath", "DelegatedAdministratorAccountName", "AllowPasswordReplicationAccountName", "InstallationMediaPath"]) if (c.has(k)) c.sys.record("컴퓨터", `-${k} ${c.s(k)}`);
  if (c.on("ReadOnlyReplica")) c.sys.record("컴퓨터", "읽기 전용 도메인 컨트롤러(RODC)");
  c.sys.bringServices("dc");
  // 포리스트를 만들면 DNS는 자동으로 함께 설치된다
  if (c.on("InstallDns") || kind === "forest") {
    c.sys.features.add("dns");
    c.sys.features.add("rsat-dns-server");
    c.sys.bringServices("dns");
    if (!c.sys.find("dnsserverzone", name)) c.sys.put("dnsserverzone", name, { ZoneType: "Primary", ReplicationScope: "Domain", DynamicUpdate: "Secure" }, true);
    if (kind === "forest") c.sys.put("dnsserverzone", `_msdcs.${name}`, { ZoneType: "Primary", ReplicationScope: "Forest" }, true);
  }
  const dn = c.sys.dn();
  for (const [u, e] of [["Administrator", true], ["Guest", false], ["krbtgt", false]] as const) c.sys.put("aduser", u, { Name: u, Enabled: e, DistinguishedName: `CN=${u},CN=Users,${dn}` }, true);
  for (const g of ["Domain Admins", "Domain Users", "Domain Computers", "Domain Controllers", "Enterprise Admins", "Schema Admins", "Group Policy Creator Owners", "DnsAdmins", "Protected Users"]) c.sys.put("adgroup", g, { GroupScope: "Global", GroupCategory: "Security", DistinguishedName: `CN=${g},CN=Users,${dn}`, ...(g === "Domain Admins" ? { Members: ["Administrator"] } : {}) }, true);
  for (const g of ["Administrators", "Remote Desktop Users", "Backup Operators", "Server Operators", "Account Operators", "Print Operators", "Remote Management Users"]) c.sys.put("adgroup", g, { GroupScope: "DomainLocal", GroupCategory: "Security", DistinguishedName: `CN=${g},CN=Builtin,${dn}` }, true);
  c.sys.put("adorganizationalunit", `OU=Domain Controllers,${dn}`, { Name: "Domain Controllers" }, true);
  c.sys.put("adcomputer", c.sys.nextName ?? c.sys.hostname, { Enabled: true, DistinguishedName: `CN=${c.sys.hostname},OU=Domain Controllers,${dn}` }, true);
  for (const g of ["Default Domain Policy", "Default Domain Controllers Policy"]) c.sys.put("gpo", g, {}, true);
  c.sys.put("adreplicationsite", "Default-First-Site-Name", {}, true);
  c.sys.put("adreplicationsitelink", "DEFAULTIPSITELINK", { Cost: 100, ReplicationFrequencyInMinutes: 180, SitesIncluded: ["Default-First-Site-Name"] }, true);
  c.ps.print("\nMessage        : Operation completed successfully\nContext        : DCPromo.General.1\nRebootRequired : False\nStatus         : Success\n");
  if (!c.on("NoRebootOnCompletion")) restart(c);
  else c.sys.reboot();
}
const weak = (p: string) => p.length < 7 || [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length < 3;
const checkPassword = (c: Call, v: Val) => {
  if (!(v instanceof Secure) && !(v instanceof Opaque)) c.fail("Cannot bind parameter 'AccountPassword'. Cannot convert value to type \"System.Security.SecureString\".", "InvalidArgument");
  if (v instanceof Secure && weak(v.plain)) c.fail("The password does not meet the length, complexity, or history requirement of the domain.", "InvalidData");
};
/** AD 개체를 만들기 전 공통 검사. 만들 위치의 DN을 돌려준다 */
function place(c: Call, dflt: string): string {
  c.sys.needDomain(c);
  if (Array.isArray(c.val("Path"))) c.fail("Cannot convert 'System.Object[]' to the type 'System.String' required by parameter 'Path'. (쉼표가 있는 경로는 따옴표로 감싸야 합니다)", "InvalidArgument");
  const p = c.s("Path") || dflt;
  c.sys.checkPath(c, p);
  return p;
}
const anyAd = (c: Call, param = "Identity") => {
  c.sys.needDomain(c);
  const name = c.s(param);
  const e = ["aduser", "adcomputer", "adgroup", "adorganizationalunit", "adserviceaccount", "adreplicationsite"].map((n) => c.sys.seek(n, name.replace(/\$$/, ""))).find(Boolean);
  return e ?? c.fail(`Cannot find an object with identity: '${name}' under: '${c.sys.dn()}'.`, "ObjectNotFound");
};
const cred = (e: ReturnType<typeof anyAd>, c: Call) => c.sys.prop(e, "SamAccountName") || e.key;
const enable = (on: boolean): Handler => (c) => {
  const e = anyAd(c);
  if (on && e.noun === "aduser" && !c.sys.prop(e, "AccountPassword") && !e.stock) c.fail("The password does not meet the length, complexity, or history requirement of the domain.", "InvalidData");
  c.sys.set(e, "Enabled", on);
};
const getAd = (noun: string): Handler =>
  function* (c) {
    c.sys.needDomain(c);
    if (!c.has("Identity") && !c.has("Filter") && !c.has("LDAPFilter")) {
      const f = yield* c.ps.ask({ prompt: "\nSupply values for the following parameters:\n(Type !? for Help.)\nFilter: " });
      c.set("Filter", f);
    }
    let rows: Val[] = yield* filter(c, c.sys.query(noun, c), c.val("Filter"));
    if (c.has("SearchBase")) rows = objs(rows).filter((r) => str(r.get("DistinguishedName")).toLowerCase().endsWith(c.s("SearchBase").toLowerCase()));
    return rows;
  };
const ad: Record<string, Handler> = {
  "install-addsforest": (c) => promote(c, "forest"),
  "install-addsdomaincontroller": (c) => promote(c, "replica"),
  "install-addsdomain": (c) => promote(c, "child"),
  "uninstall-addsdomaincontroller": (c) => {
    if (c.sys.domain) c.sys.domain.dc = false;
    c.sys.recordCall(c);
  },
  "get-addomain": (c) => {
    c.sys.needDomain(c);
    const d = c.sys.domain!;
    return [new Obj("ADDomain", { DistinguishedName: c.sys.dn(), DNSRoot: d.name, DomainMode: "Windows2025Domain", Forest: d.parent ?? d.name, InfrastructureMaster: `${c.sys.hostname}.${d.name}`, Name: d.name.split(".")[0], NetBIOSName: d.netbios, PDCEmulator: `${c.sys.hostname}.${d.name}`, RIDMaster: `${c.sys.hostname}.${d.name}` }, undefined, d.name)];
  },
  "get-adforest": (c) => {
    c.sys.needDomain(c);
    const d = c.sys.domain!;
    return [new Obj("ADForest", { Name: d.parent ?? d.name, RootDomain: d.parent ?? d.name, Domains: [d.name], ForestMode: "Windows2025Forest", DomainNamingMaster: `${c.sys.hostname}.${d.name}`, SchemaMaster: `${c.sys.hostname}.${d.name}` }, undefined, d.name)];
  },
  "get-addomaincontroller": (c) => {
    c.sys.needDomain(c);
    return [new Obj("ADDomainController", { HostName: `${c.sys.hostname}.${c.sys.domain!.name}`, Name: c.sys.hostname, Domain: c.sys.domain!.name, IPv4Address: c.sys.nics[0].addrs[0]?.ip ?? "", Site: "Default-First-Site-Name", IsGlobalCatalog: true })];
  },
  "new-adorganizationalunit": (c) => {
    const p = place(c, c.sys.dn());
    const o = c.sys.create("adorganizationalunit", c, {}, `OU=${c.s("Name")},${p}`);
    c.sys.set(c.sys.find("adorganizationalunit", `OU=${c.s("Name")},${p}`)!, "Path", null);
    return c.on("PassThru") ? [o] : [];
  },
  "remove-adorganizationalunit": (c) => {
    c.sys.needDomain(c);
    const e = c.sys.pick("adorganizationalunit", c);
    if (!/^false$/i.test(plain(c.sys.prop(e, "ProtectedFromAccidentalDeletion")))) c.fail("Access is denied (실수로 삭제되지 않도록 보호되어 있습니다. Set-ADOrganizationalUnit -ProtectedFromAccidentalDeletion $false)", "PermissionDenied");
    c.sys.drop(e);
  },
  "new-aduser": (c) => {
    const p = place(c, `CN=Users,${c.sys.dn()}`);
    const sam = c.s("SamAccountName") || c.s("Name");
    if (c.has("AccountPassword")) checkPassword(c, c.val("AccountPassword"));
    const o = c.sys.create("aduser", c, { SamAccountName: sam, DistinguishedName: `CN=${c.s("Name")},${p}`, Path: p }, sam);
    c.sys.set(c.sys.find("aduser", sam)!, "Enabled", c.on("Enabled"));
    if (c.on("Enabled") && !c.has("AccountPassword")) {
      c.sys.set(c.sys.find("aduser", sam)!, "Enabled", false);
      c.fail("The password does not meet the length, complexity, or history requirement of the domain.", "InvalidData");
    }
    return c.on("PassThru") ? [o] : [];
  },
  "new-adgroup": (c) => {
    const p = place(c, `CN=Users,${c.sys.dn()}`);
    if (!/^(global|universal|domainlocal|[012])$/i.test(c.s("GroupScope"))) c.fail(`Cannot bind parameter 'GroupScope'. Cannot convert value "${c.s("GroupScope")}" to type "Microsoft.ActiveDirectory.Management.ADGroupScope".`, "InvalidArgument");
    c.set("GroupScope", { "0": "DomainLocal", "1": "Global", "2": "Universal" }[c.s("GroupScope")] ?? c.s("GroupScope"));
    const o = c.sys.create("adgroup", c, { DistinguishedName: `CN=${c.s("Name")},${p}`, Path: p, GroupCategory: c.s("GroupCategory") || "Security" });
    return c.on("PassThru") ? [o] : [];
  },
  "new-adcomputer": (c) => {
    const p = place(c, `CN=Computers,${c.sys.dn()}`);
    c.sys.create("adcomputer", c, { DistinguishedName: `CN=${c.s("Name")},${p}`, Path: p, Enabled: true });
  },
  "set-adaccountpassword": function* (c) {
    const e = anyAd(c);
    let v = c.val("NewPassword");
    if (v === null) v = new Secure(yield* c.ps.ask({ prompt: "Please enter the desired password for the account\nPassword: ", hidden: true }));
    checkPassword(c, v);
    c.sys.set(e, "AccountPassword", v);
  },
  "enable-adaccount": enable(true),
  "disable-adaccount": enable(false),
  "unlock-adaccount": (c) => void anyAd(c),
  "set-adaccountcontrol": (c) => {
    const e = anyAd(c);
    for (const [k, v] of c.params()) if (k !== "Identity" && !IGNORED.has(k.toLowerCase())) c.sys.set(e, k, v);
  },
  "set-adaccountexpiration": (c) => c.sys.set(anyAd(c), "AccountExpirationDate", c.val("DateTime") ?? c.val("TimeSpan")),
  "add-adgroupmember": (c) => {
    c.sys.needDomain(c);
    const g = c.sys.pick("adgroup", c);
    const add = list(c.val("Members")).flatMap((m) => {
      if (m instanceof Opaque) return [m.expr];
      const n = plain(m).replace(/\$$/, "");
      const e = ["aduser", "adgroup", "adcomputer", "adserviceaccount"].map((x) => c.sys.seek(x, n)).find(Boolean) ?? c.fail(`Cannot find an object with identity: '${plain(m)}' under: '${c.sys.dn()}'.`, "ObjectNotFound");
      return [plain(cred(e, c))];
    });
    c.sys.set(g, "Members", [...new Set([...list(c.sys.prop(g, "Members")).map(plain), ...add])]);
  },
  "remove-adgroupmember": (c) => {
    const g = c.sys.pick("adgroup", c);
    const gone = c.list("Members").map((x) => x.toLowerCase());
    c.sys.set(g, "Members", list(c.sys.prop(g, "Members")).filter((m) => !gone.includes(plain(m).toLowerCase())));
  },
  "add-adprincipalgroupmembership": (c) => {
    const e = anyAd(c);
    for (const n of c.list("MemberOf")) {
      const g = c.sys.seek("adgroup", n) ?? c.fail(`Cannot find an object with identity: '${n}' under: '${c.sys.dn()}'.`, "ObjectNotFound");
      c.sys.set(g, "Members", [...new Set([...list(c.sys.prop(g, "Members")).map(plain), plain(cred(e, c))])]);
    }
  },
  "get-adgroupmember": (c) => {
    c.sys.needDomain(c);
    return list(c.sys.prop(c.sys.pick("adgroup", c), "Members")).map((m) => {
      const e = ["aduser", "adgroup", "adcomputer"].map((n) => c.sys.seek(n, plain(m))).find(Boolean);
      return new Obj("ADPrincipal", { distinguishedName: e ? c.sys.prop(e, "DistinguishedName") : "", name: plain(m), objectClass: e?.noun.slice(2) ?? "user", SamAccountName: plain(m) }, undefined, plain(m));
    });
  },
  "get-adprincipalgroupmembership": (c) => {
    const n = plain(cred(anyAd(c), c)).toLowerCase();
    return c.sys.all("adgroup").filter((g) => list(c.sys.prop(g, "Members")).some((m) => plain(m).toLowerCase() === n)).map((g) => c.sys.obj(g));
  },
  "get-aduser": getAd("aduser"),
  "get-adgroup": getAd("adgroup"),
  "get-adcomputer": getAd("adcomputer"),
  "get-adorganizationalunit": getAd("adorganizationalunit"),
  "move-adobject": (c) => {
    const e = anyAd(c);
    c.sys.checkPath(c, c.s("TargetPath"));
    const cn = str(c.sys.prop(e, "DistinguishedName")).split(",")[0] || e.key.split(",")[0];
    if (e.noun === "adorganizationalunit") {
      c.sys.drop(e);
      e.key = `${cn},${c.s("TargetPath")}`;
      c.sys.store.get(e.noun)!.set(e.key.toLowerCase(), e);
    } else {
      c.sys.set(e, "Path", c.s("TargetPath"));
      c.sys.set(e, "DistinguishedName", `${cn},${c.s("TargetPath")}`);
    }
  },
  "rename-adobject": (c) => {
    const e = anyAd(c);
    if (e.noun !== "adreplicationsite") return void c.sys.recordCall(c);
    c.sys.drop(e);
    c.sys.put(e.noun, c.s("NewName"), {}, false);
  },
  "new-adreplicationsubnet": (c) => {
    if (c.has("Site") && !c.sys.seek("adreplicationsite", c.s("Site"))) c.fail(`Cannot find an object with identity: '${c.s("Site")}' under: 'CN=Sites,CN=Configuration,${c.sys.dn()}'.`, "ObjectNotFound");
    c.sys.create("adreplicationsubnet", c);
  },
  "add-adfinegrainedpasswordpolicysubject": (c) => {
    const e = c.sys.pick("adfinegrainedpasswordpolicy", c);
    c.sys.set(e, "Subjects", [...list(c.sys.prop(e, "Subjects")), ...c.list("Subjects")]);
  },
};
for (const n of ["aduser", "adgroup", "adcomputer", "adorganizationalunit", "adreplicationsite", "adreplicationsitelink", "adfinegrainedpasswordpolicy"]) {
  const name = n === "aduser" ? "set-aduser" : `set-${n}`;
  ad[name] ??= (c) => {
    c.sys.needDomain(c);
    return c.sys.generic(c);
  };
}

// ── 그룹 정책 ─────────────────────────────────────────────────

const gpoOf = (c: Call) => {
  c.sys.needDomain(c);
  return c.sys.seek("gpo", c.s("Name")) ?? c.fail(`A GPO with the name "${c.s("Name")}" was not found in the ${c.sys.domain!.name} domain.`, "ObjectNotFound");
};
const gpo: Record<string, Handler> = {
  "new-gpo": (c) => {
    c.sys.needDomain(c);
    return [c.sys.create("gpo", c)];
  },
  "new-gplink": (c) => {
    gpoOf(c);
    const t = c.s("Target");
    if (Array.isArray(c.val("Target"))) c.fail("Cannot convert 'System.Object[]' to the type 'System.String' required by parameter 'Target'. (쉼표가 있는 경로는 따옴표로 감싸야 합니다)", "InvalidArgument");
    if (t.toLowerCase() !== c.sys.dn().toLowerCase() && !c.sys.find("adorganizationalunit", t) && !/^CN=.*Sites/i.test(t)) c.fail("There is no such object on the server.", "ObjectNotFound");
    if (c.sys.find("gplink", `${c.s("Name")}/${t}`)) c.fail(`The GPO named "${c.s("Name")}" is already linked to a Scope of Management with Path "${t}".`, "ResourceExists");
    return [c.sys.create("gplink", c)];
  },
  "set-gpregistryvalue": (c) => {
    const g = gpoOf(c);
    const key = regPath(c.s("Key"));
    if (!/^HK(LM|CU)\\/i.test(key)) c.fail("The following Group Policy registry setting was not found. The key must begin with HKLM or HKCU.", "InvalidArgument");
    const names = c.list("ValueName");
    const vals = list(c.val("Value"));
    names.forEach((n, i) => c.sys.put("gpregistryvalue", `${c.s("Name")}/${key}/${n}`, { Type: c.s("Type") || "String", Value: names.length === 1 ? c.val("Value") : (vals[i] ?? null), ...(c.on("Disable") ? { Disable: true } : {}) }));
    return [c.sys.obj(g)]; // 실제처럼 GPO를 넘겨 New-GPLink로 이어 쓸 수 있다
  },
  "set-gppermission": (c) => {
    const g = gpoOf(c);
    c.sys.put("gppermission", `${c.s("Name")}/${c.s("TargetName")}`, { PermissionLevel: c.s("PermissionLevel"), TargetType: c.s("TargetType") });
    return [c.sys.obj(g)];
  },
  "remove-gpo": (c) => {
    c.sys.drop(gpoOf(c));
    for (const n of ["gplink", "gpregistryvalue", "gppermission"]) for (const e of c.sys.all(n)) if (e.key.toLowerCase().startsWith(c.s("Name").toLowerCase() + "/")) c.sys.drop(e);
  },
  "get-gpo": (c) => {
    c.sys.needDomain(c);
    return c.on("All") ? c.sys.all("gpo").map((e) => c.sys.obj(e)) : [c.sys.obj(gpoOf(c))];
  },
  "invoke-gpupdate": () => [],
};

// ── DNS·DHCP ──────────────────────────────────────────────────

const revZone = (cidr: string) => {
  const [ip, p = "24"] = cidr.split("/");
  return ip.split(".").slice(0, Math.max(1, Math.floor(Number(p) / 8))).reverse().join(".") + ".in-addr.arpa";
};
const zoneOf = (c: Call, name = c.s("ZoneName") || c.s("Name")) => c.sys.find("dnsserverzone", name) ?? c.fail(`The zone ${name} was not found on server ${c.sys.hostname}.`, "ObjectNotFound");
const addZone = (type: string): Handler => (c) => {
  const name = c.has("NetworkId") ? revZone(c.s("NetworkId")) : c.s("Name");
  if (!name) c.fail("Parameter set cannot be resolved using the specified named parameters.", "InvalidArgument");
  if (c.sys.find("dnsserverzone", name)) c.fail(`Failed to create ${type.toLowerCase()} zone ${name} on server ${c.sys.hostname}. The zone already exists.`, "ResourceExists");
  if (type === "Primary" && !c.has("ZoneFile") && !c.has("ReplicationScope")) c.fail("Parameter set cannot be resolved using the specified named parameters. (-ZoneFile 또는 -ReplicationScope 가 필요합니다)", "InvalidArgument");
  if (c.has("ReplicationScope") && !c.sys.domain?.dc) c.fail(`Failed to create zone ${name}. Active Directory 통합 영역은 도메인 컨트롤러에서만 만들 수 있습니다.`, "InvalidOperation");
  const p: Record<string, Val> = { ZoneType: type };
  for (const [k, v] of c.params()) if (!/^(Name|NetworkId|LoadExisting)$/.test(k) && !IGNORED.has(k.toLowerCase())) p[k] = v;
  c.sys.put("dnsserverzone", name, p);
};
const record = (c: Call, type: string, data: string) => {
  const zone = zoneOf(c, c.s("ZoneName")).key;
  for (const host of c.list("Name")) {
    const name = host.toLowerCase() === zone.toLowerCase() || host === "" ? "@" : host.replace(new RegExp(`\\.${zone.replace(/\./g, "\\.")}\\.?$`, "i"), "");
    const key = `${name}.${zone} ${type} ${data}`;
    if (c.sys.find("dnsrecord", key)) c.fail(`Failed to create resource record ${host} in zone ${zone} on server ${c.sys.hostname}. The record already exists.`, "ResourceExists");
    const more: Record<string, Val> = {};
    for (const k of ["TimeToLive", "ZoneScope"]) if (c.has(k)) more[k] = c.val(k);
    c.sys.put("dnsrecord", key, { ZoneName: zone, HostName: name, RecordType: type, RecordData: data, ...more });
    if (c.on("CreatePtr")) {
      const oct = data.split(".").reverse();
      const rev = [1, 2, 3].map((i) => ({ host: oct.slice(0, i).join("."), zone: oct.slice(i).join(".") + ".in-addr.arpa" })).find((r) => c.sys.find("dnsserverzone", r.zone));
      if (!rev) c.fail(`Failed to create PTR record. Resource record ${host} in zone ${zone} created successfully, but the corresponding PTR record could not be created. (역방향 조회 영역이 없습니다)`, "ObjectNotFound");
      const fqdn = `${name === "@" ? "" : name + "."}${zone}.`;
      const k = `${rev.host}.${rev.zone} PTR ${fqdn}`;
      if (!c.sys.find("dnsrecord", k)) c.sys.put("dnsrecord", k, { ZoneName: rev.zone, HostName: rev.host, RecordType: "PTR", RecordData: fqdn });
    }
  }
};
const fq = (s: string) => s.replace(/\.?$/, ".");
const recObj = (c: Call, e: ReturnType<typeof zoneOf>) => {
  const o = c.sys.obj(e);
  return new Obj("DnsServerResourceRecord", { HostName: o.get("HostName"), RecordType: o.get("RecordType"), Timestamp: 0, TimeToLive: str(o.get("TimeToLive")) || "01:00:00", RecordData: o.get("RecordData"), ZoneName: o.get("ZoneName") }, ["HostName", "RecordType", "Timestamp", "TimeToLive", "RecordData"], e.key);
};
const scopeKey = (c: Call) => {
  const id = c.s("ScopeId");
  return c.sys.find("dhcpserverv4scope", id) ?? c.fail(`Failed to get scope ${id} on DHCP server ${c.sys.hostname}. The specified subnet was not found on the DHCP server.`, "ObjectNotFound");
};
const OPTION: Record<string, string> = { Router: "3", DnsServer: "6", DnsDomain: "15", WinsServer: "44" };
const dnsDhcp: Record<string, Handler> = {
  "add-dnsserverprimaryzone": addZone("Primary"),
  "add-dnsserversecondaryzone": addZone("Secondary"),
  "add-dnsserverstubzone": addZone("Stub"),
  "add-dnsserverconditionalforwarderzone": addZone("Forwarder"),
  "set-dnsserverprimaryzone": (c) => {
    const e = zoneOf(c, c.s("Name"));
    for (const [k, v] of c.params()) if (k !== "Name" && !IGNORED.has(k.toLowerCase())) c.sys.set(e, k, v);
  },
  "set-dnsserverconditionalforwarderzone": (c) => {
    const e = zoneOf(c, c.s("Name"));
    for (const [k, v] of c.params()) if (k !== "Name" && !IGNORED.has(k.toLowerCase())) c.sys.set(e, k, v);
  },
  "remove-dnsserverzone": (c) => {
    const e = zoneOf(c, c.s("Name"));
    c.sys.drop(e);
    for (const r of c.sys.all("dnsrecord")) if (str(c.sys.prop(r, "ZoneName")).toLowerCase() === e.key.toLowerCase()) c.sys.drop(r);
  },
  "get-dnsserverzone": (c) => (c.has("Name") ? [zoneOf(c, c.s("Name"))] : c.sys.all("dnsserverzone")).map((e) => new Obj("DnsServerZone", { ZoneName: e.key, ZoneType: c.sys.prop(e, "ZoneType"), IsAutoCreated: false, IsDsIntegrated: !!c.sys.prop(e, "ReplicationScope"), IsReverseLookupZone: /arpa$/.test(e.key), IsSigned: false }, undefined, e.key)),
  "add-dnsserverresourcerecorda": (c) => {
    for (const ip of c.list("IPv4Address")) {
      if (!ip4(ip)) c.fail(`Cannot process argument transformation on parameter 'IPv4Address'. Cannot convert value "${ip}" to type "System.Net.IPAddress[]".`, "InvalidData");
      record(c, "A", ip);
    }
  },
  "add-dnsserverresourcerecordaaaa": (c) => record(c, "AAAA", c.s("IPv6Address").toLowerCase()),
  "add-dnsserverresourcerecordcname": (c) => record(c, "CNAME", fq(c.s("HostNameAlias"))),
  "add-dnsserverresourcerecordmx": (c) => record(c, "MX", `[${c.s("Preference")}] ${fq(c.s("MailExchange"))}`),
  "add-dnsserverresourcerecordptr": (c) => record(c, "PTR", fq(c.s("PtrDomainName"))),
  "add-dnsserverresourcerecord": (c) => {
    if (c.on("A")) record(c, "A", c.s("IPv4Address"));
    else if (c.on("AAAA")) record(c, "AAAA", c.s("IPv6Address"));
    else if (c.on("CName")) record(c, "CNAME", fq(c.s("HostNameAlias")));
    else if (c.on("MX")) record(c, "MX", `[${c.s("Preference")}] ${fq(c.s("MailExchange"))}`);
    else if (c.on("Ptr")) record(c, "PTR", fq(c.s("PtrDomainName")));
    else if (c.on("NS")) record(c, "NS", fq(c.s("NameServer")));
    else if (c.on("Srv")) record(c, "SRV", `[${c.s("Priority")}][${c.s("Weight")}][${c.s("Port")}] ${fq(c.s("DomainName"))}`);
    else if (c.on("Txt")) record(c, "TXT", c.s("DescriptiveText"));
    else c.fail("Parameter set cannot be resolved using the specified named parameters.", "InvalidArgument");
  },
  "get-dnsserverresourcerecord": (c) => {
    const z = zoneOf(c, c.s("ZoneName")).key.toLowerCase();
    const hit = c.sys.all("dnsrecord").filter((e) => str(c.sys.prop(e, "ZoneName")).toLowerCase() === z && (!c.has("Name") || like(str(c.sys.prop(e, "HostName")), c.s("Name"))) && (!c.has("RRType") || like(str(c.sys.prop(e, "RecordType")), c.s("RRType"))));
    if (!hit.length && /^(soa|ns)$/i.test(c.s("RRType"))) return [new Opaque(`(${z} ${c.s("RRType").toUpperCase()} 레코드)`)];
    return hit.map((e) => recObj(c, e));
  },
  "remove-dnsserverresourcerecord": (c) => {
    const key = c.input?.[0] instanceof Obj ? str(c.input[0]) : "";
    const z = c.s("ZoneName").toLowerCase();
    const hit = c.sys.all("dnsrecord").filter((e) => e.key === key || (!key && str(c.sys.prop(e, "ZoneName")).toLowerCase() === z && str(c.sys.prop(e, "HostName")).toLowerCase() === c.s("Name").toLowerCase() && (!c.has("RRType") || str(c.sys.prop(e, "RecordType")).toLowerCase() === c.s("RRType").toLowerCase())));
    if (c.input?.[0] instanceof Opaque) return void c.sys.record("DNS", `${c.input[0].expr} 삭제`);
    if (!hit.length) c.fail(`Failed to get ${c.s("Name")} record in ${c.s("ZoneName")} zone on ${c.sys.hostname} server.`, "ObjectNotFound");
    hit.forEach((e) => c.sys.drop(e));
  },
  "set-dnsserverforwarder": (c) => {
    for (const k of [...c.sys.records.keys()]) if (k.startsWith("DNS 전달자|")) c.sys.records.delete(k);
    c.sys.record("DNS 전달자", c.list("IPAddress").join(", "));
  },
  "add-dnsserverforwarder": (c) => void c.list("IPAddress").forEach((i) => c.sys.record("DNS 전달자", i)),
  "remove-dnsserverforwarder": (c) => c.list("IPAddress").forEach((i) => c.sys.records.delete(`DNS 전달자|${i}`)),
  "get-dnsserverforwarder": (c) => [new Obj("DnsServerForwarder", { UseRootHint: true, "Timeout(s)": 3, EnableReordering: true, IPAddress: [...c.sys.records.values()].filter((r) => r.group === "DNS 전달자").map((r) => r.text) })],
  "start-dnsserverzonetransfer": (c) => void zoneOf(c, c.s("Name")),
  "clear-dnsservercache": () => [],

  "add-dhcpserverindc": (c) => {
    if (!c.has("DnsName")) c.set("DnsName", `${c.sys.hostname}.${c.sys.domain?.name ?? ""}`.replace(/\.$/, ""));
    if (!c.sys.domain) c.fail(`Failed to initialize DHCP Directory Service resources. This could be because the machine is not joined to a domain.`, "InvalidOperation");
    c.sys.create("dhcpserverindc", c);
  },
  "add-dhcpserversecuritygroup": (c) => void c.sys.recordCall(c),
  "add-dhcpserverv4scope": (c) => {
    const id = netOf(c.s("StartRange"), c.s("SubnetMask"));
    if (netOf(c.s("EndRange"), c.s("SubnetMask")) !== id) c.fail("Failed to add scope. The specified range is invalid for the subnet mask.", "InvalidArgument");
    const o = c.sys.create("dhcpserverv4scope", c, { ScopeId: id, State: c.s("State") || "Active" }, id);
    return c.on("PassThru") ? [o] : [];
  },
  "set-dhcpserverv4scope": (c) => {
    const e = scopeKey(c);
    for (const [k, v] of c.params()) if (k !== "ScopeId" && !IGNORED.has(k.toLowerCase())) c.sys.set(e, k, v);
  },
  "remove-dhcpserverv4scope": (c) => void c.sys.drop(scopeKey(c)),
  "set-dhcpserverv4optionvalue": (c) => {
    const where = c.has("ScopeId") ? `범위 ${scopeKey(c).key}` : "서버";
    const p: Record<string, Val> = {};
    for (const [k, id] of Object.entries(OPTION)) if (c.has(k)) p[`옵션 ${id} ${k}`] = c.val(k);
    if (c.has("OptionId")) {
      const id = plain(c.val("OptionId"));
      const name = Object.entries(OPTION).find(([, v]) => v === id)?.[0];
      p[`옵션 ${id}${name ? " " + name : ""}`] = c.val("Value");
    }
    const e = c.sys.find("dhcpoption", where) ?? c.sys.put("dhcpoption", where, {});
    for (const [k, v] of Object.entries(p)) c.sys.set(e, k, v);
  },
  "get-dhcpserverv4optionvalue": (c) => {
    const e = c.sys.find("dhcpoption", c.has("ScopeId") ? `범위 ${c.s("ScopeId")}` : "서버");
    return [...(e?.props.values() ?? [])].map((p) => new Obj("DhcpOption", { OptionId: p.name.split(" ")[1], Name: p.name.split(" ")[2] ?? "", Value: list(p.v) }, ["OptionId", "Name", "Value"]));
  },
  "add-dhcpserverv4exclusionrange": (c) => {
    scopeKey(c);
    c.sys.create("dhcpserverv4exclusionrange", c);
  },
  "add-dhcpserverv4reservation": (c) => {
    scopeKey(c);
    c.set("ClientId", c.s("ClientId").replace(/[:-]/g, "").toLowerCase().replace(/(..)(?=.)/g, "$1-"));
    c.sys.create("dhcpserverv4reservation", c);
  },
  "get-dhcpserverv4lease": () => [],
};

// ── 디스크·공유·웹 ────────────────────────────────────────────

const diskObj = (d: Disk) => new Obj("Disk", { Number: d.n, "Friendly Name": "VMware Virtual disk", HealthStatus: "Healthy", OperationalStatus: d.offline ? "Offline" : "Online", "Total Size": size(d.size), "Partition Style": d.style, PartitionStyle: d.style, IsOffline: d.offline, BusType: "SAS", DiskNumber: d.n, Size: d.size }, ["Number", "Friendly Name", "HealthStatus", "OperationalStatus", "Total Size", "Partition Style"], String(d.n));
const partObj = (d: Disk, p: Part) => new Obj("Partition", { PartitionNumber: p.n, DriveLetter: p.letter ?? "", Offset: 1048576, Size: size(Math.round(p.size / 2 ** 20) * 2 ** 20), Type: d.style === "MBR" ? "IFS" : "Basic", DiskNumber: d.n }, ["PartitionNumber", "DriveLetter", "Offset", "Size", "Type"], p.letter ? `${p.letter}:` : `${d.n}/${p.n}`);
const volObj = (p: Part) => new Obj("Volume", { DriveLetter: p.letter ?? "", FriendlyName: p.label ?? "", FileSystemType: p.fs ?? "Unknown", DriveType: "Fixed", HealthStatus: "Healthy", SizeRemaining: size(Math.round(p.size / 2 ** 20) * 2 ** 20), Size: size(Math.round(p.size / 2 ** 20) * 2 ** 20) }, ["DriveLetter", "FriendlyName", "FileSystemType", "DriveType", "HealthStatus", "SizeRemaining", "Size"], p.letter ? `${p.letter}:` : "");
const diskOf = (c: Call, name: string): Disk[] =>
  (c.has(name) ? list(c.val(name)) : []).map((v) => {
    const n = num(v instanceof Obj ? v.get("Number") ?? v.get("DiskNumber") : v);
    return c.sys.disks.find((d) => d.n === n) ?? c.fail(`No MSFT_Disk objects found with property 'Number' equal to '${n}'.  Verify the value of the property and retry.`, "ObjectNotFound");
  });
const partOf = (c: Call): [Disk, Part] => {
  for (const d of c.sys.disks)
    for (const p of d.parts) {
      if (c.has("DriveLetter") && p.letter && p.letter.toLowerCase() === c.s("DriveLetter").replace(":", "").toLowerCase()) return [d, p];
      if (c.has("PartitionNumber") && String(p.n) === c.s("PartitionNumber") && String(d.n) === c.s("DiskNumber")) return [d, p];
    }
  const o = c.input?.[0];
  if (o instanceof Obj && o.type === "Partition") {
    const d = c.sys.disks.find((x) => x.n === o.get("DiskNumber"))!;
    return [d, d.parts.find((p) => p.n === o.get("PartitionNumber"))!];
  }
  return c.fail(`No MSFT_Volume objects found with property 'DriveLetter' equal to '${c.s("DriveLetter")}'.  Verify the value of the property and retry.`, "ObjectNotFound");
};
const storage: Record<string, Handler> = {
  "get-disk": (c) => (c.has("Number") ? diskOf(c, "Number") : c.sys.disks).map(diskObj),
  "get-physicaldisk": (c) => c.sys.disks.filter((d) => d.n && d.style === "RAW").map((d) => new Obj("PhysicalDisk", { Number: d.n, FriendlyName: "VMware Virtual disk", MediaType: "SSD", CanPool: true, Size: size(d.size) }, undefined, `PhysicalDisk${d.n}`)),
  "set-disk": (c) => {
    for (const d of diskOf(c, "Number")) {
      if (c.has("IsOffline")) d.offline = c.on("IsOffline");
      if (c.has("PartitionStyle")) d.style = c.s("PartitionStyle").toUpperCase() as Disk["style"];
    }
  },
  "initialize-disk": (c) => {
    const ds = diskOf(c, "Number");
    for (const d of ds) {
      if (d.style !== "RAW") c.fail("The disk has already been initialized.", "InvalidOperation");
      d.style = (c.s("PartitionStyle") || "GPT").toUpperCase() as Disk["style"];
    }
    return c.on("PassThru") ? ds.map(diskObj) : [];
  },
  "clear-disk": (c) => diskOf(c, "Number").forEach((d) => Object.assign(d, { style: "RAW", parts: [] })),
  "new-partition": (c) => {
    const [d] = diskOf(c, "DiskNumber");
    if (d.style === "RAW") c.fail("The disk has not been initialized.", "InvalidOperation");
    const left = d.size - d.parts.reduce((a, p) => a + p.size, 0);
    const want = c.on("UseMaximumSize") ? left : num(c.val("Size"));
    if (!want) c.fail("One of the parameters -Size or -UseMaximumSize must be specified.", "InvalidArgument");
    if (want > left || left <= 0) c.fail("Not enough available capacity", "LimitsExceeded");
    const letter = c.has("DriveLetter") ? c.s("DriveLetter").replace(":", "").toUpperCase() : c.on("AssignDriveLetter") ? c.sys.freeLetter() : undefined;
    if (letter && c.sys.volume(letter)) c.fail("The requested access path is already in use.", "ResourceExists");
    const p: Part = { n: Math.max(0, ...d.parts.map((x) => x.n)) + 1, size: want, letter };
    d.parts.push(p);
    return [partObj(d, p)];
  },
  "get-partition": (c) => {
    const ds = c.has("DiskNumber") ? diskOf(c, "DiskNumber") : c.sys.disks;
    return ds.flatMap((d) => d.parts.filter((p) => (!c.has("DriveLetter") || p.letter === c.s("DriveLetter").toUpperCase()) && (!c.has("PartitionNumber") || String(p.n) === c.s("PartitionNumber"))).map((p) => partObj(d, p)));
  },
  "set-partition": (c) => {
    const [, p] = partOf(c);
    if (c.has("NewDriveLetter")) p.letter = c.s("NewDriveLetter").toUpperCase();
    else c.sys.recordCall(c);
  },
  "resize-partition": (c) => {
    partOf(c)[1].size = num(c.val("Size"));
  },
  "remove-partition": (c) => {
    const [d, p] = partOf(c);
    d.parts = d.parts.filter((x) => x !== p);
  },
  "format-volume": (c) => {
    const [, p] = partOf(c);
    p.fs = c.s("FileSystem") ? ({ ntfs: "NTFS", refs: "ReFS", fat32: "FAT32", exfat: "exFAT" }[c.s("FileSystem").toLowerCase()] ?? c.s("FileSystem")) : "NTFS";
    p.label = c.s("NewFileSystemLabel") || undefined;
    if (c.has("AllocationUnitSize")) c.sys.record("디스크", `${p.letter}: 할당 단위 ${c.s("AllocationUnitSize")}`);
    return [volObj(p)];
  },
  "set-volume": (c) => {
    partOf(c)[1].label = c.s("NewFileSystemLabel");
  },
  "get-volume": (c) => c.sys.disks.flatMap((d) => d.parts).filter((p) => p.letter && (!c.has("DriveLetter") || p.letter === c.s("DriveLetter").replace(":", "").toUpperCase())).map(volObj),

  "new-smbshare": (c) => {
    const p = c.sys.path(c.s("Path"));
    if (!c.sys.isDir(p)) c.fail("The system cannot find the path specified. ", "ObjectNotFound");
    c.set("Path", p);
    return [c.sys.create("smbshare", c)];
  },
  "grant-smbshareaccess": (c) => {
    const e = c.sys.pick("smbshare", c, "Name");
    const k = { full: "FullAccess", change: "ChangeAccess", read: "ReadAccess" }[c.s("AccessRight").toLowerCase()] ?? "ReadAccess";
    c.sys.set(e, k, [...list(c.sys.prop(e, k)), ...c.list("AccountName")]);
  },
  "revoke-smbshareaccess": (c) => {
    const e = c.sys.pick("smbshare", c, "Name");
    const gone = c.list("AccountName").map((x) => x.toLowerCase());
    for (const k of ["FullAccess", "ChangeAccess", "ReadAccess"]) if (c.sys.prop(e, k) !== null) c.sys.set(e, k, list(c.sys.prop(e, k)).filter((v) => !gone.includes(plain(v).toLowerCase())));
  },
  "block-smbshareaccess": (c) => {
    const e = c.sys.pick("smbshare", c, "Name");
    c.sys.set(e, "NoAccess", [...list(c.sys.prop(e, "NoAccess")), ...c.list("AccountName")]);
  },
  "get-smbshareaccess": (c) => {
    const e = c.sys.pick("smbshare", c, "Name");
    return ["Full", "Change", "Read"].flatMap((r) => list(c.sys.prop(e, `${r}Access`)).map((a) => new Obj("SmbShareAccess", { Name: e.key, AccountName: plain(a), AccessControlType: "Allow", AccessRight: r }, ["Name", "AccountName", "AccessControlType", "AccessRight"])));
  },

  "new-website": (c) => {
    if (c.has("PhysicalPath")) {
      const p = c.sys.path(c.s("PhysicalPath"));
      if (!c.sys.isDir(p)) c.fail("Parameter 'PhysicalPath' should point to existing path.", "InvalidArgument");
      c.set("PhysicalPath", p);
    }
    const o = c.sys.create("website", c, { State: "Started" });
    c.sys.set(c.sys.find("website", c.s("Name"))!, "State", null);
    return [o];
  },
  "new-webbinding": (c) => {
    const site = c.s("Name") || "Default Web Site";
    if (!c.sys.find("website", site)) c.fail(`The site '${site}' does not exist.`, "ObjectNotFound");
    const proto = c.s("Protocol") || "http";
    const port = c.s("Port") || (proto === "https" ? "443" : "80");
    c.sys.create("webbinding", c, { Name: site, Protocol: proto, Port: port, HostHeader: c.s("HostHeader") }, `${site}/${proto}/${port}/${c.s("HostHeader")}`);
  },
  "get-webbinding": (c) => {
    // 사이트를 만들 때 정한 바인딩도 함께 보여준다
    const own = c.sys.all("website").filter((e) => !e.stock).map((e) => ({ Name: e.key, Protocol: truthy(c.sys.prop(e, "Ssl")) ? "https" : "http", Port: plain(c.sys.prop(e, "Port")) || "80", HostHeader: plain(c.sys.prop(e, "HostHeader")) }));
    const more = c.sys.all("webbinding").map((e) => ({ Name: plain(c.sys.prop(e, "Name")), Protocol: plain(c.sys.prop(e, "Protocol")), Port: plain(c.sys.prop(e, "Port")), HostHeader: plain(c.sys.prop(e, "HostHeader")) }));
    return [...own, ...more].filter((b) => (["Name", "Protocol", "Port", "HostHeader"] as const).every((k) => !c.has(k) || like(b[k], c.s(k)))).map((b) => new Obj("WebBinding", { protocol: b.Protocol, bindingInformation: `*:${b.Port}:${b.HostHeader}`, sslFlags: 0, Name: b.Name }, ["protocol", "bindingInformation", "sslFlags"], `${b.Name} ${b.Protocol} *:${b.Port}:${b.HostHeader}`));
  },
  "remove-webbinding": (c) => {
    const hit = c.sys.all("webbinding").filter((e) => (["Name", "Protocol", "Port", "HostHeader"] as const).every((k) => !c.has(k) || plain(c.sys.prop(e, k)).toLowerCase() === c.s(k).toLowerCase()));
    if (!hit.length) return void c.sys.recordCall(c);
    hit.forEach((e) => c.sys.drop(e));
  },
  "remove-website": (c) => {
    const e = c.sys.find("website", c.s("Name")) ?? c.fail(`Cannot find path 'IIS:\\Sites\\${c.s("Name")}' because it does not exist.`, "ObjectNotFound");
    c.sys.drop(e);
    for (const b of c.sys.all("webbinding")) if (plain(c.sys.prop(b, "Name")).toLowerCase() === e.key.toLowerCase()) c.sys.drop(b);
  },
  "install-adcscertificationauthority": function* (c) {
    if (!c.on("Force")) yield* c.ps.ask({ prompt: `\nConfirm\nAre you sure you want to perform this action?\nPerforming the operation "Install-AdcsCertificationAuthority" on target "${c.sys.hostname}".\n[Y] Yes  [A] Yes to All  [N] No  [L] No to All  [S] Suspend  [?] Help (default is "Y"): `, accepts: /^[yanls]?$/i, def: "" });
    c.sys.bringServices("ca");
    for (const [k, v] of c.params()) if (!IGNORED.has(k.toLowerCase())) c.sys.record("인증 기관(CA)", `-${k} ${plain(v)}`);
    if (c.has("OutputCertRequestFile")) c.sys.write(c.sys.path(c.s("OutputCertRequestFile")), "");
    c.sys.mkdir("C:\\Windows\\System32\\CertSrv\\CertEnroll", true);
    return [new Obj("AdcsResult", { ErrorId: 0, ErrorString: "" }, ["ErrorId", "ErrorString"])];
  },
  "export-certificate": (c) => {
    c.sys.recordCall(c);
    c.sys.write(c.sys.path(c.s("FilePath")), "");
  },
  "export-pfxcertificate": (c) => {
    c.sys.recordCall(c);
    c.sys.write(c.sys.path(c.s("FilePath")), "");
  },
  "new-selfsignedcertificate": (c) => {
    c.sys.recordCall(c);
    return [new Obj("X509Certificate2", { Thumbprint: "A1B2C3D4E5F60718293A4B5C6D7E8F9001122334", Subject: `CN=${c.list("DnsName")[0] ?? c.s("Subject").replace(/^CN=/i, "")}` }, ["Thumbprint", "Subject"], `인증서 ${c.list("DnsName")[0] ?? c.s("Subject")}`)];
  },
  "get-remoteaccess": () => [],
  "install-remoteaccess": (c) => {
    c.sys.recordCall(c);
    c.sys.bringServices("ras");
    const s = c.sys.services.get("remoteaccess");
    if (s) Object.assign(s, { running: true, start: "Automatic" });
  },
};

/** 존재하지 않는 대상을 고치려 할 때 쓰는 이름 검사: 표에 있는 대상은 generic이 이미 검사한다 */
export const HANDLERS: Record<string, Handler> = { ...objects, ...files, ...computer, ...roles, ...ad, ...gpo, ...dnsDhcp, ...storage };
// 표에 있지만 조회 결과가 없어도 오류가 아닌 것
for (const n of Object.keys(NOUNS)) HANDLERS[`get-${n}`] ??= (c) => c.sys.query(n, c);
