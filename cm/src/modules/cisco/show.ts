/** show 명령 출력 */
import { child, compareIf, has, renderConfig, valueOf, type Section } from "./config";
import { ipStr, num, type IosDevice } from "./device";

const pad = (s: string | number, n: number) => String(s).padEnd(n);
const ifs = (d: IosDevice) =>
  d.root.children
    .filter((c) => c.mode === "if")
    .map((s) => ({ s, name: s.header.slice(10) }))
    .sort((a, b) => compareIf(a.name, b.name));
export const shortIf = (n: string) =>
  n.replace(/^(GigabitEthernet|FastEthernet|Port-channel|Serial|Loopback|Vlan|Tunnel)/, (t) => ({ GigabitEthernet: "Gi", FastEthernet: "Fa", "Port-channel": "Po", Serial: "Se", Loopback: "Lo", Vlan: "Vl", Tunnel: "Tu" })[t]!);
const isUp = (s: Section) => !has(s, "shutdown");
const isPhysicalSwitchPort = (d: IosDevice, name: string) => d.kind !== "router" && /^(Gig|Fast|Port)/.test(name);
const bits = (mask: string) => num(mask).toString(2).replace(/0/g, "").length;

// ---------- 비밀번호 표시 ----------

const KEY7 = "dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87";
function type7(text: string): string {
  const seed = text.length % 16;
  return String(seed).padStart(2, "0") + [...text].map((c, i) => (c.charCodeAt(0) ^ KEY7.charCodeAt((seed + i) % 53)).toString(16).toUpperCase().padStart(2, "0")).join("");
}
/** 실제 MD5는 아니지만 같은 입력이면 같은 모양이 나오는 가짜 해시 */
function fakeHash(text: string, len: number): string {
  const abc = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let h = 2166136261;
  let out = "";
  for (let i = 0; i < len; i++) {
    for (const c of text + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    out += abc[(h >>> 8) & 63];
  }
  return out;
}
function secretView(d: IosDevice) {
  const enc = has(d.root, "service password-encryption");
  return (line: string) =>
    line
      .replace(/^(enable|username \S+.*?)( algorithm-type (\w+))? secret (?![5-9] )(.+)$/, (_, h, _a, algo, pw) =>
        algo && algo !== "md5" ? `${h} secret ${algo === "scrypt" ? 9 : 8} $${algo === "scrypt" ? 9 : 8}$${fakeHash(pw, 14)}$${fakeHash(pw + "x", 43)}` : `${h} secret 5 $1$${fakeHash(pw, 4)}$${fakeHash(pw, 22)}`,
      )
      .replace(/^((?:enable |username \S+.*?|neighbor \S+ |ppp chap )?password) (?!7 )(.+)$/, (_, h, pw) => (enc ? `${h} 7 ${type7(pw)}` : `${h} ${pw}`));
}

function configText(d: IosDevice, root: Section): string[] {
  const mode = valueOf(d.root, "vtp mode") ?? "server";
  return renderConfig(root, { hideVlans: !["transparent", "off"].includes(mode), secret: secretView(d) });
}

function running(d: IosDevice, root = d.root): string {
  const p = d.profile;
  const body = configText(d, root);
  const head = [`!`, `version ${p.version.match(/^\d+\.\d+/)![0]}`];
  if (!body.some((l) => l.includes("service password-encryption"))) head.push("no service password-encryption");
  const text = [...head, ...body, "!", "end", ""].join("\n");
  return `Building configuration...\n\nCurrent configuration : ${text.length} bytes\n${text}\n`;
}

// ---------- 라우팅 테이블 ----------

interface Route {
  code: string;
  net: string;
  len: number;
  via: string;
}
function routes(d: IosDevice): Route[] {
  const out: Route[] = [];
  const connected: { net: number; len: number }[] = [];
  for (const { s, name } of ifs(d)) {
    if (!isUp(s)) continue;
    for (const l of s.lines.filter((x) => /^ip address \d/.test(x.text))) {
      const [, , ip, mask] = l.text.split(" ");
      const net = (num(ip) & num(mask)) >>> 0;
      connected.push({ net, len: bits(mask) });
      out.push({ code: "C", net: ipStr(net), len: bits(mask), via: `is directly connected, ${name}` });
      if (bits(mask) < 32) out.push({ code: "L", net: ip, len: 32, via: `is directly connected, ${name}` });
    }
  }
  const best = new Map<string, { ad: number; r: Route }[]>();
  for (const l of d.root.lines.filter((x) => /^ip route \d/.test(x.text))) {
    const t = l.text.split(" ").slice(2);
    const [ip, mask, hop, ...rest] = t;
    const viaIf = !/^\d/.test(hop);
    const gw = viaIf && /^\d+\./.test(rest[0] ?? "") ? rest.shift()! : viaIf ? "" : hop;
    const reachable = viaIf ? hop.startsWith("Null") || (d.interface(hop) && isUp(d.interface(hop)!)) : connected.some((c) => ((num(gw) & (c.len ? (-1 << (32 - c.len)) >>> 0 : 0)) >>> 0) === c.net);
    if (!reachable) continue;
    const ad = /^\d+$/.test(rest[0] ?? "") ? +rest[0] : 1;
    const key = `${ip}/${bits(mask)}`;
    const r = { code: ip === "0.0.0.0" ? "S*" : "S", net: ip, len: bits(mask), via: viaIf && !gw ? `is directly connected, ${hop}` : `[${ad}/0] via ${gw}${viaIf ? `, ${hop}` : ""}` };
    best.set(key, [...(best.get(key) ?? []), { ad, r }]);
  }
  for (const list of best.values()) {
    const min = Math.min(...list.map((x) => x.ad));
    out.push(...list.filter((x) => x.ad === min).map((x) => x.r));
  }
  return out.sort((a, b) => num(a.net) - num(b.net) || a.len - b.len);
}

function ipRoute(d: IosDevice, filter?: string): string {
  if (d.kind === "l2switch") return "% Invalid input detected\n";
  if (d.kind === "l3switch" && !has(d.root, "ip routing")) {
    const gw = valueOf(d.root, "ip default-gateway");
    return `Default gateway is ${gw ?? "not set"}\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty\n`;
  }
  const all = routes(d).filter((r) => !filter || (filter === "connected" ? "CL".includes(r.code) : filter === "static" ? r.code.startsWith("S") : false));
  const def = routes(d).find((r) => r.code === "S*");
  const gw = def?.via.match(/via ([\d.]+)/)?.[1];
  const head = filter
    ? ""
    : `Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP\n       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area\n       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2\n       E1 - OSPF external type 1, E2 - OSPF external type 2\n       i - IS-IS, * - candidate default, U - per-user static route\n\nGateway of last resort is ${def ? `${gw ?? "0.0.0.0"} to network 0.0.0.0` : "not set"}\n\n`;
  return head + all.map((r) => `${pad(r.code, 9)}${r.net}/${r.len} ${r.via}`).join("\n") + (all.length ? "\n" : "");
}

// ---------- 스위치 ----------

const accessPorts = (d: IosDevice, vlan: number) =>
  ifs(d)
    .filter(({ s, name }) => isPhysicalSwitchPort(d, name) && !has(s, "no switchport") && valueOf(s, "switchport mode") !== "trunk" && !valueOf(s, "channel-group"))
    .filter(({ s }) => +(valueOf(s, "switchport access vlan") ?? 1) === vlan)
    .map(({ name }) => shortIf(name));

function vlanBrief(d: IosDevice): string {
  const rows = ["", "VLAN Name                             Status    Ports", "---- -------------------------------- --------- -------------------------------"];
  for (const v of [...d.vlans(), { id: 1002, name: "fddi-default" }, { id: 1003, name: "token-ring-default" }, { id: 1004, name: "fddinet-default" }, { id: 1005, name: "trnet-default" }]) {
    const ports = v.id >= 1002 && v.id <= 1005 ? [] : accessPorts(d, v.id);
    const chunks: string[] = [];
    for (let i = 0; i < ports.length; i += 4) chunks.push(ports.slice(i, i + 4).join(", "));
    rows.push(`${pad(v.id, 4)} ${pad(v.name, 32)} ${pad(v.id >= 1002 && v.id <= 1005 ? "act/unsup" : "active", 9)} ${chunks[0] ?? ""}`.trimEnd());
    for (const c of chunks.slice(1)) rows.push(" ".repeat(48) + c);
  }
  return rows.join("\n") + "\n";
}

function trunks(d: IosDevice): string {
  const list = ifs(d).filter(({ s }) => isUp(s) && valueOf(s, "switchport mode") === "trunk" && !valueOf(s, "channel-group"));
  if (!list.length) return "";
  const t = (title: string, f: (s: Section) => string) => [`\nPort        ${title}`, ...list.map(({ s, name }) => `${pad(shortIf(name), 12)}${f(s)}`)].join("\n");
  const known = d.vlans().map((v) => v.id).join(",");
  return (
    [
      "Port        Mode             Encapsulation  Status        Native vlan",
      ...list.map(({ s, name }) => `${pad(shortIf(name), 12)}${pad("on", 17)}${pad("802.1q", 15)}${pad("trunking", 14)}${valueOf(s, "switchport trunk native vlan") ?? 1}`),
    ].join("\n") +
    "\n" + t("Vlans allowed on trunk", (s) => valueOf(s, "switchport trunk allowed vlan") ?? "1-4094") +
    "\n" + t("Vlans allowed and active in management domain", (s) => (valueOf(s, "switchport trunk allowed vlan") ? `${valueOf(s, "switchport trunk allowed vlan")}` : known)) + "\n"
  );
}

function etherchannel(d: IosDevice): string {
  const groups = new Map<string, { mode: string; ports: string[] }>();
  for (const { s, name } of ifs(d)) {
    const v = valueOf(s, "channel-group")?.split(" ");
    if (!v) continue;
    const g = groups.get(v[0]) ?? { mode: v[2], ports: [] };
    g.ports.push(`${shortIf(name)}(${isUp(s) ? "P" : "D"})`);
    groups.set(v[0], g);
  }
  const proto = (m: string) => (m === "active" || m === "passive" ? "LACP" : m === "on" ? "-" : "PAgP");
  const rows = [...groups].map(([n, g]) => {
    const po = d.interface(`Port-channel${n}`);
    return `${pad(n, 7)}${pad(`Po${n}(${po && has(po, "no switchport") ? "R" : "S"}U)`, 14)}${pad(proto(g.mode), 12)}${g.ports.join(" ")}`;
  });
  return `Flags:  D - down        P - bundled in port-channel\n        I - stand-alone s - suspended\n        R - Layer3      S - Layer2\n        U - in use      f - failed to allocate aggregator\n\nNumber of channel-groups in use: ${groups.size}\nNumber of aggregators:           ${groups.size}\n\nGroup  Port-channel  Protocol    Ports\n------+-------------+-----------+-----------------------------------------------\n${rows.join("\n")}${rows.length ? "\n" : ""}`;
}

function vtpStatus(d: IosDevice): string {
  const v = (k: string) => valueOf(d.root, `vtp ${k}`);
  const mode = v("mode") ?? "server";
  return `VTP Version capable             : 1 to ${d.profile.platform === "cml" ? 3 : 2}\nVTP version running             : ${v("version") ?? 1}\nVTP Domain Name                 : ${v("domain") ?? ""}\nVTP Pruning Mode                : ${has(d.root, "vtp pruning") ? "Enabled" : "Disabled"}\nVTP Operating Mode              : ${mode[0].toUpperCase() + mode.slice(1)}\nMaximum VLANs supported locally : 255\nNumber of existing VLANs        : ${d.vlans().length + 4}\nConfiguration Revision          : ${mode === "transparent" ? 0 : d.vlans().length - 1}\n`;
}

// ---------- 기타 ----------

function ipIntBrief(d: IosDevice): string {
  const rows = ["Interface              IP-Address      OK? Method Status                Protocol"];
  for (const { s, name } of ifs(d)) {
    const ip = s.lines.find((l) => /^ip address \d/.test(l.text) && !l.text.endsWith("secondary"))?.text.split(" ")[2];
    const dhcp = has(s, "ip address dhcp");
    const base = name.includes(".") ? d.interface(name.split(".")[0]) : undefined;
    const up = isUp(s) && (!base || isUp(base));
    rows.push(`${pad(name, 22)} ${pad(ip ?? "unassigned", 15)} YES ${pad(dhcp ? "DHCP" : ip ? "manual" : "unset", 6)} ${pad(up ? "up" : "administratively down", 21)} ${up ? "up" : "down"}`);
  }
  return rows.join("\n") + "\n";
}

function ip6IntBrief(d: IosDevice): string {
  return ifs(d)
    .map(({ s, name }) => {
      const list = s.lines.filter((l) => /^ipv6 address .*:/.test(l.text)).map((l) => l.text.split(" ")[2].split("/")[0]);
      const on = list.length || has(s, "ipv6 enable");
      return `${pad(name, 27)}[${isUp(s) ? "up/up" : "administratively down/down"}]\n${on ? ["FE80::5054:FF:FE12:1", ...list].map((a) => `    ${a}`).join("\n") : "    unassigned"}`;
    })
    .join("\n") + "\n";
}

function accessLists(d: IosDevice, only?: string): string {
  return d.root.children
    .filter((c) => c.mode.startsWith("nacl-") && (!only || c.header.endsWith(` ${only}`)))
    .map((c) => {
      const [, , type, name] = c.header.split(" ");
      const view = (t: string) => t.replace(/^(\d+ (?:permit|deny)) host (\S+)$/, type === "standard" ? "$1 $2" : "$&");
      return [`${type[0].toUpperCase() + type.slice(1)} IP access list ${name}`, ...c.lines.filter((l) => !l.text.includes(" remark ")).map((l) => `    ${view(l.text)}`)].join("\n");
    })
    .join("\n") + "\n";
}

function protocols(d: IosDevice): string {
  const out = d.root.children
    .filter((c) => /^router /.test(c.header))
    .map((c) => {
      const [, proto, id = ""] = c.header.split(" ");
      const nets = c.lines.filter((l) => l.text.startsWith("network ")).map((l) => `    ${l.text.slice(8)}`);
      const pas = c.lines.filter((l) => l.text.startsWith("passive-interface")).map((l) => `    ${l.text.slice(18)}`);
      return `Routing Protocol is "${proto} ${id}"`.replace(' "', ' "') + `\n  Router ID ${valueOf(c, "router-id") ?? valueOf(c, "eigrp router-id") ?? valueOf(c, "bgp router-id") ?? "(자동)"}\n  Routing for Networks:\n${nets.join("\n")}${pas.length ? `\n  Passive Interface(s):\n${pas.join("\n")}` : ""}\n`;
    });
  return out.join("\n") || "*** IP Routing is NSF aware ***\n";
}

function standby(d: IosDevice): string {
  const rows = ["                     P indicates configured to preempt.", "                     |", "Interface   Grp  Pri P State   Active          Standby         Virtual IP"];
  for (const { s, name } of ifs(d)) {
    const groups = new Set(s.lines.filter((l) => /^standby (\d+ )?ip\b/.test(l.text)).map((l) => l.text.match(/^standby (?:(\d+) )?/)![1] ?? "0"));
    for (const g of groups) {
      const v = (k: string) => valueOf(s, `standby ${g} ${k}`) ?? (g === "0" ? valueOf(s, `standby ${k}`) : undefined);
      const pre = s.lines.some((l) => l.text.startsWith(`standby ${g} preempt`));
      rows.push(`${pad(shortIf(name), 11)} ${pad(g, 4)} ${pad(v("priority") ?? 100, 3)} ${pre ? "P" : " "} ${pad(isUp(s) ? "Active" : "Init", 7)} ${pad(isUp(s) ? "local" : "unknown", 15)} ${pad("unknown", 15)} ${v("ip") ?? ""}`);
    }
  }
  return rows.join("\n") + "\n";
}

const now = (d: IosDevice) => {
  const t = new Date(Date.now() + d.clockOffset);
  const [zone, h = "0", m = "0"] = (valueOf(d.root, "clock timezone") ?? "UTC 0").split(" ");
  const z = new Date(t.getTime() + (+h * 60 + +m) * 60000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `*${p(z.getUTCHours())}:${p(z.getUTCMinutes())}:${p(z.getUTCSeconds())}.${String(z.getUTCMilliseconds()).padStart(3, "0")} ${zone} ${z.toUTCString().slice(0, 3)} ${z.toUTCString().slice(8, 11)} ${z.getUTCDate()} ${z.getUTCFullYear()}`;
};

function version(d: IosDevice): string {
  const p = d.profile;
  const min = Math.floor((Date.now() - d.startedAt) / 60000);
  return `Cisco IOS Software, ${p.model} Software (${p.image}), Version ${p.version}, RELEASE SOFTWARE\nTechnical Support: http://www.cisco.com/techsupport\n\nROM: Bootstrap program is ${p.model}\n\n${d.hostname} uptime is ${min} minutes\nSystem returned to ROM by reload\n\nCisco ${p.model} (CM 시뮬레이터) with 524288K/65536K bytes of memory.\n${p.physical.filter((i) => i.startsWith("G")).length} Gigabit Ethernet interfaces\n${p.physical.filter((i) => i.startsWith("F")).length ? `${p.physical.filter((i) => i.startsWith("F")).length} FastEthernet interfaces\n` : ""}\nConfiguration register is ${valueOf(d.root, "config-register") ?? "0x2102"}\n`;
}

function interfaces(d: IosDevice, only?: string): string {
  return ifs(d)
    .filter(({ name }) => !only || name === only)
    .map(({ s, name }) => {
      const ip = valueOf(s, "ip address")?.split(" ");
      const desc = valueOf(s, "description");
      return `${name} is ${isUp(s) ? "up" : "administratively down"}, line protocol is ${isUp(s) ? "up (connected)" : "down"}\n  Hardware is ${name.replace(/[\d/.]+$/, "")}${desc ? `\n  Description: ${desc}` : ""}${ip?.[1] ? `\n  Internet address is ${ip[0]}/${bits(ip[1])}` : ""}\n  MTU ${valueOf(s, "mtu") ?? 1500} bytes, BW ${valueOf(s, "bandwidth") ?? (name.startsWith("F") ? 100000 : 1000000)} Kbit/sec, DLY ${valueOf(s, "delay") ?? 10} usec\n`;
    })
    .join("");
}

function ifStatus(d: IosDevice): string {
  return ["Port      Name               Status       Vlan       Duplex  Speed Type"]
    .concat(
      ifs(d)
        .filter(({ name }) => isPhysicalSwitchPort(d, name))
        .map(({ s, name }) => {
          const vlan = has(s, "no switchport") ? "routed" : valueOf(s, "switchport mode") === "trunk" ? "trunk" : (valueOf(s, "switchport access vlan") ?? "1");
          return `${pad(shortIf(name), 9)} ${pad((valueOf(s, "description") ?? "").slice(0, 18), 18)} ${pad(isUp(s) ? "connected" : "disabled", 12)} ${pad(vlan, 10)} auto    auto  10/100/1000BaseTX`;
        }),
    )
    .join("\n") + "\n";
}

const lines = (d: IosDevice, re: RegExp) => d.root.lines.filter((l) => re.test(l.text)).map((l) => l.text).join("\n") + "\n";
const sections = (d: IosDevice, re: RegExp) =>
  configText(d, { ...d.root, lines: [], children: d.root.children.filter((c) => re.test(c.header)) }).filter((l) => l !== "!").join("\n") + "\n";

const EMPTY = "(시뮬레이터: 연결된 상대 장비가 없어 표시할 내용이 없습니다)\n";

export function runShow(d: IosDevice, toks: string[]): string {
  const t = toks.slice(1);
  const cmd = t.join(" ");
  const starts = (s: string) => cmd === s || cmd.startsWith(s + " ");
  if (starts("running-config interface")) {
    const s = child(d.root, `interface ${t[2]}`);
    if (!s) return "% Interface not found\n";
    return `Building configuration...\n\nCurrent configuration : 100 bytes\n!\n${configText(d, { ...d.root, lines: [], children: [s] }).filter((l) => l !== "!").join("\n")}\nend\n\n`;
  }
  if (starts("running-config")) return running(d);
  if (starts("startup-config")) return d.startup ? running(d, d.startup).replace(/^Building.*\n\nCurrent configuration : (\d+) bytes/, "Using $1 out of 262136 bytes") : "startup-config is not present\n";
  if (starts("ip interface brief")) return ipIntBrief(d);
  if (starts("ipv6 interface brief")) return ip6IntBrief(d);
  if (starts("ip interface")) return interfaces(d, t[2]);
  if (starts("ip route")) return ipRoute(d, t[2]);
  if (starts("interfaces trunk") || /^interfaces \S+ trunk/.test(cmd)) return trunks(d);
  if (starts("interfaces status")) return ifStatus(d);
  if (/switchport$/.test(cmd))
    return ifs(d)
      .filter(({ name }) => isPhysicalSwitchPort(d, name) && (t[1] === "switchport" || t[1] === name))
      .map(({ s, name }) => `Name: ${shortIf(name)}\nSwitchport: ${has(s, "no switchport") ? "Disabled" : "Enabled"}\nAdministrative Mode: ${valueOf(s, "switchport mode") ?? "dynamic auto"}\nAccess Mode VLAN: ${valueOf(s, "switchport access vlan") ?? 1}\nTrunking Native Mode VLAN: ${valueOf(s, "switchport trunk native vlan") ?? 1}\nVoice VLAN: ${valueOf(s, "switchport voice vlan") ?? "none"}\nTrunking VLANs Enabled: ${valueOf(s, "switchport trunk allowed vlan") ?? "ALL"}\n`)
      .join("\n");
  if (starts("interfaces")) return interfaces(d, t[1]);
  if (starts("vlan")) return vlanBrief(d);
  if (starts("etherchannel")) return etherchannel(d);
  if (starts("vtp password")) return `VTP Password: ${valueOf(d.root, "vtp password") ?? "(not configured)"}\n`;
  if (starts("vtp")) return vtpStatus(d);
  if (starts("version") || starts("inventory")) return version(d);
  if (starts("clock")) return now(d) + "\n";
  if (starts("history")) return d.history.slice(-20).map((h) => `  ${h}`).join("\n") + "\n";
  if (starts("privilege")) return `Current privilege level is ${d.level === "priv" ? 15 : 1}\n`;
  if (starts("users")) return "    Line       User       Host(s)              Idle       Location\n*  0 con 0                idle                 00:00:00\n";
  if (starts("access-lists")) return accessLists(d, t[1]);
  if (starts("ip access-lists")) return accessLists(d, t[2]);
  if (starts("ip protocols")) return protocols(d);
  if (starts("standby")) return standby(d);
  if (starts("ip ssh")) {
    const v = valueOf(d.root, "ip ssh version");
    return d.rsa
      ? `SSH Enabled - version ${v === "2" ? "2.0" : "1.99"}\nAuthentication timeout: ${valueOf(d.root, "ip ssh time-out") ?? 120} secs; Authentication retries: ${valueOf(d.root, "ip ssh authentication-retries") ?? 3}\n`
      : `SSH Disabled - version ${v === "2" ? "2.0" : "1.99"}\n%Please create RSA keys to enable SSH (and of atleast 768 bits for SSH v2).\n`;
  }
  if (starts("crypto key")) return d.rsa ? `% Key pair was generated\nKey name: ${d.hostname}.${valueOf(d.root, "ip domain-name") ?? ""}\n Usage: General Purpose Key (${d.rsa} bits)\n` : "";
  if (starts("crypto isakmp policy")) return sections(d, /^crypto isakmp policy/);
  if (starts("crypto ipsec transform-set")) return sections(d, /^crypto ipsec transform-set/);
  if (starts("crypto map")) return sections(d, /^crypto map/);
  if (starts("ip dhcp pool")) return sections(d, /^ip dhcp pool/);
  if (starts("ip nat statistics")) return lines(d, /^ip nat/);
  if (starts("route-map")) return sections(d, /^route-map/);
  if (starts("ip prefix-list")) return lines(d, /^ip prefix-list/);
  if (starts("zone-pair")) return sections(d, /^zone-pair/);
  if (starts("zone")) return sections(d, /^zone /);
  if (starts("policy-map")) return sections(d, /^policy-map/);
  if (starts("track")) return sections(d, /^track/);
  if (starts("ip ospf interface") || cmd === "ip ospf") return sections(d, /^router ospf/) + EMPTY;
  if (starts("ntp associations")) return lines(d, /^ntp (server|peer|master)/);
  if (starts("ntp status")) return "Clock is unsynchronized, stratum 16, no reference clock\n";
  if (starts("ip dhcp snooping")) return lines(d, /^(no )?ip dhcp snooping/);
  if (starts("logging") || starts("snmp")) return lines(d, starts("snmp") ? /^snmp/ : /^(no )?logging/);
  if (starts("spanning-tree")) return `Switch is in ${valueOf(d.root, "spanning-tree mode") ?? "pvst"} mode\n${lines(d, /^(no )?spanning-tree vlan/)}`;
  if (starts("port-security"))
    return `Secure Port  MaxSecureAddr  Violation Action\n${ifs(d).filter(({ s }) => has(s, "switchport port-security")).map(({ s, name }) => `${pad(shortIf(name), 13)}${pad(valueOf(s, "switchport port-security maximum") ?? 1, 15)}${valueOf(s, "switchport port-security violation") ?? "shutdown"}`).join("\n")}\n`;
  if (starts("telephony-service")) return sections(d, /^telephony/);
  if (starts("ephone")) return sections(d, /^ephone /);
  if (starts("flash:")) return `Directory of flash:/\n\n    1  -rw-    57844672          <no date>  ${d.profile.image.toLowerCase()}.bin\n\n255744000 bytes total\n`;
  return EMPTY;
}
