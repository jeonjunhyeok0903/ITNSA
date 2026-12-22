/** 서비스별 도구: apache, bind, samba, postfix, openssl, DB … */
import { checkBraces } from "./conf";
import type { Cmd, Ctx, Run } from "./shell";
import { basename, dirname } from "./vfs";

const onOff =
  (kind: "site" | "mod" | "conf", on: boolean): Cmd =>
  (c) => {
    if (!c.args.length) return c.raw(`Your choices are: ${c.fs.list(`/etc/apache2/${kind}s-available`.replace("confs", "conf")).map((f) => f.replace(/\.(conf|load)$/, "")).join(" ")}`);
    const dir = kind === "conf" ? "conf" : `${kind}s`;
    let s = 0;
    for (const raw of c.args.filter((a) => !a.startsWith("-"))) {
      const n = raw.replace(/\.(conf|load)$/, "");
      const files = (kind === "mod" ? ["load", "conf"] : ["conf"]).map((e) => `${n}.${e}`).filter((f) => c.fs.get(`/etc/apache2/${dir}-available/${f}`) || (!on && c.fs.get(`/etc/apache2/${dir}-enabled/${f}`, false)));
      const label = { site: "Site", mod: "Module", conf: "Conf" }[kind];
      if (!files.length) {
        s = c.raw(`ERROR: ${label} ${n} does not exist!`);
        continue;
      }
      const extra = on && kind === "mod" ? ({ ssl: ["socache_shmcb"], proxy_http: ["proxy"], proxy_balancer: ["proxy", "slotmem_shm"], proxy_fcgi: ["proxy"], proxy_wstunnel: ["proxy"], authnz_ldap: ["ldap"], dav_fs: ["dav"] }[n] ?? []) : [];
      let changed = false;
      for (const f of [...extra.map((x) => `${x}.load`), ...files]) {
        const at = `/etc/apache2/${dir}-enabled/${f}`;
        const has = c.fs.get(at, false);
        if (on && !has) c.fs.symlink(`../${dir}-available/${f}`, at);
        else if (!on && has) c.fs.remove(at);
        else continue;
        changed = true;
      }
      c.line(changed ? `${on ? "Enabling" : `${label}`} ${on ? `${label.toLowerCase()} ${n}.` : `${n} disabled.`}\nTo activate the new configuration, you need to run:\n  systemctl ${kind === "mod" ? "restart" : "reload"} apache2` : `${label} ${n} already ${on ? "enabled" : "disabled"}`);
    }
    return s;
  };

/** 서비스 설정 검사 명령 */
const checker =
  (unit: string, ok: string, when?: (c: Ctx) => boolean): Cmd =>
  (c) => {
    if (when && !when(c)) {
      c.sys.record(c);
      return 0;
    }
    const why = c.sys.checkConfig(c.sys.units.get(unit)!);
    if (why) return c.raw(why);
    if (ok) c.line(ok);
  };

