/** 리눅스 한 대의 상태: 파일, 패키지, 서비스, 사용자, 네트워크, 방화벽, 디스크 */
import type { Fact } from "@/cm/core/types";
import { ADMIN } from "./admin";
import { checkBraces, statements, stripJson } from "./conf";
import { CORE } from "./coreutils";
import { DISK_COMMANDS, Disks, human } from "./disk";
import { BASE_DIRS, BASE_FILES, BASE_UNITS, PACKAGES, PREINSTALLED, type Pkg, type UnitDef } from "./packages";
import { SERVICE_TOOLS } from "./services";
import type { Cmd, Ctx, Shell } from "./shell";
import { modeString, normalize, Vfs, type Node } from "./vfs";

export interface Unit {
  def: UnitDef;
  active: boolean;
  enabled: boolean;
  masked: boolean;
  /** 마지막으로 시작·재시작했을 때의 설정 지문 */
  loaded: string;
  /** 사용자가 직접 시작·재시작한 적이 있는지 */
  touched: boolean;
  failed?: string;
}
export interface User {
  name: string;
  uid: number;
  gid: number;
  gecos: string;
  home: string;
  shell: string;
  password?: string;
  locked?: boolean;
  stock: string;
}
export interface Iface {
  name: string;
  mac: string;
  up: boolean;
  addrs: string[];
  /** DHCP로 받은 주소 */
  dhcp?: boolean;
}
export interface Rule {
  text: string;
  target: string;
}
type Table = Map<string, { policy: string; rules: Rule[] }>;

const COMMANDS: Record<string, Cmd> = { ...CORE, ...DISK_COMMANDS, ...ADMIN, ...SERVICE_TOOLS };

/** 명령 → 그 명령이 들어 있는 패키지들 */
const PROVIDERS = new Map<string, string[]>();
for (const [name, p] of Object.entries(PACKAGES)) for (const c of p.cmds ?? []) PROVIDERS.set(c, [...(PROVIDERS.get(c) ?? []), name]);

export const COMMAND_NAMES = [...new Set([...Object.keys(COMMANDS), ...PROVIDERS.keys()])].sort();

export class System {
  fs = new Vfs();
  sh!: Shell;
  disks!: Disks;
  hostname = "debian";
  installed = new Set<string>();
  /** 사용자가 직접 설치한 패키지 */
  manual = new Set<string>();
  units = new Map<string, Unit>();
  users: User[] = [];
  groups = new Map<string, { gid: number; members: string[]; stock: string }>();
  ifaces: Iface[] = [];
  routes: string[] = [];
  tables = new Map<string, Table>();
  /** 시뮬레이터가 실행 결과까지 흉내 내지 않고 인자만 기록하는 명령 */
  records = new Map<string, Fact>();
  /** 문제 정답에만 나오는 명령·패키지·서비스 (learn) */
  extra = { cmds: new Set<string>(), pkgs: new Set<string>(), units: new Set<string>() };
  private baseSysctl = new Map<string, string>();

