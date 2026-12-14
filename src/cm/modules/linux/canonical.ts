/** 명령 한 줄의 "의미". 옵션 순서·줄임·경로 표기만 다르면 같은 문자열이 된다. */
import { normalizeRule } from "./admin";
import { lit, parse, type Command, type List, type Part, type Redir, type Word } from "./parser";
import { braces, type Shell, splitOptions } from "./shell";
import { splitSudo } from "./coreutils";
import { normalize } from "./vfs";

/** 모든 옵션이 값을 받지 않는 명령 */
const FLAGS_ONLY = new Set(["mkdir", "rm", "cp", "mv", "ln", "ls", "systemctl", "apt", "chmod", "chown", "chgrp", "touch", "cat", "rmdir", "a2ensite", "a2enmod", "a2dissite", "a2dismod", "pvcreate", "umount", "partprobe", "swapon", "sysctl"]);
/** 인자 순서가 상관없는 명령 → 앞에서 고정되는 인자 수 */
const UNORDERED: Record<string, number> = { apt: 1, systemctl: 1, mkdir: 0, touch: 0, rm: 0, pvcreate: 0, a2ensite: 0, a2enmod: 0, a2dissite: 0, a2dismod: 0, chmod: 1, chown: 1, chgrp: 1, vgcreate: 1, vgextend: 1 };
/** 인자가 파일 경로인 명령 */
const PATHS = new Set(["mkdir", "rm", "cp", "mv", "touch", "cat", "edit", "rmdir", "source", "cd", "named-checkconf"]);
const ONE_DASH_WORDS = new Set(["openssl", "find", "java", "virt-install", "named-checkconf", "slapadd"]);
const squash = (s: string) => s.trim().replace(/\s+/g, " ");

