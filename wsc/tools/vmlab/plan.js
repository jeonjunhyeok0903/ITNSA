// vmlab 계획 만들기: 과제지(md/pdf)의 시스템 구성표 → 계획.json
//   node tools/vmlab/plan.js <과제 폴더> [--section N] [--id 이름] [--out 파일]
//   결과: <과제 폴더>/vmlab/계획.json  (실행 전에 열어서 템플릿·구간·게이트웨이를 고칠 수 있다)
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const cfg = require('./config.js')(); // config.json + 이 PC의 config.local.json(.gitignore)
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const dir = path.resolve(args.find(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--')) || '.');

// ── 1. 과제지 읽기 ──
const find = re => fs.readdirSync(dir).find(f => re.test(f));
const mdF = find(/^과제지.*\.md$/), pdfF = find(/^과제지.*\.pdf$/i) || find(/\.pdf$/i);
let rows = [], text = '', source = '';
if (mdF) { source = mdF; text = fs.readFileSync(path.join(dir, mdF), 'utf8'); rows = fromHtml(text); }
if (!rows.length && pdfF) {
  source = pdfF; text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', path.join(dir, pdfF), '-'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  // PDF 표 선 격자로 구성표를 칸째 읽는다(tools/doctables.js) — 안 되면 예전 줄 단위 추정
  try {
    const r = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '..', 'doctables.js'), '--json', path.join(dir, pdfF)], { encoding: 'utf8', maxBuffer: 64 << 20 }));
    rows = fromHtml(tablesToHtml(r.tables || []));
  } catch (e) { console.warn('⚠ PDF 표 읽기 실패 — 줄 단위로 추정:', e.message.split('\n')[0]); }
  if (!rows.length) rows = fromPdf(text);
}
// doctables 표(rows: 칸 {t, rs, cs} / 병합으로 가려진 칸 null) → fromHtml 이 읽는 HTML. 칸 안 줄바꿈은 <br>,
// 장비 이름이 칸 폭 때문에 "int-⏎srv"처럼 쪼개진 것은 붙인다
function tablesToHtml(tables) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return tables.filter(Boolean).map(t => '<table>' + t.rows.map((row, r) => '<tr>' + row.filter(Boolean).map((c, k) => {
    let v = c.t || '';
    if (r > 0 && k === 0) v = v.replace(/-\n(?=\S)/g, '-');
    return `<td rowspan="${c.rs || 1}" colspan="${c.cs || 1}">${esc(v).replace(/\n/g, '<br>')}</td>`;
  }).join('') + '</tr>').join('') + '</table>').join('\n');
}
if (!rows.length) { console.error('시스템 구성표(Device / IP Address)를 찾지 못했습니다:', dir); process.exit(1); }