  constructor(env: { hostname?: string; disks?: string[]; interfaces?: string[] } = {}) {
    this.hostname = env.hostname ?? "debian";
    this.fs.asStock(() => {
      for (const d of BASE_DIRS) this.fs.mkdir(d, true);
      for (const [p, c] of Object.entries(BASE_FILES)) this.file(p, c);
      this.fs.put("/dev/null", { type: "dev", mode: 0o666, owner: "root", group: "root", mtime: new Date(), content: "" });
      this.fs.put("/tmp", { ...this.fs.get("/tmp")!, mode: 0o1777 });
      this.fs.put("/root", { ...this.fs.get("/root")!, mode: 0o700 });
      this.file("/etc/hostname", this.hostname + "\n");
      this.fs.write("/etc/hosts", BASE_FILES["/etc/hosts"].replace("debian", this.hostname));
      for (const z of ["Asia/Seoul", "Asia/Tokyo", "Etc/UTC", "UTC"]) this.file(`/usr/share/zoneinfo/${z}`, "TZif2\n");
      this.fs.symlink("/usr/share/zoneinfo/Etc/UTC", "/etc/localtime");
      const gen = (p: string, f: () => string) => this.fs.put(p, { type: "file", mode: 0o444, owner: "root", group: "root", mtime: new Date(), content: "", gen: f });
      gen("/proc/mounts", () => this.disks.mounts.map((m) => `${m.dev} ${m.dir} ${m.fs} ${m.opts} 0 0`).join("\n") + "\n");
      gen("/proc/mdstat", () => `Personalities : [raid0] [raid1] [raid6] [raid5] [raid4] [raid10]\n${[...this.disks.mds].map(([n, m]) => `${n} : active raid${m.level} ${m.devs.map((d, i) => `${d.slice(5)}[${i}]`).join(" ")}\n      ${this.disks.mdSize(m) / 1024} blocks super 1.2 [${m.devs.length}/${m.devs.length}] [${"U".repeat(m.devs.length)}]\n`).join("")}unused devices: <none>\n`);
      gen("/proc/meminfo", () => "MemTotal:        2014512 kB\nMemFree:         1201544 kB\n");
      gen("/proc/cpuinfo", () => "processor\t: 0\nmodel name\t: Intel(R) Core(TM) i5\n");
      gen("/proc/swaps", () => `Filename\tType\tSize\n${[...this.disks.swaps].map((s) => `${s}\tpartition\t${(this.disks.find(s)?.size ?? 0) / 1024}`).join("\n")}\n`);
      this.disks = new Disks(this);
      for (const d of env.disks ?? []) this.disks.add(d);
      this.file("/etc/fstab", `# /etc/fstab: static file system information.\n#\n# <file system> <mount point>   <type>  <options>       <dump>  <pass>\nUUID=${this.disks.blocks.get("/dev/sda1")!.uuid} /               ext4    errors=remount-ro 0       1\nUUID=${this.disks.blocks.get("/dev/sda5")!.uuid} none            swap    sw              0       0\n/dev/sr0        /media/cdrom   udf,iso9660 user,noauto     0       0\n`);
      for (const [name, uid, home, shell] of [["root", 0, "/root", "/bin/bash"], ["daemon", 1, "/usr/sbin", "/usr/sbin/nologin"], ["bin", 2, "/bin", "/usr/sbin/nologin"], ["www-data", 33, "/var/www", "/usr/sbin/nologin"], ["nobody", 65534, "/nonexistent", "/usr/sbin/nologin"], ["sshd", 992, "/run/sshd", "/usr/sbin/nologin"]] as const) this.addUser({ name, uid, gid: uid, gecos: name, home, shell, stock: "1" });
      for (const [g, gid] of [["adm", 4], ["tty", 5], ["disk", 6], ["sudo", 27], ["audio", 29], ["video", 44], ["users", 100], ["nogroup", 65533]] as const) this.groups.set(g, { gid, members: [], stock: "" });
      this.syncUsers();
    });
    this.users[0].password = "Skill39**";
    for (const n of env.interfaces ?? ["ens33", "ens37"]) this.addIface(n);
    for (const u of BASE_UNITS) this.addUnit(u);
    for (const p of PREINSTALLED) this.install(p, false);
    this.resetTables();
    this.ifup();
    for (const [, n] of this.fs.walk("/proc/sys")) if (n.type === "file") n.stock = undefined;
    for (const [p, n] of this.fs.walk("/proc/sys")) if (n.type === "file") this.baseSysctl.set(p, n.content);
  }

  private file(path: string, content: string) {
    this.fs.mkdir(path.replace(/\/[^/]*$/, "") || "/", true);
    this.fs.write(path, content);
  }

  // ── 명령 ─────────────────────────────────────────────

  hasCommand(name: string): boolean {
    if (this.extra.cmds.has(name)) return true;
    const from = PROVIDERS.get(name);
    return from ? from.some((p) => this.installed.has(p)) : name in COMMANDS;
  }
  command(name: string): Cmd | undefined {
    if (!this.hasCommand(name)) return undefined;
    return COMMANDS[name] ?? ((c) => this.record(c));
  }
  /** 이 명령을 쓰려면 설치해야 하는 패키지 */
  providers = (name: string) => PROVIDERS.get(name) ?? [];

  /** 실행한 명령을 인자 순서와 무관하게 기록한다 */
  record(c: Ctx, text = [c.name, ...c.args].join(" "), group = "실행한 명령") {
    this.note(`${c.name} ${[...c.args].sort().join(" ")}`, text, group);
  }
  note(key: string, text: string, group: string) {
    this.records.set(`run:${group}:${key}`, { key: `run:${group}:${key}`, group, text });
  }

