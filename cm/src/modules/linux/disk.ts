/** 가상 디스크: 파티션, 파일시스템, 마운트, LVM, RAID */
import type { Ctx, Cmd, Run } from "./shell";
import type { System } from "./system";
import { newDir, normalize, type Node } from "./vfs";

const K = 1024;
const M = K * K;
const G = M * K;

export function parseSize(s: string): number | null {
  const m = s.match(/^\+?([\d.]+)\s*([KMGT]?)(i?B)?$/i);
  return m ? Math.round(Number(m[1]) * { "": 1, K, M, G, T: G * K }[m[2].toUpperCase()]!) : null;
}
export function human(n: number, digits = 1): string {
  for (const [u, v] of [["T", G * K], ["G", G], ["M", M], ["K", K]] as const) if (n >= v) return `${+(n / v).toFixed(digits)}${u}`;
  return `${n}B`;
}

interface Part {
  n: number;
  start: number;
  size: number;
  type: string;
}
interface Disk {
  name: string;
  size: number;
  label: "" | "dos" | "gpt";
  parts: Part[];
}
export interface Block {
  fs?: string;
  label?: string;
  uuid?: string;
  root?: Node;
}
interface Mount {
  dev: string;
  dir: string;
  fs: string;
  opts: string;
}

const PART_TYPES: Record<string, string> = { "83": "Linux", "82": "Linux swap", "8e": "Linux LVM", fd: "Linux raid autodetect", "7": "HPFS/NTFS/exFAT", c: "W95 FAT32 (LBA)", "20": "Linux filesystem", "19": "Linux swap", "30": "Linux LVM", "29": "Linux RAID", swap: "Linux swap", lvm: "Linux LVM", raid: "Linux RAID", linux: "Linux" };

