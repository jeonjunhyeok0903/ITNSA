/** 시스템 관리 명령: 패키지, 서비스, 사용자, 네트워크, 방화벽 */
import { PACKAGES } from "./packages";
import { globRe, type Cmd, type Ctx, type Run } from "./shell";
import type { Iface, Unit, User } from "./system";
import { basename } from "./vfs";

// ── apt / dpkg ────────────────────────────────────────────────

const apt: Cmd = function* (c) {
  const flags = c.args.filter((a) => a.startsWith("-"));
  const [op, ...names] = c.args.filter((a) => !a.startsWith("-"));
  const yes = flags.some((f) => /^-\w*y|^--yes$|^--assume-yes$/.test(f));
  const S = c.sys;
  switch (op) {
    case "update":
      c.line("Hit:1 http://deb.debian.org/debian trixie InRelease\nHit:2 http://security.debian.org/debian-security trixie-security InRelease\nReading package lists... Done\nBuilding dependency tree... Done\nAll packages are up to date.");
      return 0;
    case "upgrade":
    case "full-upgrade":
    case "dist-upgrade":
      c.line("Reading package lists... Done\nCalculating upgrade... Done\n0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.");
      return 0;
    case "install":
    case "reinstall": {
      const debs = names.filter((n) => n.includes("/"));
      const want = [...new Set(names.filter((n) => !n.includes("/")).flatMap((n) => (/[*]/.test(n) ? Object.keys(PACKAGES).filter((p) => globRe(n).test(p)) : [n.replace(/[=/].*$/, "").replace(/:amd64$/, "")])))];
      c.line("Reading package lists... Done\nBuilding dependency tree... Done\nReading state information... Done");
      for (const d of debs) {
        if (!c.fs.exists(c.path(d))) return c.raw(`E: Unsupported file ${d} given on commandline`, 100);
        S.extra.pkgs.add(basename(d).replace(/_.*|\.deb$/g, ""));
        want.push(basename(d).replace(/_.*|\.deb$/g, ""));
      }
      const unknown = want.filter((n) => !S.known(n));
      if (unknown.length) {
        for (const n of unknown) c.raw(`E: Unable to locate package ${n}`);
        return 100;
      }
      for (const n of want) if (S.installed.has(n)) c.line(`${n} is already the newest version (${PACKAGES[n]?.v ?? "1.0"}).`);
      const plan = S.plan(want);
      if (plan.length) {
        c.line(`The following NEW packages will be installed:\n  ${plan.sort().join(" ")}\n0 upgraded, ${plan.length} newly installed, 0 to remove and 0 not upgraded.`);
        if (!yes && plan.length > want.length) {
          const a = yield* c.ask({ prompt: "Do you want to continue? [Y/n] ", accepts: /^(y|n|yes|no)?$/i, def: "y" });
          if (/^n/i.test(a)) return c.raw("Abort.");
        }
        for (const n of plan) c.line(`Setting up ${n} (${PACKAGES[n]?.v ?? "1.0"}) ...`);
        for (const n of plan) for (const u of PACKAGES[n]?.units ?? []) if (!u.off) c.line(`Created symlink '/etc/systemd/system/multi-user.target.wants/${u.name}.service' → '/usr/lib/systemd/system/${u.name}.service'.`);
      } else c.line("0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.");
      for (const n of want) S.install(n);
      return 0;
    }
    case "remove":
    case "purge":
    case "autoremove":
      for (const n of names) {
        if (!S.installed.has(n)) c.line(`Package '${n}' is not installed, so not removed`);
        else {
          S.remove(n, op === "purge" || flags.includes("--purge"));
          c.line(`Removing ${n} ...`);
        }
      }
      return 0;
    case "search":
    case "show":
    case "policy":
    case "list": {
      const hit = Object.keys(PACKAGES).filter((p) => (op === "list" && flags.includes("--installed") ? S.installed.has(p) : names.some((n) => (op === "search" ? p.includes(n) : globRe(n).test(p)))));
      for (const p of hit) c.line(`${p}/stable ${PACKAGES[p].v ?? "1.0"} amd64${S.installed.has(p) ? " [installed]" : ""}`);
      return hit.length ? 0 : c.raw(`N: Unable to locate package ${names[0] ?? ""}`, 100);
    }
    case "clean":
    case "autoclean":
      return 0;
  }
  return c.raw(op ? `E: Invalid operation ${op}` : "Usage: apt [options] command", 100);
};

const dpkg: Cmd = (c) => {
  const S = c.sys;
  if (c.args[0] === "-l" || c.args[0] === "--list") {
    const hit = [...S.installed].filter((p) => !c.args[1] || globRe(c.args[1]).test(p)).sort();
    if (!hit.length) return c.raw(`dpkg-query: no packages found matching ${c.args[1]}`);
    c.line("||/ Name                          Version               Architecture Description\n+++-=============================-=====================-============-===========");
    for (const p of hit) c.line(`ii  ${p.padEnd(29)} ${(PACKAGES[p]?.v ?? "1.0").padEnd(21)} amd64`);
    return 0;
  }
  if (c.args[0] === "-i") {
    for (const f of c.args.slice(1)) {
      if (!c.fs.exists(c.path(f))) return c.raw(`dpkg: error: cannot access archive '${f}': No such file or directory`, 2);
      const n = basename(f).replace(/_.*|\.deb$/g, "");
      S.extra.pkgs.add(n);
      S.install(n);
      c.line(`Setting up ${n} ...`);
    }
    return 0;
  }
  if (c.args[0] === "-L") {
    for (const f of Object.keys(PACKAGES[c.args[1]]?.files ?? {})) c.line(f);
    return 0;
  }
  if (c.args[0] === "-r" || c.args[0] === "-P") {
    c.args.slice(1).forEach((p) => S.remove(p, c.args[0] === "-P"));
    return 0;
  }
  if (c.args[0] === "-s") return S.installed.has(c.args[1]) ? (c.line(`Package: ${c.args[1]}\nStatus: install ok installed`), 0) : c.raw(`dpkg-query: package '${c.args[1]}' is not installed and no information is available`);
  return c.raw("dpkg: error: need an action option", 2);
};

// ── systemctl ─────────────────────────────────────────────────