  // ── 패키지 ───────────────────────────────────────────

  known = (name: string) => name in PACKAGES || this.extra.pkgs.has(name) || /^(php\d?|python3|libapache2-mod|proftpd-mod|postfix|dovecot|libnss|libpam|libsasl2|network-manager|sssd|firmware|fonts|gnome|task|language-pack|zabbix|icinga\w*|monitoring)-[\w.+-]+$/.test(name);
  /** 새로 설치되는 패키지 목록 (의존 패키지 포함) */
  plan(names: string[]): string[] {
    const out: string[] = [];
    const visit = (n: string) => {
      if (this.installed.has(n) || out.includes(n)) return;
      for (const d of PACKAGES[n]?.deps ?? []) visit(d);
      out.push(n);
    };
    names.forEach(visit);
    return out;
  }
  install(name: string, manual = true) {
    for (const n of this.plan([name])) {
      const p: Pkg = PACKAGES[n] ?? {};
      this.installed.add(n);
      this.fs.asStock(() => {
        for (const d of p.dirs ?? []) this.fs.mkdir(d, true);
        for (const [path, content] of Object.entries(p.files ?? {})) if (!this.fs.get(path)) this.file(path, content.replace(/^myhostname = debian$/m, `myhostname = ${this.hostname}`));
        for (const [path, target] of Object.entries(p.links ?? {})) if (!this.fs.get(path, false)) this.fs.symlink(target, path);
      });
      for (const u of p.users ?? []) if (!this.user(u)) this.addUser({ name: u, uid: 900 + this.users.length, gid: 900 + this.users.length, gecos: "", home: "/nonexistent", shell: "/usr/sbin/nologin", stock: "1" });
      for (const u of p.units ?? []) this.addUnit(u);
    }
    this.syncUsers();
    if (manual) this.manual.add(name);
  }
  remove(name: string, purge: boolean) {
    const p: Pkg = PACKAGES[name] ?? {};
    this.installed.delete(name);
    this.manual.delete(name);
    for (const u of p.units ?? []) this.units.delete(u.name);
    if (purge) this.fs.asStock(() => Object.keys({ ...p.links, ...p.files }).forEach((f) => this.fs.get(f, false) && this.fs.remove(f)));
  }

  // ── 서비스 ───────────────────────────────────────────

