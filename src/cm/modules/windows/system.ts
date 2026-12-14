/** 가상 Windows Server의 상태 */
import type { Fact, Problem } from "@/cm/core/types";
import { FEATURES, IGNORED, NOUNS } from "./catalog";
import type { Call } from "./runtime";
import { like, list, Obj, Opaque, plain, PsError, Secure, str, type Val } from "./value";

export interface Entry {
  noun: string;
  key: string;
  props: Map<string, { name: string; v: Val }>;
  stock: boolean;
}
export interface Nic {
  name: string;
  index: number;
  mac: string;
  up: boolean;
  dhcp: boolean;
  addrs: { ip: string; prefix: number }[];
  gateway?: string;
  dns: string[];
}
export interface Part {
  n: number;
  size: number;
  letter?: string;
  fs?: string;
  label?: string;
}
export interface Disk {
  n: number;
  size: number;
  style: "RAW" | "GPT" | "MBR";
  offline: boolean;
  parts: Part[];
}
export interface Service {
  name: string;
  title: string;
  running: boolean;
  start: "Automatic" | "Manual" | "Disabled";
}
interface File {
  path: string;
  dir: boolean;
  content: string;
  stock: boolean;
}

const GB = 2 ** 30;
/** 바이트 수를 100GB처럼 */
export const size = (n: number) => {
  for (const [u, b] of [["TB", 2 ** 40], ["GB", GB], ["MB", 2 ** 20], ["KB", 2 ** 10]] as const) if (n >= b && Number.isInteger((n / b) * 100)) return `${n / b}${u}`;
  return String(n);
};
const human = (name: string, v: Val) => (typeof v === "number" && v >= 2 ** 20 && /size|bytes|quota/i.test(name) ? size(v) : plain(v));

/** 적지 않아도 같은 뜻인 기본값 */
const DEFAULTS: Record<string, Record<string, string>> = {
  aduser: { enabled: "false", passwordneverexpires: "false", passwordnotrequired: "false", cannotchangepassword: "false" },
  adgroup: { groupcategory: "security" },
  adorganizationalunit: { protectedfromaccidentaldeletion: "true" },
  gplink: { linkenabled: "yes", enforced: "no" },
  dhcpserverv4scope: { state: "active" },
  netfirewallrule: { direction: "inbound", action: "allow", enabled: "true", profile: "any" },
  netroute: { addressfamily: "ipv4", routemetric: "256" },
  website: { port: "80", ipaddress: "*" },
  webbinding: { ipaddress: "*" },
  vpnconnection: { alluserconnection: "false" },
  dfsnroot: { state: "online" },
  smbshare: { folderenumerationmode: "unrestricted" },
};
/** 순서가 상관없는 목록 */
const UNORDERED = /^(fullaccess|changeaccess|readaccess|noaccess|members|subjects|initiatorids|sitesincluded|includepattern|includegroup|scopeid|node|user|usergroups|principalsallowedtoretrievemanagedpassword)$/;
export const sorted = (name: string, v: Val): Val => (Array.isArray(v) && UNORDERED.test(name.toLowerCase()) ? [...v].sort((a, b) => (plain(a).toLowerCase() < plain(b).toLowerCase() ? -1 : 1)) : v);
export const regPath = (p: string) =>
  p.replace(/^(Microsoft\.PowerShell\.Core\\)?Registry::/i, "").replace(/^HKEY_LOCAL_MACHINE/i, "HKLM").replace(/^HKEY_CURRENT_USER/i, "HKCU").replace(/^(HK\w+):\\?/i, "$1\\").replace(/\\+$/, "");