const unitFile = (n: string) => (/\.(socket|timer|target|mount)$/.test(n) ? n : `${n}.service`);
const missing = (c: Ctx, verb: string, n: string) => c.raw(/^(start|restart|reload|stop)/.test(verb) ? `Failed to ${verb} ${unitFile(n)}: Unit ${unitFile(n)} not found.` : `Unit ${unitFile(n)} could not be found.`, verb === "status" ? 4 : 5);

function startUnit(c: Ctx, u: Unit, verb: string): number {
  if (u.masked) return c.raw(`Failed to ${verb} ${unitFile(u.def.name)}: Unit ${unitFile(u.def.name)} is masked.`);
  const why = c.sys.start(u);
  if (why) return c.raw(`Job for ${unitFile(u.def.name)} failed because the control process exited with error code.\nSee "systemctl status ${unitFile(u.def.name)}" and "journalctl -xeu ${unitFile(u.def.name)}" for details.`);
  return 0;
}
const status = (c: Ctx, u: Unit) => {
  const state = u.failed ? "failed (Result: exit-code)" : u.active ? "active (running)" : "inactive (dead)";
  c.line(`${u.failed ? "×" : u.active ? "●" : "○"} ${unitFile(u.def.name)} - ${u.def.desc}\n     Loaded: loaded (/usr/lib/systemd/system/${unitFile(u.def.name)}; ${u.masked ? "masked" : u.enabled ? "enabled" : "disabled"}; preset: enabled)\n     Active: ${state}`);
  if (u.failed) c.line(`\n${u.failed.split("\n").map((l) => `${c.sys.hostname} ${u.def.name}[1234]: ${l}`).join("\n")}`);
  else if (u.active && u.loaded !== c.sys.fingerprint(u)) c.line(`\n(훈련기 안내) 설정 파일이 바뀌었지만 아직 재시작하지 않았습니다.`);
  return u.active ? 0 : 3;
};

const systemctl: Cmd = (c) => {
  const now = c.args.includes("--now");
  const [verb = "list-units", ...names] = c.args.filter((a) => !a.startsWith("-"));
  const S = c.sys;
  if (verb === "daemon-reload" || verb === "daemon-reexec" || verb === "reset-failed") return 0;
  if (verb === "list-units" || verb === "list-unit-files") {
    for (const u of [...S.units.values()].filter((x) => !x.def.name.endsWith("@"))) c.line(`  ${unitFile(u.def.name).padEnd(34)} loaded ${u.failed ? "failed" : u.active ? "active running" : "inactive dead"}  ${verb === "list-unit-files" ? (u.enabled ? "enabled" : "disabled") : u.def.desc}`);
    return 0;
  }
  if (verb === "reboot") {
    S.reboot();
    c.line("\f");
    return 0;
  }
  if (verb === "set-default" || verb === "isolate" || verb === "edit") {
    S.record(c);
    return 0;
  }
  if (verb === "get-default") return void c.line("multi-user.target");
  if (verb === "poweroff") return void c.line("훈련기에서는 전원을 끄지 않습니다.");
  if (!names.length) return c.raw("Too few arguments.");
  let s = 0;
  for (const n of names) {
    const u = S.unit(n);
    if (!u) {
      s = /^(enable|disable|mask|unmask)$/.test(verb) ? c.raw(`Failed to ${verb} unit: Unit ${unitFile(n)} does not exist`) : missing(c, verb, n);
      continue;
    }
    const name = unitFile(u.def.name);
    switch (verb) {
      case "start":
        if (!u.active) s = startUnit(c, u, verb) || s;
        break;
      case "restart":
      case "reload":
      case "try-restart":
      case "reload-or-restart":
        if (verb === "reload" && !u.active) s = c.raw(`${name} is not active, cannot reload.`);
        else s = startUnit(c, u, verb) || s;
        break;
      case "stop":
        u.active = false;
        break;
      case "enable":
        if (u.masked) s = c.raw(`Failed to enable unit: Unit ${name} is masked`);
        else {
          if (!u.enabled) c.line(`Created symlink '/etc/systemd/system/multi-user.target.wants/${name}' → '/usr/lib/systemd/system/${name}'.`);
          u.enabled = true;
          if (now && !u.active) s = startUnit(c, u, "start") || s;
        }
        break;
      case "disable":
        if (u.enabled) c.line(`Removed '/etc/systemd/system/multi-user.target.wants/${name}'.`);
        u.enabled = false;
        if (now) u.active = false;
        break;
      case "mask":
        u.masked = true;
        u.enabled = false;
        if (now) u.active = false;
        break;
      case "unmask":
        u.masked = false;
        break;
      case "status":
        s = status(c, u) || s;
        break;
      case "is-active":
        c.line(u.failed ? "failed" : u.active ? "active" : "inactive");
        s = u.active ? s : 3;
        break;
      case "is-enabled":
        c.line(u.masked ? "masked" : u.enabled ? "enabled" : "disabled");
        s = u.enabled ? s : 1;
        break;
      case "cat":
        c.line(`# /usr/lib/systemd/system/${name}\n[Unit]\nDescription=${u.def.desc}`);
        break;
      case "show":
        break;
      default:
        return c.raw(`Unknown command verb '${verb}', did you mean 'restart'?`);
    }
  }
  return s;
};

// ── 사용자 ────────────────────────────────────────────────────

function* newPassword(c: Ctx, u: User): Run {
  for (let i = 0; i < 3; i++) {
    const a = yield* c.ask({ prompt: "New password: ", hidden: true });
    const b = yield* c.ask({ prompt: "Retype new password: ", hidden: true });
    if (!a) return c.raw("No password has been supplied.\npasswd: Authentication token manipulation error", 10);
    if (a === b) {
      u.password = a;
      c.sys.syncUsers();
      c.line("passwd: password updated successfully");
      return 0;
    }
    c.raw("Sorry, passwords do not match.");
    if (c.piped) break;
  }
  return c.raw("passwd: Authentication token manipulation error\npasswd: password unchanged", 10);
}
function makeHome(c: Ctx, u: User) {
  if (c.fs.exists(u.home)) return;
  c.fs.mkdir(u.home, true);
  for (const f of c.fs.list("/etc/skel")) c.fs.write(`${u.home}/${f}`, c.fs.readOr(`/etc/skel/${f}`));
  for (const [, n] of c.fs.walk(u.home)) Object.assign(n, { owner: u.name, group: c.sys.groupName(u.gid) });
  c.fs.get(u.home)!.mode = 0o700;
}
const gidOf = (c: Ctx, g: string) => c.sys.groups.get(g)?.gid ?? (/^\d+$/.test(g) && [...c.sys.groups.values()].some((x) => x.gid === Number(g)) ? Number(g) : null);
const join = (c: Ctx, user: string, group: string) => {
  const g = c.sys.groups.get(group);
  if (g && !g.members.includes(user)) g.members.push(user);
  return !!g;
};