// ── BIND ──────────────────────────────────────────────────────

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|(^|\s)(\/\/|#).*$/gm, " ");
export function zones(c: Ctx): { name: string; type: string; file?: string }[] {
  const seen = new Set<string>();
  const load = (p: string): string => {
    if (seen.has(p)) return "";
    seen.add(p);
    return strip(c.fs.readOr(p)).replace(/include\s+"([^"]+)"\s*;/g, (_, f) => load(f));
  };
  const text = load("/etc/bind/named.conf");
  return [...text.matchAll(/zone\s+"([^"]+)"[^{]*\{([^}]*(?:\{[^}]*\}[^}]*)*)\}/g)].map((m) => ({ name: m[1].toLowerCase(), type: m[2].match(/type\s+(\w+)/)?.[1] ?? "", file: m[2].match(/file\s+"([^"]+)"/)?.[1] }));
}
interface RR {
  name: string;
  type: string;
  data: string;
}
export function parseZone(text: string, origin: string): { records: RR[]; serial: string; error?: string } {
  const records: RR[] = [];
  let org = origin.replace(/\.$/, "");
  let last = org;
  const abs = (n: string) => (n === "@" ? org : n.endsWith(".") ? n.slice(0, -1) : `${n}.${org}`).toLowerCase();
  const flat = text.replace(/;.*$/gm, "").replace(/\(([^)]*)\)/g, (_, b) => b.replace(/\s+/g, " "));
  let n = 0;
  for (const raw of flat.split("\n")) {
    n++;
    if (!raw.trim()) continue;
    const w = raw.trim().split(/\s+/);
    if (w[0] === "$ORIGIN") {
      org = w[1].replace(/\.$/, "");
      continue;
    }
    if (w[0].startsWith("$")) continue;
    const m = raw.match(/^(\S+)?\s+(?:(\d+[smhdw]?)\s+)?(?:IN\s+)?(?:(\d+)\s+)?([A-Za-z]+)\s+(.+)$/i);
    if (!m || !/^(SOA|NS|A|AAAA|CNAME|MX|PTR|TXT|SRV|DNSKEY|RRSIG|DS|CAA|TLSA|SSHFP|NSEC3?|NSEC3PARAM)$/i.test(m[4])) return { records, serial: "", error: `${n}: unknown RR type '${w.find((x) => /^[A-Za-z]+$/.test(x) && !/^IN$/i.test(x)) ?? w[0]}'` };
    if (m[1]) last = abs(m[1]);
    const type = m[4].toUpperCase();
    const d = m[5].trim().split(/\s+/);
    const data = /^(NS|CNAME|PTR)$/.test(type) ? abs(d[0]) + "." : type === "MX" ? `${d[0]} ${abs(d[1] ?? "@")}.` : type === "SOA" ? `${abs(d[0])}. ${abs(d[1] ?? "@")}. ${d.slice(2).join(" ")}` : m[5].trim();
    records.push({ name: last, type, data });
  }
  return { records, serial: records.find((r) => r.type === "SOA")?.data.split(" ")[2] ?? "" };
}
const zonePath = (f: string) => (f.startsWith("/") ? f : `/var/cache/bind/${f}`);
function checkZone(c: Ctx, name: string, file: string): { ok: boolean; out: string } {
  if (!c.fs.exists(file)) return { ok: false, out: `zone ${name}/IN: loading from master file ${file} failed: file not found\nzone ${name}/IN: not loaded due to errors.` };
  const z = parseZone(c.fs.read(file), name);
  const at = z.records.filter((r) => r.name === name.toLowerCase().replace(/\.$/, ""));
  const fail = (m: string) => ({ ok: false, out: `${m}\nzone ${name}/IN: not loaded due to errors.` });
  if (z.error) return fail(`dns_rdata_fromtext: ${file}:${z.error}\nzone ${name}/IN: loading from master file ${file} failed: unknown class/type`);
  if (!at.some((r) => r.type === "SOA")) return fail(`zone ${name}/IN: has no SOA record`);
  const ns = at.filter((r) => r.type === "NS");
  if (!ns.length) return fail(`zone ${name}/IN: has no NS records`);
  for (const n of ns) {
    const host = n.data.slice(0, -1);
    if ((host === name || host.endsWith("." + name)) && !z.records.some((r) => r.name === host && /^A/.test(r.type))) return fail(`zone ${name}/IN: NS '${host}' has no address records (A or AAAA)`);
  }
  return { ok: true, out: `zone ${name}/IN: loaded serial ${z.serial}` };
}
function lookup(c: Ctx, name: string, type: string): RR[] {
  if (!c.sys.units.get("named")?.active) return [];
  const q = name.toLowerCase().replace(/\.$/, "");
  const z = zones(c).filter((x) => x.file && (q === x.name || q.endsWith("." + x.name))).sort((a, b) => b.name.length - a.name.length)[0];
  if (!z) return [];
  const all = parseZone(c.fs.readOr(zonePath(z.file!)), z.name).records;
  let hit = all.filter((r) => r.name === q);
  if (!hit.length) hit = all.filter((r) => r.name === `*.${q.split(".").slice(1).join(".")}`).map((r) => ({ ...r, name: q }));
  const cname = hit.find((r) => r.type === "CNAME");
  if (cname && type !== "CNAME") return [cname, ...lookup(c, cname.data, type)];
  return hit.filter((r) => type === "ANY" || r.type === type);
}
const reverse = (ip: string) => ip.split(".").reverse().join(".") + ".in-addr.arpa";

const dig: Cmd = (c) => {
  const a = c.args.filter((x) => !/^[@+]/.test(x));
  const server = c.args.find((x) => x.startsWith("@"))?.slice(1) ?? "127.0.0.1";
  const short = c.args.includes("+short");
  const x = a.indexOf("-x");
  const type = (a.find((t) => /^(A|AAAA|MX|NS|SOA|CNAME|PTR|TXT|SRV|ANY|AXFR|DNSKEY)$/i.test(t)) ?? (x >= 0 ? "PTR" : "A")).toUpperCase();
  const name = x >= 0 ? reverse(a[x + 1] ?? "") : (a.find((t) => !t.startsWith("-") && t.toUpperCase() !== type) ?? ".");
  if (!c.sys.units.get("named")?.active) return c.raw(`;; communications error to ${server}#53: connection refused\n;; no servers could be reached`, 9);
  const r = lookup(c, name, type);
  if (short) {
    for (const x of r) c.line(x.data);
    return 0;
  }
  c.line(`; <<>> DiG 9.20.15 <<>> ${c.args.join(" ")}\n;; ->>HEADER<<- opcode: QUERY, status: ${r.length ? "NOERROR" : "NXDOMAIN"}, id: 12345\n\n;; QUESTION SECTION:\n;${name}.\t\tIN\t${type}\n`);
  if (r.length) c.line(`;; ANSWER SECTION:\n${r.map((x) => `${x.name}.\t604800\tIN\t${x.type}\t${x.data}`).join("\n")}\n`);
  c.line(`;; SERVER: ${server}#53(${server}) (UDP)`);
};
const nslookup: Cmd = (c) => {
  const name = c.args.find((a) => !a.startsWith("-")) ?? "";
  const type = c.args.find((a) => /^-(type|q|query)=/.test(a))?.split("=")[1].toUpperCase();
  const isIp = /^[\d.]+$/.test(name);
  if (!c.sys.units.get("named")?.active) return c.raw(";; communications error to 127.0.0.1#53: connection refused");
  const r = lookup(c, isIp ? reverse(name) : name, type ?? (isIp ? "PTR" : "A"));
  if (c.name === "nslookup") c.line("Server:\t\t127.0.0.1\nAddress:\t127.0.0.1#53\n");
  if (!r.length) return c.raw(`** server can't find ${name}: NXDOMAIN`);
  for (const x of r) c.line(x.type === "A" ? (c.name === "host" ? `${x.name} has address ${x.data}` : `Name:\t${x.name}\nAddress: ${x.data}`) : x.type === "PTR" ? `${x.name}\tname = ${x.data}` : `${x.name}\t${x.type === "CNAME" ? "canonical name" : x.type === "MX" ? "mail exchanger" : x.type} = ${x.data}`);
};