const SERVICES: [string, string, boolean, Service["start"], string?][] = [
  ["Dhcp", "DHCP Client", true, "Automatic"], ["Dnscache", "DNS Client", true, "Automatic"], ["EventLog", "Windows Event Log", true, "Automatic"], ["LanmanServer", "Server", true, "Automatic"], ["LanmanWorkstation", "Workstation", true, "Automatic"], ["mpssvc", "Windows Defender Firewall", true, "Automatic"], ["MSiSCSI", "Microsoft iSCSI Initiator Service", false, "Manual"], ["RemoteRegistry", "Remote Registry", false, "Automatic"], ["Schedule", "Task Scheduler", true, "Automatic"], ["Spooler", "Print Spooler", true, "Automatic"], ["TermService", "Remote Desktop Services", true, "Manual"], ["W32Time", "Windows Time", true, "Manual"], ["WinRM", "Windows Remote Management (WS-Management)", true, "Automatic"], ["wuauserv", "Windows Update", false, "Manual"], ["SNMPTrap", "SNMP Trap", false, "Manual"], ["BFE", "Base Filtering Engine", true, "Automatic"], ["sshd", "OpenSSH SSH Server", false, "Manual"], ["IKEEXT", "IKE and AuthIP IPsec Keying Modules", true, "Manual"],
  ["DNS", "DNS Server", true, "Automatic", "DNS"], ["DHCPServer", "DHCP Server", true, "Automatic", "DHCP"], ["NTDS", "Active Directory Domain Services", true, "Automatic", "dc"], ["ADWS", "Active Directory Web Services", true, "Automatic", "dc"], ["Netlogon", "Netlogon", true, "Automatic", "dc"], ["Kdc", "Kerberos Key Distribution Center", true, "Automatic", "dc"], ["DFSR", "DFS Replication", true, "Automatic", "FS-DFS-Replication"], ["Dfs", "DFS Namespace", true, "Automatic", "FS-DFS-Namespace"], ["CertSvc", "Active Directory Certificate Services", true, "Automatic", "ca"], ["W3SVC", "World Wide Web Publishing Service", true, "Automatic", "Web-Server"], ["WAS", "Windows Process Activation Service", true, "Manual", "Web-Server"], ["WMSVC", "Web Management Service", false, "Manual", "Web-Mgmt-Service"], ["FTPSVC", "Microsoft FTP Service", true, "Automatic", "Web-Ftp-Server"], ["RemoteAccess", "Routing and Remote Access", false, "Disabled", "ras"], ["RaMgmtSvc", "Remote Access Management service", false, "Manual", "ras"], ["IAS", "Network Policy Server", true, "Automatic", "NPAS"], ["adfssrv", "Active Directory Federation Services", false, "Automatic", "ADFS-Federation"], ["WinTarget", "Microsoft iSCSI Software Target", true, "Automatic", "FS-iSCSITarget-Server"], ["SrmSvc", "File Server Resource Manager", true, "Automatic", "FS-Resource-Manager"], ["vmms", "Hyper-V Virtual Machine Management", true, "Automatic", "Hyper-V"], ["ClusSvc", "Cluster Service", false, "Disabled", "Failover-Clustering"], ["WDSServer", "Windows Deployment Services Server", false, "Manual", "WDS"], ["SyncShareSvc", "Windows Sync Share", true, "Automatic", "FS-SyncShareService"], ["SNMP", "SNMP Service", true, "Automatic", "SNMP-Service"], ["SMTPSVC", "Simple Mail Transfer Protocol (SMTP)", false, "Manual", "SMTP-Server"],
];
/** 역할을 설치하면 함께 들어오는 것 */
const BRINGS: Record<string, string[]> = { "ad-domain-services": ["RSAT-AD-PowerShell", "GPMC", "RSAT-ADDS"], dns: ["RSAT-DNS-Server"], dhcp: ["RSAT-DHCP"], "hyper-v": ["Hyper-V-PowerShell"], "failover-clustering": ["RSAT-Clustering-PowerShell"], routing: ["DirectAccess-VPN", "Web-Server"], "directaccess-vpn": ["RSAT-RemoteAccess", "Web-Server"] };