// HTML 표(rowspan 포함) → [{device, ip4[], ip6[], services, note}]
// 구성표가 쪽을 넘어가 표가 여러 개로 나뉘면(PDF) 머리 행이 맞는 표를 모두 읽어 장비 이름으로 합친다
function fromHtml(t) {
  const all = [];
  for (const r of fromHtmlEach(t)) {
    const o = all.find(x => x.device.toLowerCase() === r.device.toLowerCase());
    if (!o) { all.push(r); continue; }
    for (const k of ['ip4', 'ip6']) for (const a of r[k]) if (!o[k].includes(a)) o[k].push(a);
    if (r.dhcp) o.dhcp = true; if (!o.services) o.services = r.services; if (!o.note) o.note = r.note;
  }
  return all;
}
function* fromHtmlEach(t) {
  for (const tm of t.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)) {
    const trs = [...tm[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<t([hd])([^>]*)>([\s\S]*?)<\/t[hd]>/g)].map(c => ({ rs: +(c[2].match(/rowspan="(\d+)"/) || [0, 1])[1], cs: +(c[2].match(/colspan="(\d+)"/) || [0, 1])[1], v: c[3].replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim() })));
    if (!trs.length) continue;
    const head = trs[0].map(c => c.v.toLowerCase());
    const iD = head.findIndex(h => /^device|장비|호스트/.test(h)), iIp = head.findIndex(h => /^ip( address|v4)?$|ipv4|ip 주소/.test(h));
    if (iD < 0 || iIp < 0) continue;
    const i6 = head.findIndex(h => /ipv6/.test(h)), iS = head.findIndex(h => /service|서비스/.test(h)), iN = head.findIndex(h => /note|비고/.test(h)), iP = head.findIndex(h => /platform|플랫폼/.test(h));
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
      if (g[iD] !== hold && g[iD]) { cur = { device: g[iD].split('\n')[0].trim(), ip4: [], ip6: [], services: iS >= 0 && g[iS] !== hold ? g[iS] || '' : '', note: [iP, iN].map(k => k >= 0 && g[k] !== hold ? g[k] || '' : '').filter(Boolean).join(' / ') }; out.push(cur); } // Platform 칸("Windows Server 2022 Core")도 note에 — Core/GUI 템플릿 구분
      if (!cur) continue;
      const add = v => { if (!v || v === hold) return; for (const x of v.split(/[\s,]+/)) { if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(x)) cur.ip4.push(x); else if (/^[0-9a-f:]+:[0-9a-f:]*\/\d+$/i.test(x)) cur.ip6.push(x.toLowerCase()); else if (/^dhcp$/i.test(x)) cur.dhcp = true; } };
      add(g[iIp]); if (i6 >= 0) add(g[i6]);
    }
    yield* out;
  }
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
  return { name: r.device, role, template: tpl, ip4: r.ip4, ip6: r.ip6, dhcp: !!r.dhcp || (client && !r.ip4.length), services: r.services.replace(/\s+/g, ' ').trim(), note: r.note, disks: /디스크/.test(r.note) ? +(/디스크\s*(\d+)\s*개/.exec(r.note) || [0, 1])[1] : 0,
    // 구성표 Note의 크기: "10GB 디스크 4개 추가" · "추가 디스크 3개(각 10GB)" — 놓치면 기본 4GB로 붙어 저장소 풀이 안 만들어진다(2022-2 vSRV, 랩 933)
    ...((g => g ? { diskGB: +(g[1] || g[2]) } : {})(/디스크\s*\d+\s*개\s*\((?:각\s*)?(\d+)\s*GB|(\d+)\s*GB\s*(?:의\s*)?(?:하드\s*)?디스크/.exec(r.note || ''))) };
});
// 과제지 장비 절(### X. host…)에 "디스크를 디바이스에 추가"가 있으면 빈 디스크 1개(백업 등)
// (PDF는 pdftotext 줄 "E. mail.worldskills.org" 가 장비 절 머리)
const hostSplit = source.endsWith('.md') ? /^#{2,3}\s*[A-Z]\.\s*/m : /^\s{0,4}[A-H]\.\s+(?=[A-Za-z0-9][\w-]*(?:\.[\w.-]+)?\s*$)/m;
for (const part of text.split(hostSplit).slice(1)) {
  const nm = (part.match(/^([\w-]+)/) || [])[1]; if (!nm) continue;
  const body = source.endsWith('.md') ? part.split(/^## /m)[0] : part.split(/^\s{0,4}\d\.\s/m)[0];
  if (/디스크를\s*(디바이스에\s*)?추가|디스크\s*추가/.test(body)) { const h = hosts.find(x => x.name.toLowerCase() === nm.toLowerCase()); if (h) { h.disks = Math.max(h.disks, 1); const g = body.match(/(\d+)\s*GB의?\s*(?:새로운\s*|새\s*)?(?:하드\s*)?디스크/); if (g && !h.diskGB) h.diskGB = +g[1]; } }   // "200GB의 새로운 디스크를 추가" → 크기도(2020-2 STORAGE, 채점이 크기를 본다)
}

// 구성표 Note가 "Hyper-V VM"인 장비(2024-2 STG1·STG2) = 다른 VM 안의 Hyper-V에 만드는 VM → VMware로 복제하지 않는다(template: hyperv, parent)
// 부모(과제지 "X 디바이스에 Hyper-V …")에는 VT-x·메모리·과제지가 추가하라는 하드디스크·설치 ISO를 붙인다
const nested = hosts.filter(h => /Hyper-V\s*VM/i.test(h.note));
if (nested.length) {
  const flat = text.replace(/\s+/g, ' ');
  const par = hosts.find(h => !nested.includes(h) && new RegExp(h.name + '\\s*디바이스에\\s*Hyper-V', 'i').test(flat));
  if (par) {
    for (const h of nested) { h.template = 'hyperv'; h.parent = par.name; }
    const m = flat.match(new RegExp(par.name + '\\s*디바이스에\\s*(\\d+)\\s*GB의\\s*하드\\s*디스크를\\s*(\\d+)\\s*개\\s*추가', 'i'));
    if (m) { par.disks = +m[2]; par.diskGB = +m[1]; }
    par.hv = { memGB: 8 + 4 * nested.length, cpu: 4 };
  } else console.warn('⚠ Hyper-V VM(' + nested.map(h => h.name).join(', ') + ')을 만들 장비를 못 찾음 — VMware VM으로 만듭니다');
}

// 가상 데스크톱을 가상 스위치에 연결하라는 장비(2019-2 RDS): 안쪽 VM이 표에 없어도 템플릿 VM과 가상 데스크톱을 만든다 → VT-x·메모리·데이터 디스크·Windows 11 ISO(client)
for (const h of hosts) if (!h.hv && /^winsrv/.test(h.template || '')) { const m = /가상\s*데스크톱은\s*["”“]?vEthernet\s*\(([\w-]+)\)/.exec(text); if (m && m[1].toLowerCase() === h.name.toLowerCase()) h.hv = { memGB: 14, cpu: 4, client: true }; }

// 안쪽 VM이 구성표에 따로 없어도 Hyper-V를 설치하는 장비(2020-2 HYPERV1·HYPERV2 — 클러스터 노드)에는 VT-x와 메모리만 넣는다(안 하면 "프로세서에 필요한 가상화 기능이 없습니다")
for (const h of hosts) if (!h.hv && /^winsrv/.test(h.template || '') && new RegExp(h.name.replace(/[^\w-]/g, '') + '(?![\\w-])[^.\\n]{0,40}에\\s*Hyper-V[를을]\\s*설치').test(text)) h.vhv = { memGB: 6, cpu: 2 };
// 리눅스에서 QEMU-KVM으로 VM을 만드는 장비(2022-1 HYPERVISOR): VT-x와 메모리, 지급된 데비안 ISO 자리(/var/lib/libvirt/images/debian.iso → 1번 설치 디스크)
for (const h of hosts) if (/^debian/.test(h.template || '') && new RegExp(h.name.replace(/[.]/g, '\\.') + '(?![\\w.-])\\s*디바이스에\\s*(?:QEMU-KVM|KVM)').test(text)) h.vhv = { memGB: 3, cpu: 1, iso: true };

// "ROAD-CA와 ROAD-CA2에 각각 10GB 하드디스크를 3개씩 추가" → 앞에 이름이 나온 장비들의 추가 디스크 수·크기(2021-2 S2D — 기본 4GB로는 풀을 못 만든다)
{ const flat = text.replace(/\s+/g, ' '); for (const m of flat.matchAll(/(\d+)\s*GB\s*(?:의\s*)?하드\s*디스크를\s*(\d+)\s*개씩?\s*추가/g)) { let pre = flat.slice(Math.max(0, m.index - 80), m.index); const cut = [...pre.matchAll(/(?:\d\)|다\.|\))\s/g)].pop(); if (cut) pre = pre.slice(cut.index + cut[0].length); /* 같은 문장 안의 이름만(앞 제목 "(STORAGE, STG1, STG2)" 제외) */ for (const h of hosts) if (new RegExp('(^|[^A-Za-z0-9-])' + h.name.replace(/[-]/g, '\\-') + '(?![A-Za-z0-9-])', 'i').test(pre)) { h.disks = Math.max(h.disks || 0, +m[2]); h.diskGB = h.diskGB || +m[1]; } } }

// 3과제: 토폴로지.yaml의 구름(외부 연결)에 붙는 PC·서버도 VMware VM으로 만들고, 랜카드를 CML의 그 브리지가 이어진 VMnet에 꽂는다(config.json cml.vnets)
let pcnet = null;
if (section === 3 && find(/\.ya?ml$/i) && cfg.cml && cfg.cml.vnets) {
  const C = require('./cml.js'), ansF = find(/^모범답안.*\.md$/), T = C.parse(fs.readFileSync(path.join(dir, find(/\.ya?ml$/i)), 'utf8'));
  // 구성표에 "허브(설정 없음)"로 적힌 줄(2020-3 HUB-PC·VMNET, 2023-3 HUBSW)은 CML의 비관리 스위치다 → VM도 장비도 아니므로 뺀다(안 빼면 HUB-PC가 Windows VM으로 하나 더 생긴다)
  const hub = new Set(T.nodes.filter(n => n.def === 'unmanaged_switch').map(n => n.label)); for (let i = hosts.length; i--;) if (hub.has(hosts[i].name)) hosts.splice(i, 1);
  const st = ansF ? require('./answer.js').parse(fs.readFileSync(path.join(dir, ansF), 'utf8'), hosts.map(h => h.name)).flatMap(x => x.steps) : [];
  pcnet = C.pcNets(T, st, C.pcMax(cfg.cml.vnets)).net;
  // 구성표만으로는 네트워크 장비인지 서버인지 모르는 이름(HQ1-SVR, S1SERVER) → 답안이 그 장비에서 쓰는 명령으로
  //   이름만 보면 서버·네트워크 장비로 보이는 Windows PC(2020-3 remote), Windows로 보이는 Debian PC(2020-3 PLUS-PC — nmcli를 쓴다)도 여기서 바로잡는다
  for (const h of hosts) { if (!pcnet[h.name]) continue; const mine = st.filter(s => s.host === h.name), ps = mine.some(s => s.type === 'ps'), sh = mine.some(s => s.type === 'sh');
    const lin = mine.some(s => /\bnmcli\b/.test(s.text || '')) ? 'debian-gui' : 'debian-cli';
    if (h.template === 'cml') h.template = ps ? (!h.ip4.length && !mine.some(s => /Install-WindowsFeature/.test(s.text || '')) ? 'win-client' : 'winsrv-gui') : lin; else if (/^win/.test(h.template) && sh && !ps) h.template = lin; }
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
  // 클라이언트 IPv6 주소와 같은 /64를 가진 라우터 NIC의 구간(구성표에 "DHCP + 2001:db8:a447::20/64"처럼 적힌 경우)
  if (!net && h.ip6.length) {
    const pf = h.ip6[0].split('/')[0].toLowerCase().split(':').slice(0, 4).join(':');
    for (const o of hosts) { if (o === h || o.role !== 'router') continue; const n = o.nics.find(m => m.ip6.some(a => a.split('/')[0].toLowerCase().split(':').slice(0, 4).join(':') === pf)); if (n) { net = n.net; break; } }
  }
  // 과제지 DHCP 표의 Gateway/Range 주소가 들어가는 구간
  if (!net) { for (const m of text.matchAll(/(?:Gateway|게이트웨이|Range|범위)\s*[:|]?\s*(\d+\.\d+\.\d+\.\d+)/gi)) { const ip = ip2n(m[1]); const s = [...segs.values()].find(s => { const [b, l] = s.net.split('/'); const size = 2 ** (32 - +l); return ip >= ip2n(b) && ip < ip2n(b) + size; }); if (s && !/\/(30|31)$/.test(s.net)) { net = s.net; break; } } }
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
// Windows 라우터의 기본 게이트웨이: 안쪽(사설) 구간이 있는 라우터가 바깥(공인) 구간에서 만나는, 바깥 구간만 가진 장비(ISP 등)
//   둘 이상이면 어느 쪽인지 과제마다 달라 경고만 낸다. Linux 라우터는 모범답안이 /etc/network/interfaces·ip route로 직접 넣으므로 손대지 않는다
const priv = net => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(net || '');
for (const h of hosts) {
  if (h.role !== 'router' || !/^winsrv/.test(h.template) || !h.nics.some(n => priv(n.net))) continue;
  const up = h.nics.filter(n => n.net && !priv(n.net)).flatMap(n => hosts
    .filter(o => o !== h && (o.role === 'router' || /^(ISP|INET|INTERNET)/i.test(o.name)) && o.nics.some(m => m.net === n.net) && !o.nics.some(m => priv(m.net)))
    .map(o => ({ n, ip: o.nics.find(m => m.net === n.net).ip4[0] }))).filter(x => x.ip);
  if (up.length === 1) up[0].n.gw4 = up[0].ip.split('/')[0];
  else if (up.length) warnings.push(`${h.name}: 기본 게이트웨이 후보가 ${up.length}개(${up.map(x => x.ip.split('/')[0]).join(', ')}) → 계획.json 의 그 NIC에 gw4 를 직접 적으세요`);
}
// 모범답안의 주소 표(2과제) → 랜카드 이름(Ethernet0…)·기본 게이트웨이를 답안과 똑같이. 표에 없는 NIC은 남은 번호를 차례로(3과제는 표가 없어 번호만)
{
  const f = [2, 3].includes(section || 1) && find(/^모범답안.*\.md$/), md = f ? fs.readFileSync(path.join(dir, f), 'utf8') : '';
  if (/\bEthernet\d\b/.test(md)) {
    const T = section === 2 ? require('./answer.js').nicTable(md) : {};
    for (const h of hosts) {
      if (h.template === 'cml') continue;
      for (const n of h.nics) {
        const t = T[(n.ip4 && n.ip4[0] || '').split('/')[0]]; if (!t) continue;
        n.name = t.name;
        if (t.gw) n.gw4 = t.gw; else if (t.gw === null) delete n.gw4;
        if (t.gw !== undefined) for (let i = warnings.length; i--;) if (warnings[i].startsWith(`${h.name}: 기본 게이트웨이 후보`)) warnings.splice(i, 1);
      }
      let k = 0; for (const n of h.nics) if (!n.name) { while (h.nics.some(x => x.name === `Ethernet${k}`)) k++; n.name = `Ethernet${k}`; }
    }
  }
}
if (pcnet) for (const h of hosts) if (pcnet[h.name] && h.nics[0]) h.nics[0].vnet = cfg.cml.vnets[pcnet[h.name]];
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
// 장비마다 어느 도메인에 들어가는지: 자식 도메인·다른 포리스트 장비는 그 도메인의 관리자로 들어가야 한다(계획.json 장비의 adDomain)
const domOf = {}, roots = [];
{
  const FQ = '[\\w-]+(?:\\.[\\w-]+)*\\.[A-Za-z][\\w-]+', set = (n, d) => { const h = hosts.find(x => x.name.toLowerCase() === n.toLowerCase()); if (h && !domOf[h.name]) domOf[h.name] = d.toLowerCase(); };
  const word = n => new RegExp(`(?<![\\w.-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.[A-Za-z])`, 'i');
  const names = s => hosts.filter(h => word(h.name).test(s)).map(h => h.name);
  // 모범답안의 승격·가입 명령(장비마다 정확함)
  const ansF = find(/^모범답안.*\.md$/);
  if (ansF && (section || 1) === 2) for (const s of require('./answer.js').parse(fs.readFileSync(path.join(dir, ansF), 'utf8'), hosts.map(h => h.name)).flatMap(x => x.steps)) {
    if (s.type !== 'ps' || !s.host) continue;
    const t = s.text.replace(/`\s*\n/g, ' '), v = (k, l) => (l.match(new RegExp(`-${k}\\s+["']?([\\w.-]+)`)) || [])[1];
    for (const l of t.split('\n')) {
      if (/^\s*#/.test(l)) continue;
      if (/\bInstall-ADDSForest\b/.test(l) && v('DomainName', l)) { set(s.host, v('DomainName', l)); roots.push(v('DomainName', l).toLowerCase()); }
      else if (/\bInstall-ADDSDomain\b/.test(l) && v('NewDomainName', l)) { const n = v('NewDomainName', l), p = v('ParentDomainName', l); set(s.host, n.includes('.') || !p ? n : `${n}.${p}`); }
      else if (/\b(Install-ADDSDomainController|Add-Computer)\b/.test(l) && v('DomainName', l)) set(s.host, v('DomainName', l));
    }
  }
  // 과제지 문장: `A, B 디바이스를 "x.y" 도메인에 가입/등록`, `"x.y" 자식 도메인을 생성하고 A 디바이스를`, `Lyon 네트워크에 위치하는 …를 "x.y" 도메인에 등록`
  if ((section || 1) === 2) for (const l of text.split('\n')) {
    let m;
    if ((m = l.match(new RegExp(`^(.*?)["“'‘]?(${FQ})["”'’]?\\s*도메인에\\s*(?:가입|등록)(?!된|하지|시키지)`)))) {
      for (const n of names(m[1])) set(n, m[2]);
      const z = m[1].match(/([A-Za-z][\w-]*)\s*네트워크에\s*위치하는/), r = z && hosts.find(h => h.role === 'router' && h.name.toLowerCase().startsWith(z[1].toLowerCase()));
      if (r) { const inn = r.nics.filter(n => priv(n.net)).map(n => n.net); for (const h of hosts) if (h === r || h.nics.some(n => inn.includes(n.net))) set(h.name, m[2]); }
    }
    if ((m = l.match(new RegExp(`["“]?(${FQ})["”]?\\s*자식\\s*도메인을\\s*(?:생성|구성)하고\\s*(.*)$`)))) for (const n of names(m[2])) set(n, m[1]);
  }
}
const adDomain = (roots[0] || (text.match(/포레스트\s*"([A-Za-z0-9.-]+)"/) || text.match(/"([A-Za-z0-9-]+\.[A-Za-z0-9.-]+)"\s*도메인에\s*등록/) || [])[1] || Object.values(domOf)[0] || '').toLowerCase();
const plan = {
  _설명: '이 파일을 고친 뒤 lab.ps1 로 실행합니다. template: ' + Object.keys(cfg.templates).join(' | ') + ' | cml(3과제 Cisco — 만들지 않음) | hyperv(parent 장비의 Hyper-V 안에 만듦) | skip',
  task: taskId, section, source: path.join(dir, source), created: new Date().toISOString().slice(0, 19),
  hosts: hosts.map(h => ({ name: h.name, template: h.template, role: h.role, services: h.services, note: h.note, ...(h.parent ? { parent: h.parent } : {}), ...(domOf[h.name] && domOf[h.name] !== adDomain ? { adDomain: domOf[h.name] } : {}), ...(h.hv ? { hv: h.hv } : {}), ...(h.vhv ? { vhv: h.vhv } : {}), ...(h.disks ? { disks: h.disks } : {}), ...(h.diskGB ? { diskGB: h.diskGB } : {}), nics: h.nics.map(n => Object.assign({ segment: n.segment, net: n.net }, n.vnet ? { vnet: n.vnet } : {}, n.name ? { name: n.name } : {}, n.ip4.length ? { ip4: n.ip4 } : { dhcp: true }, n.ip6.length ? { ip6: n.ip6 } : {}, n.gw4 ? { gw4: n.gw4 } : {}, n.gw6 ? { gw6: n.gw6 } : {})) })),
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
console.log(`계획: ${path.relative(process.cwd(), outF)}  (제${section}과제 ${taskId}, VM ${vms.length}대, 구간 ${plan.segments.length}개, 메모리 약 ${vms.reduce((s, h) => s + (h.hv || h.vhv ? (h.hv || h.vhv).memGB : mem[h.template]), 0)}GB)`);
for (const h of plan.hosts) console.log(`  ${h.name.padEnd(14)} ${h.template.padEnd(11)} ${h.adDomain ? `[${h.adDomain}] ` : ''}${h.nics.map(n => (n.name && h.nics.length > 1 ? n.name + ' ' : '') + (n.ip4 ? n.ip4.join(',') : 'DHCP @' + n.net) + (n.gw4 ? ' gw ' + n.gw4 : '')).join(' | ')}`);
if (warnings.length) console.log('⚠ ' + warnings.join('\n⚠ '));
