// vmlab 계획 만들기: 과제지(md/pdf)의 시스템 구성표 → 계획.json
//   node tools/vmlab/plan.js <과제 폴더> [--section N] [--id 이름] [--out 파일]
//   결과: <과제 폴더>/vmlab/계획.json  (실행 전에 열어서 템플릿·구간·게이트웨이를 고칠 수 있다)
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const dir = path.resolve(args.find(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--')) || '.');

// ── 1. 과제지 읽기 ──
const find = re => fs.readdirSync(dir).find(f => re.test(f));
const mdF = find(/^과제지.*\.md$/), pdfF = find(/^과제지.*\.pdf$/i) || find(/\.pdf$/i);
let rows = [], text = '', source = '';
if (mdF) { source = mdF; text = fs.readFileSync(path.join(dir, mdF), 'utf8'); rows = fromHtml(text); }
if (!rows.length && pdfF) { source = pdfF; text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', path.join(dir, pdfF), '-'], { encoding: 'utf8', maxBuffer: 64 << 20 }); rows = fromPdf(text); }
if (!rows.length) { console.error('시스템 구성표(Device / IP Address)를 찾지 못했습니다:', dir); process.exit(1); }

// HTML 표(rowspan 포함) → [{device, ip4[], ip6[], services, note}]
function fromHtml(t) {
  for (const tm of t.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)) {
    const trs = [...tm[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<t([hd])([^>]*)>([\s\S]*?)<\/t[hd]>/g)].map(c => ({ rs: +(c[2].match(/rowspan="(\d+)"/) || [0, 1])[1], cs: +(c[2].match(/colspan="(\d+)"/) || [0, 1])[1], v: c[3].replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim() })));
    if (!trs.length) continue;
    const head = trs[0].map(c => c.v.toLowerCase());
    const iD = head.findIndex(h => /^device|장비|호스트/.test(h)), iIp = head.findIndex(h => /^ip( address|v4)?$|ipv4|ip 주소/.test(h));
    if (iD < 0 || iIp < 0) continue;
    const i6 = head.findIndex(h => /ipv6/.test(h)), iS = head.findIndex(h => /service|서비스/.test(h)), iN = head.findIndex(h => /note|비고/.test(h));
    // 격자 펼치기
    const grid = [], hold = [];
    trs.slice(1).forEach((tr, r) => {
      grid[r] = grid[r] || []; let c = 0;
      for (const cell of tr) {
        while (grid[r][c] !== undefined) c++;
        for (let dr = 0; dr < cell.rs; dr++) for (let dc = 0; dc < cell.cs; dc++) { grid[r + dr] = grid[r + dr] || []; grid[r + dr][c + dc] = dr === 0 ? cell.v : hold; }
        c += cell.cs;
      }
    });
    const out = []; let cur = null;
    for (const g of grid) {
      if (g[iD] !== hold && g[iD]) { cur = { device: g[iD].split('\n')[0].trim(), ip4: [], ip6: [], services: iS >= 0 && g[iS] !== hold ? g[iS] || '' : '', note: iN >= 0 && g[iN] !== hold ? g[iN] || '' : '' }; out.push(cur); }
      if (!cur) continue;
      const add = v => { if (!v || v === hold) return; for (const x of v.split(/[\s,]+/)) { if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(x)) cur.ip4.push(x); else if (/^[0-9a-f:]+:[0-9a-f:]*\/\d+$/i.test(x)) cur.ip6.push(x.toLowerCase()); else if (/^dhcp$/i.test(x)) cur.dhcp = true; } };
      add(g[iIp]); if (i6 >= 0) add(g[i6]);
    }
    if (out.length) return out;
  }
  return [];
}
// pdftotext -layout 의 "시스템 구성표" 부분 → 줄 단위 추정
function fromPdf(t) {
  const i = t.search(/Device\s+IP Address/i); if (i < 0) return [];
  const out = []; let cur = null;
  for (const l of t.slice(i).split('\n').slice(1)) {
    if (/^\s*-\s*\d+\s*-\s*$/.test(l) || !l.trim()) continue;
    if (/^\s*\d\.\s|^\s*[가-힣]\.\s/.test(l)) break; // 다음 절
    const ips = l.match(/\d+\.\d+\.\d+\.\d+\/\d+/g) || [], ip6 = (l.match(/[0-9a-f]{1,4}(:[0-9a-f]{0,4}){2,7}\/\d+/gi) || []).map(x => x.toLowerCase());
    const m = l.match(/^\s{0,12}([A-Za-z][\w.-]*)\s{2,}/);
    if (m && (ips.length || /DHCP/i.test(l))) { cur = { device: m[1], ip4: ips, ip6, services: '', note: /GUI/.test(l) ? 'GUI' : '', dhcp: /DHCP/i.test(l) }; out.push(cur); }
    else if (cur && ips.length && !m) cur.ip4.push(...ips), cur.ip6.push(...ip6);
  }
  return out;
}