export class Win {
  hostname: string;
  /** 다시 시작하면 바뀔 이름 */
  nextName?: string;
  domain?: { name: string; netbios: string; dc: boolean; parent?: string };
  workgroup = "WORKGROUP";
  cwd = "C:\\Users\\Administrator";
  timezone = "Pacific Standard Time";
  features = new Set<string>();
  store = new Map<string, Map<string, Entry>>();
  records = new Map<string, Fact>();
  files = new Map<string, File>();
  registry = new Map<string, { path: string; name: string; v: Val }>();
  services = new Map<string, Service>();
  nics: Nic[];
  disks: Disk[];
  /** 정답에만 나오는 역할 이름 */
  extraFeatures = new Set<string>();
  private installed = new Set<string>();

  constructor(env: Problem["env"] = {}) {
    this.hostname = env.hostname ?? "WIN-TRAINING";
    this.nics = (env.interfaces ?? ["Ethernet0"]).map((name, i) => ({ name, index: 4 + i * 3, mac: `00-0C-29-5A-3E-${(16 + i).toString(16).toUpperCase()}`, up: true, dhcp: true, addrs: [{ ip: `169.254.10.${20 + i}`, prefix: 16 }], dns: [] }));
    this.disks = [{ n: 0, size: 60 * GB, style: "GPT", offline: false, parts: [{ n: 1, size: 0.1 * GB }, { n: 3, size: 59 * GB, letter: "C", fs: "NTFS" }] }];
    for (const d of env.disks ?? []) this.addDisk(d);
    for (const p of ["C:\\", "C:\\Windows", "C:\\Windows\\System32", "C:\\Users", "C:\\Users\\Administrator", "C:\\Users\\Administrator\\Desktop", "C:\\Users\\Administrator\\Documents", "C:\\Users\\Administrator\\Downloads", "C:\\Program Files", "C:\\PerfLogs"]) this.mkdir(p, true);
    this.write("C:\\Windows\\System32\\drivers\\etc\\hosts", "# Copyright (c) 1993-2009 Microsoft Corp.\n#\n# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.\n", false, true);
    for (const f of ["FileAndStorage-Services", "NET-Framework-45-Core"]) this.features.add(f.toLowerCase());
    for (const s of SERVICES) if (!s[4]) this.addService(s);
    this.put("localuser", "Administrator", { Enabled: true, Description: "Built-in account for administering the computer/domain" }, true);
    this.put("localuser", "Guest", { Enabled: false, Description: "Built-in account for guest access to the computer/domain" }, true);
    for (const g of ["Administrators", "Remote Desktop Users", "Users"]) this.put("localgroup", g, {}, true);
  }
  private addService([name, title, running, start]: (typeof SERVICES)[number]) {
    if (!this.services.has(name.toLowerCase())) this.services.set(name.toLowerCase(), { name, title, running, start });
  }
  bringServices(tag: string) {
    for (const s of SERVICES) if (s[4]?.toLowerCase() === tag.toLowerCase()) this.addService(s);
  }

  env(name: string): string {
    const n = name.toLowerCase();
    return { computername: this.hostname, username: "Administrator", userdomain: this.domain?.netbios ?? this.hostname, userdnsdomain: this.domain?.name.toUpperCase() ?? "", systemroot: "C:\\Windows", windir: "C:\\Windows", systemdrive: "C:", temp: "C:\\Users\\ADMINI~1\\AppData\\Local\\Temp", userprofile: "C:\\Users\\Administrator", path: "C:\\Windows\\system32;C:\\Windows" }[n] ?? "";
  }

  // ── 역할 ──────────────────────────────────────────────────

