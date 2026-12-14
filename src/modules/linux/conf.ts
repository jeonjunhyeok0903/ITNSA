/** 설정 파일을 "의미 있는 문장" 단위로 쪼갠다. 공백·주석·줄바꿈 차이는 무시된다. */

export interface Stmt {
  text: string;
  /** 어느 블록 안인지 (zone "a", [share], Dhcp4 › subnet4 …) */
  ctx: string;
  /** 순서가 중요한 문장의 종류 */
  order?: string;
}

type Style = "brace" | "braceNl" | "json" | "ini" | "apache" | "yaml" | "stanza" | "plain";

const squash = (s: string) => s.trim().replace(/\s+/g, " ");

export function styleOf(path: string): Style {
  if (/^\/etc\/bind\/(named\.conf|zones\.)|^\/etc\/bind\/[^/]*\.(conf|key)|^\/etc\/nginx\/(?!mime)|^\/etc\/dhcp\//.test(path)) return "brace";
  if (/^\/etc\/(nftables|keepalived|swanctl|strongswan|freeradius|corosync|logrotate|drbd|radiusclient)|^\/etc\/dovecot\//.test(path)) return "braceNl";
  if (/^\/etc\/kea\/|\.json$/.test(path)) return "json";
  if (/^\/etc\/apache2\/|\.htaccess$|^\/etc\/proftpd\//.test(path)) return "apache";
  if (/\.ya?ml$/.test(path)) return "yaml";
  if (/^\/etc\/(network\/interfaces|haproxy\/)/.test(path)) return "stanza";
  if (/^\/etc\/(samba|systemd|sssd|wireguard|ansible|mysql|postgresql-common|fail2ban|NetworkManager|cockpit|php|ssl|krb5)|\.(ini|cnf|service|socket|timer|network|netdev|desktop|cfg)$/.test(path)) return "ini";
  return "plain";
}

const cache = new Map<string, Stmt[]>();
export function statements(path: string, content: string): Stmt[] {
  const key = `${path}\0${content}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = split(styleOf(path), path, content);
    if (cache.size > 3000) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

/** 한 줄만 보고 그 줄에 든 문장들 (정답 파일의 줄 ↔ 채점 항목 연결용) */
export const lineStatements = (path: string, line: string): string[] => split(styleOf(path), path, line).map((s) => s.text);

function split(style: Style, path: string, content: string): Stmt[] {
  switch (style) {
    case "json":
      return json(content);
    case "brace":
      return brace(content, false);
    case "braceNl":
      return brace(content, true);
    case "yaml":
      return yaml(content);
    default:
      return lined(style, path, content);
  }
}

/** a = b 와 a=b 를 같게 */
const keyValue = (s: string) => s.replace(/^([\w.$\- ()[\]"/]+?)\s*(\+?=)\s*/, "$1 $2 ").trim();

function lined(style: Style, path: string, content: string): Stmt[] {
  const out: Stmt[] = [];
  let ctx = "";
  const tags: string[] = [];
  const semicolon = !/zone|^\/(etc\/bind|var\/(cache|lib)\/bind)\//.test(path) ? /^\s*(#|;)/ : /^\s*;/;
  for (const raw of content.replace(/\\\n/g, " ").split("\n")) {
    if (!raw.trim() || semicolon.test(raw) || (/^\s*\/\//.test(raw) && style !== "plain")) continue;
    if (/^\s*"/.test(raw) && /vim/.test(path)) continue;
    let text = squash(raw);
    if (/^\/(etc\/bind|var\/(cache|lib)\/bind)\//.test(path)) text = squash(raw.replace(/\s*;.*$/, "")).replace(/\bin\b/i, "IN");
    if (!text) continue;
    if (style === "apache") {
      const close = text.match(/^<\/(\w+)>/);
      if (close) {
        tags.pop();
        continue;
      }
      const open = text.match(/^<(\w+)\s*(.*?)\s*>$/);
      const here = tags.join(" › ");
      if (open) {
        const name = `<${open[1]} ${open[2].replace(/"/g, "")}>`;
        out.push({ text: name, ctx: here });
        tags.push(name);
      } else out.push({ text: text.replace(/"/g, ""), ctx: here });
      continue;
    }
    if (style === "ini") {
      const sec = text.match(/^\[\s*(.+?)\s*\]/);
      if (sec) {
        ctx = `[${sec[1]}]`;
        out.push({ text: ctx, ctx: "" });
        continue;
      }
      if (/\/ssl\/|\.cnf$/.test(path)) text = text.replace(/\s+#.*$/, "");
      out.push({ text: keyValue(text), ctx });
      continue;
    }
    if (style === "stanza") {
      if (/^(auto|allow-\S+|source)\b/.test(text)) {
        out.push({ text, ctx: "" });
        continue;
      }
      if (/^(iface|global|defaults|frontend|backend|listen|peers|resolvers|mapping|userlist)\b/.test(text)) {
        ctx = text;
        out.push({ text, ctx: "" });
        continue;
      }
      out.push({ text, ctx });
      continue;
    }
    const order = /^(http_access|auth|account|password|session|local|host|hostssl)\b/.test(text) ? (text.match(/\b(allow|deny|sufficient|required|requisite|reject|md5|trust|scram-sha-256|peer)\b/)?.[0] ?? undefined) : undefined;
    out.push({ text: /^[\w.-]+\s*=/.test(text) ? keyValue(text) : text, ctx, order: order && /^\/etc\/(squid|pam\.d|postgresql)/.test(path) ? order : undefined });
  }
  return out;
}

function brace(content: string, newlineEnds: boolean): Stmt[] {
  const out: Stmt[] = [];
  const stack: string[] = [];
  let cur = "";
  let quote = false;
  const flush = () => {
    const t = squash(cur).replace(/\s*=\s*/, newlineEnds ? " = " : "=");
    if (t) out.push({ text: t, ctx: stack.join(" › ") });
    cur = "";
  };
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    const two = content.slice(i, i + 2);
    if (quote) {
      cur += c;
      if (c === '"') quote = false;
    } else if (c === '"') {
      quote = true;
      cur += c;
    } else if (two === "/*") {
      const end = content.indexOf("*/", i + 2);
      i = end < 0 ? content.length : end + 1;
    } else if ((two === "//" && !/\S$/.test(cur)) || (c === "#" && !/\S$/.test(cur))) {
      while (i < content.length && content[i] !== "\n") i++;
      if (newlineEnds) flush();
    } else if (two === "${" || two === "%{" || two === "$(") {
      const end = content.indexOf(two === "$(" ? ")" : "}", i);
      cur += content.slice(i, end + 1);
      i = end < 0 ? content.length : end;
    } else if (c === "{") {
      const name = squash(cur);
      const close = content.indexOf("}", i);
      const inner = content.slice(i + 1, close);
      // { 80, 443 } 같은 값 묶음은 문장의 일부
      if (newlineEnds && close > 0 && !/[\n;{]/.test(inner) && !/^(table|chain|map|set)\b/.test(name) && /,|^\s*[\w.:/-]+\s*$/.test(inner) && name) {
        cur += `{ ${inner.split(",").map(squash).join(", ")} }`;
        i = close;
        continue;
      }
      if (name) out.push({ text: name, ctx: stack.join(" › ") });
      stack.push(name);
      cur = "";
    } else if (c === "}") {
      flush();
      stack.pop();
    } else if (c === ";") flush();
    else if (c === "\n" && newlineEnds) flush();
    else cur += c;
  }
  flush();
  return out;
}

export const stripJson = (s: string) =>
  s
    .replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|(?:\/\/|#).*$/gm, (_, str) => str ?? "")
    .replace(/,(\s*[}\]])/g, "$1");

function json(content: string): Stmt[] {
  const out: Stmt[] = [];
  const visit = (v: unknown, name: string, path: string[]) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => (typeof x === "object" && x !== null ? visit(x, "", [...path, v.length > 1 ? `${name}[${i + 1}]` : name]) : out.push({ text: `"${name}": ${JSON.stringify(x)}`, ctx: path.join(" › ") })));
    } else if (typeof v === "object" && v !== null) {
      const next = name ? [...path, name] : path;
      for (const [k, x] of Object.entries(v)) visit(x, k, next);
    } else out.push({ text: `"${name}": ${JSON.stringify(v)}`, ctx: path.join(" › ") });
  };
  try {
    visit(JSON.parse(stripJson(content)), "", []);
    return out;
  } catch {
    // 파일 전체가 아니거나 문법 오류: 보이는 "이름": 값 만 뽑는다
    const text = stripJson(content);
    for (const m of text.matchAll(/"([^"]+)"\s*:\s*(?:("(?:\\.|[^"\\])*"|-?[\d.]+|true|false|null)|\[([^\]{}]*)\])/g)) {
      if (m[2]) out.push({ text: `"${m[1]}": ${m[2]}`, ctx: "" });
      else for (const x of m[3].split(",").map((s) => s.trim()).filter(Boolean)) out.push({ text: `"${m[1]}": ${x}`, ctx: "" });
    }
    return out;
  }
}