// ── 2. 섹션·과제 ID ──
const section = +(opt('section') || (text.match(/제\s*([1-4])\s*과제/) || [])[1] || (/Linux Environments/i.test(text) ? 1 : /Windows Environments/i.test(text) ? 2 : /Network Environments/i.test(text) ? 3 : 0));
const taskId = opt('id') || path.basename(dir).replace(/[^\w.-]+/g, '') || 'task';
if (!section) console.warn('⚠ 섹션을 알 수 없습니다 — --section N 으로 지정하세요 (일단 1로 가정)');

// ── 3. 역할·템플릿 ──
const ip2n = ip => ip.split('.').reduce((n, o) => n * 256 + +o, 0);
const n2ip = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');
const netOf = x => { const [ip, l] = x.split('/'); const len = +l, size = 2 ** (32 - len); return n2ip(Math.floor(ip2n(ip) / size) * size) + '/' + len; };
const CISCO = /^(IR|CR|DS|AS|BR|HUB|SPOKE|ISP|SW|FW|R|ASW|DSW|CSW|L3|L2|EDGE)\d*(-\w+)?$/i;
const hosts = rows.map(r => {
  const svc = (r.services + ' ' + r.note);
  const client = r.dhcp && !r.ip4.length || /CLI(ENT)?|CNT|PC\d*$|^WIN-?CLIENT/i.test(r.device) && !/SRV/i.test(r.device);
  const router = /routing|라우팅|네트워킹|firewall|방화벽/i.test(svc) || r.ip4.length > 1 && !client;
  let tpl, role = client ? 'client' : router ? 'router' : 'server';
  if (section === 3) {
    if (/LNX|LINUX/i.test(r.device)) tpl = 'debian-cli';
    else if (/WIN|CLI|CNT|PC/i.test(r.device) && client) tpl = 'win-client';
    else if (/DC\d*$|SRV|WIN/i.test(r.device) && !CISCO.test(r.device)) tpl = 'winsrv-gui';
    else tpl = 'cml';
  } else if (section === 2) {
    if (/LNX|LINUX|debian/i.test(r.device + ' ' + r.note)) tpl = 'debian-cli';
    else if (client) tpl = 'win-client';
    else tpl = /core|cli\b/i.test(r.note) ? 'winsrv-cli' : 'winsrv-gui';
  } else {
    if (/WIN/i.test(r.device) && client) tpl = 'win-client';
    else tpl = client || /GUI/i.test(r.note) ? 'debian-gui' : 'debian-cli';
  }
  return { name: r.device, role, template: tpl, ip4: r.ip4, ip6: r.ip6, dhcp: !!r.dhcp || (client && !r.ip4.length), services: r.services.replace(/\s+/g, ' ').trim(), note: r.note, disks: /디스크/.test(r.note) ? 1 : 0 };
});
// 과제지 장비 절(### X. host…)에 "디스크를 디바이스에 추가"가 있으면 빈 디스크 1개(백업 등)
for (const part of text.split(/^#{2,3}\s*[A-Z]\.\s*/m).slice(1)) {
  const nm = (part.match(/^([\w-]+)/) || [])[1]; if (!nm) continue;
  const body = part.split(/^## /m)[0];
  if (/디스크를\s*(디바이스에\s*)?추가|디스크\s*추가/.test(body)) { const h = hosts.find(x => x.name.toLowerCase() === nm.toLowerCase()); if (h) h.disks = Math.max(h.disks, 1); }
}

// ── 4. 구간·게이트웨이 ──
const segs = new Map();
const seg = net => { if (!segs.has(net)) segs.set(net, { name: `${cfg.segmentPrefix}-${taskId}-${net.replace('/', '_')}`, net, members: [] }); return segs.get(net); };
for (const h of hosts) {
  h.nics = [];
  for (const x of h.ip4) {
    const net = netOf(x); let nic = h.nics.find(n => n.net === net);
    if (!nic) { nic = { net, segment: seg(net).name, ip4: [], ip6: [] }; h.nics.push(nic); seg(net).members.push(h.name); }
    nic.ip4.push(x);
  }
  // IPv6: 주소 수가 NIC 수와 같으면 같은 순서로 하나씩(라우터), 아니면 첫 NIC에 (다르면 계획.json에서 옮긴다)
  if (h.nics.length > 1 && h.ip6.length === h.nics.length) h.ip6.forEach((a, k) => h.nics[k].ip6.push(a));
  else if (h.nics.length && h.ip6.length) h.nics[0].ip6.push(...h.ip6);
}
// 토폴로지.json(출제 패키지가 만들면) 또는 이름 앞부분으로 DHCP 클라이언트 구간 추정
let topo = null; try { topo = JSON.parse(fs.readFileSync(path.join(dir, '토폴로지.json'), 'utf8')); } catch {}
const warnings = [];
for (const h of hosts.filter(h => !h.nics.length && h.template !== 'cml')) {
  let net = null;
  const th = topo && topo.hosts && topo.hosts.find(t => t.name.toLowerCase() === h.name.toLowerCase());
  if (th) { const f = (th.ifs || []).find(f => f.net); if (f) net = f.net; }
  // 구성표 Note/Services 칸에 "DHCP (192.168.20.0/24)"처럼 대역을 적어 두면 그 구간
  if (!net) { const m = (h.note + ' ' + h.services).match(/(\d+\.\d+\.\d+\.\d+\/\d+)/); if (m) net = netOf(m[1]); }
  if (!net) {
    const pre = h.name.replace(/[-_]?(CNT|CLIENT\d*|CLI\d*|PC\d*)$/i, '').toLowerCase();
    const gw = pre && hosts.find(o => o !== h && o.role === 'router' && o.name.toLowerCase().replace(/[-_]?(R|RT|ROUTER|EDGE|FW)$/i, '') === pre);
    if (gw) { const lan = gw.nics.filter(n => !/\/(30|31)$/.test(n.net)).sort((a, b) => segs.get(b.net).members.length - segs.get(a.net).members.length)[0]; if (lan) net = lan.net; }
  }
  if (!net && segs.size === 1) net = [...segs.keys()][0]; // 구간이 하나뿐이면 거기
  if (net) { h.nics.push({ net, segment: seg(net).name, ip4: [], ip6: [...h.ip6], dhcp: true }); seg(net).members.push(h.name); }
  else { h.nics.push({ net: null, segment: null, ip4: [], ip6: [], dhcp: true }); warnings.push(`${h.name}: DHCP 클라이언트가 붙을 구간을 모름 → 계획.json 의 segment 를 채우세요`); }
}
for (const h of hosts) {
  if (h.role === 'router') continue;
  for (const n of h.nics) {
    if (!n.net || !n.ip4.length) continue;
    const r = hosts.find(o => o !== h && o.role === 'router' && o.nics.some(m => m.net === n.net));
    if (r) { n.gw4 = r.nics.find(m => m.net === n.net).ip4[0].split('/')[0]; break; } // 기본 게이트웨이는 하나만
  }
}
// IPv6 기본 게이트웨이: 같은 /64에 IPv6가 있는 라우터
const p64 = a => a.split('/')[0].toLowerCase().split(':').slice(0, 4).join(':');
for (const h of hosts) {
  if (h.role === 'router') continue;
  for (const n of h.nics) {
    if (!n.ip6 || !n.ip6.length) continue;
    const pf = p64(n.ip6[0]); const r = hosts.find(o => o !== h && o.role === 'router' && o.ip6.some(a => p64(a) === pf));
    if (r) { n.gw6 = r.ip6.find(a => p64(a) === pf).split('/')[0]; break; }
  }
}
for (const s of segs.values()) if (s.members.length < 2) warnings.push(`구간 ${s.net}: 장비가 ${s.members.join('')} 하나뿐 (상대 장비가 과제지 표에 없거나 외부 연결)`);
// AD 도메인(2과제): 도메인 가입 뒤 로컬 Administrator가 비활성화되면 vmlab이 <NETBIOS>\Administrator 로 다시 시도
const adDomain = ((text.match(/포레스트\s*"([A-Za-z0-9.-]+)"/) || text.match(/"([A-Za-z0-9-]+\.[A-Za-z0-9.-]+)"\s*도메인에\s*등록/) || [])[1] || '').toLowerCase();
const plan = {
  _설명: '이 파일을 고친 뒤 lab.ps1 로 실행합니다. template: ' + Object.keys(cfg.templates).join(' | ') + ' | cml(3과제 Cisco — 만들지 않음) | skip',
  task: taskId, section, source: path.join(dir, source), created: new Date().toISOString().slice(0, 19),
  hosts: hosts.map(h => ({ name: h.name, template: h.template, role: h.role, services: h.services, note: h.note, ...(h.disks ? { disks: h.disks } : {}), nics: h.nics.map(n => Object.assign({ segment: n.segment, net: n.net }, n.ip4.length ? { ip4: n.ip4 } : { dhcp: true }, n.ip6.length ? { ip6: n.ip6 } : {}, n.gw4 ? { gw4: n.gw4 } : {}, n.gw6 ? { gw6: n.gw6 } : {})) })),
  segments: [...segs.values()],
  ...(adDomain ? { adDomain } : {}),
  warnings,
};
const outF = opt('out') || path.join(dir, 'vmlab', '계획.json');
fs.mkdirSync(path.dirname(outF), { recursive: true });
fs.writeFileSync(outF, JSON.stringify(plan, null, 2), 'utf8');
// 요약
const mem = { 'debian-cli': 2, 'debian-gui': 2, 'winsrv-gui': 2, 'winsrv-cli': 2, 'win-client': 4 };
const vms = plan.hosts.filter(h => cfg.templates[h.template]);
console.log(`계획: ${path.relative(process.cwd(), outF)}  (제${section}과제 ${taskId}, VM ${vms.length}대, 구간 ${plan.segments.length}개, 메모리 약 ${vms.reduce((s, h) => s + mem[h.template], 0)}GB)`);
for (const h of plan.hosts) console.log(`  ${h.name.padEnd(14)} ${h.template.padEnd(11)} ${h.nics.map(n => (n.ip4 ? n.ip4.join(',') : 'DHCP @' + n.net) + (n.gw4 ? ' gw ' + n.gw4 : '')).join(' | ')}`);
if (warnings.length) console.log('⚠ ' + warnings.join('\n⚠ '));
