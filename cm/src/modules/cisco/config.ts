/** running-config 모델: 줄과 하위 섹션으로 된 나무 */

export interface Line {
  text: string;
  /** 같은 id의 줄은 서로 교체된다 */
  id: string;
}
export interface Section {
  header: string;
  mode: string;
  lines: Line[];
  children: Section[];
}

export const section = (header: string, mode: string, lines: string[] = []): Section => ({
  header,
  mode,
  lines: lines.map((text) => ({ text, id: text.replace(/^no /, "") })),
  children: [],
});

export const cloneSection = (s: Section): Section => structuredClone(s);
export const has = (s: Section, text: string) => s.lines.some((l) => l.text === text);
/** prefix로 시작하는 줄의 나머지 부분 */
export function valueOf(s: Section, prefix: string): string | undefined {
  return s.lines.find((l) => l.text.startsWith(prefix + " "))?.text.slice(prefix.length + 1);
}
export const child = (s: Section, header: string) => s.children.find((c) => c.header === header);

export function setLine(s: Section, text: string, id: string) {
  const i = s.lines.findIndex((l) => l.id === id);
  const line = { text, id };
  s.lines = s.lines.filter((l, j) => l.id !== id || j === i);
  if (i >= 0) s.lines[i] = line;
  else s.lines.push(line);
}

/** text와 같거나 text로 시작하는 줄·섹션을 지운다. 지운 개수를 돌려준다 */
export function removeMatching(s: Section, text: string, keep: (c: Section) => boolean = () => false): number {
  const hit = (t: string) => t === text || t.startsWith(text + " ");
  const before = s.lines.length + s.children.length;
  s.lines = s.lines.filter((l) => !hit(l.text));
  s.children = s.children.filter((c) => !hit(c.header) || keep(c));
  return before - s.lines.length - s.children.length;
}

// ---------- show running-config 출력 순서 ----------

const ROOT_ORDER = [
  /^(no )?service /, /^hostname/, /^boot/, /^enable/, /^security /, /^(no )?aaa/, /^clock/, /^ptp/, /^(no )?ip cef/, /^no ip routing|^ip routing/, /^ip dhcp/,
  /^(no )?ip domain/, /^ip name-server/, /^(no )?ipv6 (unicast|cef)/, /^ipv6 dhcp/, /^vtp/, /^login /, /^license/, /^username/, /^(no )?spanning-tree/, /^key /, /^vlan/,
  /^track/, /^ip (ssh|ftp|tftp|scp)/, /^class-map/, /^policy-map/, /^zone /, /^zone-pair/, /^crypto/, /^interface/, /^router/,
  /^ip (local|forward|http|nat|route|default|classless|flow|prefix|as-path)/, /^ip access-list/, /^access-list/, /^ip sla/, /^logging/, /^ipv6/, /^route-map/,
  /^snmp/, /^(tacacs|radius)/, /^telephony/, /^ephone/, /^dial-peer|^voice/, /^banner/, /^parser/, /^line/, /^ntp/,
];
const rank = (t: string) => {
  const i = ROOT_ORDER.findIndex((r) => r.test(t));
  return i < 0 ? 29.5 : i;
};

const IF_ORDER = ["Loopback", "Tunnel", "Port-channel", "FastEthernet", "GigabitEthernet", "Serial", "Virtual-Template", "Dialer", "Vlan"];
export function compareIf(a: string, b: string): number {
  const split = (n: string): [number, number[]] => {
    const m = n.match(/^([A-Za-z-]+)([\d/.]+)/);
    return [IF_ORDER.indexOf(m?.[1] ?? ""), (m?.[2] ?? "0").split(/[/.]/).map(Number)];
  };
  const [x, xs] = split(a);
  const [y, ys] = split(b);
  if (x !== y) return x - y;
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) if ((xs[i] ?? -1) !== (ys[i] ?? -1)) return (xs[i] ?? -1) - (ys[i] ?? -1);
  return 0;
}

const IF_LINE_ORDER = [
  /^description/, /^no switchport/, /^switchport (access|voice)/, /^switchport trunk/, /^switchport mode/, /^switchport/, /^bandwidth/, /^encapsulation/, /^vrf/, /^ip address/, /^no ip address/,
];
const ifRank = (t: string) => {
  const i = IF_LINE_ORDER.findIndex((r) => r.test(t));
  return i < 0 ? (t === "shutdown" ? 98 : 50) : i;
};

export interface RenderOptions {
  hideVlans: boolean;
  /** 비밀번호 줄을 장비가 보여주는 모양(해시)으로 */
  secret(line: string): string;
}

function renderSection(s: Section, opt: RenderOptions, indent: string): string[] {
  const numbered = s.header.match(/^ip access-list (standard|extended) (\d+)$/);
  const isAcl = s.mode.startsWith("nacl-");
  if (numbered) return s.lines.map((l) => `access-list ${numbered[2]} ${l.text.replace(/^\d+ /, "")}`);
  const out = [indent + s.header];
  let lines = s.lines.map((l) => (isAcl ? l.text.replace(/^\d+ /, "") : l.text));
  if (s.mode === "if") {
    if (!s.lines.some((l) => /^(no )?ip address/.test(l.text)) && !s.lines.some((l) => /^switchport/.test(l.text)) && !/^interface (Virtual|Port)/.test(s.header)) lines.push("no ip address");
    lines = lines.map((t, i) => ({ t, i })).sort((a, b) => ifRank(a.t) - ifRank(b.t) || a.i - b.i).map((x) => x.t);
  }
  out.push(...lines.map((t) => `${indent} ${opt.secret(t)}`));
  for (const c of s.children) out.push(...renderSection(c, opt, indent + " "));
  if (/^address-family/.test(s.header)) out.push(`${indent}exit-address-family`);
  if (/^af-interface/.test(s.header)) out.push(`${indent}exit-af-interface`);
  if (/^topology/.test(s.header)) out.push(`${indent}exit-af-topology`);
  return out;
}

export function renderConfig(root: Section, opt: RenderOptions): string[] {
  type Block = { rank: number; name: string; i: number; lines: string[]; solo: boolean };
  const blocks: Block[] = [];
  root.lines.forEach((l, i) => {
    if (/^vtp /.test(l.text) && opt.hideVlans) return; // VTP 정보는 vlan.dat에만 저장된다
    const text = l.text.startsWith("banner ") ? l.text.replace(/^(banner \w+) ([\s\S]*)$/, "$1 ^C$2^C") : opt.secret(l.text);
    blocks.push({ rank: rank(l.text), name: "", i, lines: text.split("\n"), solo: false });
  });
  root.children.forEach((c, i) => {
    if (opt.hideVlans && c.mode === "vlan") return;
    blocks.push({ rank: rank(c.header), name: c.header, i, lines: renderSection(c, opt, ""), solo: true });
  });
  blocks.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.name.startsWith("interface ") && b.name.startsWith("interface ") ? compareIf(a.name.slice(10), b.name.slice(10)) : a.i - b.i),
  );
  const out: string[] = [];
  let prev = -1;
  for (const b of blocks) {
    if (!b.lines.length) continue;
    if (b.solo || b.rank !== prev) if (out.at(-1) !== "!") out.push("!");
    out.push(...b.lines);
    prev = b.rank;
    if (b.solo) out.push("!");
  }
  return out;
}