  featureName(name: string): string | undefined {
    const n = name.toLowerCase();
    return Object.keys(FEATURES).find((f) => f.toLowerCase() === n) ?? [...this.extraFeatures].find((f) => f.toLowerCase() === n);
  }
  installFeature(name: string): boolean {
    const n = name.toLowerCase();
    const fresh = !this.installed.has(n) && !this.features.has(n);
    this.installed.add(n);
    for (const f of [n, ...(BRINGS[n] ?? []).map((x) => x.toLowerCase())]) {
      this.features.add(f);
      this.bringServices(f);
    }
    if (/^(remoteaccess|routing|directaccess-vpn)$/.test(n)) this.bringServices("ras");
    if (n === "adcs-cert-authority") this.features.add("ad-certificate");
    if (n === "web-server" || n === "routing") {
      this.features.add("web-server");
      this.mkdir("C:\\inetpub\\wwwroot", true);
      if (!this.find("website", "Default Web Site")) {
        this.put("website", "Default Web Site", { PhysicalPath: "C:\\inetpub\\wwwroot", State: "Started" }, true);
        this.put("webbinding", "Default Web Site/http/80/", { Name: "Default Web Site", Protocol: "http", Port: 80, HostHeader: "" }, true);
      }
      for (const a of ["DefaultAppPool"]) this.put("webapppool", a, {}, true);
    }
    return fresh;
  }
  removeFeature(name: string) {
    this.installed.delete(name.toLowerCase());
    this.features.delete(name.toLowerCase());
  }

  // ── 이름이 있는 대상 ──────────────────────────────────────

  all = (noun: string): Entry[] => [...(this.store.get(noun)?.values() ?? [])];
  find = (noun: string, key: string) => this.store.get(noun)?.get(key.toLowerCase());
  put(noun: string, key: string, props: Record<string, Val>, stock = false): Entry {
    const e: Entry = { noun, key, props: new Map(Object.entries(props).map(([name, v]) => [name.toLowerCase(), { name, v }])), stock };
    if (!this.store.has(noun)) this.store.set(noun, new Map());
    this.store.get(noun)!.set(key.toLowerCase(), e);
    return e;
  }
  drop = (e: Entry) => this.store.get(e.noun)!.delete(e.key.toLowerCase());
  set(e: Entry, name: string, v: Val) {
    const k = name.toLowerCase();
    if (v === null) e.props.delete(k);
    else e.props.set(k, { name: e.props.get(k)?.name ?? name, v });
  }
  prop = (e: Entry | undefined, name: string): Val => e?.props.get(name.toLowerCase())?.v ?? null;

  /** 매개변수에서 이 대상의 이름을 만든다 */
  keyFrom(noun: string, c: Call): string {
    const def = NOUNS[noun];
    return def.key.map((k) => c.s(k)).join("/");
  }
  /** 새로 만들기. 같은 이름이 있으면 오류 */
  create(noun: string, c: Call, more: Record<string, Val> = {}, key = this.keyFrom(noun, c)): Obj {
    if (this.find(noun, key)) c.fail(EXISTS[noun]?.(key) ?? `The ${c.def.noun} '${key}' already exists.`, "ResourceExists");
    const props: Record<string, Val> = { ...more };
    for (const [k, v] of c.params()) if (!IGNORED.has(k.toLowerCase()) && !(k in props)) props[k] = v;
    return this.obj(this.put(noun, key, props));
  }
  /** Identity·Name 등으로 하나 찾기 */
  pick(noun: string, c: Call, param?: string): Entry {
    const name = param ? c.s(param) : c.has("Identity") ? c.s("Identity") : this.keyFrom(noun, c);
    const e = this.seek(noun, name);
    if (!e) c.fail(/^ad/.test(noun) ? `Cannot find an object with identity: '${name}' under: '${this.dn()}'.` : `No MSFT_${c.def.noun} objects found with property '${NOUNS[noun].key[0]}' equal to '${name}'.  Verify the value of the property and retry.`, "ObjectNotFound");
    return e;
  }
  seek(noun: string, name: string): Entry | undefined {
    const n = name.toLowerCase();
    return this.find(noun, name) ?? this.all(noun).find((e) => ["name", "samaccountname", "distinguishedname", "displayname"].some((k) => str(this.prop(e, k)).toLowerCase() === n));
  }
  obj(e: Entry): Obj {
    const def = NOUNS[e.noun];
    const props: Record<string, Val> = {};
    for (const { name, v } of e.props.values()) props[name] = v;
    const parts = e.key.split("/");
    def?.key.forEach((k, i) => (props[k] ??= def.key.length === 1 ? e.key : (parts[i] ?? "")));
    return new Obj(def?.label ?? e.noun, props, def?.show, def ? str(props[def.key[0]]) : e.key);
  }