/** 같은 장치·같은 파일시스템이면 항상 같은 UUID (정답과 비교할 수 있게) */
function uuid(seed: string): string {
  let h = 2166136261;
  let hex = "";
  for (let r = 0; r < 4; r++) {
    for (const c of seed + r) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    hex += h.toString(16).padStart(8, "0");
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export class Disks {
  disks: Disk[] = [];
  blocks = new Map<string, Block>();
  mounts: Mount[] = [];
  swaps = new Set<string>();
  pvs = new Map<string, string>(); // 장치 → VG ("" 이면 미할당)
  vgs = new Map<string, { pe: number; lvs: Map<string, number> }>();
  mds = new Map<string, { level: string; devs: string[]; spares: string[] }>();

  constructor(private sys: System) {
    this.disks.push({ name: "sda", size: 20 * G, label: "dos", parts: [{ n: 1, start: M, size: 19 * G, type: "Linux" }, { n: 5, start: 19 * G + M, size: G - 2 * M, type: "Linux swap" }] });
    this.blocks.set("/dev/sda1", { fs: "ext4", uuid: uuid("/dev/sda1ext4") });
    this.blocks.set("/dev/sda5", { fs: "swap", uuid: uuid("/dev/sda5swap") });
    this.swaps.add("/dev/sda5");
    this.mounts.push({ dev: "/dev/sda1", dir: "/", fs: "ext4", opts: "rw,relatime,errors=remount-ro" });
    this.nodes("sda");
  }

  add(size: string): string {
    const name = `sd${String.fromCharCode(97 + this.disks.length)}`;
    this.disks.push({ name, size: parseSize(size) ?? 10 * G, label: "", parts: [] });
    this.nodes(name);
    return name;
  }
  private dev(path: string) {
    this.sys.fs.asStock(() => {
      const dir = path.replace(/\/[^/]+$/, "");
      if (!this.sys.fs.exists(dir)) this.sys.fs.mkdir(dir, true);
      if (!this.sys.fs.get(path)) this.sys.fs.put(path, { type: "dev", mode: 0o660, owner: "root", group: "disk", mtime: new Date(), content: "" });
    });
  }
  private undev(path: string) {
    this.sys.fs.asStock(() => this.sys.fs.get(path, false) && this.sys.fs.remove(path));
  }
  private nodes(disk: string) {
    const d = this.disks.find((x) => x.name === disk)!;
    this.dev(`/dev/${disk}`);
    for (const p of d.parts) this.dev(`/dev/${disk}${p.n}`);
  }

  find(path: string): { size: number; disk?: Disk; part?: Part } | null {
    const name = path.replace(/^\/dev\//, "");
    for (const d of this.disks) {
      if (d.name === name) return { size: d.size, disk: d };
      for (const p of d.parts) if (d.name + p.n === name) return { size: p.size, disk: d, part: p };
    }
    const lv = this.lvOf(path);
    if (lv) return { size: this.vgs.get(lv.vg)!.lvs.get(lv.lv)! };
    const md = this.mds.get(name);
    return md ? { size: this.mdSize(md) } : null;
  }
  mdSize(md: { level: string; devs: string[] }) {
    const each = Math.min(...md.devs.map((d) => this.find(d)?.size ?? 0));
    const n = md.devs.length;
    return each * ({ "0": n, "1": 1, "5": n - 1, "6": n - 2, "10": n / 2, linear: n }[md.level] ?? 1);
  }
  /** /dev/vg/lv 와 /dev/mapper/vg-lv 를 모두 받는다 */
  lvOf(path: string): { vg: string; lv: string; path: string } | null {
    for (const [vg, v] of this.vgs)
      for (const lv of v.lvs.keys()) if (path === `/dev/${vg}/${lv}` || path === `/dev/mapper/${vg.replace(/-/g, "--")}-${lv.replace(/-/g, "--")}`) return { vg, lv, path: `/dev/${vg}/${lv}` };
    return null;
  }
  /** UUID=…, LABEL=…, /dev/mapper/… → 대표 경로 */
  resolve(spec: string): string {
    const m = spec.match(/^(UUID|LABEL)="?([^"]+)"?$/i);
    if (m) {
      for (const [p, b] of this.blocks) if ((m[1].toUpperCase() === "UUID" ? b.uuid : b.label) === m[2]) return p;
      return spec;
    }
    return this.lvOf(spec)?.path ?? spec;
  }
  vgSize = (vg: string) => [...this.pvs].filter(([, v]) => v === vg).reduce((a, [p]) => a + Math.max(0, Math.floor((this.find(p)?.size ?? 0) / (4 * M)) * 4 * M - 4 * M), 0);
  vgFree = (vg: string) => this.vgSize(vg) - [...this.vgs.get(vg)!.lvs.values()].reduce((a, b) => a + b, 0);
  inUse = (dev: string) => this.mounts.some((m) => m.dev === dev) || this.swaps.has(dev) || !!this.pvs.get(dev) || [...this.mds.values()].some((m) => m.devs.includes(dev));

  format(dev: string, fs: string, label?: string) {
    this.blocks.set(dev, { fs, label, uuid: uuid(dev + fs), root: newDir() });
  }
  mount(dev: string, dir: string, fs: string, opts: string) {
    this.mounts.push({ dev, dir, fs, opts });
    let root = this.blocks.get(dev)?.root;
    if (!root) {
      root = newDir();
      if (dev.startsWith("/dev/")) this.blocks.set(dev, { ...this.blocks.get(dev), root });
    }
    // NFS·CIFS 같은 원격 공유는 빈 폴더로 보인다
    this.sys.fs.mounts.set(dir, opts.includes("bind") ? (this.sys.fs.get(dev) ?? root) : root);
  }
  umount(target: string): boolean {
    const i = this.mounts.findLastIndex((m) => m.dir === target || m.dev === target);
    if (i < 1) return false;
    this.sys.fs.mounts.delete(this.mounts[i].dir);
    this.mounts.splice(i, 1);
    return true;
  }
  fstab() {
    return this.sys.fs
      .readOr("/etc/fstab")
      .split("\n")
      .filter((l) => l.trim() && !l.trim().startsWith("#"))
      .map((l) => l.trim().split(/\s+/))
      .map(([spec, dir, fs = "auto", opts = "defaults"]) => ({ spec, dir, fs, opts, bad: !dir }));
  }
  createPart(d: Disk, n: number, start: number, size: number, type: string) {
    d.parts.push({ n, start, size, type });
    d.parts.sort((a, b) => a.n - b.n);
    this.nodes(d.name);
  }
  setParts(d: Disk, parts: Part[]) {
    for (const p of d.parts) if (!parts.some((x) => x.n === p.n)) {
      this.undev(`/dev/${d.name}${p.n}`);
      this.blocks.delete(`/dev/${d.name}${p.n}`);
    }
    d.parts = parts;
    this.nodes(d.name);
  }
  addLv(vg: string, lv: string, size: number) {
    this.vgs.get(vg)!.lvs.set(lv, size);
    this.dev(`/dev/${vg}/${lv}`);
    this.dev(`/dev/mapper/${vg.replace(/-/g, "--")}-${lv.replace(/-/g, "--")}`);
  }
  dropLv(vg: string, lv: string) {
    this.vgs.get(vg)!.lvs.delete(lv);
    this.blocks.delete(`/dev/${vg}/${lv}`);
    this.undev(`/dev/${vg}/${lv}`);
    this.undev(`/dev/mapper/${vg.replace(/-/g, "--")}-${lv.replace(/-/g, "--")}`);
  }
  addMd(name: string, md: { level: string; devs: string[]; spares: string[] }) {
    this.mds.set(name, md);
    this.dev(`/dev/${name}`);
  }
  firstFree = (d: Disk) => Math.max(M, ...d.parts.map((p) => p.start + p.size));

  facts(): { key: string; text: string }[] {
    const out: { key: string; text: string }[] = [];
    const add = (text: string) => out.push({ key: `disk:${text}`, text });
    for (const d of this.disks.slice(1)) for (const p of d.parts) add(`파티션 /dev/${d.name}${p.n} ${human(p.size)} ${p.type.replace(/ (filesystem|autodetect)$/, "")}`);
    for (const [p, b] of this.blocks) if (b.fs && !p.startsWith("/dev/sda")) add(`파일시스템 ${p} ${b.fs}${b.label ? ` LABEL=${b.label}` : ""}`);
    for (const [p, vg] of this.pvs) add(`PV ${p}${vg ? ` → VG ${vg}` : ""}`);
    for (const [vg, v] of this.vgs) {
      add(`VG ${vg}`);
      for (const [lv, size] of v.lvs) add(`LV ${vg}/${lv} ${human(size)}`);
    }
    for (const [n, m] of this.mds) add(`RAID /dev/${n} level ${m.level} (${[...m.devs].sort().join(" ")}${m.spares.length ? ` 예비 ${m.spares.join(" ")}` : ""})`);
    for (const m of this.mounts.slice(1)) add(`마운트 ${m.dev} → ${m.dir}`);
    for (const s of this.swaps) if (s !== "/dev/sda5") add(`스왑 ${s}`);
    return out;
  }
}

// ── 명령 ────────────────────────────────────────────────────

const need = (c: Ctx, dev: string) => c.sys.disks.find(dev) !== null;

function* fdisk(c: Ctx): Run {
  const D = c.sys.disks;
  if (c.args.includes("-l")) {
    const only = c.args.filter((a) => !a.startsWith("-"));
    for (const d of D.disks) if (!only.length || only.includes(`/dev/${d.name}`)) c.out(table(d));
    return 0;
  }
  const path = c.args.at(-1);
  if (!path) return c.fail("bad usage\nTry 'fdisk --help' for more information.");
  const found = D.find(path);
  if (!found?.disk || found.part) return c.fail(`cannot open ${path}: No such file or directory`);
  const d = found.disk;
  let parts = d.parts.map((p) => ({ ...p }));
  let label = d.label;
  c.out(`\nWelcome to fdisk (util-linux 2.41).\nChanges will remain in memory only, until you decide to write them.\nBe careful before using the write command.\n\n`);
  if (!label) {
    label = "dos";
    c.line("Device does not contain a recognized partition table.\nCreated a new DOS (MBR) disklabel with disk identifier 0x5c0e1b2a.\n");
  }
  const free = () => Math.max(M, ...parts.map((p) => p.start + p.size));
  for (;;) {
    const cmd = (yield* c.ask({ prompt: "Command (m for help): ", def: "q" })).trim();
    switch (cmd) {
      case "m":
        c.line("\nHelp:\n  d   delete a partition\n  l   list known partition types\n  n   add a new partition\n  p   print the partition table\n  t   change a partition type\n  g   create a new empty GPT partition table\n  o   create a new empty MBR (DOS) partition table\n  w   write table to disk and exit\n  q   quit without saving changes\n");
        break;
      case "p":
        c.out(table({ ...d, label, parts }));
        break;
      case "g":
      case "o":
        label = cmd === "g" ? "gpt" : "dos";
        parts = [];
        c.line(cmd === "g" ? "Created a new GPT disklabel (GUID: 5C0E1B2A-0000-4000-A000-000000000001)." : "Created a new DOS (MBR) disklabel with disk identifier 0x5c0e1b2a.");
        break;
      case "l":
        c.line("83 Linux   82 Linux swap   8e Linux LVM   fd Linux raid auto   7 HPFS/NTFS   c W95 FAT32");
        break;
      case "n": {
        let kind = "p";
        const primaries = parts.filter((p) => p.n <= 4).length;
        const ext = parts.find((p) => p.type === "Extended");
        if (label === "dos") {
          c.line(`Partition type\n   p   primary (${primaries} primary, ${ext ? 1 : 0} extended, ${4 - primaries} free)\n${ext ? "   l   logical (numbered from 5)" : "   e   extended (container for logical partitions)"}`);
          kind = (yield* c.ask({ prompt: "Select (default p): ", accepts: /^[pel]?$/, def: "" })).trim() || "p";
        }
        let n = 1;
        while (parts.some((p) => p.n === n) || (kind === "l" && n < 5)) n++;
        if (kind !== "l") {
          const a = (yield* c.ask({ prompt: `Partition number (${n}-${label === "gpt" ? 128 : 4}, default ${n}): `, accepts: /^\d*$/, def: "" })).trim();
          if (a) n = Number(a);
        } else c.line(`Adding logical partition ${n}`);
        const start = kind === "l" ? Math.max(ext!.start + M, ...parts.filter((p) => p.n >= 5).map((p) => p.start + p.size + M)) : free();
        const limit = kind === "l" ? ext!.start + ext!.size : d.size;
        const last = limit / 512 - 1;
        yield* c.ask({ prompt: `First sector (${start / 512}-${last}, default ${start / 512}): `, accepts: /^\d*$/, def: "" });
        const end = (yield* c.ask({ prompt: `Last sector, +/-sectors or +/-size{K,M,G,T,P} (${start / 512}-${last}, default ${last}): `, accepts: /^(\+?[\d.]*[KMGT]?)?$/i, def: "" })).trim();
        const size = !end ? limit - start : end.startsWith("+") ? parseSize(end) : (Number(end) + 1) * 512 - start;
        if (!size || size <= 0 || start + size > limit + M) {
          c.line("Value out of range.");
          break;
        }
        parts.push({ n, start, size, type: kind === "e" ? "Extended" : label === "gpt" ? "Linux filesystem" : "Linux" });
        parts.sort((a, b) => a.n - b.n);
        c.line(`\nCreated a new partition ${n} of type '${parts.find((p) => p.n === n)!.type}' and of size ${human(size)}iB.\n`);
        break;
      }
      case "d":
      case "t": {
        if (!parts.length) {
          c.line("No partition is defined yet!");
          break;
        }
        let n = parts.at(-1)!.n;
        if (parts.length > 1) n = Number((yield* c.ask({ prompt: `Partition number (${parts.map((p) => p.n).join(",")}, default ${n}): `, accepts: /^\d*$/, def: "" })).trim() || n);
        else c.line(`Selected partition ${n}`);
        const p = parts.find((x) => x.n === n);
        if (!p) {
          c.line(`Partition ${n} does not exist yet!`);
          break;
        }
        if (cmd === "d") {
          parts = parts.filter((x) => x !== p);
          c.line(`Partition ${n} has been deleted.\n`);
          break;
        }
        const t = (yield* c.ask({ prompt: "Hex code or alias (type L to list all): ", accepts: /^\w*$/, def: "" })).trim().toLowerCase();
        const name = PART_TYPES[t.replace(/^0+(?=\w)/, "")];
        if (!name) {
          c.line("Type of partition is unchanged.");
          break;
        }
        c.line(`Changed type of partition '${p.type}' to '${name}'.\n`);
        p.type = name;
        break;
      }
      case "w":
        d.label = label;
        D.setParts(d, parts);
        c.line("The partition table has been altered.\nCalling ioctl() to re-read partition table.\nSyncing disks.\n");
        return 0;
      case "q":
        return 0;
      case "":
        break;
      default:
        c.line(`${cmd}: unknown command`);
    }
  }
}
function table(d: Disk): string {
  let s = `Disk /dev/${d.name}: ${human(d.size)}iB, ${d.size} bytes, ${d.size / 512} sectors\nUnits: sectors of 1 * 512 = 512 bytes\n`;
  if (d.label) s += `Disklabel type: ${d.label}\n`;
  if (d.parts.length) s += `\nDevice     ${"Start".padStart(10)} ${"End".padStart(10)} ${"Sectors".padStart(10)}  Size Type\n`;
  for (const p of d.parts) s += `/dev/${d.name}${p.n}  ${String(p.start / 512).padStart(10)} ${String((p.start + p.size) / 512 - 1).padStart(10)} ${String(p.size / 512).padStart(10)} ${human(p.size).padStart(5)} ${p.type}\n`;
  return s + "\n";
}

function lsblk(c: Ctx): number {
  const D = c.sys.disks;
  const fs = c.args.some((a) => /^-\w*f/.test(a));
  c.line(fs ? "NAME                  FSTYPE      LABEL  UUID                                 MOUNTPOINTS" : "NAME                  MAJ:MIN RM  SIZE RO TYPE  MOUNTPOINTS");
  const row = (depth: string, name: string, path: string, size: number, type: string, i: number) => {
    const b = D.blocks.get(path);
    const at = D.mounts.filter((m) => m.dev === path).map((m) => m.dir).concat(D.swaps.has(path) ? ["[SWAP]"] : []).join(" ");
    const kind = b?.fs ?? (D.pvs.has(path) ? "LVM2_member" : [...D.mds.values()].some((m) => m.devs.includes(path)) ? "linux_raid_member" : "");
    c.line(fs ? `${(depth + name).padEnd(22)}${kind.padEnd(12)}${(b?.label ?? "").padEnd(7)}${(b?.uuid ?? "").padEnd(37)}${at}`.trimEnd() : `${(depth + name).padEnd(22)}${`8:${i}`.padEnd(8)} 0 ${human(size).padStart(5)}  0 ${type.padEnd(5)} ${at}`.trimEnd());
  };
  const children = (path: string, pre: string) => {
    const vg = D.pvs.get(path);
    if (vg && D.vgs.has(vg)) for (const [lv, size] of D.vgs.get(vg)!.lvs) row(pre + "└─", `${vg}-${lv}`, `/dev/${vg}/${lv}`, size, "lvm", 0);
    for (const [n, m] of D.mds) if (m.devs.includes(path) || m.spares.includes(path)) row(pre + "└─", n, `/dev/${n}`, D.mdSize(m), `raid${m.level}`, 0);
  };
  D.disks.forEach((d, i) => {
    row("", d.name, `/dev/${d.name}`, d.size, "disk", i * 16);
    children(`/dev/${d.name}`, "");
    d.parts.forEach((p, j) => {
      const last = j === d.parts.length - 1;
      row(last ? "└─" : "├─", `${d.name}${p.n}`, `/dev/${d.name}${p.n}`, p.size, "part", i * 16 + p.n);
      children(`/dev/${d.name}${p.n}`, last ? "  " : "│ ");
    });
  });
  if (!fs) c.line(`sr0                   11:0     1 1024M  0 rom`);
  return 0;
}

function* mkfs(c: Ctx): Run {
  const { o, rest } = c.opts("t:L:FfqN:m:n:b:i:jO:");
  const type = o.t ?? c.name.split(".")[1] ?? "ext2";
  const D = c.sys.disks;
  const raw = rest.filter((r) => r.startsWith("/dev/"))[0] ?? rest[0];
  if (!raw) return c.raw(`Usage: ${c.name} [options] device`);
  const dev = D.resolve(raw);
  if (!need(c, dev)) return c.raw(`The file ${raw} does not exist and no size was specified.`);
  if (D.mounts.some((m) => m.dev === dev)) return c.raw(`${raw} is mounted; will not make a filesystem here!`);
  const size = D.find(dev)!.size;
  const old = D.blocks.get(dev)?.fs;
  if (type.startsWith("ext")) {
    c.line("mke2fs 1.47.2 (1-Jan-2025)");
    if (old && !o.F) {
      c.line(`${raw} contains a ${old} file system`);
      if (!/^y/i.test(yield* c.ask({ prompt: "Proceed anyway? (y,N) ", accepts: /^(y|n|yes|no)?$/i, def: "y" }))) return 1;
    }
  } else if (old && !o.f && type === "xfs") return c.raw(`mkfs.xfs: ${raw} appears to contain an existing filesystem (${old}).\nmkfs.xfs: Use the -f option to force overwrite.`);
  D.format(dev, type, o.L ?? (type === "vfat" ? o.n : undefined));
  if (type.startsWith("ext")) c.line(`Creating filesystem with ${size / 4096} 4k blocks\nFilesystem UUID: ${D.blocks.get(dev)!.uuid}\nWriting superblocks and filesystem accounting information: done\n`);
  else c.line(`meta-data=${raw} blocks=${size / 4096}`);
  return 0;
}

function doMount(c: Ctx, spec: string, dir: string, type: string, opts: string): number {
  const D = c.sys.disks;
  const at = normalize(dir, c.sh.cwd);
  const msg = (m: string) => (c.raw(`mount: ${dir}: ${m}`), 32);
  if (!c.sys.fs.isDir(at)) return msg("mount point does not exist.");
  const remote = /^(nfs4?|cifs|smb3)$/.test(type) || /^(\/\/|[\w.-]+:\/)/.test(spec);
  if (remote) {
    const tool = /^\/\//.test(spec) ? ["mount.cifs", "cifs-utils"] : ["mount.nfs", "nfs-common"];
    if (!c.sys.hasCommand(tool[0])) return msg(`bad option; for several filesystems (e.g. nfs, cifs) you might need a /sbin/${tool[0]} helper program. (${tool[1]} 패키지가 필요합니다)`);
    D.mount(spec, at, type && type !== "auto" ? type : /^\/\//.test(spec) ? "cifs" : "nfs4", opts);
    return 0;
  }
  if (opts.split(",").includes("bind")) {
    D.mount(normalize(spec, c.sh.cwd), at, "none", opts);
    return 0;
  }
  const dev = D.resolve(spec);
  if (type === "tmpfs") {
    D.mount(spec, at, "tmpfs", opts);
    return 0;
  }
  if (!need(c, dev)) return msg(/=/.test(spec) ? `can't find ${spec}.` : `special device ${spec} does not exist.`);
  if (D.mounts.some((m) => m.dev === dev && m.dir === at)) return msg(`${spec} already mounted on ${at}.`);
  const fs = D.blocks.get(dev)?.fs;
  if (!fs || fs === "swap" || (type && type !== "auto" && type !== fs)) return msg(`wrong fs type, bad option, bad superblock on ${spec}, missing codepage or helper program, or other error.`);
  D.mount(dev, at, fs, opts);
  return 0;
}

const mount: Cmd = (c) => {
  const D = c.sys.disks;
  const { o, rest } = c.opts("t:o:avrwL:U:", { bind: "B", all: "a" });
  if (o.a) {
    let s = 0;
    for (const f of D.fstab()) {
      if (f.bad || f.fs === "swap" || f.opts.includes("noauto") || f.dir === "/" || !f.dir.startsWith("/") || D.mounts.some((m) => m.dir === f.dir)) continue;
      if (f.fs === "iso9660" || f.fs.startsWith("udf")) continue;
      s ||= doMount(c, f.spec, f.dir, f.fs, f.opts);
    }
    return s;
  }
  if (!rest.length && !o.U && !o.L) {
    for (const m of D.mounts) c.line(`${m.dev} on ${m.dir} type ${m.fs} (${m.opts.replace("defaults", "rw,relatime")})`);
    return 0;
  }
  if (o.o?.includes("remount")) {
    const at = normalize(rest.at(-1)!, c.sh.cwd);
    const m = D.mounts.find((x) => x.dir === at);
    if (!m) return c.raw(`mount: ${rest.at(-1)}: mount point not mounted or bad option.`, 32);
    m.opts = D.fstab().find((f) => f.dir === at)?.opts ?? m.opts;
    return 0;
  }
  if (o.U) rest.unshift(`UUID=${o.U}`);
  if (o.L) rest.unshift(`LABEL=${o.L}`);
  if (rest.length === 1) {
    const f = D.fstab().find((x) => x.dir === normalize(rest[0], c.sh.cwd) || D.resolve(x.spec) === D.resolve(rest[0]));
    if (!f) return c.raw(`mount: ${rest[0]}: can't find in /etc/fstab.`, 1);
    return doMount(c, f.spec, f.dir, f.fs, f.opts);
  }
  return doMount(c, rest[0], rest[1], o.t ?? "", o.B ? "bind" : (o.o ?? "rw,relatime"));
};

const size = (c: Ctx, s: string, vg: string, base = 0): number | null => {
  const m = s.match(/^\+?(\d+)%(FREE|VG)?$/i);
  if (m) return Math.floor(((m[2]?.toUpperCase() === "VG" ? c.sys.disks.vgSize(vg) : c.sys.disks.vgFree(vg)) * Number(m[1])) / 100 / (4 * M)) * 4 * M + (s.startsWith("+") ? base : 0);
  const n = parseSize(/[KMGT]/i.test(s) ? s : s + "M");
  return n === null ? null : n + (s.startsWith("+") ? base : 0);
};

export const DISK_COMMANDS: Record<string, Cmd> = {
  fdisk,
  lsblk,
  mkfs,
  ...Object.fromEntries(["mkfs.ext4", "mkfs.ext3", "mkfs.ext2", "mkfs.xfs", "mkfs.btrfs", "mkfs.vfat", "mkfs.fat"].map((n) => [n, mkfs])),
  mke2fs: mkfs,
  mount,
  umount: (c) => {
    const { o, rest } = c.opts("alfR");
    const D = c.sys.disks;
    if (o.a) {
      for (const m of D.mounts.slice(1).reverse()) D.umount(m.dir);
      return 0;
    }
    if (!rest.length) return c.fail("bad usage");
    let s = 0;
    for (const r of rest) {
      const at = normalize(r, c.sh.cwd);
      if (c.sh.cwd === at || c.sh.cwd.startsWith(at + "/")) s = c.raw(`umount: ${r}: target is busy.`, 32);
      else if (!D.umount(D.resolve(at)) && !D.umount(r)) s = c.raw(`umount: ${r}: not mounted.`, 32);
    }
    return s;
  },
  findmnt: (c) => {
    c.line("TARGET                SOURCE               FSTYPE OPTIONS");
    for (const m of c.sys.disks.mounts) c.line(`${m.dir.padEnd(22)}${m.dev.padEnd(21)}${m.fs.padEnd(7)}${m.opts}`);
  },
  blkid: (c) => {
    const { o, rest } = c.opts("s:o:");
    let any = false;
    for (const [p, b] of c.sys.disks.blocks) {
      if (!b.fs || (rest.length && !rest.some((r) => c.sys.disks.resolve(r) === p))) continue;
      any = true;
      if (o.o === "value") c.line(o.s === "TYPE" ? b.fs : b.uuid);
      else c.line(`${c.sys.disks.lvOf(p) ? p.replace(/^\/dev\/([^/]+)\//, "/dev/mapper/$1-") : p}:${b.label ? ` LABEL="${b.label}"` : ""} UUID="${b.uuid}"${o.s ? "" : ` BLOCK_SIZE="4096" TYPE="${b.fs}"`}`);
    }
    return any ? 0 : 2;
  },
  df: (c) => {
    const human_ = c.args.some((a) => /^-\w*h/.test(a));
    const type = c.args.some((a) => /^-\w*T/.test(a));
    c.line(`Filesystem            ${type ? "Type  " : ""}${human_ ? " Size  Used Avail" : "1K-blocks     Used Available"} Use% Mounted on`);
    for (const m of c.sys.disks.mounts) {
      const total = c.sys.disks.find(m.dev)?.size ?? 20 * G;
      const used = m.dir === "/" ? 2.1 * G : total * 0.002;
      const show = (n: number, w: number) => (human_ ? human(n) : String(Math.round(n / K))).padStart(w);
      c.line(`${m.dev.padEnd(22)}${type ? m.fs.padEnd(6) : ""}${human_ ? `${show(total, 5)} ${show(used, 5)} ${show(total - used, 5)}` : `${show(total, 9)} ${show(used, 8)} ${show(total - used, 9)}`} ${String(Math.ceil((used / total) * 100)).padStart(3)}% ${m.dir}`);
    }
  },
  mkswap: (c) => {
    const dev = c.sys.disks.resolve(c.args.at(-1) ?? "");
    const file = c.sys.fs.get(c.path(dev));
    if (!need(c, dev) && file?.type !== "file") return c.fail(`cannot open ${c.args.at(-1)}: No such file or directory`);
    c.sys.disks.format(dev, "swap");
    c.line(`Setting up swapspace version 1\nno label, UUID=${c.sys.disks.blocks.get(dev)!.uuid}`);
  },
  swapon: (c) => {
    const D = c.sys.disks;
    if (c.args.includes("--show") || c.args.includes("-s") || !c.args.length) {
      c.line("NAME      TYPE      SIZE USED PRIO");
      for (const s of D.swaps) c.line(`${s} partition ${human(D.find(s)?.size ?? G)}   0B   -2`);
      return 0;
    }
    const list = c.args.includes("-a") ? D.fstab().filter((f) => f.fs === "swap").map((f) => D.resolve(f.spec)) : [D.resolve(c.args.at(-1)!)];
    for (const d of list) {
      if (D.blocks.get(d)?.fs !== "swap") return c.fail(`${d}: read swap header failed`);
      D.swaps.add(d);
    }
  },
  swapoff: (c) => {
    if (c.args.includes("-a")) c.sys.disks.swaps.clear();
    else if (!c.sys.disks.swaps.delete(c.sys.disks.resolve(c.args[0] ?? ""))) return c.fail(`${c.args[0]}: swapoff failed: Invalid argument`);
  },
  parted: (c) => {
    const D = c.sys.disks;
    const args = c.args.filter((a) => !/^(-s|--script|-a|optimal|-l)$/.test(a));
    const f = D.find(args[0] ?? "");
    if (!f?.disk || f.part) return c.raw(`Error: Could not stat device ${args[0] ?? ""} - No such file or directory.`);
    const d = f.disk;
    const words = args.slice(1).join(" ").split(/\s+/).filter(Boolean);
    const pos = (s: string) => (s.endsWith("%") ? (d.size * parseFloat(s)) / 100 : (parseSize(s) ?? 0));
    while (words.length) {
      const w = words.shift();
      if (w === "mklabel") {
        d.label = words.shift() === "gpt" ? "gpt" : "dos";
        D.setParts(d, []);
      } else if (w === "mkpart") {
        words.shift();
        if (words[0] && !/^[\d.]+\s*(%|[KMGT]i?B?)?$/i.test(words[0])) words.shift();
        const start = Math.max(M, pos(words.shift() ?? "0%"));
        const end = pos(words.shift() ?? "100%");
        D.createPart(d, d.parts.length + 1, start, end - start, "Linux");
      } else if (w === "rm") {
        const n = Number(words.shift());
        D.setParts(d, d.parts.filter((p) => p.n !== n));
      } else if (w === "set") {
        const p = d.parts.find((x) => x.n === Number(words[0]));
        if (p) p.type = { lvm: "Linux LVM", raid: "Linux RAID", swap: "Linux swap" }[words[1]] ?? p.type;
        words.splice(0, 3);
      } else if (w === "print" || w === "p") c.out(table(d));
    }
    if (args.length < 2) return c.raw("이 훈련기에서는 parted를 한 줄 명령으로만 쓸 수 있습니다. 예: parted -s /dev/sdb mklabel gpt mkpart primary ext4 0% 100%");
  },
  partprobe: () => 0,
  pvcreate: (c) => {
    for (const d of c.args.filter((a) => !a.startsWith("-"))) {
      const dev = c.sys.disks.resolve(d);
      if (!need(c, dev)) return c.raw(`  No device found for ${d}.`, 5);
      if (c.sys.disks.inUse(dev)) return c.raw(`  Can't initialize physical volume "${d}" of volume group without -ff`, 5);
      c.sys.disks.pvs.set(dev, "");
      c.line(`  Physical volume "${d}" successfully created.`);
    }
  },
  vgcreate: (c) => {
    const { rest } = c.opts("s:");
    const [vg, ...devs] = rest;
    const D = c.sys.disks;
    if (!vg || !devs.length) return c.raw("  No command with matching syntax recognised.  Run 'vgcreate --help' for more information.", 3);
    if (D.vgs.has(vg)) return c.raw(`  A volume group called ${vg} already exists.`, 5);
    for (const d of devs) if (!need(c, D.resolve(d))) return c.raw(`  No device found for ${d}.`, 5);
    for (const d of devs) D.pvs.set(D.resolve(d), vg);
    D.vgs.set(vg, { pe: 4 * M, lvs: new Map() });
    c.line(`  Volume group "${vg}" successfully created`);
  },
  vgextend: (c) => {
    const [vg, ...devs] = c.args;
    if (!c.sys.disks.vgs.has(vg)) return c.raw(`  Volume group "${vg}" not found`, 5);
    for (const d of devs) {
      if (!need(c, d)) return c.raw(`  No device found for ${d}.`, 5);
      c.sys.disks.pvs.set(d, vg);
    }
    c.line(`  Volume group "${vg}" successfully extended`);
  },
  lvcreate: (c) => {
    const D = c.sys.disks;
    const { o, rest } = c.opts("L:l:n:y", { name: "n:", size: "L:", extents: "l:" });
    const vg = rest[0]?.replace(/^\/dev\//, "");
    if (!D.vgs.has(vg)) return c.raw(`  Volume group "${vg ?? ""}" not found`, 5);
    const name = o.n ?? `lvol${D.vgs.get(vg)!.lvs.size}`;
    if (D.vgs.get(vg)!.lvs.has(name)) return c.raw(`  Logical Volume "${name}" already exists in volume group "${vg}"`, 5);
    const n = o.l && /^\d+$/.test(o.l) ? Number(o.l) * 4 * M : size(c, o.L ?? o.l ?? "", vg);
    if (!n) return c.raw("  Please specify either size or extents", 3);
    if (n > D.vgFree(vg)) return c.raw(`  Volume group "${vg}" has insufficient free space (${D.vgFree(vg) / 4 / M} extents): ${n / 4 / M} required.`, 5);
    D.addLv(vg, name, n);
    c.line(`  Logical volume "${name}" created.`);
  },
  lvextend: (c) => {
    const D = c.sys.disks;
    const { o, rest } = c.opts("L:l:r", { resizefs: "r" });
    const lv = D.lvOf(rest[0]?.startsWith("/dev/") ? rest[0] : `/dev/${rest[0]}`);
    if (!lv) return c.raw(`  Failed to find logical volume "${rest[0]}"`, 5);
    const now = D.vgs.get(lv.vg)!.lvs.get(lv.lv)!;
    const n = size(c, o.L ?? o.l ?? "", lv.vg, now);
    if (!n || n - now > D.vgFree(lv.vg)) return c.raw("  Insufficient free space", 5);
    D.vgs.get(lv.vg)!.lvs.set(lv.lv, n);
    c.line(`  Size of logical volume ${lv.vg}/${lv.lv} changed from ${human(now)}iB to ${human(n)}iB.\n  Logical volume ${lv.vg}/${lv.lv} successfully resized.`);
  },
  lvremove: (c) => {
    const p = c.args.find((a) => !a.startsWith("-")) ?? "";
    const lv = c.sys.disks.lvOf(p.startsWith("/dev/") ? p : `/dev/${p}`);
    if (!lv) return c.raw(`  Failed to find logical volume "${p}"`, 5);
    c.sys.disks.dropLv(lv.vg, lv.lv);
    c.line(`  Logical volume "${lv.lv}" successfully removed.`);
  },
  vgremove: (c) => {
    const vg = c.args.find((a) => !a.startsWith("-")) ?? "";
    const D = c.sys.disks;
    if (!D.vgs.has(vg)) return c.raw(`  Volume group "${vg}" not found`, 5);
    for (const lv of [...D.vgs.get(vg)!.lvs.keys()]) D.dropLv(vg, lv);
    D.vgs.delete(vg);
    for (const [p, v] of D.pvs) if (v === vg) D.pvs.set(p, "");
    c.line(`  Volume group "${vg}" successfully removed`);
  },
  pvremove: (c) => {
    for (const d of c.args) if (c.sys.disks.pvs.delete(d)) c.line(`  Labels on physical volume "${d}" successfully wiped.`);
  },
  pvs: (c) => {
    c.line("  PV         VG     Fmt  Attr PSize   PFree");
    for (const [p, vg] of c.sys.disks.pvs) c.line(`  ${p.padEnd(10)} ${vg.padEnd(6)} lvm2 a--  <${human(c.sys.disks.find(p)?.size ?? 0, 2)}`);
  },
  vgs: (c) => {
    c.line("  VG     #PV #LV #SN Attr   VSize   VFree");
    for (const [n, v] of c.sys.disks.vgs) c.line(`  ${n.padEnd(6)} ${String([...c.sys.disks.pvs.values()].filter((x) => x === n).length).padStart(3)} ${String(v.lvs.size).padStart(3)}   0 wz--n- ${human(c.sys.disks.vgSize(n), 2).padStart(7)} ${human(Math.max(0, c.sys.disks.vgFree(n)), 2).padStart(7)}`);
  },
  lvs: (c) => {
    c.line("  LV     VG     Attr       LSize");
    for (const [n, v] of c.sys.disks.vgs) for (const [lv, s] of v.lvs) c.line(`  ${lv.padEnd(6)} ${n.padEnd(6)} -wi-a----- ${human(s, 2)}`);
  },
  resize2fs: (c) => (need(c, c.sys.disks.resolve(c.args[0] ?? "")) ? c.line("resize2fs 1.47.2 (1-Jan-2025)\nThe filesystem is now resized.") : c.fail(`${c.args[0]}: No such file or directory`)),
  xfs_growfs: () => 0,
  mdadm: function* (c) {
    const D = c.sys.disks;
    const a = c.args.flatMap((x) => (x.startsWith("--") && x.includes("=") ? [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=") + 1)] : [x]));
    const val = (...k: string[]) => {
      for (const x of k) {
        const i = a.indexOf(x);
        if (i >= 0) return a[i + 1];
        if (x.length === 2) {
          const hit = a.find((y) => new RegExp(`^${x}\\d+$`).test(y));
          if (hit) return hit.slice(2);
        }
      }
    };
    if (a.includes("--create") || a.includes("-C") || a.includes("-Cv")) {
      const name = a.find((x) => /^\/dev\/md/.test(x))?.slice(5);
      const level = val("--level", "-l")?.replace(/^raid|^mirror$|^stripe$/, (m) => ({ mirror: "1", stripe: "0" })[m] ?? "");
      const n = Number(val("--raid-devices", "-n"));
      const devs = a.filter((x) => /^\/dev\/(?!md)/.test(x));
      const extra = Number(val("--spare-devices", "-x") ?? 0);
      if (!name || !level || !n) return c.fail("an md device, --level and --raid-devices are required.", 2);
      if (devs.length !== n + extra) return c.fail(`You have listed ${devs.length > n + extra ? "more" : "fewer"} devices (${devs.length}) than are in the array(${n})!`, 2);
      for (const d of devs) if (!need(c, d)) return c.fail(`cannot open ${d}: No such file or directory`, 2);
      if (level === "1" && !a.includes("--run") && !a.some((x) => x.startsWith("--metadata"))) {
        c.line("mdadm: Note: this array has metadata at the start and\n    may not be suitable as a boot device.");
        if (!/^y/i.test(yield* c.ask({ prompt: "Continue creating array [y/N]? ", accepts: /^(y|n|yes|no)?$/i, def: "y" }))) return c.raw("mdadm: create aborted.");
      }
      D.addMd(name, { level, devs: devs.slice(0, n), spares: devs.slice(n) });
      c.line(`mdadm: Defaulting to version 1.2 metadata\nmdadm: array /dev/${name} started.`);
      return 0;
    }
    if (a.includes("--detail") || a.includes("-D") || a.includes("-Ds") || a.includes("--scan")) {
      if (a.includes("--scan") || a.includes("-Ds")) {
        for (const [n] of D.mds) c.line(`ARRAY /dev/${n} metadata=1.2 UUID=${uuid(n).replace(/-/g, "").replace(/(.{8})(?=.)/g, "$1:")}`);
        return 0;
      }
      const n = a.find((x) => /^\/dev\/md/.test(x))?.slice(5) ?? "";
      const m = D.mds.get(n);
      if (!m) return c.fail(`cannot open /dev/${n}: No such file or directory`);
      c.line(`/dev/${n}:\n        Raid Level : raid${m.level}\n        Array Size : ${D.mdSize(m) / K} (${human(D.mdSize(m))}iB)\n      Raid Devices : ${m.devs.length}\n             State : clean\n\n    Number   State         Device`);
      m.devs.forEach((d, i) => c.line(`       ${i}     active sync   ${d}`));
      m.spares.forEach((d) => c.line(`       -     spare   ${d}`));
      return 0;
    }
    if (a.includes("--stop") || a.includes("-S")) {
      const n = a.find((x) => /^\/dev\/md/.test(x))?.slice(5) ?? "";
      if (!D.mds.delete(n)) return c.fail(`error opening /dev/${n}: No such file or directory`);
      D.blocks.delete(`/dev/${n}`);
      c.line(`mdadm: stopped /dev/${n}`);
      return 0;
    }
    c.sys.record(c);
    return 0;
  },
};
