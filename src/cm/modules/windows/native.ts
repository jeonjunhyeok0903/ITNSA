/** PowerShell 안에서 쓰는 외부 프로그램 (ipconfig, netsh, certutil …) */
import type { Run } from "@/cm/core/repl";
import { dnsFind } from "./handlers";
import type { Ps } from "./runtime";
import type { Win } from "./system";
import { str, text, type Val } from "./value";

interface NativeCall {
  ps: Ps;
  sys: Win;
  name: string;
  args: string[];
  input: Val[] | undefined;
  print: (s: string) => void;
}
type Native = (c: NativeCall) => Run<Val[] | void> | Val[] | void | undefined;

const say = (s: string) => [text(s + "\n")];
/** 조회만 하면 안내만, 설정을 바꾸면 기록 */
const tool =
  (query: RegExp, done = ""): Native =>
  (c) => {
    const line = c.args.join(" ");
    if (query.test(line)) return done ? say(done) : [];
    c.sys.record(c.name, `${c.name} ${line}`);
    return done ? say(done) : [];
  };
const mask = (p: number) => [0, 1, 2, 3].map((i) => 256 - 2 ** (8 - Math.min(8, Math.max(0, p - i * 8)))).join(".");

export const NATIVE: Record<string, Native> = {
  hostname: (c) => say(c.sys.hostname),
  whoami: (c) => say(`${(c.sys.domain?.netbios ?? c.sys.hostname).toLowerCase()}\\administrator`),
  ver: () => say("\nMicrosoft Windows [Version 10.0.26100.1]"),
  winver: () => [],
  systeminfo: (c) => say(`Host Name:                 ${c.sys.hostname}\nOS Name:                   Microsoft Windows Server 2025 Datacenter\nDomain:                    ${c.sys.domain?.name ?? c.sys.workgroup}`),
  tasklist: () => [],
  ipconfig: (c) => {
    if (/release|renew|flushdns|registerdns/i.test(c.args[0] ?? "")) return say("\nWindows IP Configuration\n");
    const all = /all/i.test(c.args[0] ?? "");
    let s = "\nWindows IP Configuration\n\n";
    if (all) s += `   Host Name . . . . . . . . . . . . : ${c.sys.hostname}\n   Primary Dns Suffix  . . . . . . . : ${c.sys.domain?.name ?? ""}\n\n`;
    for (const n of c.sys.nics) {
      s += `\nEthernet adapter ${n.name}:\n\n`;
      if (all) s += `   Physical Address. . . . . . . . . : ${n.mac}\n   DHCP Enabled. . . . . . . . . . . : ${n.dhcp ? "Yes" : "No"}\n`;
      for (const a of n.addrs) s += `   IPv${a.ip.includes(":") ? 6 : 4} Address. . . . . . . . . . . : ${a.ip}\n${a.ip.includes(":") ? "" : `   Subnet Mask . . . . . . . . . . . : ${mask(a.prefix)}\n`}`;
      s += `   Default Gateway . . . . . . . . . : ${n.gateway ?? ""}\n`;
      if (all) s += `   DNS Servers . . . . . . . . . . . : ${n.dns.join("\n                                       ")}\n`;
    }
    return say(s);
  },
  ping: (c) => {
    const h = c.args.find((a) => !/^[-/]/.test(a)) ?? "";
    const ip = /^[\d.]+$/.test(h) ? h : h.toLowerCase() === c.sys.hostname.toLowerCase() || h === "localhost" ? "127.0.0.1" : dnsFind(c, h, "A").map((o) => str(o.get("IPAddress"))).find(Boolean);
    if (!ip) return say(`Ping request could not find host ${h}. Please check the name and try again.`);
    const ok = ip.startsWith("127.") || c.sys.nics.some((n) => n.addrs.some((a) => a.ip === ip));
    return say(`\nPinging ${h} [${ip}] with 32 bytes of data:\n${(ok ? `Reply from ${ip}: bytes=32 time<1ms TTL=128\n` : "Request timed out.\n").repeat(4)}${ok ? "" : "(훈련기에는 상대 장비가 없어서 자기 주소만 응답합니다)"}`);
  },
  tracert: () => [],
  arp: () => [],
  netstat: () => [],
  route: tool(/^print/i, "OK!"),
  nslookup: (c) => {
    const hit = dnsFind(c, c.args[0] ?? "", "A");
    if (!c.args.length) return say("Default Server:  localhost\nAddress:  127.0.0.1");
    if (!hit.length) return say(`Server:  localhost\nAddress:  127.0.0.1\n\n*** localhost can't find ${c.args[0]}: Non-existent domain`);
    return say(`Server:  localhost\nAddress:  127.0.0.1\n\n${hit.map((o) => `Name:    ${str(o.get("Name"))}\nAddress:  ${str(o.get("IPAddress")) || str(o.get("NameHost"))}`).join("\n")}`);
  },
  gpupdate: () => say("Updating policy...\n\nComputer Policy update has completed successfully.\nUser Policy update has completed successfully."),
  gpresult: () => say("RSOP data"),
  shutdown: (c) => {
    if (c.args.some((a) => /^[-/]r$/i.test(a))) {
      c.sys.reboot();
      return say("\n(다시 시작했습니다)");
    }
    return say("(훈련기에서는 전원을 끄지 않습니다)");
  },
  logoff: () => [],
  mkdir: (c) => {
    for (const a of c.args.filter((x) => !x.startsWith("-"))) for (const p of a.split(",")) c.sys.mkdir(c.sys.path(p));
  },
  md: (c) => NATIVE.mkdir(c),
  reg: (c) => {
    const [verb, key] = c.args;
    const at = (k: string) => c.args[c.args.findIndex((a) => a.toLowerCase() === k) + 1];
    if (/^add$/i.test(verb ?? "") && c.args.some((a) => /^\/v$/i.test(a))) {
      const d = at("/d") ?? "";
      c.sys.setReg(key, at("/v"), /^\d+$/.test(d) ? Number(d) : d);
      return say("The operation completed successfully.");
    }
    if (!/^query$/i.test(verb ?? "")) c.sys.record("reg", `reg ${c.args.join(" ")}`);
    return say("The operation completed successfully.");
  },
  tzutil: (c) => {
    if (/^[-/]s$/i.test(c.args[0] ?? "")) c.sys.timezone = c.args[1];
    else return say(c.sys.timezone);
  },
  netsh: tool(/\bshow\b|^$/i, "Ok."),
  netdom: tool(/^query/i, "The command completed successfully."),
  net: tool(/^(user|share|view|localgroup|group|start|use|accounts|statistics)?(\s+\S+)?(\s+\/domain)?$/i, "The command completed successfully."),
  sc: tool(/^query/i, "[SC] SUCCESS"),
  icacls: (c) => {
    if (c.args.length > 1) c.sys.record("NTFS 권한", `icacls ${c.args[0]} ${c.args.slice(1).filter((a) => !/^\/[tcq]$/i.test(a)).join(" ")}${c.args.some((a) => /^\/t$/i.test(a)) ? " /T" : ""}`);
    return say(`processed file: ${c.args[0] ?? ""}\nSuccessfully processed 1 files; Failed processing 0 files`);
  },
  cacls: tool(/^\S*$/),
  takeown: tool(/^$/),
  certutil: tool(/^-?(store|dump|verify|view|\?|urlcache|ping|scroots)\b/i, "CertUtil: command completed successfully."),
  certreq: tool(/^$/, "Certificate retrieved(Issued)"),
  wdsutil: tool(/^[-/]get/i, "The command completed successfully."),
  schtasks: tool(/^\/query/i, "SUCCESS: The scheduled task has successfully been created."),
  powercfg: tool(/^[-/](l|q|list|query)/i),
  dism: tool(/get-/i, "The operation completed successfully."),
  bcdedit: tool(/^$/, "The operation completed successfully."),
  auditpol: tool(/^\/get/i, "The command was successfully executed."),
  dnscmd: tool(/\/(info|enum)/i, "Command completed successfully."),
  dcdiag: () => say("   ......................... passed test Advertising"),
  repadmin: tool(/^\/(show|repl|kcc)/i, "SyncAll terminated with no errors."),
  dcpromo: () => [],
  dsadd: tool(/^$/, "dsadd succeeded"),
  dsmod: tool(/^$/, "dsmod succeeded"),
  dsquery: () => [],
  dsacls: tool(/^\S+$/, "The command completed successfully"),
  setspn: tool(/^-[lqx]/i, "Updated object"),
  ktpass: tool(/^$/),
  klist: () => [],
  nltest: () => say("The command completed successfully"),
  w32tm: tool(/^\/query/i, "The command completed successfully."),
  winrm: tool(/^(get|enumerate|e)\b/i, "WinRM is already set up to receive requests on this computer."),
  fsutil: tool(/query|info/i),
  cipher: tool(/^$/),
  "manage-bde": tool(/^-status/i),
  mklink: tool(/^$/),
  msiexec: tool(/^$/),
  secedit: tool(/^$/, "The task has completed successfully."),
  iisreset: () => say("Attempting stop...\nInternet services successfully stopped\nAttempting start...\nInternet services successfully restarted"),
  appcmd: tool(/^list/i),
  djoin: tool(/^$/, "The operation completed successfully."),
  rasdial: tool(/^$|\/disconnect/i, "Command completed successfully."),
  mstsc: () => [],
  notepad: () => say("(훈련기에서는 메모장 창을 열지 않습니다. Set-Content나 here-string @\" … \"@ 으로 파일을 만드세요)"),
  explorer: () => [],
  cmd: function* (c) {
    const rest = c.args.join(" ").replace(/^\/c\s+/i, "");
    if (!rest) return [];
    c.sys.record("cmd", rest);
    return [];
  },
  powershell: (c) => void c.sys.record("powershell", `powershell ${c.args.join(" ")}`),
  sconfig: () => say("(훈련기는 sconfig 메뉴를 지원하지 않습니다. PowerShell 명령을 쓰세요)"),
  servermanager: () => [],
  /** 대화형 프로그램: 한 줄씩 받아 기록한다 */
  diskpart: function* (c) {
    const i = c.args.findIndex((a) => /^\/s$/i.test(a));
    const take = (l: string) => {
      const s = l.trim().replace(/\s+/g, " ").replace(/^sel\b/i, "select").replace(/^cre\b/i, "create").replace(/\bpar\b/i, "partition").replace(/\bpri\b/i, "primary").replace(/\bvol\b/i, "volume").replace(/^ass?i?g?n?\b/i, "assign");
      if (s && !/^(list|detail|help|\?|rem)\b/i.test(s)) c.sys.record("diskpart", s);
    };
    if (i >= 0) {
      const src = c.sys.read(c.sys.path(c.args[i + 1] ?? ""));
      if (src === null) return say("The script file could not be found.");
      src.split("\n").forEach(take);
      return say("DiskPart successfully completed.");
    }
    c.print("\nMicrosoft DiskPart version 10.0.26100.1\n\nOn computer: " + c.sys.hostname + "\n");
    for (;;) {
      const l = yield* c.ps.ask({ prompt: "\nDISKPART> ", accepts: /^(list|sel|select|create|cre|format|assign|clean|convert|attributes|online|offline|active|exit|extend|shrink|delete|remove|detail|rescan|gpt|set|attach|detach|compact|san|help|\?|rem)\b/i, def: "exit" });
      if (/^\s*exit\b/i.test(l)) return say("\nLeaving DiskPart...");
      if (/^\s*list\s+dis/i.test(l)) c.print(`\n  Disk ###  Status         Size     Free\n  --------  -------------  -------  -------\n${c.sys.disks.map((d) => `  Disk ${d.n}    ${d.offline ? "Offline" : "Online "}        ${Math.round(d.size / 2 ** 30)} GB`).join("\n")}\n`);
      else {
        take(l);
        c.print("\nDiskPart successfully completed the operation.\n");
      }
    }
  },
};