  /** 표에 정의된 대상이면 만들기·바꾸기·지우기·보기, 아니면 실행한 명령으로 기록 */
  generic(c: Call): Val[] {
    const { verb, noun: rawNoun } = c.def;
    const noun = rawNoun.toLowerCase();
    if (!(noun in NOUNS)) {
      if (/^(Get|Test|Find|Show|Measure|Search|Resolve|Compare|Wait|Update|Write|Format|Out|ConvertTo|ConvertFrom)$/.test(verb)) return [new Opaque(`(${c.src.replace(/\s+/g, " ")})`)];
      this.recordCall(c);
      // New-WBPolicy처럼 다음 명령에 넘길 객체는 만든 방법으로 가리킨다
      return /^New$/.test(verb) ? [new Opaque(`(${this.callText(c)})`)] : [];
    }
    switch (verb) {
      case "New": case "Add": case "Register": case "Grant": case "Install": {
        const o = this.create(noun, c);
        return verb === "New" ? [o] : [];
      }
      case "Set": case "Enable": case "Disable": {
        const e = this.pick(noun, c);
        if (verb !== "Set") this.set(e, "Enabled", verb === "Enable");
        const keys = new Set(["identity", "inputobject", ...NOUNS[noun].key.map((k) => k.toLowerCase())]);
        for (const [k, v] of c.params()) if (!keys.has(k.toLowerCase()) && !IGNORED.has(k.toLowerCase())) this.set(e, k, v);
        return [];
      }
      case "Remove": case "Uninstall":
        this.drop(this.pick(noun, c));
        return [];
      case "Start": case "Stop": case "Restart":
        this.set(this.pick(noun, c), "State", verb === "Stop" ? "Stopped" : "Started");
        return [];
      case "Get":
        return this.query(noun, c);
    }
    this.recordCall(c);
    return [];
  }
  query(noun: string, c: Call): Val[] {
    const def = NOUNS[noun];
    let rows = this.all(noun).map((e) => this.obj(e));
    for (const [k, v] of c.params()) {
      if (IGNORED.has(k.toLowerCase()) || /^(filter|properties|searchbase|searchscope|ldapfilter|all|recursive)$/i.test(k)) continue;
      const col = k === "Identity" ? def.key[0] : k;
      rows = rows.filter((r) => list(v).some((x) => like(str(r.get(col)), str(x)) || (k === "Identity" && str(r.get("Name")).toLowerCase() === str(x).toLowerCase()) || (k === "Identity" && str(r.get("DistinguishedName")).toLowerCase() === str(x).toLowerCase())));
    }
    const first = c.params().find(([k]) => k === def.key[0] || k === "Identity" || k === "Name");
    if (!rows.length && first && !/[*?]/.test(plain(first[1]))) c.fail(/^ad/.test(noun) ? `Cannot find an object with identity: '${plain(first[1])}' under: '${this.dn()}'.` : `No MSFT_${c.def.noun} objects found with property '${first[0]}' equal to '${plain(first[1])}'.`, "ObjectNotFound");
    return rows;
  }

  // ── 기록 ──────────────────────────────────────────────────

  record(group: string, text: string): undefined {
    const t = text.trim().replace(/\s+/g, " ");
    this.records.set(`${group}|${t.toLowerCase()}`, { key: `${group}|${t.toLowerCase()}`, group, text: t });
    return undefined;
  }
  callText(c: Call): string {
    const order = c.def.params.map((p) => p.name.toLowerCase());
    const ps = c
      .params()
      .filter(([k]) => !IGNORED.has(k.toLowerCase()))
      .sort(([a], [b]) => order.indexOf(a.toLowerCase()) - order.indexOf(b.toLowerCase()));
    return [c.def.name, ...ps.map(([k, v]) => (v === true ? `-${k}` : `-${k} ${human(k, sorted(k, v))}`))].join(" ");
  }
  recordCall = (c: Call): undefined => this.record(c.def.name, this.callText(c));