const useradd: Cmd = (c) => {
  const { o, rest } = c.opts("mMrNUd:s:u:g:G:c:p:e:k:b:", { "create-home": "m", shell: "s:", uid: "u:", gid: "g:", groups: "G:", comment: "c:", home: "d:", "home-dir": "d:", system: "r" });
  const name = rest[0];
  const S = c.sys;
  if (!name) return c.raw("Usage: useradd [options] LOGIN", 2);
  if (S.user(name)) return c.fail(`user '${name}' already exists`, 9);
  if (o.u && S.users.some((u) => u.uid === Number(o.u))) return c.fail(`UID ${o.u} is not unique`, 4);
  for (const g of (o.G ?? "").split(",").filter(Boolean)) if (!S.groups.has(g)) return c.fail(`group '${g}' does not exist`, 6);
  const uid = o.u ? Number(o.u) : o.r ? 900 + S.users.length : S.nextId();
  let gid = uid;
  if (o.g) {
    const g = gidOf(c, o.g);
    if (g === null) return c.fail(`group '${o.g}' does not exist`, 6);
    gid = g;
  }
  const u: User = { name, uid, gid, gecos: o.c ?? "", home: o.d ?? `/home/${name}`, shell: o.s ?? "/bin/sh", stock: "" };
  S.addUser(u);
  if (o.p) u.password = o.p;
  for (const g of (o.G ?? "").split(",").filter(Boolean)) join(c, name, g);
  S.syncUsers();
  if (o.m) makeHome(c, u);
};

const adduser: Cmd = function* (c) {
  const a = c.args.filter((x) => !/^--(gecos|disabled-password|disabled-login|system|no-create-home|quiet)/.test(x));
  const opt = (k: string) => {
    const i = a.indexOf(k);
    return i < 0 ? undefined : a.splice(i, 2)[1];
  };
  const [uid, home, shell, ingroup] = [opt("--uid"), opt("--home"), opt("--shell"), opt("--ingroup")];
  const gecos = c.args.includes("--gecos") ? a.splice(a.indexOf(c.args[c.args.indexOf("--gecos") + 1]), 1)[0] : undefined;
  const [name, group] = a;
  const S = c.sys;
  if (!name) return c.raw("adduser: Only one or two names allowed.");
  if (c.name === "addgroup" || c.args.includes("--group")) return yield* c.sh.call(["groupadd", name], c.io);
  if (group) {
    if (!S.user(name)) return c.raw(`fatal: The user \`${name}' does not exist.`);
    if (!join(c, name, group)) return c.raw(`fatal: The group \`${group}' does not exist.`);
    S.syncUsers();
    c.line(`info: Adding user \`${name}' to group \`${group}' ...`);
    return 0;
  }
  if (S.user(name)) return c.raw(`fatal: The user \`${name}' already exists.`);
  const id = uid ? Number(uid) : S.nextId();
  const u: User = { name, uid: id, gid: ingroup ? (gidOf(c, ingroup) ?? id) : id, gecos: gecos ?? "", home: home ?? `/home/${name}`, shell: shell ?? "/bin/bash", stock: "" };
  S.addUser(u);
  S.syncUsers();
  c.line(`info: Adding user \`${name}' ...\ninfo: Creating home directory \`${u.home}' ...`);
  if (!c.args.includes("--no-create-home")) makeHome(c, u);
  if (!c.args.some((x) => /^--disabled/.test(x))) {
    const s = yield* newPassword(c, u);
    if (s) return s;
  }
  if (gecos === undefined) {
    c.line(`Changing the user information for ${name}\nEnter the new value, or press ENTER for the default`);
    const full = yield* c.ask({ prompt: "\tFull Name []: ", def: "" });
    for (const f of ["Room Number", "Work Phone", "Home Phone", "Other"]) yield* c.ask({ prompt: `\t${f} []: `, def: "" });
    if (full.trim()) u.gecos = full.trim();
    yield* c.ask({ prompt: "Is the information correct? [Y/n] ", accepts: /^(y|n|yes|no)?$/i, def: "y" });
    S.syncUsers();
  }
  return 0;
};

const usermod: Cmd = (c) => {
  const { o, rest } = c.opts("aG:g:s:d:mLUc:l:u:e:p:", { append: "a", groups: "G:", shell: "s:", home: "d:", lock: "L", unlock: "U", login: "l:", uid: "u:" });
  const S = c.sys;
  const u = S.user(rest[0] ?? "");
  if (!u) return c.fail(`user '${rest[0] ?? ""}' does not exist`, 6);
  if (o.G !== undefined) {
    const want = o.G.split(",").filter(Boolean);
    for (const g of want) if (!S.groups.has(g)) return c.fail(`group '${g}' does not exist`, 6);
    if (!o.a) for (const g of S.groups.values()) g.members = g.members.filter((m) => m !== u.name);
    want.forEach((g) => join(c, u.name, g));
  }
  if (o.g) {
    const g = gidOf(c, o.g);
    if (g === null) return c.fail(`group '${o.g}' does not exist`, 6);
    u.gid = g;
  }
  if (o.s) u.shell = o.s;
  if (o.c !== undefined) u.gecos = o.c;
  if (o.u) u.uid = Number(o.u);
  if (o.d) {
    if (o.m && c.fs.isDir(u.home)) {
      c.fs.put(o.d, c.fs.get(u.home)!);
      c.fs.remove(u.home);
    }
    u.home = o.d;
  }
  if (o.l) u.name = o.l;
  if (o.L) u.locked = true;
  if (o.U) u.locked = false;
  S.syncUsers();
};

const passwd: Cmd = function* (c) {
  const { o, rest } = c.opts("ludeSx:n:w:");
  const u = c.sys.user(rest[0] ?? c.sh.vars.get("USER")!);
  if (!u) return c.fail(`user '${rest[0]}' does not exist`);
  if (o.l || o.u) {
    u.locked = !!o.l;
    c.sys.syncUsers();
    c.line("passwd: password changed.");
    return 0;
  }
  if (o.d) {
    u.password = undefined;
    return 0;
  }
  if (o.e || o.x || o.n || o.w) {
    c.sys.record(c);
    return 0;
  }
  return yield* newPassword(c, u);
};