function yaml(content: string): Stmt[] {
  const out: Stmt[] = [];
  const stack: { indent: number; name: string }[] = [];
  for (const raw of content.split("\n")) {
    if (!raw.trim() || /^\s*#/.test(raw) || raw.trim() === "---") continue;
    const indent = raw.search(/\S/);
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    const text = squash(raw.replace(/\s+#.*$/, "")).replace(/^(-?\s*)"?([\w./-]+)"?\s*:\s*/, "$1$2: ").trim();
    out.push({ text, ctx: stack.map((s) => s.name).join(" › ") });
    if (/:$/.test(text) || text.startsWith("- ")) stack.push({ indent, name: text.replace(/^- /, "").replace(/:$/, "") });
  }
  return out;
}

// ── 문법 검사 (서비스 시작·named-checkconf 등) ──────────────

/** 중괄호 짝. 문제가 있으면 { line, msg } */
/** semicolons: 문장 끝 ';' 검사. "named"는 '}' 뒤에도 ';'가 있어야 하고, "dhcpd"는 없어야 정상이다 */
export function checkBraces(content: string, semicolons: false | "named" | "dhcpd"): { line: number; msg: string } | null {
  let depth = 0;
  let line = 1;
  let last = "";
  const clean = content.replace(/\/\*[\s\S]*?\*\/|(^|\s)(\/\/|#).*$/gm, (m) => m.replace(/[^\n]/g, " "));
  const toks = clean.match(/"[^"\n]*"?|[{};]|\n|[^\s{};"]+/g) ?? [];
  for (const t of toks) {
    if (t === "\n") {
      line++;
      continue;
    }
    if (t[0] === '"' && (t.length === 1 || !t.endsWith('"'))) return { line, msg: "unbalanced quotes" };
    if (semicolons === "named" && last === "}" && t !== ";") return { line, msg: `missing ';' before '${t}'` };
    if (t === "{") depth++;
    if (t === "}") {
      if (semicolons && last !== ";" && last !== "{" && !(semicolons === "dhcpd" && last === "}")) return { line, msg: "missing ';' before '}'" };
      if (--depth < 0) return { line, msg: "unexpected '}'" };
    }
    last = t;
  }
  if (depth > 0) return { line, msg: "unexpected end of input, '}' expected" };
  if (semicolons && last && last !== ";" && !(semicolons === "dhcpd" && last === "}")) return { line, msg: "missing ';' before end of file" };
  return null;
}