// ── openssl ───────────────────────────────────────────────────

/** 같은 인자면 같은 내용이 되는 가짜 PEM */
function pem(kind: string, seed: string): string {
  let h = 5381;
  let body = "";
  for (let i = 0; body.length < 128; i++) {
    h = (Math.imul(h, 33) ^ seed.charCodeAt(i % seed.length) ^ i) >>> 0;
    body += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"[h % 64];
  }
  return `-----BEGIN ${kind}-----\n${body.slice(0, 64)}\n${body.slice(64)}\n-----END ${kind}-----\n`;
}
const DN = [
  ["C", "Country Name (2 letter code) [AU]: "],
  ["ST", "State or Province Name (full name) [Some-State]: "],
  ["L", "Locality Name (eg, city) []: "],
  ["O", "Organization Name (eg, company) [Internet Widgits Pty Ltd]: "],
  ["OU", "Organizational Unit Name (eg, section) []: "],
  ["CN", "Common Name (e.g. server FQDN or YOUR name) []: "],
  ["emailAddress", "Email Address []: "],
];
const openssl: Cmd = function* (c) {
  const [sub, ...a] = c.args;
  const val = (k: string) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const write = (p: string | undefined, kind: string) => {
    if (!p) return;
    if (!c.fs.isDir(dirname(c.path(p)))) throw new Error(`Can't open "${p}" for writing, No such file or directory`);
    c.fs.write(c.path(p), pem(kind, `${kind}${c.path(p)}`), false, true);
    if (/KEY/.test(kind)) c.fs.get(c.path(p))!.mode = 0o600;
  };
  for (const k of ["-in", "-key", "-CA", "-CAkey", "-cert", "-config", "-extfile", "-keyfile", "-inkey", "-certfile"]) {
    const f = val(k);
    if (f && f !== "/dev/stdin" && !c.fs.exists(c.path(f))) return c.raw(`Can't open "${f}" for reading, No such file or directory\n4047A1F2:error:80000002:system library:file_ctrl:No such file or directory`);
  }
  const dirs = new Map(a.map((x, i) => [i, /^-(in|out|key|keyout|CA|CAkey|cert|config|extfile|keyfile|inkey|certfile)$/.test(a[i - 1] ?? "") ? c.path(x) : x]));
  const full = a.map((_, i) => dirs.get(i)!);
  let extra = "";
  try {
    switch (sub) {
      case "version":
        c.line("OpenSSL 3.5.4 30 Sep 2025");
        return 0;
      case "genrsa":
      case "genpkey":
      case "ecparam":
        if (sub === "ecparam" && !a.includes("-genkey")) break;
        write(val("-out"), "PRIVATE KEY");
        break;
      case "req": {
        if (a.includes("-noout") || a.includes("-text")) {
          c.line(`Certificate Request: ${val("-in") ?? ""}`);
          return 0;
        }
        if (!val("-subj") && !/^\s*prompt\s*=\s*no/m.test(c.fs.readOr(c.path(val("-config") ?? "/etc/ssl/openssl.cnf")))) {
          if (val("-newkey") && !a.includes("-nodes") && !a.includes("-noenc") && !val("-passout")) {
            yield* c.ask({ prompt: "Enter PEM pass phrase: ", hidden: true });
            yield* c.ask({ prompt: "Verifying - Enter PEM pass phrase: ", hidden: true });
          }
          c.line("You are about to be asked to enter information that will be incorporated\ninto your certificate request.\n-----");
          for (const [k, prompt] of DN) {
            const v = (yield* c.ask({ prompt, def: "" })).trim();
            if (v && v !== ".") extra += `/${k}=${v}`;
          }
          if (!a.includes("-x509")) for (const p of ["A challenge password []: ", "An optional company name []: "]) yield* c.ask({ prompt: p, def: "" });
        }
        if (val("-newkey")) write(val("-keyout") ?? "privkey.pem", "PRIVATE KEY");
        write(val("-out"), a.includes("-x509") ? "CERTIFICATE" : "CERTIFICATE REQUEST");
        break;
      }
      case "x509":
        if (a.includes("-noout") || a.includes("-text")) {
          c.line(`subject=${val("-in") ? basename(val("-in")!) : ""}\n(훈련기에서는 인증서 내용까지 만들지는 않습니다)`);
          return 0;
        }
        write(val("-out"), "CERTIFICATE");
        break;
      case "ca":
        if (!a.includes("-batch") && !a.includes("-gencrl") && !a.includes("-revoke")) {
          if (!/^y/i.test(yield* c.ask({ prompt: "Sign the certificate? [y/n]: ", accepts: /^(y|n|yes|no)?$/i, def: "y" }))) return c.raw("CERTIFICATE WILL NOT BE CERTIFIED");
          yield* c.ask({ prompt: "1 out of 1 certificate requests certified, commit? [y/n] ", accepts: /^(y|n|yes|no)?$/i, def: "y" });
        }
        write(val("-out"), a.includes("-gencrl") ? "X509 CRL" : "CERTIFICATE");
        c.line(a.includes("-gencrl") || a.includes("-revoke") ? "Using configuration" : "Write out database with 1 new entries\nDatabase updated");
        break;
      case "pkcs12":
        if (!val("-passout") && !val("-password") && a.includes("-export")) {
          extra = yield* c.ask({ prompt: "Enter Export Password: ", hidden: true });
          yield* c.ask({ prompt: "Verifying - Enter Export Password: ", hidden: true });
        }
        write(val("-out"), "PKCS12");
        break;
      case "dhparam":
        write(val("-out"), "DH PARAMETERS");
        break;
      case "rsa":
      case "pkcs8":
      case "ec":
        write(val("-out"), "PRIVATE KEY");
        break;
      case "rand":
      case "passwd": {
        const v = sub === "rand" ? "3f9c2a7be1d04586" : "$6$cm$hashed";
        c.line(v);
        return 0;
      }
      case "verify":
      case "s_client":
      case "crl":
        c.line(`${a.at(-1)}: OK`);
        return 0;
      default:
        return c.raw(`Invalid command '${sub ?? ""}'; type "help" for a list.`);
    }
  } catch (e) {
    return c.raw((e as Error).message);
  }
  const subj = extra ? ["-subj", extra] : [];
  c.sys.record({ ...c, name: c.name, args: [sub, ...full, ...subj] } as unknown as Ctx, ["openssl", sub, ...a, ...subj].join(" "), "인증서");
  return 0;
};