// ── 네트워크 ──────────────────────────────────────────────────

const long = (w: string, all: string[]) => all.find((a) => a.startsWith(w)) ?? w;
function showAddr(c: Ctx, list: Iface[], brief: boolean) {
  const row = (i: number, n: string, mac: string, up: boolean, addrs: string[]) => {
    if (brief) return c.line(`${n.padEnd(16)} ${(n === "lo" ? "UNKNOWN" : up ? "UP" : "DOWN").padEnd(14)} ${addrs.join(" ")}`);
    c.line(`${i}: ${n}: <${n === "lo" ? "LOOPBACK,UP,LOWER_UP" : up ? "BROADCAST,MULTICAST,UP,LOWER_UP" : "BROADCAST,MULTICAST"}> mtu ${n === "lo" ? 65536 : 1500} qdisc ${n === "lo" ? "noqueue" : "fq_codel"} state ${n === "lo" ? "UNKNOWN" : up ? "UP" : "DOWN"} group default qlen 1000\n    link/${n === "lo" ? "loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00" : `ether ${mac} brd ff:ff:ff:ff:ff:ff`}`);
    for (const a of addrs) c.line(`    inet${a.includes(":") ? "6" : ""} ${a}${a.includes(":") || n === "lo" ? "" : ` brd ${broadcast(a)}`} scope ${n === "lo" ? "host" : "global"} ${n}\n       valid_lft forever preferred_lft forever`);
  };
  if (!list.length || list.length === c.sys.ifaces.length) row(1, "lo", "", true, ["127.0.0.1/8"]);
  for (const d of list) row(c.sys.ifaces.indexOf(d) + 2, d.name, d.mac, d.up, d.addrs);
}
const toInt = (ip: string) => ip.split(".").reduce((a, b) => a * 256 + Number(b), 0);
const toIp = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
function network(addr: string): [string, number] {
  const [ip, p] = addr.split("/");
  const size = 2 ** (32 - Number(p ?? 32));
  return [toIp(Math.floor(toInt(ip) / size) * size), size];
}
const broadcast = (a: string) => {
  const [n, size] = network(a);
  return toIp(toInt(n) + size - 1);
};
const routeList = (c: Ctx) => [...c.sys.routes, ...c.sys.ifaces.filter((i) => i.up).flatMap((i) => i.addrs.filter((a) => a.includes("/") && !a.includes(":")).map((a) => `${network(a)[0]}/${a.split("/")[1]} dev ${i.name} proto kernel scope link src ${a.split("/")[0]}`))];

const ip: Cmd = (c) => {
  const brief = c.args.some((a) => /^-(br|brief)$/.test(a));
  const a = c.args.filter((x) => !/^-/.test(x));
  const obj = long(a.shift() ?? "", ["address", "route", "link", "neighbour", "rule", "netns", "tunnel", "xfrm"]);
  const verb = long(a.shift() ?? "show", ["show", "add", "delete", "set", "flush", "replace", "get", "list"]);
  const dev = a.includes("dev") ? a[a.indexOf("dev") + 1] : undefined;
  const S = c.sys;
  const iface = (n?: string) => S.ifaces.find((i) => i.name === n);
  if (obj === "address") {
    if (verb === "show" || verb === "list") {
      const want = dev ?? a[0];
      if (want && want !== "lo" && !iface(want)) return c.raw(`Device "${want}" does not exist.`);
      showAddr(c, want && want !== "lo" ? [iface(want)!] : want ? [] : S.ifaces, brief);
      return 0;
    }
    const d = iface(dev);
    if (!d) return c.raw(dev ? `Cannot find device "${dev}"` : "Not enough information: \"dev\" argument is required.");
    if (verb === "add") {
      if (!/^[\d.]+(\/\d+)?$|:/.test(a[0] ?? "")) return c.raw(`Error: any valid prefix is expected rather than "${a[0]}".`);
      if (d.addrs.includes(a[0])) return c.raw("Error: ipv4: Address already assigned.", 2);
      if (d.dhcp) Object.assign(d, { dhcp: false, addrs: [] });
      d.addrs.push(a[0].includes("/") ? a[0] : `${a[0]}/32`);
    } else if (verb === "delete") d.addrs = d.addrs.filter((x) => x !== a[0] && x.split("/")[0] !== a[0]);
    else if (verb === "flush") d.addrs = [];
    return 0;
  }
  if (obj === "link") {
    if (verb === "show" || verb === "list") {
      for (const i of S.ifaces) c.line(`${S.ifaces.indexOf(i) + 2}: ${i.name}: <BROADCAST,MULTICAST${i.up ? ",UP,LOWER_UP" : ""}> mtu 1500 state ${i.up ? "UP" : "DOWN"}\n    link/ether ${i.mac} brd ff:ff:ff:ff:ff:ff`);
      return 0;
    }
    if (verb === "set") {
      const d = iface(dev ?? a[0]);
      if (!d) return c.raw(`Cannot find device "${dev ?? a[0]}"`);
      if (a.includes("up")) d.up = true;
      if (a.includes("down")) d.up = false;
      return 0;
    }
    if (verb === "add") {
      const name = a.includes("name") ? a[a.indexOf("name") + 1] : (a.find((x) => !["link", "type", "dev"].includes(x) && !iface(x)) ?? "dummy0");
      S.addIface(name);
    }
    S.record(c);
    return 0;
  }
  if (obj === "route") {
    if (verb === "show" || verb === "list") {
      routeList(c).forEach((r) => c.line(r));
      return 0;
    }
    if (verb === "get") return void c.line(`${a[0]} via ${S.routes[0]?.split(" ")[2] ?? "0.0.0.0"} dev ens33`);
    const text = a.join(" ");
    if (verb === "delete") S.routes = S.routes.filter((r) => !r.startsWith(a[0] + " ") && r !== text);
    else {
      S.routes.push(text);
      S.note(`route ${text}`, `ip route add ${text}`, "네트워크");
    }
    return 0;
  }
  if (obj === "neighbour") return 0;
  S.record(c);
};