  // ── AD ────────────────────────────────────────────────────

  dn = () => (this.domain ? this.domain.name.split(".").map((x) => `DC=${x}`).join(",") : "");
  needDomain(c: Call) {
    if (!this.domain) c.fail("Unable to find a default server with Active Directory Web Services running.", "ResourceUnavailable");
  }
  /** -Path로 준 위치가 실제로 있는지 */
  checkPath(c: Call, path: string) {
    const p = path.toLowerCase();
    const dn = this.dn().toLowerCase();
    if (p === dn || /^cn=(users|computers|builtin|managed service accounts),/.test(p)) return;
    if (!p.endsWith(dn) || !this.find("adorganizationalunit", path)) c.fail("Directory object not found", "ObjectNotFound");
  }

  // ── 네트워크 ──────────────────────────────────────────────

  nic(c: Call): Nic[] {
    const all = this.nics;
    if (c.has("InterfaceIndex")) {
      const hit = all.filter((n) => c.list("InterfaceIndex").includes(String(n.index)));
      if (!hit.length) c.fail(`No MSFT_NetAdapter objects found with property 'InterfaceIndex' equal to '${c.s("InterfaceIndex")}'.`, "ObjectNotFound");
      return hit;
    }
    const names = c.has("InterfaceAlias") ? c.list("InterfaceAlias") : c.list("Name");
    if (!names.length) return all;
    return names.flatMap((n) => {
      const hit = all.filter((a) => like(a.name, n));
      if (!hit.length) c.fail(`No MSFT_NetAdapter objects found with property 'Name' equal to '${n}'.  Verify the value of the property and retry.`, "ObjectNotFound");
      return hit;
    });
  }

  // ── 디스크 ────────────────────────────────────────────────

  addDisk(s: string): string {
    const m = s.match(/([\d.]+)\s*([GMT])/i);
    const n = Math.max(-1, ...this.disks.map((d) => d.n)) + 1;
    this.disks.push({ n, size: Number(m?.[1] ?? 10) * { M: 2 ** 20, G: GB, T: 2 ** 40 }[(m?.[2] ?? "G").toUpperCase() as "G"], style: "RAW", offline: false, parts: [] });
    return `디스크 ${n}`;
  }
  volume = (letter: string) => this.disks.flatMap((d) => d.parts).find((p) => p.letter?.toUpperCase() === letter.replace(/:.*$/, "").toUpperCase());
  freeLetter = () => [..."DEFGHIJKLMNOPQRSTUVWXYZ"].find((l) => !this.volume(l))!;

  // ── 파일 ──────────────────────────────────────────────────