export function canonicalLine(sh: Shell, line: string): string {
  // heredoc 첫 줄은 본문이 없어도 비교할 수 있게 한다
  const here = line.replace(/<<-?\s*(['"]?)(\w+)\1/g, "<<<HEREDOC");
  try {
    return listOf(sh, parse(here));
  } catch {
    return squash(line);
  }
}

const listOf = (sh: Shell, l: List): string =>
  l.map((a) => [a.first, ...a.rest.map((r) => r.pipe)].map((p, i) => `${i ? ` ${a.rest[i - 1].op} ` : ""}${p.neg ? "! " : ""}${p.cmds.map((c) => command(sh, c)).join(" | ")}`).join("") + (a.background ? " &" : "")).join("; ");

const part = (sh: Shell, p: Part): string => (p.t === "lit" ? p.v : p.t === "var" ? `\${${p.name}${p.op ?? ""}${p.arg ? word(sh, p.arg) : ""}${p.arg2 ? "/" + word(sh, p.arg2) : ""}}` : p.t === "cmd" ? `$(${listOf(sh, p.list)})` : `$((${p.src.replace(/\s+/g, "")}))`);
const word = (sh: Shell, w: Word) => w.map((p) => part(sh, p)).join("");

function redirs(sh: Shell, list: Redir[]): string {
  return list
    .map((r) => {
      const t = word(sh, r.target);
      return `${r.fd === 1 && r.op.startsWith(">") ? "" : r.fd === 0 ? "" : r.fd}${r.op} ${/^(>|>>|<)$/.test(r.op) ? normalize(t, sh.cwd) : t}`;
    })
    .map((s) => " " + s)
    .join("");
}

function command(sh: Shell, c: Command): string {
  const tail = redirs(sh, c.redirs);
  switch (c.t) {
    case "simple": {
      const argv = c.words.flatMap(braces).map((w) => word(sh, w));
      const pre = c.assigns.map((a) => `${a.name}${a.append ? "+" : ""}=${word(sh, a.value)} `).join("");
      return pre + (argv.length ? simple(sh, argv) : "") + tail;
    }
    case "group":
      return `${c.sub ? "(" : "{"} ${listOf(sh, c.body)} ${c.sub ? ")" : "}"}${tail}`;
    case "if":
      return `if ${c.branches.map((b) => `${listOf(sh, b.cond)} then ${listOf(sh, b.body)}`).join(" elif ")}${c.other ? ` else ${listOf(sh, c.other)}` : ""} fi${tail}`;
    case "for":
      return `for ${c.name} in ${(c.words ?? []).map((w) => word(sh, w)).join(" ")}; do ${listOf(sh, c.body)} done${tail}`;
    case "while":
      return `${c.until ? "until" : "while"} ${listOf(sh, c.cond)} do ${listOf(sh, c.body)} done${tail}`;
    case "case":
      return `case ${word(sh, c.word)} ${c.arms.map((a) => `${a.patterns.map((p) => word(sh, p)).join("|")}) ${listOf(sh, a.body)}`).join(" ;; ")} esac${tail}`;
    case "func":
      return `${c.name}() ${command(sh, c.body)}`;
    case "arith":
      return `((${c.src.replace(/\s+/g, "")}))`;
  }
}

function simple(sh: Shell, argv: string[]): string {
  let [name, ...args] = argv;
  if (name === "sudo") {
    const { o, rest } = splitSudo(args);
    if (rest.length) return (o.u && o.u !== "root" ? `sudo -u ${o.u} ` : "") + simple(sh, rest);
  }
  const alias = sh.aliases.get(name);
  if (alias) [name, ...args] = [...alias.split(/\s+/), ...args];
  name = name.replace(/^\/(usr\/)?s?bin\//, "");
  if (name === "service" && args.length === 2) [name, args] = ["systemctl", [args[1], args[0]]];
  if (name === "wg-quick" && args.length === 2) [name, args] = ["systemctl", [args[0] === "up" ? "start" : "stop", `wg-quick@${args[1]}`]];
  name = { vi: "edit", vim: "edit", nano: "edit", "apt-get": "apt", ".": "source", egrep: "grep", mariadb: "mysql", "mkfs.fat": "mkfs.vfat" }[name] ?? name;
  if (name === "mkfs" && args[0] === "-t") [name, args] = [`mkfs.${args[1]}`, args.slice(2)];
  if (name === "iptables") {
    const t = args.findIndex((a) => a === "-t" || a === "--table");
    const table = t >= 0 ? args.splice(t, 2)[1] : "filter";
    const i = args.findIndex((a) => /^(-[AI]|--append|--insert)$/.test(a));
    if (i >= 0) return `iptables ${table} ${args[i].replace("--append", "-A").replace("--insert", "-I")} ${args[i + 1]} ${/^\d+$/.test(args[i + 2] ?? "") ? `#${args[i + 2]} ` : ""}${normalizeRule([...args.slice(0, i), ...args.slice(i + 2)].filter((a, k) => !(k === i && /^\d+$/.test(a)))).text}`;
    return `iptables ${table} ${args.join(" ")}`;
  }
  if (name === "apt") args = args.filter((a) => !/^(-y|-q+|-yq+|--yes|--assume-yes)$/.test(a)).flatMap((a) => (a === "dnsutils" ? ["bind9-dnsutils"] : a === "bind9utils" ? ["bind9-utils"] : [a]));
  if (name === "systemctl") args = args.map((a, i) => (i && !a.startsWith("-") ? (sh.sys.unit(a)?.def.name ?? a.replace(/\.service$/, "")) : a));
  if (name === "sysctl" && args[0] === "-p" && args[1] === "/etc/sysctl.conf") args = ["-p"];
  if (name === "echo" || name === "printf") return `${name} ${args.join(" ")}`;

  const { pairs, rest } = splitOptions(args, { flagsOnly: FLAGS_ONLY.has(name), words: ONE_DASH_WORDS.has(name) });
  let pos = rest;
  if (PATHS.has(name) || rest.some((r) => /^(\.{1,2}|~)(\/|$)/.test(r))) pos = pos.map((p) => (/^~(\/|$)/.test(p) ? sh.vars.get("HOME") + p.slice(1) : PATHS.has(name) || /^\.{1,2}(\/|$)/.test(p) ? normalize(p, sh.cwd) : p));
  const keep = UNORDERED[name];
  if (keep !== undefined) pos = [...pos.slice(0, keep), ...[...new Set(pos.slice(keep))].sort()];
  return [name, ...pairs.sort(), ...pos].join(" ");
}

/** 정답에 나오는 명령 이름들 (learn에서 모르는 명령을 찾을 때) */
export function commandNames(line: string): { names: string[]; argv: string[][] } {
  const argv: string[][] = [];
  const walkList = (l: List) => l.forEach((a) => [a.first, ...a.rest.map((r) => r.pipe)].forEach((p) => p.cmds.forEach(walk)));
  const walk = (c: Command) => {
    if (c.t === "simple") {
      const v = c.words.flatMap(braces).map(lit);
      const v2 = v[0] === "sudo" ? splitSudo(v.slice(1)).rest : v;
      if (v2.length) argv.push(v2);
    } else if (c.t === "group" || c.t === "for") walkList(c.body);
    else if (c.t === "while") [c.cond, c.body].forEach(walkList);
    else if (c.t === "if") {
      c.branches.forEach((b) => [b.cond, b.body].forEach(walkList));
      if (c.other) walkList(c.other);
    } else if (c.t === "func") walk(c.body);
    else if (c.t === "case") c.arms.forEach((a) => walkList(a.body));
  };
  try {
    walkList(parse(line.replace(/<<-?\s*(['"]?)(\w+)\1/g, "<<<HEREDOC")));
  } catch {
    return { names: [], argv: [] };
  }
  return { names: argv.map((a) => a[0]), argv };
}

const QUERY = /^(ls|ll|la|dir|pwd|cat|tac|less|more|head|tail|grep|egrep|fgrep|find|stat|file|diff|which|type|man|help|history|clear|date|id|groups|whoami|who|w|uptime|uname|lsb_release|ps|top|free|df|lsblk|blkid|findmnt|pvs|vgs|lvs|pvdisplay|vgdisplay|lvdisplay|ss|netstat|ping|traceroute|dig|nslookup|host|getent|journalctl|testparm|named-checkconf|named-checkzone|showmount|chronyc|ifconfig|arp|tree|wc|sort|uniq|cut|awk|realpath|readlink|lsattr|getfacl|repquota|quota|ldapsearch|klist|wbinfo|dmesg|last|env|printenv|lsmod|locale|md5sum|sha256sum|doveconf|apache2ctl|curl|iptables-save|:|true|echo|seq|sleep|lsof)$/;
/** 상태를 바꾸지 않는 명령인지 */
export function isQueryLine(line: string): boolean {
  let list: List;
  try {
    list = parse(line);
  } catch {
    return false;
  }
  return (
    list.length > 0 &&
    list.every((a) =>
      [a.first, ...a.rest.map((r) => r.pipe)].every((p) =>
        p.cmds.every((c) => {
          if (c.t !== "simple" || c.assigns.length) return false;
          if (c.redirs.some((r) => /^>>?$/.test(r.op) && lit(r.target) !== "/dev/null")) return false;
          const v = c.words.map(lit);
          const [n, ...args] = v[0] === "sudo" ? splitSudo(v.slice(1)).rest : v;
          const s = args.join(" ");
          if (n === "find") return !/-(delete|exec)/.test(s);
          if (QUERY.test(n ?? "")) return true;
          switch (n) {
            case "systemctl": return /^(status|is-|list-|cat|show|get-default)/.test(s);
            case "apt": case "apt-get": case "apt-cache": return /^(update|search|show|list|policy)/.test(s);
            case "dpkg": return /^(-l|-L|-s|--list)/.test(s);
            case "ip": return /^(-\S+ )*\w+( show.*| list.*)?$/.test(s) || /^(-\S+ )*(a|addr|address|r|route|link|neigh)( s| sh| show)?( dev)?( \w+)?$/.test(s);
            case "iptables": return /-\w*[LS]/.test(s);
            case "nft": return /^(-\w )?list/.test(s);
            case "mount": case "swapon": return !s || s === "--show" || s === "-s";
            case "fdisk": case "crontab": return /^-l/.test(s);
            case "nginx": return /^-[tTvV]/.test(s);
            case "sshd": case "haproxy": case "dhcpd": case "kea-dhcp4": return /-(t|c)\b/.test(s);
            case "hostname": case "route": case "sysctl": return !s || /^-[aIfn]/.test(s) || (n === "sysctl" && !/[=]|-p|--system/.test(s));
            case "hostnamectl": case "timedatectl": case "alias": case "exportfs": return !s || s === "status" || s === "-v";
            case "docker": return /^(ps|images|logs|inspect)/.test(s);
            case "virsh": return /^(list|net-list)/.test(s);
            case "postconf": return !/-e|-X|-M|-P/.test(s);
            case "mdadm": return /^(--detail|-D)/.test(s);
            case "openssl": return /^(version|verify|s_client)|-noout/.test(s);
            case "sed": return !/(^| )(-\w*i|--in-place)/.test(s);
          }
          return false;
        }),
      ),
    )
  );
}