const ping: Cmd = (c) => {
  const host = c.args.filter((a, i) => !a.startsWith("-") && !/^-[cWiI]$/.test(c.args[i - 1] ?? "")).at(-1);
  if (!host) return c.fail("usage error: Destination address required", 2);
  const addr = /^[\d.]+$/.test(host) ? host : (c.fs.readOr("/etc/hosts").split("\n").find((l) => l.split(/\s+/).includes(host))?.split(/\s+/)[0] ?? "");
  if (!addr) return c.fail(`${host}: Name or service not known`, 2);
  const mine = addr.startsWith("127.") || c.sys.ifaces.some((i) => i.up && i.addrs.some((a) => a.split("/")[0] === addr));
  const n = Number(c.args[c.args.indexOf("-c") + 1]) || 4;
  c.line(`PING ${host} (${addr}) 56(84) bytes of data.`);
  if (!mine) {
    c.line(`\n--- ${host} ping statistics ---\n${n} packets transmitted, 0 received, 100% packet loss\n(훈련기에는 상대 장비가 없어서 자기 주소만 응답합니다)`);
    return 1;
  }
  for (let i = 1; i <= n; i++) c.line(`64 bytes from ${addr}: icmp_seq=${i} ttl=64 time=0.04${i % 10} ms`);
  c.line(`\n--- ${host} ping statistics ---\n${n} packets transmitted, ${n} received, 0% packet loss`);
};

const PORTS: Record<string, [string, number][]> = { ssh: [["tcp", 22]], apache2: [["tcp", 80]], nginx: [["tcp", 80]], named: [["tcp", 53], ["udp", 53]], smbd: [["tcp", 139], ["tcp", 445]], vsftpd: [["tcp", 21]], postfix: [["tcp", 25]], dovecot: [["tcp", 143], ["tcp", 993]], mariadb: [["tcp", 3306]], postgresql: [["tcp", 5432]], squid: [["tcp", 3128]], slapd: [["tcp", 389]], "isc-dhcp-server": [["udp", 67]], "kea-dhcp4-server": [["udp", 67]], chrony: [["udp", 123]], "nfs-server": [["tcp", 2049]], docker: [] };
const ss: Cmd = (c) => {
  c.line("Netid State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process");
  for (const u of c.sys.units.values()) if (u.active) for (const [p, n] of PORTS[u.def.name] ?? []) c.line(`${p}   ${p === "tcp" ? "LISTEN" : "UNCONN"} 0      128          0.0.0.0:${String(n).padEnd(5)}      0.0.0.0:*    users:(("${u.def.name}",pid=1234,fd=3))`);
  if (c.sys.units.get("apache2")?.active && /^\s*Listen\s+443/m.test(c.fs.readOr("/etc/apache2/ports.conf")) && c.fs.exists("/etc/apache2/mods-enabled/ssl.load")) c.line(`tcp   LISTEN 0      128          0.0.0.0:443        0.0.0.0:*    users:(("apache2",pid=1234,fd=4))`);
};

// ── iptables ──────────────────────────────────────────────────

const LONG: Record<string, string> = { "--append": "-A", "--insert": "-I", "--delete": "-D", "--policy": "-P", "--flush": "-F", "--new-chain": "-N", "--delete-chain": "-X", "--list": "-L", "--list-rules": "-S", "--source": "-s", "--src": "-s", "--destination": "-d", "--dst": "-d", "--jump": "-j", "--protocol": "-p", "--in-interface": "-i", "--out-interface": "-o", "--destination-port": "--dport", "--source-port": "--sport", "--match": "-m", "--table": "-t", "--destination-ports": "--dports", "--source-ports": "--sports" };
/** 옵션 순서·긴 이름 차이를 없앤 규칙 */
export function normalizeRule(args: string[]): { text: string; target: string } {
  const groups: string[][] = [];
  let neg = false;
  for (const raw of args) {
    if (raw === "!") {
      neg = true;
      continue;
    }
    if (/^-/.test(raw)) {
      groups.push([...(neg ? ["!"] : []), LONG[raw] ?? raw]);
      neg = false;
    } else if (neg && groups.length) {
      groups.at(-1)!.unshift("!");
      groups.at(-1)!.push(raw);
      neg = false;
    } else groups.at(-1)?.push(raw);
  }
  const proto = groups.find((g) => g.includes("-p"))?.at(-1)?.toLowerCase();
  const target = groups.find((g) => g[0] === "-j")?.[1] ?? "";
  const list = groups
    .filter((g) => !(g[0] === "-m" && g[1] === proto))
    .map((g) => {
      if (g[0] === "--to") g[0] = target === "SNAT" ? "--to-source" : "--to-destination";
      if (g[0] === "--state") g[0] = "--ctstate";
      if (g[0] === "-m" && g[1] === "state") g[1] = "conntrack";
      if (/^--(ctstate|dports|sports)$/.test(g[0])) g[1] = g[1]?.split(",").sort().join(",");
      if (g.includes("-s") || g.includes("-d")) g[g.length - 1] = g.at(-1)!.replace(/\/32$/, "");
      if (g.includes("-p")) g[g.length - 1] = g.at(-1)!.toLowerCase();
      return g.join(" ");
    });
  const rank = (g: string) => ["-s", "-d", "-i", "-o", "-p", "-m", "--", "-j"].findIndex((k) => g.replace(/^! /, "").startsWith(k));
  const jump = list.findIndex((g) => g.startsWith("-j"));
  const after = jump >= 0 ? list.slice(jump) : [];
  const head = (jump >= 0 ? list.slice(0, jump) : list).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  return { text: [...head, ...after].join(" "), target };
}