  path(p: string): string {
    let s = p.replace(/\//g, "\\").replace(/^~(?=\\|$)/, "C:\\Users\\Administrator");
    if (!/^([A-Za-z][\w]*:|\\\\)/.test(s)) s = s.startsWith("\\") ? this.cwd.slice(0, 2) + s : `${this.cwd}\\${s}`;
    const unc = s.startsWith("\\\\");
    const out: string[] = [];
    for (const x of s.split("\\")) {
      if (!x || x === ".") continue;
      if (x === "..") {
        if (out.length > 1) out.pop();
      } else out.push(x);
    }
    const r = (unc ? "\\\\" : "") + out.join("\\");
    return /^\w:$/.test(r) ? r + "\\" : r;
  }
  file = (p: string) => this.files.get(p.toLowerCase());
  isDir = (p: string) => p.startsWith("\\\\") || !!this.file(p)?.dir || (/^\w:\\$/.test(p) && !!this.volume(p));
  exists = (p: string) => this.isDir(p) || !!this.file(p);
  mkdir(p: string, stock = false) {
    const parts = p.split("\\").filter(Boolean);
    if (p.startsWith("\\\\")) return void this.files.set(p.toLowerCase(), { path: p, dir: true, content: "", stock });
    if (!stock && !this.volume(parts[0])) throw new PsError(`Cannot find drive. A drive with the name '${parts[0].replace(":", "")}' does not exist.`, "ObjectNotFound");
    for (let i = 1; i <= parts.length; i++) {
      const q = parts.slice(0, i).join("\\") + (i === 1 ? "\\" : "");
      if (!this.file(q)) this.files.set(q.toLowerCase(), { path: q, dir: true, content: "", stock });
    }
  }
  read = (p: string): string | null => {
    const f = this.file(p);
    return f && !f.dir ? f.content : null;
  };
  write(p: string, content: string, append = false, stock = false) {
    const dir = p.replace(/\\[^\\]*$/, "") + (/^\w:\\[^\\]*$/.test(p) ? "\\" : "");
    if (!stock && !this.isDir(dir)) throw new PsError(`Could not find a part of the path '${p}'.`, "ObjectNotFound");
    if (stock) this.mkdir(dir, true);
    const old = this.file(p);
    this.files.set(p.toLowerCase(), { path: old?.path ?? p, dir: false, content: append ? (old?.content ?? "") + content : content, stock: old?.stock ?? stock });
  }
  children = (p: string) => {
    const base = p.toLowerCase().replace(/\\$/, "") + "\\";
    return [...this.files.values()].filter((f) => f.path.toLowerCase().startsWith(base) && f.path.length > base.length && !f.path.slice(base.length).includes("\\"));
  };
  under = (p: string) => [...this.files.values()].filter((f) => f.path.toLowerCase().startsWith(p.toLowerCase().replace(/\\$/, "") + "\\"));

  setReg(path: string, name: string, v: Val) {
    const p = regPath(path);
    this.registry.set(`${p}|${name}`.toLowerCase(), { path: p, name, v });
  }

  reboot() {
    if (this.nextName) this.hostname = this.nextName;
    this.nextName = undefined;
    for (const s of this.services.values()) s.running = s.start === "Automatic" || (s.running && s.start !== "Disabled");
    this.cwd = "C:\\Users\\Administrator";
  }

  // ── 채점 ──────────────────────────────────────────────────

  facts(): Fact[] {
    const out: Fact[] = [];
    const add = (group: string, text: string, exact = "") => out.push({ key: `${group}|${text}`.toLowerCase() + exact, group, text });
    add("컴퓨터", `컴퓨터 이름 ${this.nextName ?? this.hostname}`);
    add("컴퓨터", `시간대 ${this.timezone}`);
    if (this.domain) add("컴퓨터", this.domain.dc ? `도메인 컨트롤러 ${this.domain.name} (${this.domain.netbios})` : `도메인 ${this.domain.name} 가입`);
    for (const f of this.installed) add("역할", this.featureName(f) ?? f);
    this.nics.forEach((n, i) => {
      const g = `네트워크 ${n.name}`;
      add(g, `${i + 1}번 어댑터 이름 ${n.name}`);
      if (!n.up) add(g, "사용 안 함");
      if (n.dhcp) add(g, "자동으로 IP 받기");
      else for (const a of n.addrs) add(g, `-IPAddress ${a.ip} -PrefixLength ${a.prefix}`);
      if (n.gateway) add(g, `-DefaultGateway ${n.gateway}`);
      if (n.dns.length) add(g, `-ServerAddresses ${n.dns.join(", ")}`);
    });
    for (const d of this.disks.filter((x) => x.n)) {
      const g = `디스크 ${d.n}`;
      if (d.style !== "RAW") add(g, `${d.style} 초기화`);
      if (d.offline) add(g, "오프라인");
      for (const p of d.parts) {
        const name = p.letter ? `${p.letter.toUpperCase()}:` : `파티션 ${p.n}`;
        add(g, `${name} ${size(Math.round(p.size / 2 ** 20) * 2 ** 20)}`);
        if (p.fs) add(g, `${name} ${p.fs} 포맷${p.label ? `, 레이블 ${p.label}` : ""}`);
      }
    }
    for (const s of this.services.values()) {
      add("서비스", `${s.name} 시작 유형 ${s.start}`);
      add("서비스", `${s.name} ${s.running ? "실행 중" : "중지됨"}`);
    }
    for (const entries of this.store.values())
      for (const e of entries.values()) {
        if (e.noun === "dnsrecord") {
          const v = (k: string) => plain(this.prop(e, k));
          const ttl = v("TimeToLive");
          add(`DNS 레코드 ${v("ZoneName")}`, `${v("HostName")} ${v("RecordType")} ${v("RecordData")}${v("ZoneScope") ? ` (범위 ${v("ZoneScope")})` : ""}${ttl && ttl !== "01:00:00" ? ` TTL ${ttl}` : ""}`);
          continue;
        }
        const def = NOUNS[e.noun];
        const label = def?.label ?? OTHER[e.noun] ?? e.noun;
        const group = `${label} ${e.key}`;
        if (e.stock) add(label, `${e.key} (기본)`);
        else if (e.noun !== "dhcpoption") add(label, group);
        const keys = new Set(def?.key.map((k) => k.toLowerCase()));
        for (const [k, { name, v }] of e.props) {
          if (keys.has(k) || HIDDEN.test(k)) continue;
          const t = human(name, sorted(name, v));
          if (DEFAULTS[e.noun]?.[k] === t.toLowerCase() || t === "") continue;
          if (e.stock && this.stockProp(e, k)) continue;
          if (MANY.has(k)) for (const x of list(v)) add(group, `${k === "members" ? "구성원" : `-${name}`} ${plain(x)}`);
          else add(group, v === true ? `-${name} True` : `-${name} ${t}`, v instanceof Secure ? `|${v.plain}` : "");
        }
      }
    for (const r of this.registry.values()) add(`레지스트리 ${r.path}`, `${r.name} = ${plain(r.v)}`);
    for (const f of this.files.values()) {
      if (f.stock && f.dir) continue;
      if (f.dir) add("폴더", f.path);
      else {
        if (!f.stock) add(f.path, `파일 ${f.path}`);
        for (const l of f.content.split("\n")) if (l.trim() && !/^\s*#/.test(l)) add(f.path, l.trim().replace(/\s+/g, " "));
      }
    }
    out.push(...this.records.values());
    return out;
  }
  private stockProp = (e: Entry, k: string) => (e.noun === "website" && k !== "physicalpath") || e.noun === "webbinding" || (/^local|^ad|^gpo/.test(e.noun) && k !== "members" && k !== "accountpassword" && k !== "password");
}
/** 화면에는 나오지만 채점하지 않는 속성 */
const HIDDEN = /^(distinguishedname|state_|id|zonetype_|isreverse|username)$/;
/** 하나씩 나눠 채점하는 목록 */
const MANY = new Set(["members", "fullaccess", "changeaccess", "readaccess", "noaccess"]);
const OTHER: Record<string, string> = { dnsserverzone: "DNS 영역", dhcpoption: "DHCP 옵션" };

/** 실제와 비슷한 "이미 있음" 문구 */
const EXISTS: Record<string, (k: string) => string> = {
  aduser: () => "The specified account already exists",
  adgroup: () => "The specified group already exists",
  adorganizationalunit: () => "An attempt was made to add an object to the directory with a name that is already in use",
  adcomputer: () => "The specified account already exists",
  gpo: (k) => `The command cannot be completed because a GPO with the display name '${k}' already exists in the domain.`,
  smbshare: () => "The name has already been shared.",
  website: (k) => `Cannot add duplicate collection entry of type 'site' with unique key attribute 'name' set to '${k}'`,
  dhcpserverv4scope: (k) => `Failed to add scope ${k}. The specified scope already exists.`,
};