// ── SQL ───────────────────────────────────────────────────────

const sqlKey = (s: string) => s.replace(/`/g, "").replace(/"/g, "'").replace(/\s+/g, " ").replace(/\s*([(),=])\s*/g, "$1").trim().toLowerCase();
const sql =
  (kind: "MariaDB" | "PostgreSQL"): Cmd =>
  function* (c) {
    const take = (text: string) => {
      for (const s of text.split(/;(?=(?:[^']*'[^']*')*[^']*$)/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) {
        if (/^(show|select|\\l|\\du|use|\\c|exit|quit|\\q|flush)/i.test(s)) {
          if (/^(use|\\c)\b/i.test(s)) c.line("Database changed");
          continue;
        }
        c.sys.note(sqlKey(s), s, kind);
      }
    };
    const { o, rest } = c.opts(kind === "MariaDB" ? "e:u:ph:P:D:N" : "c:U:d:h:W", { execute: "e:", command: "c:", user: "u:", password: "p", host: "h:" });
    void rest;
    if (!c.sys.units.get(kind === "MariaDB" ? "mariadb" : "postgresql")?.active && !o.h) return c.raw(kind === "MariaDB" ? "ERROR 2002 (HY000): Can't connect to local server through socket '/run/mysqld/mysqld.sock' (2)" : 'psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: No such file or directory');
    const one = o.e ?? o.c;
    if (one !== undefined) {
      take(one);
      return 0;
    }
    if (c.piped) {
      take(yield* c.stdin());
      return 0;
    }
    if (kind === "MariaDB" && o.p === "1") yield* c.ask({ prompt: "Enter password: ", hidden: true });
    let buf = "";
    for (;;) {
      const l = yield* c.ask({ prompt: kind === "MariaDB" ? (buf ? "    -> " : "MariaDB [(none)]> ") : buf ? "postgres-# " : "postgres=# ", def: "exit" });
      if (/^\s*(exit|quit|\\q)\s*;?\s*$/i.test(l)) return 0;
      buf += (buf ? " " : "") + l;
      if (/;\s*$|\\G\s*$/.test(buf) || /^\\/.test(buf)) {
        take(buf);
        c.line("Query OK, 0 rows affected (0.001 sec)");
        buf = "";
      }
    }
  };

// ── 그 밖 ─────────────────────────────────────────────────────

const setMain = (c: Ctx, k: string, v: string | null) => {
  const p = "/etc/postfix/main.cf";
  const lines = c.fs.read(p).replace(/\n$/, "").split("\n");
  const i = lines.findIndex((l) => l.split("=")[0].trim() === k);
  if (i >= 0) {
    let n = 1;
    while (/^\s+\S/.test(lines[i + n] ?? "")) n++;
    lines.splice(i, n, ...(v === null ? [] : [`${k} = ${v}`]));
  } else if (v !== null) lines.push(`${k} = ${v}`);
  c.fs.write(p, lines.join("\n") + "\n");
};

function* sshKeygen(c: Ctx): Run {
  const { o } = c.opts("t:b:f:N:C:qyR:A", {});
  if (o.A || o.R) return 0;
  const type = o.t ?? "ed25519";
  c.line(`Generating public/private ${type} key pair.`);
  const home = c.sh.vars.get("HOME")!;
  const f = o.f ?? ((yield* c.ask({ prompt: `Enter file in which to save the key (${home}/.ssh/id_${type}): `, accepts: /^([\w./~-]*)$/, def: "" })).trim() || `${home}/.ssh/id_${type}`);
  const at = c.path(f);
  if (c.fs.exists(at) && !/^y/i.test(yield* c.ask({ prompt: `${f} already exists.\nOverwrite (y/n)? `, accepts: /^[yn]?$/i, def: "y" }))) return 1;
  if (o.N === undefined) {
    yield* c.ask({ prompt: `Enter passphrase for "${f}" (empty for no passphrase): `, hidden: true, accepts: /^\S*$/, def: "" });
    yield* c.ask({ prompt: "Enter same passphrase again: ", hidden: true, accepts: /^\S*$/, def: "" });
  }
  c.fs.mkdir(dirname(at), true);
  c.fs.write(at, pem("OPENSSH PRIVATE KEY", at), false, true);
  c.fs.get(at)!.mode = 0o600;
  c.fs.write(`${at}.pub`, `ssh-${type} ${pem("", at).split("\n")[1]} root@${c.sys.hostname}\n`, false, true);
  c.line(`Your identification has been saved in ${f}\nYour public key has been saved in ${f}.pub`);
  return 0;
}

/** 조회만 하는 하위 명령이면 안내만 하고, 나머지는 기록한다 */
const tool =
  (queries: RegExp, note = ""): Cmd =>
  (c) => {
    if (queries.test(c.args.join(" ")) || !c.args.length) return note ? c.line(note) : undefined;
    c.sys.record(c);
  };

/** sqlite·ldif처럼 표준 입력 내용도 함께 기록 */
const withInput: Cmd = function* (c) {
  const f = c.args.includes("-f") ? c.args[c.args.indexOf("-f") + 1] : undefined;
  if (f && !c.fs.exists(c.path(f))) return c.raw(`${f}: No such file or directory`);
  if (!f && c.piped) {
    const t = yield* c.stdin();
    for (const l of t.split("\n").map((x) => x.trim()).filter(Boolean)) c.sys.note(`${c.name}:${l}`, l, `${c.name} 입력`);
  }
  c.sys.record(c);
  return 0;
};

export const SERVICE_TOOLS: Record<string, Cmd> = {
  a2ensite: onOff("site", true),
  a2dissite: onOff("site", false),
  a2enmod: onOff("mod", true),
  a2dismod: onOff("mod", false),
  a2enconf: onOff("conf", true),
  a2disconf: onOff("conf", false),
  apache2ctl: checker("apache2", "Syntax OK"),
  apachectl: checker("apache2", "Syntax OK"),
  nginx: (c) => {
    if (c.args[0] === "-s") return c.sys.start(c.sys.units.get("nginx")!) ? 1 : 0;
    const why = c.sys.checkConfig(c.sys.units.get("nginx")!);
    if (why) return c.raw(`nginx: [emerg] ${why}\nnginx: configuration file /etc/nginx/nginx.conf test failed`);
    c.io.err("nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful\n");
  },
  haproxy: checker("haproxy", "Configuration file is valid"),
  "kea-dhcp4": checker("kea-dhcp4-server", "Syntax check OK"),
  "kea-dhcp6": checker("kea-dhcp6-server", "Syntax check OK"),
  dhcpd: checker("isc-dhcp-server", "Syntax check OK"),
  sshd: checker("ssh", ""),
  squid: checker("squid", ""),
  doveconf: (c) => c.out(c.sys.checkConfig(c.sys.units.get("dovecot")!) ?? "# 설정 문법에 문제가 없습니다\n"),
  dovecot: (c) => c.line("2.4.1-4 (7d8c0e5759)"),
  postfix: checker("postfix", "", (c) => c.args[0] === "check"),
  promtool: (c) => c.line("SUCCESS"),
  amtool: (c) => c.line("SUCCESS"),
  testparm: (c) => {
    const bad = c.fs.readOr("/etc/samba/smb.conf").split("\n").find((l) => l.trim() && !/^\s*[#;[]/.test(l) && !l.includes("="));
    if (bad) c.raw(`Unknown parameter encountered: "${bad.trim()}"`);
    c.line("Load smb config files from /etc/samba/smb.conf\nLoaded services file OK.");
  },
  "named-checkconf": (c) => {
    const why = c.sys.checkConfig(c.sys.units.get("named") ?? ({ def: { name: "named", desc: "", check: "brace", conf: ["/etc/bind"] } } as never));
    if (why) return c.raw(why);
    const f = c.args.find((a) => !a.startsWith("-"));
    if (f) {
      const bad = checkBraces(c.fs.read(c.path(f)), "named");
      if (bad) return c.raw(`${f}:${bad.line}: ${bad.msg}`);
    }
    if (!c.args.includes("-z")) return 0;
    let s = 0;
    for (const z of zones(c)) {
      if (!z.file || !/^(master|primary)$/.test(z.type)) continue;
      const r = /\/db\.(0|255|empty|127|local)$/.test(z.file) ? { ok: true, out: `zone ${z.name}/IN: loaded serial 1` } : checkZone(c, z.name, zonePath(z.file));
      c.line(r.out);
      if (!r.ok) s = 1;
    }
    return s;
  },
  "named-checkzone": (c) => {
    const [name, file] = c.args.filter((a) => !a.startsWith("-"));
    if (!file) return c.raw("usage: named-checkzone [options] zonename filename");
    const r = checkZone(c, name, c.path(file));
    c.line(r.out + (r.ok ? "\nOK" : ""));
    return r.ok ? 0 : 1;
  },
  rndc: (c) => {
    if (/^(reload|reconfig)$/.test(c.args[0] ?? "")) return c.sys.start(c.sys.units.get("named")!) ? c.raw("rndc: 'reload' failed: failure") : c.line("server reload successful");
    if (c.args[0] !== "status") c.sys.record(c);
  },
  dig,
  nslookup,
  host: nslookup,
  curl: (c) => {
    const url = c.args.find((a, i) => /^https?:|^\w[\w.-]*(\/|:|$)/.test(a) && !/^-[oHubdX]$/.test(c.args[i - 1] ?? "")) ?? "";
    const out = c.args.includes("-o") ? c.args[c.args.indexOf("-o") + 1] : c.args.includes("-O") ? basename(url) : undefined;
    const host = url.replace(/^https?:\/\//, "").split(/[/:]/)[0];
    const local = /^(localhost|127\.)/.test(host) || c.sys.ifaces.some((i) => i.addrs.some((a) => a.startsWith(host + "/")));
    const web = ["apache2", "nginx"].find((u) => c.sys.units.get(u)?.active);
    if (local && !web) return c.raw(`curl: (7) Failed to connect to ${host} port ${url.startsWith("https") ? 443 : 80} after 0 ms: Could not connect to server`, 7);
    if (!local) {
      if (!out) return c.raw(`curl: (6) Could not resolve host: ${host} (훈련기는 오프라인입니다)`, 6);
      c.fs.write(c.path(out), "", false, true);
      return 0;
    }
    const dir = web === "apache2" ? "/etc/apache2/sites-enabled" : "/etc/nginx/sites-enabled";
    const root = c.fs.list(dir).map((f) => c.fs.readOr(`${dir}/${f}`).match(/^\s*(?:DocumentRoot|root)\s+"?([^";\s]+)/m)?.[1]).find(Boolean) ?? "/var/www/html";
    const path = url.replace(/^https?:\/\//, "").replace(/^[^/]*/, "") || "/";
    const file = [`${root}${path}`, `${root}${path}/index.html`, `${root}${path}/index.nginx-debian.html`].find((p) => c.fs.get(p)?.type === "file");
    c.out(file ? c.fs.read(file) : "<h1>404 Not Found</h1>\n");
  },
  wget: (c) => {
    const url = c.args.find((a) => /^https?:|\//.test(a) && !a.startsWith("-")) ?? "index.html";
    const o = c.args.findIndex((a) => /^-q?O$/.test(a));
    c.fs.write(c.path(o >= 0 ? c.args[o + 1] : basename(url)), "", false, true);
  },
  openssl,
  "update-ca-certificates": (c) => {
    const n = c.fs.list("/usr/local/share/ca-certificates").filter((f) => f.endsWith(".crt")).length;
    c.line(`Updating certificates in /etc/ssl/certs...\n${n} added, 0 removed; done.`);
    if (n) c.sys.note("update-ca", "update-ca-certificates (인증서 신뢰 등록)", "인증서");
  },
  "ssh-keygen": sshKeygen,
  "ssh-copy-id": (c) => c.sys.record(c),
  ssh: (c) => (c.args.length ? c.sys.record(c) : c.raw("usage: ssh destination [command]", 255)),
  scp: (c) => {
    const a = c.args.filter((x) => !/^-[rpqC]+$/.test(x));
    const to = a.pop() ?? "";
    if (!a.length) return c.raw("usage: scp [-r] source ... target");
    if (!to.includes(":")) {
      for (const s of a) {
        const at = c.fs.isDir(c.path(to)) ? `${c.path(to)}/${basename(s)}` : c.path(to);
        c.fs.write(at, pem("FILE", basename(s)), false, true);
      }
    } else for (const s of a) if (!s.includes(":") && !c.fs.exists(c.path(s))) return c.raw(`scp: stat local "${s}": No such file or directory`);
    c.sys.record(c);
  },
  rsync: (c) => c.sys.record(c),
  smbpasswd: function* (c) {
    const { o, rest } = c.opts("axsden");
    const n = rest[0] ?? "root";
    if (o.x) {
      c.sys.records.delete(`run:Samba 사용자:${n}`);
      return 0;
    }
    if (!c.sys.user(n)) return c.raw(`Failed to add entry for user ${n}.`);
    const p = yield* c.ask({ prompt: "New SMB password:", hidden: true });
    const q = yield* c.ask({ prompt: "Retype new SMB password:", hidden: true });
    if (p !== q) return c.raw("Mismatch - password unchanged.");
    if (!o.a && !c.sys.records.has(`run:Samba 사용자:${n}`)) return c.raw(`Failed to find entry for user ${n}.`);
    c.sys.note(n, `Samba 사용자 ${n} 비밀번호 ${p}`, "Samba 사용자");
    c.line(o.a ? `Added user ${n}.` : "");
    return 0;
  },
  pdbedit: (c) => [...c.sys.records.values()].filter((r) => r.group === "Samba 사용자").forEach((r) => c.line(r.text.split(" ")[2])),
  smbclient: tool(/^-L/, "\tSharename       Type      Comment"),
  exportfs: (c) => {
    if (c.args.includes("-v") && c.args.length === 1) return c.out(c.fs.readOr("/etc/exports").replace(/^#.*\n/gm, ""));
    const u = c.sys.unit("nfs-server");
    if (u) c.sys.start(u);
  },
  showmount: (c) => c.out(`Export list for localhost:\n${c.fs.readOr("/etc/exports").replace(/^#.*\n/gm, "")}`),
  postconf: (c) => {
    if (c.args.includes("-e")) {
      for (const a of c.args.filter((x) => x !== "-e")) setMain(c, a.slice(0, a.indexOf("=")).trim(), a.slice(a.indexOf("=") + 1).trim());
      return 0;
    }
    if (c.args[0] === "-X" || c.args[0] === "-#") return c.args.slice(1).forEach((k) => setMain(c, k, null));
    if (/^-[MPF]/.test(c.args[0] ?? "") && c.args.length > 1) return c.sys.record(c);
    const want = c.args.filter((a) => !a.startsWith("-"));
    for (const l of c.fs.read("/etc/postfix/main.cf").split("\n")) if (/^\w+\s*=/.test(l) && (!want.length || want.includes(l.split("=")[0].trim()))) c.line(l);
  },
  postmap: (c) => {
    if (c.args[0] === "-q") return 0;
    for (const a of c.args.filter((x) => !x.startsWith("-"))) {
      const f = c.path(a.replace(/^\w+:/, ""));
      if (!c.fs.exists(f)) return c.fail(`fatal: open ${a}: No such file or directory`);
      c.fs.write(`${f}.db`, "", false, true);
    }
  },
  newaliases: (c) => void c.fs.write("/etc/aliases.db", "", false, true),
  postalias: (c) => void c.fs.write("/etc/aliases.db", "", false, true),
  mysql: sql("MariaDB"),
  mariadb: sql("MariaDB"),
  psql: sql("PostgreSQL"),
  mysql_secure_installation: function* (c) {
    yield* c.ask({ prompt: "Enter current password for root (enter for none): ", hidden: true, def: "" });
    yield* c.ask({ prompt: "Switch to unix_socket authentication [Y/n] ", accepts: /^[yn]?$/i, def: "n" });
    if (/^y?$/i.test(yield* c.ask({ prompt: "Change the root password? [Y/n] ", accepts: /^[yn]?$/i, def: "n" }))) {
      const p = yield* c.ask({ prompt: "New password: ", hidden: true });
      yield* c.ask({ prompt: "Re-enter new password: ", hidden: true });
      c.sys.note("root password", `root 비밀번호 ${p}`, "MariaDB");
    }
    for (const q of ["Remove anonymous users?", "Disallow root login remotely?", "Remove test database and access to it?", "Reload privilege tables now?"]) yield* c.ask({ prompt: `${q} [Y/n] `, accepts: /^[yn]?$/i, def: "y" });
    c.line("All done!");
    return 0;
  },
  ldapadd: withInput,
  ldapmodify: withInput,
  ldapdelete: withInput,
  ldapsearch: () => 0,
  ldapwhoami: (c) => c.line("anonymous"),
  slappasswd: (c) => c.line("{SSHA}CmTrainingHashedPassword0000"),
  slapcat: () => 0,
  htpasswd: function* (c) {
    const { o, rest } = c.opts("cbBmin");
    const [file, user, pw] = rest;
    const p = o.b ? pw : yield* c.ask({ prompt: "New password: ", hidden: true });
    if (!o.b) yield* c.ask({ prompt: "Re-type new password: ", hidden: true });
    if (!o.c && !c.fs.exists(c.path(file))) return c.raw(`htpasswd: cannot modify file ${file}; use '-c' to create it`);
    const keep = o.c ? "" : c.fs.read(c.path(file)).split("\n").filter((l) => l && !l.startsWith(user + ":")).map((l) => l + "\n").join("");
    c.fs.write(c.path(file), `${keep}${user}:$apr1$${[...(p ?? "")].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7).toString(36)}\n`);
    c.line(`Adding password for user ${user}`);
    return 0;
  },
  chronyc: (c) => c.line(`MS Name/IP address         Stratum Poll Reach LastRx Last sample\n===============================================================================\n${c.fs.readOr("/etc/chrony/chrony.conf").split("\n").filter((l) => /^(server|pool|peer)\s/.test(l)).map((l) => `^* ${l.split(/\s+/)[1].padEnd(27)} 2   6    17     5   +12us`).join("\n")}`),
  logger: (c) => void c.fs.write("/var/log/syslog", c.args.join(" ") + "\n", true),
  chattr: (c) => c.sys.record(c),
  lsattr: (c) => c.args.forEach((f) => c.line(`${[...c.sys.records.values()].some((r) => r.text.startsWith("chattr +i") && r.text.includes(f)) ? "----i---------" : "--------------"}e------- ${f}`)),
  setfacl: (c) => c.sys.record(c),
  getfacl: (c) => {
    c.line(`# file: ${c.args.at(-1)}\n# owner: root\n# group: root\nuser::rwx\ngroup::r-x\nother::r-x`);
    for (const r of c.sys.records.values()) if (r.text.startsWith("setfacl") && r.text.endsWith(c.args.at(-1) ?? "")) c.line(`# ${r.text}`);
  },
  quotacheck: (c) => c.sys.record(c),
  quotaon: (c) => c.sys.record(c),
  repquota: () => 0,
  quota: () => 0,
  getenforce: (c) => c.line("Disabled"),
  docker: tool(/^(ps|images|logs|inspect|version|info|volume ls|network ls|container ls|image ls)\b/, "CONTAINER ID   IMAGE     COMMAND   CREATED   STATUS    PORTS     NAMES"),
  "docker-compose": tool(/^(ps|logs|config)\b/),
  virsh: tool(/^(list|net-list|dominfo|net-info|domifaddr|net-dhcp-leases)\b/, " Id   Name   State\n--------------------"),
  "samba-tool": tool(/\b(list|show|query|level show|testparm)\b/),
  wbinfo: () => 0,
  kinit: function* (c) {
    if (!c.args.includes("-k")) yield* c.ask({ prompt: `Password for ${c.args[0] ?? "root"}: `, hidden: true });
    return 0;
  },
  klist: (c) => c.line("Ticket cache: FILE:/tmp/krb5cc_0"),
  "kadmin.local": withInput,
  ansible: tool(/--version/, "ansible [core 2.19.0]"),
  "ansible-playbook": (c) => {
    const f = c.args.find((a) => /\.ya?ml$/.test(a));
    if (f && !c.fs.exists(c.path(f))) return c.raw(`ERROR! the playbook: ${f} could not be found`);
    if (!c.args.includes("--syntax-check")) c.sys.record(c);
    else c.line(`\nplaybook: ${f}`);
  },
  wg: function* (c) {
    if (c.args[0] === "genkey" || c.args[0] === "genpsk") c.line("CmTrainingPrivateKeyCmTrainingPrivateKey0=");
    else if (c.args[0] === "pubkey") {
      yield* c.stdin();
      c.line("CmTrainingPublicKeyCmTrainingPublicKey000=");
    } else if (c.args[0] === "set" || c.args[0] === "setconf") c.sys.record(c);
    else for (const u of c.sys.units.values()) if (u.def.name.startsWith("wg-quick@") && u.active) c.line(`interface: ${u.def.name.slice(9)}\n  listening port: 51820`);
    return 0;
  },
  "wg-quick": function* (c) {
    return yield* c.sh.call(["systemctl", c.args[0] === "up" ? "start" : "stop", `wg-quick@${c.args[1]}`], c.io);
  },
  swanctl: tool(/^(-l|-L|--list)/),
  git: tool(/^(status|log|diff|remote -v|branch$)/),
  python3: (c) => c.sys.record(c),
  tcpdump: () => 0,
  nmap: () => 0,
  nc: () => 0,
  telnet: () => 0,
  "pam-auth-update": (c) => c.sys.record(c),
  "update-initramfs": (c) => c.line("update-initramfs: Generating /boot/initrd.img-6.12.57+deb13-amd64"),
  "update-grub": (c) => c.line("Generating grub configuration file ...\ndone"),
  "locale-gen": () => 0,
  "apt-cdrom": (c) => c.sys.record(c),
  mknod: (c) => {
    const { rest } = c.opts("m:", { mode: "m:" });
    c.fs.put(c.path(rest[0]), { type: "dev", mode: 0o666, owner: "root", group: "root", mtime: new Date(), content: "" });
  },
  "rndc-confgen": (c) => {
    if (c.args.includes("-a")) c.fs.write("/etc/bind/rndc.key", 'key "rndc-key" {\n\talgorithm hmac-sha256;\n\tsecret "Q21UcmFpbmluZ0tleQ==";\n};\n', false, true);
  },
  "tsig-keygen": (c) => c.line(`key "${c.args.filter((a) => !a.startsWith("-") && !/^hmac/.test(a))[0] ?? "tsig-key"}" {\n\talgorithm hmac-sha256;\n\tsecret "Q21UcmFpbmluZ0tleQ==";\n};`),
  nmcli: tool(/^(d|dev|device|c|con|connection|general|g)?( (s|show|status)( .*)?)?$/, "NAME                UUID                                  TYPE      DEVICE\nWired connection 1  3f2b6a1c-0000-4000-8000-000000000001  ethernet  ens33"),
  "update-alternatives": (c) => c.sys.record(c),
};