const iptables: Cmd = (c) => {
  const S = c.sys;
  const a = c.args.map((x) => LONG[x] ?? x).filter((x) => !/^-[wnvx]+$|^--(line-numbers|numeric|verbose)$/.test(x));
  let table = "filter";
  const t = a.indexOf("-t");
  if (t >= 0) table = a.splice(t, 2)[1];
  const chains = S.tables.get(table);
  if (!chains) return c.fail(`can't initialize iptables table \`${table}': Table does not exist`, 3);
  // -nL, -nvL 처럼 붙여 쓴 목록 옵션
  const cmd = a.find((x) => /^-([AIDPFNXSZE]|\w*L\w*)$/.test(x)) ?? "";
  const i = a.indexOf(cmd);
  const name = a[i + 1];
  const spec = a.slice(i + 2);
  const before = a.slice(0, Math.max(0, i));
  const chain = chains.get(name);
  const bad = () => c.fail(`No chain/target/match by that name.`);
  if (/L/.test(cmd)) {
    for (const [n, ch] of chains) {
      if (name && !name.startsWith("-") && n !== name) continue;
      c.line(`Chain ${n} ${ch.policy === "-" ? "(0 references)" : `(policy ${ch.policy})`}\ntarget     prot opt source               destination`);
      for (const r of ch.rules) {
        const g = (k: string) => r.text.match(new RegExp(`(?:^| )${k} (\\S+)`))?.[1];
        c.line(`${r.target.padEnd(10)} ${(g("-p") ?? "all").padEnd(4)} --  ${(g("-s") ?? "0.0.0.0/0").padEnd(20)} ${(g("-d") ?? "0.0.0.0/0").padEnd(20)} ${r.text.replace(/(^| )-[psdj] \S+/g, "").trim()}`);
      }
      c.line();
    }
    return 0;
  }
  switch (cmd) {
    case "-A":
    case "-I":
    case "-D": {
      if (!chain) return bad();
      let at = cmd === "-A" ? chain.rules.length : 0;
      if (/^\d+$/.test(spec[0] ?? "")) at = Number(spec.shift()) - 1;
      else if (cmd === "-D") {
        const r = normalizeRule([...before, ...spec]);
        at = chain.rules.findIndex((x) => x.text === r.text);
        if (at < 0) return c.fail("Bad rule (does a matching rule exist in that chain?).");
      }
      if (cmd === "-D") {
        chain.rules.splice(at, 1);
        return 0;
      }
      const r = normalizeRule([...before, ...spec]);
      const known = /^(ACCEPT|DROP|REJECT|LOG|MASQUERADE|SNAT|DNAT|REDIRECT|RETURN|MARK|CONNMARK|TCPMSS|NFLOG|NOTRACK|CT|TPROXY|CLASSIFY|DSCP|NETMAP)$/;
      if (r.target && !known.test(r.target) && !chains.has(r.target)) return c.fail(`Couldn't load target \`${r.target}':No such file or directory`, 2);
      if (/--[ds]port /.test(r.text) && !/-p (tcp|udp|sctp)/.test(r.text)) return c.fail(`unknown option "--${/--dport /.test(r.text) ? "dport" : "sport"}"`, 2);
      if (/^(MASQUERADE|SNAT|DNAT)$/.test(r.target) && table !== "nat") return c.fail(`Extension ${r.target} revision 0 not supported, missing kernel module?\niptables:  ${cmd} failed: -t nat 을 확인하세요`, 4);
      chain.rules.splice(at, 0, r);
      return 0;
    }
    case "-P":
      if (!chain) return bad();
      if (!/^(ACCEPT|DROP)$/.test(spec[0] ?? "")) return c.fail(`Bad policy name. Run \`dmesg' for more information.`);
      chain.policy = spec[0];
      return 0;
    case "-F":
      for (const [n, ch] of chains) if (!name || n === name) ch.rules = [];
      return 0;
    case "-N":
      if (chain) return c.fail("Chain already exists.");
      chains.set(name, { policy: "-", rules: [] });
      return 0;
    case "-X":
      for (const [n, ch] of chains) if (ch.policy === "-" && (!name || n === name)) chains.delete(n);
      return 0;
    case "-S":
      for (const [n, ch] of chains) c.line(ch.policy === "-" ? `-N ${n}` : `-P ${n} ${ch.policy}`);
      for (const [n, ch] of chains) for (const r of ch.rules) c.line(`-A ${n} ${r.text}`);
      return 0;
    case "-Z":
      return 0;
  }
  return c.fail("no command specified\nTry `iptables -h' or 'iptables --help' for more information.", 2);
};