  addUnit(def: UnitDef) {
    if (this.units.has(def.name)) return;
    const u: Unit = { def, active: !def.off, enabled: !def.off, masked: false, loaded: "", touched: false };
    this.units.set(def.name, u);
    u.loaded = this.fingerprint(u);
  }
  unit(raw: string): Unit | undefined {
    const name = raw.replace(/\.service$/, "");
    const hit = this.units.get(name) ?? [...this.units.values()].find((u) => u.def.alias?.includes(name));
    if (hit) return hit;
    // 템플릿 서비스: openvpn-server@server
    const at = name.indexOf("@");
    if (at > 0 && this.units.has(name.slice(0, at + 1))) {
      const t = this.units.get(name.slice(0, at + 1))!.def;
      const conf = { "wg-quick@": `/etc/wireguard/${name.slice(at + 1)}.conf`, "openvpn-server@": `/etc/openvpn/server/${name.slice(at + 1)}.conf`, "openvpn-client@": `/etc/openvpn/client/${name.slice(at + 1)}.conf`, "openvpn@": `/etc/openvpn/${name.slice(at + 1)}.conf` }[t.name];
      this.addUnit({ ...t, name, desc: `${t.desc} (${name.slice(at + 1)})`, conf: conf ? [conf] : t.conf });
      return this.units.get(name);
    }
    for (const dir of ["/etc/systemd/system", "/lib/systemd/system"]) {
      const file = `${dir}/${/\.(socket|timer|mount|target)$/.test(raw) ? raw : name + ".service"}`;
      if (this.fs.get(file)?.type === "file") {
        this.addUnit({ name: raw.replace(/\.service$/, ""), desc: this.fs.read(file).match(/^Description\s*=\s*(.*)$/m)?.[1] ?? name, conf: [file], off: true });
        return this.units.get(raw.replace(/\.service$/, ""));
      }
    }
    if (this.extra.units.has(name)) {
      this.addUnit({ name, desc: name, off: true });
      return this.units.get(name);
    }
    return undefined;
  }
  fingerprint(u: Unit): string {
    let s = "";
    for (const p of u.def.conf ?? []) for (const [path, n] of this.fs.walk(p)) if (n.type !== "dir") s += `${path}:${n.type === "link" ? n.target : statements(path, n.content).map((x) => `${x.ctx}|${x.text}`).join("\n")}\n`;
    return s;
  }
  /** 설정을 검사하고 시작한다. 실패하면 이유를 돌려준다 */
  start(u: Unit | undefined): string | null {
    if (!u) return "서비스 패키지가 설치되어 있지 않습니다";
    const why = this.checkConfig(u);
    if (why) {
      u.active = false;
      u.failed = why;
      return why;
    }
    u.active = true;
    u.failed = undefined;
    u.touched = true;
    u.loaded = this.fingerprint(u);
    if (u.def.name === "networking") this.ifup();
    if (u.def.name === "netfilter-persistent") this.restoreRules();
    return null;
  }
  checkConfig(u: Unit | undefined): string | null {
    if (!u) return "서비스 패키지가 설치되어 있지 않습니다";
    const conf = u.def.conf ?? [];
    if (/@./.test(u.def.name) && conf[0]?.endsWith(".conf") && !this.fs.exists(conf[0])) return `${conf[0]}: No such file or directory`;
    switch (u.def.check) {
      case "apache":
        return this.checkApache();
      case "json":
        for (const p of conf) {
          try {
            JSON.parse(stripJson(this.fs.readOr(p, "{}")));
          } catch (e) {
            return `${p}: syntax error: ${(e as Error).message}`;
          }
        }
        return null;
      case "brace": {
        const semi = u.def.name === "named" ? "named" : u.def.name === "isc-dhcp-server" ? "dhcpd" : false;
        for (const p of conf)
          for (const [path, n] of this.fs.walk(p)) {
            if (n.type !== "file" || n.opaque || /\/(db\.|.*\.(zone|db|key|crt|pem|cf))|mime\.types|\/(default\/)/.test(path) || (u.def.name === "named" && !/named\.conf|zones\.|\.conf$/.test(path))) continue;
            const bad = checkBraces(n.content, semi);
            if (bad) return `${path}:${bad.line}: ${bad.msg}`;
          }
        if (u.def.name === "nginx")
          for (const [path, n] of this.fs.walk("/etc/nginx")) for (const m of n.content.matchAll(/^\s*ssl_certificate(?:_key)?\s+([^;]+);/gm)) if (!this.fs.exists(m[1].trim())) return `cannot load certificate "${m[1].trim()}" in ${path}: No such file or directory`;
        return null;
      }
    }
    return null;
  }
  private checkApache(): string | null {
    const mod = (m: string) => this.fs.get(`/etc/apache2/mods-enabled/${m}.load`) !== null;
    for (const [path] of this.fs.walk("/etc/apache2")) {
      if (!/apache2\.conf$|ports\.conf$|-enabled\//.test(path) || this.fs.isDir(path)) continue;
      if (!this.fs.get(path)) return `AH00526: Could not open configuration file ${path}: No such file or directory`;
      const open: string[] = [];
      let n = 0;
      for (const raw of this.fs.readOr(path).split("\n")) {
        n++;
        const l = raw.trim();
        const at = `Syntax error on line ${n} of ${path}:`;
        if (!l || l.startsWith("#")) continue;
        const close = l.match(/^<\/(\w+)>/);
        if (close) {
          const was = open.pop();
          if (was?.toLowerCase() !== close[1].toLowerCase()) return `${at}\nExpected </${was ?? ""}> but saw </${close[1]}>`;
        } else if (l.startsWith("<")) {
          if (!l.endsWith(">")) return `${at}\n<${l.slice(1)} directive missing closing '>'`;
          open.push(l.match(/^<(\w+)/)?.[1] ?? "");
        } else {
          const need = /^SSL/.test(l) ? "ssl" : /^Rewrite/.test(l) ? "rewrite" : /^(ProxyPass|ProxyRequests|ProxyPreserveHost)/.test(l) ? "proxy" : /^(RequestHeader|Header)\b/.test(l) ? "headers" : null;
          if (need && !mod(need) && !open.includes("IfModule")) return `${at}\nInvalid command '${l.split(/\s/)[0]}', perhaps misspelled or defined by a module not included in the server configuration`;
          const file = l.match(/^(SSLCertificateFile|SSLCertificateKeyFile|SSLCACertificateFile)\s+"?([^"\s]+)/);
          if (file && !this.fs.get(file[2])) return `${at}\n${file[1]}: file '${file[2]}' does not exist or is empty`;
        }
      }
      if (open.length) return `Syntax error on line ${n} of ${path}:\n<${open[0]}> was not closed.`;
    }
    return null;
  }

  // ── 사용자 ───────────────────────────────────────────

  user = (name: string) => this.users.find((u) => u.name === name);
  addUser(u: User) {
    u.stock = u.stock ? userLine(u) : "";
    this.users.push(u);
    if (![...this.groups.values()].some((g) => g.gid === u.gid)) this.groups.set(u.name, { gid: u.gid, members: [], stock: u.stock ? "" : "new" });
  }
  nextId = () => Math.max(999, ...this.users.map((u) => u.uid).filter((n) => n < 60000), ...[...this.groups.values()].map((g) => g.gid).filter((n) => n < 60000)) + 1;
  groupName = (gid: number) => [...this.groups].find(([, g]) => g.gid === gid)?.[0] ?? String(gid);
  syncUsers() {
    this.fs.asStock(() => {
      this.fs.write("/etc/passwd", this.users.map(userLine).join("\n") + "\n");
      this.fs.write("/etc/group", [...this.groups].map(([n, g]) => `${n}:x:${g.gid}:${g.members.join(",")}`).join("\n") + "\n");
      this.fs.write("/etc/shadow", this.users.map((u) => `${u.name}:${u.locked ? "!" : ""}${u.password ? "$y$j9T$…" : "*"}:20400:0:99999:7:::`).join("\n") + "\n");
      for (const f of ["/etc/passwd", "/etc/group", "/etc/shadow"]) Object.assign(this.fs.get(f)!, { mode: f.endsWith("shadow") ? 0o640 : 0o644 });
    });
  }

  // ── 네트워크 ─────────────────────────────────────────

  addIface(name: string) {
    const i = this.ifaces.length;
    this.ifaces.push({ name, mac: `00:0c:29:5a:3e:${(0x10 + i).toString(16)}`, up: false, addrs: [] });
  }
  interfacesFile(): { name: string; method: string; opts: [string, string][]; auto: boolean }[] {
    let text = this.fs.readOr("/etc/network/interfaces");
    if (/^\s*source(-directory)?\s/m.test(text) && this.fs.isDir("/etc/network/interfaces.d")) for (const f of this.fs.list("/etc/network/interfaces.d")) text += "\n" + this.fs.readOr(`/etc/network/interfaces.d/${f}`);
    const auto = new Set<string>();
    const out: { name: string; method: string; opts: [string, string][]; auto: boolean }[] = [];
    for (const raw of text.split("\n")) {
      const w = raw.trim().split(/\s+/);
      if (!w[0] || w[0].startsWith("#")) continue;
      if (w[0] === "auto" || w[0] === "allow-hotplug") w.slice(1).forEach((n) => auto.add(n));
      else if (w[0] === "iface") out.push({ name: w[1], method: w[3] ?? "static", opts: [], auto: false });
      else if (w[0] !== "source") out.at(-1)?.opts.push([w[0], w.slice(1).join(" ")]);
    }
    for (const o of out) o.auto = auto.has(o.name);
    return out;
  }
  /** /etc/network/interfaces 대로 주소를 다시 붙인다 */
  ifup(only?: string) {
    const list = this.interfacesFile().filter((i) => i.name !== "lo" && (only ? i.name === only : i.auto));
    for (const n of this.ifaces) if (!only || n.name === only) Object.assign(n, { up: false, addrs: [], dhcp: false });
    if (!only) this.routes = [];
    for (const i of list) {
      let dev = this.ifaces.find((x) => x.name === i.name);
      if (!dev) {
        const virtual = /[.:]|^(br|bond|vlan|tun|gre|dummy|team)/.test(i.name) || i.opts.some(([k]) => /^(bridge|bond|vlan)/.test(k));
        if (!virtual) continue;
        dev = { name: i.name, mac: "00:0c:29:5a:3e:f0", up: false, addrs: [] };
        this.ifaces.push(dev);
      }
      dev.up = true;
      const get = (k: string) => i.opts.find(([x]) => x === k)?.[1];
      if (i.method === "dhcp") {
        dev.dhcp = true;
        dev.addrs.push(`192.168.56.${128 + this.ifaces.indexOf(dev)}/24`);
        this.routes.push(`default via 192.168.56.2 dev ${i.name}`);
      } else if (get("address")) {
        const a = get("address")!;
        dev.addrs.push(a.includes("/") ? a : `${a}/${maskBits(get("netmask") ?? "255.255.255.0")}`);
        if (get("gateway")) this.routes.push(`default via ${get("gateway")} dev ${i.name}`);
      }
      for (const [k, v] of i.opts) {
        const m = (k === "up" || k === "post-up") && v.match(/ip route add (\S+) via (\S+)/);
        if (m) this.routes.push(`${m[1]} via ${m[2]} dev ${i.name}`);
      }
    }
  }
  sysctlPath = (key: string) => `/proc/sys/${key.replace(/[./]/g, "/")}`;
  sysctl(key: string, value: string) {
    this.file(this.sysctlPath(key), value + "\n");
  }

  resetTables() {
    this.tables = new Map();
    for (const [t, chains] of Object.entries({ filter: ["INPUT", "FORWARD", "OUTPUT"], nat: ["PREROUTING", "INPUT", "OUTPUT", "POSTROUTING"], mangle: ["PREROUTING", "INPUT", "FORWARD", "OUTPUT", "POSTROUTING"], raw: ["PREROUTING", "OUTPUT"] })) this.tables.set(t, new Map(chains.map((c) => [c, { policy: "ACCEPT", rules: [] }])));
  }
  dumpRules(): string {
    let s = "";
    for (const [t, chains] of this.tables) {
      if (![...chains.values()].some((c) => c.rules.length || c.policy !== "ACCEPT") && chains.size <= 5 && t !== "filter") continue;
      s += `*${t}\n${[...chains].map(([n, c]) => `:${n} ${c.policy} [0:0]\n`).join("")}${[...chains].flatMap(([n, c]) => c.rules.map((r) => `-A ${n} ${r.text}\n`)).join("")}COMMIT\n`;
    }
    return s;
  }
  restoreRules(text = this.fs.readOr("/etc/iptables/rules.v4")) {
    if (!text.trim()) return;
    this.resetTables();
    let t: Table | undefined;
    for (const l of text.split("\n").map((x) => x.trim())) {
      if (l.startsWith("*")) t = this.tables.get(l.slice(1));
      const p = l.match(/^:(\S+) (\S+)/);
      if (p) t?.set(p[1], { policy: p[2], rules: [] });
      const r = l.match(/^-A (\S+) (.*)$/);
      if (r) t?.get(r[1])?.rules.push({ text: r[2], target: r[2].match(/-j (\S+)/)?.[1] ?? "" });
    }
  }

  /** 재부팅: 저장해 두지 않은 설정은 사라진다 */
  reboot() {
    const D = this.disks;
    for (const m of D.mounts.slice(1).reverse()) D.umount(m.dir);
    for (const f of D.fstab()) {
      const dev = D.resolve(f.spec);
      if (f.dir?.startsWith("/") && f.dir !== "/" && !f.opts.includes("noauto") && this.fs.isDir(f.dir) && (D.blocks.get(dev)?.fs === f.fs || /^(nfs|cifs)/.test(f.fs))) D.mount(dev, f.dir, f.fs, f.opts);
    }
    D.swaps = new Set(D.fstab().filter((f) => f.fs === "swap").map((f) => D.resolve(f.spec)));
    for (const [p, v] of this.baseSysctl) this.fs.write(p, v);
    for (const [p, n] of [...this.fs.walk("/proc/sys")]) if (n.type === "file" && !this.baseSysctl.has(p)) this.fs.remove(p);
    for (const [k, v] of this.sysctlFiles()) this.sysctl(k, v);
    this.resetTables();
    this.hostname = this.fs.readOr("/etc/hostname").trim() || "debian";
    for (const u of this.units.values()) {
      const touched = u.touched;
      u.active = false;
      if (u.enabled && !u.masked) this.start(u);
      u.touched = touched;
    }
    this.ifup();
    this.sh.cwd = "/root";
  }
  sysctlFiles(): [string, string][] {
    const files = this.fs.isDir("/etc/sysctl.d") ? this.fs.list("/etc/sysctl.d").filter((f) => f.endsWith(".conf")).map((f) => `/etc/sysctl.d/${f}`) : [];
    return files.flatMap((f) => this.parseSysctl(this.fs.readOr(f)));
  }
  parseSysctl = (text: string) =>
    text
      .split("\n")
      .filter((l) => /^\s*[^#;\s][^=]*=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")).trim().replace(/^-/, ""), l.slice(l.indexOf("=") + 1).trim()] as [string, string]);

  // ── 채점 단위 ────────────────────────────────────────

  facts(): Fact[] {
    const out: Fact[] = [];
    const add = (group: string, text: string, key = text, order?: Fact["order"]) => out.push({ key: `${group}|${key}`, group, text, order });

    for (const p of this.manual) add("패키지", p);
    for (const u of this.units.values()) {
      const n = u.def.name;
      if (n === "networking" && u.touched && u.loaded === this.fingerprint(u)) {
        add("서비스", "networking 재시작 (설정 반영)");
        continue;
      }
      if (n === "netfilter-persistent") continue;
      if (u.masked) add("서비스", `${n} mask`);
      if (u.active === !!u.def.off) add("서비스", u.active ? `${n} 실행` : `${n} 중지`);
      if (u.enabled === !!u.def.off) add("서비스", u.enabled ? `${n} 부팅 시 자동 시작` : `${n} 자동 시작 끔`);
      if (u.active && u.touched && !u.def.off && u.loaded === this.fingerprint(u)) add("서비스", `${n} 재시작 (설정 반영)`);
      else if (u.active && u.touched && u.def.off && u.def.conf?.length && u.loaded === this.fingerprint(u)) add("서비스", `${n} 설정 반영`);
    }
    for (const u of this.users) {
      const g = `사용자 ${u.name}`;
      if (!u.stock) {
        add(g, `사용자 ${u.name} 추가`);
        if (u.uid !== u.gid || u.uid < 1000) add(g, `UID ${u.uid}, GID ${u.gid}`);
        else if (u.uid > 1050) add(g, `UID ${u.uid}`);
        if (u.shell !== "/bin/sh") add(g, `셸 ${u.shell}`);
        if (u.home !== `/home/${u.name}`) add(g, `홈 ${u.home}`);
        if (this.fs.isDir(u.home)) add(g, `홈 폴더 ${u.home}`);
        if (u.gecos) add(g, `설명 ${u.gecos}`);
      } else if (userLine(u) !== u.stock) add(g, userLine(u));
      if (u.password && !(u.name === "root" && u.password === "Skill39**")) add(g, `${u.name} 비밀번호 ${u.password}`);
      if (u.locked) add(g, `${u.name} 잠금`);
    }
    for (const [n, g] of this.groups) {
      if (g.stock === "group") add("그룹", `그룹 ${n} 추가${g.gid < 1000 || g.gid > 1050 ? ` (GID ${g.gid})` : ""}`);
      for (const m of g.members) add("그룹", `${m} → 그룹 ${n}`);
    }
    for (const d of this.disks.facts()) add("디스크", d.text);
    for (const [t, chains] of this.tables)
      for (const [c, ch] of chains) {
        if (ch.policy !== "ACCEPT" && ch.policy !== "-") add(`iptables ${t}`, `-P ${c} ${ch.policy}`);
        if (ch.policy === "-") add(`iptables ${t}`, `-N ${c}`);
        const seen = new Map<string, number>();
        ch.rules.forEach((r, n) => {
          const k = (seen.get(r.text) ?? 0) + 1;
          seen.set(r.text, k);
          add(`iptables ${t} ${c}`, `-A ${c} ${r.text}`, `${r.text}#${k}`, { n, cls: r.target });
        });
      }
    if (this.installed.has("netfilter-persistent") && this.fs.readOr("/etc/iptables/rules.v4") && this.fs.readOr("/etc/iptables/rules.v4") === this.dumpRules()) add("iptables 저장", "지금 규칙이 /etc/iptables/rules.v4 에 저장됨");
    for (const i of this.ifaces) if (!i.dhcp && i.addrs.length && !this.interfacesFile().some((x) => x.name === i.name)) i.addrs.forEach((a) => add("네트워크", `${i.name} ${a}`));
    out.push(...this.records.values());
    this.fileFacts(add);
    return out;
  }

  private fileFacts(add: (group: string, text: string, key?: string, order?: Fact["order"]) => void) {
    const skip = /^\/(proc\/(?!sys)|dev|sys|run|tmp|var\/(tmp|log|cache\/apt)|etc\/(passwd|group|shadow|gshadow|timezone|adjtime)-?$|etc\/iptables\/|root\/\.(bash_history|viminfo|lesshst))/;
    const visit = (path: string, n: Node) => {
      if (skip.test(path)) return;
      if (path.startsWith("/proc/sys/")) {
        if (n.type === "file" && n.content !== this.baseSysctl.get(path)) add("커널 설정 (실행 중)", `${path.slice(10).replace(/\//g, ".")} = ${n.content.trim()}`);
        return;
      }
      const base = n.stock;
      const homeDir = this.users.some((u) => u.home === path);
      if (n.type === "link") {
        // 상대 경로로 걸어도 같은 곳을 가리키면 같은 링크다
        const full = (t: string) => normalize(t, path.slice(0, path.lastIndexOf("/")) || "/");
        if (!base || full(base.target!) !== full(n.target!)) add(path, `${path} → ${full(n.target!)}`);
        return;
      }
      if (n.type === "dir") {
        if (path !== "/" && !base && !homeDir && !/^\/home\/[^/]+$/.test(path)) add("폴더", path);
      } else if (n.type === "file") {
        if (!base || base.content !== n.content) {
          const group = path.startsWith("/var/spool/cron/crontabs/") ? `crontab (${path.slice(25)})` : path;
          const count = new Map<string, number>();
          const old = new Map<string, number>();
          if (base) for (const s of statements(path, base.content)) old.set(`${s.ctx}|${s.text}`, (old.get(`${s.ctx}|${s.text}`) ?? 0) + 1);
          const now = n.opaque ? [] : statements(path, n.content);
          if (!base && !now.length && !/^\/home\/[^/]+\/\.\w+$/.test(path)) add(group, `${path} 파일`);
          now.forEach((s, i) => {
            const id = `${s.ctx}|${s.text}`;
            const k = (count.get(id) ?? 0) + 1;
            count.set(id, k);
            if (k > (old.get(id) ?? 0)) add(s.ctx ? `${group} › ${s.ctx}` : group, s.text, `${s.text}#${k}`, s.order ? { n: i, cls: s.order } : undefined);
          });
          for (const [id, k] of old) if ((count.get(id) ?? 0) < k) add(group, `(삭제) ${id.slice(id.indexOf("|") + 1)}`, `del ${id}`);
        }
      }
      const was = base ?? { mode: n.type === "dir" ? 0o755 : 0o644, owner: "root", group: "root" };
      if (homeDir || /^\/home\/[^/]+/.test(path)) return;
      if (n.mode !== was.mode) add("권한", `${path} ${n.mode.toString(8).padStart(3, "0")}`);
      if (n.owner !== was.owner || n.group !== was.group) add("권한", `${path} ${n.owner}:${n.group}`);
    };
    for (const [p, n] of this.fs.walk()) visit(p, n);
    for (const p of this.fs.removed) if (!this.fs.get(p, false) && !skip.test(p)) add("폴더", `(삭제) ${p}`);
  }
}

const userLine = (u: User) => `${u.name}:x:${u.uid}:${u.gid}:${u.gecos}:${u.home}:${u.shell}`;
export function maskBits(mask: string): number {
  return /^\d+$/.test(mask) ? Number(mask) : mask.split(".").reduce((a, b) => a + Number(b).toString(2).replace(/0/g, "").length, 0);
}
export { human, modeString, normalize };