export const ADMIN: Record<string, Cmd> = {
  apt,
  "apt-get": apt,
  "apt-cache": apt,
  "apt-mark": () => 0,
  "apt-key": (c) => c.sys.record(c),
  dpkg,
  "dpkg-reconfigure": (c) => {
    const p = c.args.find((a) => !a.startsWith("-"));
    if (!p || !c.sys.installed.has(p)) return c.raw(`${c.name}: ${p ?? ""} is not installed`);
    c.sys.record(c, `dpkg-reconfigure ${p}`);
  },
  "debconf-set-selections": function* (c) {
    const t = yield* c.stdin();
    for (const l of t.split("\n").filter((x) => x.trim())) c.sys.note(l, `debconf: ${l.trim()}`, "실행한 명령");
    return 0;
  },
  systemctl,
  service: function* (c) {
    if (c.args.length < 2) return c.raw("Usage: service < option > | --status-all | [ service_name [ command | --full-restart ] ]");
    return yield* c.sh.call(["systemctl", c.args[1], c.args[0]], c.io);
  },
  journalctl: (c) => {
    const n = c.args.find((a, i) => /^-\w*u$/.test(c.args[i - 1] ?? "")) ?? "";
    const u = n ? c.sys.unit(n) : undefined;
    c.line(u?.failed ? u.failed : "-- No entries --");
  },
  reboot: (c) => {
    c.sys.reboot();
    c.out(`재부팅했습니다. 저장하지 않은 설정(iptables, ip addr, 마운트 등)은 사라졌습니다.\n`);
  },
  shutdown: function* (c) {
    return c.args.includes("-r") ? yield* c.sh.call(["reboot"], c.io) : (c.line("훈련기에서는 전원을 끄지 않습니다."), 0);
  },
  poweroff: (c) => c.line("훈련기에서는 전원을 끄지 않습니다."),

  useradd,
  adduser,
  addgroup: adduser,
  usermod,
  passwd,
  chpasswd: function* (c) {
    const t = yield* c.stdin();
    for (const l of t.split("\n").filter((x) => x.trim())) {
      const u = c.sys.user(l.slice(0, l.indexOf(":")).trim());
      if (!u) return c.fail(`(user ${l.split(":")[0]}) pam_chauthtok() failed, error:\nAuthentication token manipulation error`);
      u.password = l.slice(l.indexOf(":") + 1);
    }
    c.sys.syncUsers();
    return 0;
  },
  userdel: (c) => {
    const n = c.args.find((a) => !a.startsWith("-")) ?? "";
    const u = c.sys.user(n);
    if (!u) return c.fail(`user '${n}' does not exist`, 6);
    c.sys.users = c.sys.users.filter((x) => x !== u);
    for (const [g, v] of c.sys.groups) {
      v.members = v.members.filter((m) => m !== n);
      if (g === n && !v.members.length) c.sys.groups.delete(g);
    }
    if (c.args.some((a) => /^-\w*r/.test(a)) && c.fs.exists(u.home)) c.fs.remove(u.home);
    c.sys.syncUsers();
  },
  deluser: function* (c) {
    if (c.args.length === 2 && !c.args[0].startsWith("-")) {
      const g = c.sys.groups.get(c.args[1]);
      if (g) g.members = g.members.filter((m) => m !== c.args[0]);
      c.sys.syncUsers();
      return 0;
    }
    return yield* c.sh.call(["userdel", ...c.args.map((a) => (a === "--remove-home" ? "-r" : a))], c.io);
  },
  groupadd: (c) => {
    const { o, rest } = c.opts("g:rf", { gid: "g:" });
    if (!rest[0]) return c.raw("Usage: groupadd [options] GROUP", 2);
    if (c.sys.groups.has(rest[0])) return o.f ? 0 : c.fail(`group '${rest[0]}' already exists`, 9);
    c.sys.groups.set(rest[0], { gid: o.g ? Number(o.g) : c.sys.nextId(), members: [], stock: "group" });
    c.sys.syncUsers();
  },
  groupdel: (c) => {
    if (!c.sys.groups.delete(c.args[0])) return c.fail(`group '${c.args[0]}' does not exist`, 6);
    c.sys.syncUsers();
  },
  gpasswd: (c) => {
    const { o, rest } = c.opts("a:d:M:A:");
    const g = c.sys.groups.get(rest[0]);
    if (!g) return c.fail(`group '${rest[0]}' does not exist in /etc/group`, 3);
    if (o.a) join(c, o.a, rest[0]);
    if (o.d) g.members = g.members.filter((m) => m !== o.d);
    if (o.M) g.members = o.M.split(",");
    c.sys.syncUsers();
  },
  chage: (c) => {
    if (c.args.includes("-l")) return c.line("Last password change : never\nPassword expires : never");
    c.sys.record(c);
  },
  chsh: function* (c) {
    return yield* c.sh.call(["usermod", ...c.args], c.io);
  },
  id: (c) => {
    const n = c.args.find((a) => !a.startsWith("-")) ?? c.sh.vars.get("USER")!;
    const u = c.sys.user(n);
    if (!u) return c.fail(`'${n}': no such user`);
    if (c.args.includes("-u")) return void c.line(String(u.uid));
    const g = [...c.sys.groups].filter(([, v]) => v.gid === u.gid || v.members.includes(n)).map(([k, v]) => `${v.gid}(${k})`);
    c.line(`uid=${u.uid}(${n}) gid=${u.gid}(${c.sys.groupName(u.gid)}) groups=${g.join(",")}`);
  },
  groups: (c) => {
    const n = c.args[0] ?? "root";
    c.line(`${n} : ${[...c.sys.groups].filter(([k, v]) => k === n || v.members.includes(n)).map(([k]) => k).join(" ")}`);
  },
  whoami: (c) => c.line(c.sh.vars.get("USER")),
  who: (c) => c.line("root     tty1         2026-01-01 09:00"),
  w: (c) => c.line("USER     TTY      FROM   LOGIN@   IDLE WHAT\nroot     tty1     -      09:00    0.00s -bash"),
  uptime: (c) => c.line(" 09:00:00 up 10 min,  1 user,  load average: 0.00, 0.00, 0.00"),
  uname: (c) => c.line(c.args.includes("-a") ? `Linux ${c.sys.hostname} 6.12.57+deb13-amd64 #1 SMP PREEMPT_DYNAMIC Debian x86_64 GNU/Linux` : c.args.includes("-r") ? "6.12.57+deb13-amd64" : c.args.includes("-n") ? c.sys.hostname : "Linux"),
  lsb_release: (c) => c.line("Distributor ID:\tDebian\nDescription:\tDebian GNU/Linux 13 (trixie)\nRelease:\t13\nCodename:\ttrixie"),
  ps: (c) => {
    c.line("  PID TTY          TIME CMD\n    1 ?        00:00:01 systemd");
    for (const u of c.sys.units.values()) if (u.active && !u.def.name.endsWith("@")) c.line(` 1234 ?        00:00:00 ${u.def.name}`);
    c.line(" 2001 tty1     00:00:00 bash");
  },
  top: (c) => c.line("top은 지원하지 않습니다. ps를 쓰세요."),
  free: (c) => c.line("               total        used        free      shared  buff/cache   available\nMem:         2014512      412340     1201544        1024      400628     1602172\nSwap:        1046524           0     1046524"),
  kill: () => 0,
  killall: () => 0,
  pkill: () => 0,
  jobs: () => 0,
  fg: () => 0,
  bg: () => 0,
  dmesg: () => 0,
  last: () => 0,
  loginctl: (c) => c.sys.record(c),
  modprobe: (c) => c.sys.record(c),
  lsmod: (c) => c.line("Module                  Size  Used by"),
  lspci: () => 0,
  locale: (c) => c.line("LANG=ko_KR.UTF-8"),

  hostname: (c) => {
    const n = c.args.find((a) => !a.startsWith("-"));
    if (n) c.sys.hostname = n;
    else c.line(c.args.includes("-I") ? c.sys.ifaces.flatMap((i) => i.addrs.map((a) => a.split("/")[0])).join(" ") : c.args.includes("-f") ? (c.fs.readOr("/etc/hosts").match(new RegExp(`\\s(${c.sys.hostname}\\.\\S+)`))?.[1] ?? c.sys.hostname) : c.sys.hostname);
  },
  hostnamectl: (c) => {
    const [verb, name] = c.args.filter((a) => !a.startsWith("-"));
    if ((verb === "set-hostname" || verb === "hostname") && name) {
      c.sys.hostname = name;
      c.fs.write("/etc/hostname", name + "\n");
    } else c.line(` Static hostname: ${c.fs.readOr("/etc/hostname").trim()}\nOperating System: Debian GNU/Linux 13 (trixie)\n          Kernel: Linux 6.12.57+deb13-amd64`);
  },
  timedatectl: (c) => {
    const [verb, v] = c.args;
    if (verb === "set-timezone") {
      if (!/^(\w+\/[\w/]+|UTC)$/.test(v ?? "")) return c.raw(`Failed to set time zone: Invalid or not installed time zone '${v}'`);
      if (c.fs.get("/etc/localtime", false)) c.fs.remove("/etc/localtime");
      c.fs.symlink(`/usr/share/zoneinfo/${v}`, "/etc/localtime");
      c.fs.write("/etc/timezone", v + "\n");
    } else if (verb === "list-timezones") c.line("Asia/Seoul\nAsia/Tokyo\nEtc/UTC");
    else if (verb && verb !== "status" && verb !== "show") c.sys.record(c);
    else c.line(`               Local time: ${new Date().toString().slice(0, 24)}\n                Time zone: ${c.fs.get("/etc/localtime", false)?.target?.replace("/usr/share/zoneinfo/", "") ?? "UTC"}\nSystem clock synchronized: yes\n              NTP service: active`);
  },
  sysctl: (c) => {
    const S = c.sys;
    const apply = (list: [string, string][]) => list.forEach(([k, v]) => {
      S.sysctl(k, v);
      c.line(`${k} = ${v}`);
    });
    if (c.args.includes("--system")) {
      for (const f of c.fs.list("/etc/sysctl.d")) c.line(`* Applying /etc/sysctl.d/${f} ...`);
      return apply(S.sysctlFiles());
    }
    const p = c.args.findIndex((a) => /^-p|^--load/.test(a));
    if (p >= 0) {
      const f = c.args[p + 1] ?? c.args[p].replace(/^(-p|--load=?)/, "") ?? "";
      const path = f || "/etc/sysctl.conf";
      if (!c.fs.exists(c.path(path))) return c.fail(`cannot open "${path}": No such file or directory`);
      return apply(S.parseSysctl(c.fs.read(c.path(path))));
    }
    const rest = c.args.filter((a) => !a.startsWith("-"));
    for (const a of rest) {
      if (a.includes("=")) apply([[a.slice(0, a.indexOf("=")).trim(), a.slice(a.indexOf("=") + 1).trim()]]);
      else if (c.fs.exists(S.sysctlPath(a))) c.line(`${a} = ${c.fs.read(S.sysctlPath(a)).trim()}`);
      else return c.fail(`cannot stat ${S.sysctlPath(a)}: No such file or directory`, 255);
    }
  },

  ip,
  ifup: (c) => {
    const n = c.args.at(-1) ?? "";
    if (n !== "-a" && !c.sys.interfacesFile().some((i) => i.name === n)) return c.raw(`ifup: unknown interface ${n}`);
    c.sys.ifup(n === "-a" ? undefined : n);
  },
  ifdown: (c) => {
    const i = c.sys.ifaces.find((x) => x.name === c.args.at(-1));
    if (i) Object.assign(i, { up: false, addrs: [] });
  },
  ifquery: () => 0,
  dhclient: (c) => {
    const i = c.sys.ifaces.find((x) => x.name === c.args.find((a) => !a.startsWith("-"))) ?? c.sys.ifaces[0];
    Object.assign(i, { up: true, dhcp: true, addrs: c.args.includes("-r") ? [] : ["192.168.56.128/24"] });
  },
  ifconfig: (c) => {
    for (const i of c.sys.ifaces) c.line(`${i.name}: flags=4163<${i.up ? "UP," : ""}BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        ${i.addrs.map((a) => `inet ${a.split("/")[0]}`).join("\n        ")}\n        ether ${i.mac}\n`);
  },
  route: (c) => {
    if (c.args.length && c.args[0] !== "-n") return c.sys.record(c);
    c.line("Kernel IP routing table\nDestination/Gateway");
    routeList(c).forEach((r) => c.line(r));
  },
  ping,
  ss,
  netstat: ss,
  traceroute: (c) => c.line(`traceroute to ${c.args.at(-1)}, 30 hops max, 60 byte packets\n 1  * * *`),
  arp: () => 0,

  iptables,
  ip6tables: (c) => c.sys.record(c),
  "iptables-save": (c) => c.out(c.sys.dumpRules()),
  "iptables-restore": function* (c) {
    c.sys.restoreRules(yield* c.stdin());
    return 0;
  },
  "netfilter-persistent": (c) => {
    if (c.args[0] === "save") {
      c.fs.write("/etc/iptables/rules.v4", c.sys.dumpRules());
      c.line("run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables save\nrun-parts: executing /usr/share/netfilter-persistent/plugins.d/25-ip6tables save");
    } else if (c.args[0] === "reload" || c.args[0] === "start") c.sys.restoreRules();
    else if (c.args[0] === "flush") c.sys.resetTables();
    else return c.raw("Usage: netfilter-persistent (start|stop|restart|reload|flush|save)");
  },
  nft: function* (c) {
    const a = c.args.filter((x) => !/^-[anjs]$/.test(x));
    if (a[0] === "-f" || a[0] === "-cf" || a[0] === "-c") {
      const f = a.at(-1)!;
      const text = f === "-" ? yield* c.stdin() : c.fs.read(c.path(f));
      const u = c.sys.units.get("nftables")!;
      const why = c.sys.checkConfig(u);
      if (why && f !== "-") return c.raw(`${why}`);
      if (!a[0].includes("c")) c.sys.note(`-f ${c.path(f)}`, `nft -f ${f}`, "nftables");
      void text;
      return 0;
    }
    if (a[0] === "list") {
      c.out(c.fs.readOr("/etc/nftables.conf").replace(/^#!.*\n|^flush ruleset\n/gm, ""));
      for (const r of c.sys.records.values()) if (r.group === "nftables" && !r.text.startsWith("nft -f")) c.line(`# ${r.text}`);
      return 0;
    }
    if (a[0] === "flush" && a[1] === "ruleset") {
      for (const [k, r] of c.sys.records) if (r.group === "nftables") c.sys.records.delete(k);
      return 0;
    }
    const text = a.join(" ").replace(/\s+/g, " ").replace(/\s*;\s*/g, "; ").trim();
    if (!/^(add|insert|create|delete|flush|replace)\b/.test(text)) return c.raw(`Error: syntax error, unexpected ${a[0] ?? "newline"}`);
    c.sys.note(text, `nft ${text}`, "nftables");
    return 0;
  },
};
