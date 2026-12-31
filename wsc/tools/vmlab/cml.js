// 3과제 CML 풀이 랩: 지급 토폴로지 yaml + 고른 요구사항까지의 모범답안(ios 블록) + 관리망 → 가져오기용 yaml
//   node tools/vmlab/cml.js build --base <지급 토폴로지.yaml> --steps <단계-장비.json> --out <랩\ID.yaml> [--title 제목]
//       → <out> + <out 폴더>\cml-mgmt.json {장비: 관리 IP} (grade.ps1이 telnet 채점에 씀) + push\<장비>.txt(4KB 넘친 설정)
//       --bare = 답안을 부팅 설정에 넣지 않고 이름·관리 주소만 넣는다(그 뒤 apply로 사람처럼 순서대로) — 인증서 키 만들기처럼 부팅 설정으로 안 되는 답안용
//   node tools/vmlab/cml.js apply --dir <랩 폴더> --steps <단계.json> [--plan <계획.json>] [--only A,B] [--from N]   켜진 장비에 답안 단계를 순서대로 telnet으로
//       --plan을 주면 서버·PC 단계(sh·ps·file·reboot)도 그 차례에 apply.ps1로 하고, 라우터의 인증서 요청서 ↔ 인증 기관 서버의 파일을 사람 대신 옮겨 붙인다
//   node tools/vmlab/cml.js push --dir <랩 폴더>      부팅 후 day-0에서 넘친 설정을 telnet으로 넣기
// 관리망: 외부 연결 bridge0(CML 관리 NIC) + 비관리 스위치, 장비마다 VRF MGMT 192.168.254.201~(--mgmt-first) (iosv G0/15, iosvl2 G3/3, csr1000v 맨 뒤 G<N>, asav M0/0), telnet 로그인 없음(asav만 암호)
// 가져오기·START는 사용자가 CML 웹에서 한다(이 도구는 CML에 로그인하지 않음)
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const DAY0_MAX = 3900, MGMT_NET = '192.168.254', MGMT_FIRST = +(opt('mgmt-first') || 201); // 101~ 는 R-5 검증 랩이 씀

// ── CML yaml(내보내기 형식) 읽기 ──
function parse(text) {
  const Y = text.replace(/\r/g, '');
  const [nodePart, rest = ''] = Y.split(/\nlinks:\s*\n/);
  const linkPart = rest.split(/\nlab:\s*\n/)[0];
  const nodes = [];
  for (const t of nodePart.split(/\nnodes:\s*\n/)[1].split(/\n(?=  - )/)) {
    const g = re => (re.exec('\n' + t) || [])[1];
    let conf = '';
    let m = /\n    configuration: \|-?\n((?:      .*\n?|\s*\n)*)/.exec('\n' + t + '\n');
    if (m) conf = m[1].split('\n').map(l => l.replace(/^      /, '')).join('\n').trim();
    else if ((m = /\n        content: \|-?\n((?:          .*\n?|\s*\n)*)/.exec('\n' + t + '\n'))) conf = m[1].split('\n').map(l => l.replace(/^          /, '')).join('\n').trim();
    else { const s = g(/\n    configuration: (.+)/); conf = s && s !== "''" && s !== 'null' ? s.replace(/^['"]|['"]$/g, '') : ''; }
    const ifs = [...t.matchAll(/\n      - id: (i\d+)((?:\n        .*)*)/g)].map(x => ({ id: x[1], label: (/label: (.+)/.exec(x[2]) || [])[1], slot: (/slot: (\d+)/.exec(x[2]) || [])[1], type: (/type: (\w+)/.exec(x[2]) || [])[1] || 'physical' }))
      .map(f => ({ ...f, slot: f.slot == null ? null : +f.slot }));
    nodes.push({ id: g(/\n  - (?:\w+: .*\n    )*?id: (n\d+)/) || g(/\n    id: (n\d+)/), label: g(/\n    label: (.+)/).replace(/^['"]|['"]$/g, ''), def: g(/\n    node_definition: (.+)/), x: +g(/\n    x: (-?\d+)/) || 0, y: +g(/\n    y: (-?\d+)/) || 0, conf, ifs });
  }
  const links = [...('\n' + linkPart).matchAll(/n1: (n\d+)\s+n2: (n\d+)\s+i1: (i\d+)\s+i2: (i\d+)/g)].map(x => ({ n1: x[1], n2: x[2], i1: x[3], i2: x[4] }));
  // id 순서가 n1,n2보다 뒤에 오는 형식도 있다 → 링크 덩어리 단위로 다시
  if (!links.length) for (const ch of linkPart.split(/\n(?=  - )/)) { const g = k => (new RegExp(`\\b${k}: (\\w+)`).exec(ch) || [])[1]; if (g('n1')) links.push({ n1: g('n1'), n2: g('n2'), i1: g('i1'), i2: g('i2') }); }
  let title = ((/\n  title: (.+)/.exec(rest) || [])[1] || 'lab').trim();
  if (/^".*"$/.test(title)) { try { title = JSON.parse(title); } catch { } } else title = title.replace(/^'|'$/g, '');
  return { nodes, links, title };
}

// 지급 토폴로지의 구름(외부 연결) = PC·서버 VM 자리 → net {장비: CML 브리지}. CML VM에 더 단 랜카드(config.json cml.vnets)보다 구름이 많으면
//   같은 스위치의 같은 VLAN(802.1X 포트는 빼고 — 답안 설정에서 읽음)이나 같은 비관리 스위치에 꽂힌 것끼리 한 브리지를 같이 쓰고, 그래도 넘치면 라우터에 바로 붙은 것부터 관리망(bridge0) 스위치에 꽂는다
//   drop = 없앨 구름 {장비: 대신 쓸 구름 | 'MGMT'}
function pcNets(T, steps, max) {
  const by = Object.fromEntries(T.nodes.map(n => [n.id, n])), clouds = T.nodes.filter(n => n.def === 'external_connector' && n.label !== 'MGMT');
  const net = Object.fromEntries(clouds.map(n => [n.label, n.conf || 'bridge0'])), drop = {};
  if (!max || new Set(Object.values(net)).size <= max) return { net, drop };
  const ports = t => t.split(',').flatMap(x => { const m = /^\s*([a-z]+)\s*([\d/]*?)(\d+)(?:\s*-\s*(\d+))?\s*$/i.exec(x), o = []; if (m) for (let i = +m[3]; i <= +(m[4] || m[3]); i++) o.push((/^gi/i.test(m[1]) ? 'GigabitEthernet' : m[1]) + m[2] + i); return o; });
  const vlan = {}, dot1x = new Set();
  for (const s of steps) if (s.type === 'ios' && s.host) { let cur = []; for (const l of s.text.replace(/\r/g, '').split('\n').map(x => x.trim())) { let m; if ((m = /^interface\s+(?:range\s+)?(.+)$/i.exec(l))) cur = ports(m[1]).map(p => s.host.toLowerCase() + '|' + p); else if ((m = /^switchport access vlan (\d+)/.exec(l))) cur.forEach(p => { vlan[p] = m[1]; }); else if (/^(dot1x pae|authentication port-control|access-session port-control)\b/.test(l)) cur.forEach(p => dot1x.add(p)); } }
  const at = n => { const l = T.links.find(l => l.n1 === n.id || l.n2 === n.id); return l && (l.n1 === n.id ? { n: by[l.n2], f: l.i2 } : { n: by[l.n1], f: l.i1 }); };
  const seen = {};
  for (const n of clouds) {
    const p = at(n); if (!p) continue; const k = p.n.label.toLowerCase() + '|' + ((p.n.ifs.find(f => f.id === p.f) || {}).label || '');
    const g = p.n.def === 'unmanaged_switch' ? p.n.label : p.n.def === 'iosvl2' && vlan[k] && !dot1x.has(k) ? p.n.label + '|' + vlan[k] : null;
    if (g && seen[g]) drop[n.label] = seen[g]; else if (g) seen[g] = n.label;
  }
  const keep = () => clouds.filter(n => !drop[n.label]);
  while (keep().length > max) { const c = keep().filter(n => !Object.values(drop).includes(n.label)); const n = c.find(n => { const p = at(n); return p && /^(csr1000v|iosv|asav)$/.test(p.n.def); }) || c[c.length - 1]; if (!n) break; drop[n.label] = 'MGMT'; }
  keep().forEach((n, i) => { net[n.label] = 'bridge' + (i + 1); });
  for (const [a, b] of Object.entries(drop)) net[a] = b === 'MGMT' ? 'bridge0' : net[b];
  return { net, drop };
}
const cmlVnets = () => (require('./config.js')().cml || {}).vnets || {};
const pcMax = v => Object.keys(v).filter(b => b !== 'bridge0').length;

const yq = s => /^[\w.\/-]+$/.test(s) ? s : JSON.stringify(s);
const IOS = /^(iosv|iosvl2|csr1000v|cat8000v|iosxrv9000)$/;
function emit({ nodes, links, title }) {
  const out = ['annotations: []', 'nodes:'];
  for (const n of nodes) {
    out.push('  - boot_disk_size: null');
    if (n.conf.includes('\n') || IOS.test(n.def)) { out.push('    configuration: |-'); for (const l of n.conf.split('\n')) out.push(l ? '      ' + l : ''); }
    else out.push(`    configuration: ${n.conf ? yq(n.conf) : "''"}`);
    out.push('    cpu_limit: null', '    cpus: null', '    data_volume: null', '    hide_links: false', `    id: ${n.id}`, '    image_definition: null',
      `    label: ${yq(n.label)}`, `    node_definition: ${n.def}`, '    ram: null', '    tags: []', `    x: ${n.x}`, `    y: ${n.y}`, '    interfaces:');
    for (const f of n.ifs) { out.push(`      - id: ${f.id}`, `        label: ${f.label}`); if (f.slot != null) out.push(`        slot: ${f.slot}`); out.push(`        type: ${f.type}`); }
  }
  out.push('links:');
  links.forEach((l, i) => {
    const a = nodes.find(n => n.id === l.n1), b = nodes.find(n => n.id === l.n2);
    const ai = a.ifs.find(f => f.id === l.i1), bi = b.ifs.find(f => f.id === l.i2);
    out.push(`  - id: l${i}`, `    n1: ${l.n1}`, `    n2: ${l.n2}`, `    i1: ${l.i1}`, `    i2: ${l.i2}`, '    conditioning: {}', `    label: ${yq(`${a.label}-${ai.label}<->${b.label}-${bi.label}`)}`);
  });
  out.push('lab:', "  description: ''", "  notes: ''", `  title: ${yq(title)}`, '  version: 0.2.1', '');
  return out.join('\n');
}
const ifName = (def, s) => def === 'iosvl2' ? `GigabitEthernet${Math.floor(s / 4)}/${s % 4}` : `GigabitEthernet0/${s}`;
const mgmtIf = def => def === 'iosvl2' ? 'GigabitEthernet3/3' : def === 'asav' ? 'Management0/0' : 'GigabitEthernet0/15';
// csr1000v: 있는 포트 다음 번호를 관리용으로 하나 더 만든다(과제가 쓰는 포트와 겹치지 않게)
function csrMgmt(n) {
  if (n.mgIf) return n.mgIf;
  const s = n.ifs.length; n.ifs.push({ id: `i${s}`, label: `GigabitEthernet${s + 1}`, slot: s, type: 'physical' });
  return n.mgIf = `GigabitEthernet${s + 1}`;
}
const mgmtOf = n => n.def === 'csr1000v' ? csrMgmt(n) : mgmtIf(n.def);
const labPw = () => require('./config.js')().accounts.linux.password; // 대회 공통 암호 — 랩 장비의 telnet·enable 암호로도 쓴다
// 답안(ans)이 관리 접속을 끊지 않게: 투명 모드로 바꾸면 설정이 지워지므로 처음부터 투명 모드로 켜고, 장애 조치를 켜면 주 장비 설정이 예비 장비를 덮으므로 예비 장비의 관리 주소를 standby로 적고,
//   enable까지 AAA 서버로 바꾸는 답안이면 관리 telnet은 로컬 계정(wsc)으로 들어간다
const asaCfg = (n, ip, ans, sby) => `${/^firewall transparent/m.test(ans) ? 'firewall transparent\n' : ''}hostname ${n.label}
enable password ${labPw()}
interface Management0/0
 management-only
 nameif wsc-mgmt
 security-level 100
 ip address ${ip} 255.255.255.0${sby ? ' standby ' + sby : ''}
 no shutdown
passwd ${labPw()}
telnet ${MGMT_NET}.0 255.255.255.0 wsc-mgmt
telnet timeout 1440${/^aaa authentication enable console/m.test(ans) ? '\nusername wsc password ' + labPw() + ' privilege 15\naaa authentication telnet console LOCAL' : ''}`;
function ensureIf(n, label) {
  let f = n.ifs.find(x => x.label === label); if (f) return f;
  const want = n.def === 'iosvl2' ? 15 : 15;
  for (let s = 0; s <= want; s++) {
    const lb = ifName(n.def, s);
    if (!n.ifs.find(x => x.label === lb)) n.ifs.push({ id: `i${n.ifs.length}`, label: lb, slot: s, type: 'physical' });
  }
  return n.ifs.find(x => x.label === label);
}
// 관리용 telnet은 vty 5~15 + rotary 1(= TCP 3001)로만 들어간다 — 답안이 vty 0~4를 어떻게 바꿔도(login local·transport input telnet ssh·access-class) 서로 섞이지 않는다
const AAA_LIST = 'aaa authentication login MGMT none\naaa authorization exec MGMT none', AAA_LINE = ' login authentication MGMT\n authorization exec MGMT';
function mgmtCfg(n, ip, conf) {
  const aaa = /^aaa new-model/m.test(conf);
  return `vrf definition MGMT
 address-family ipv4
 exit-address-family
interface ${mgmtOf(n)}${n.def === 'iosvl2' ? '\n no switchport' : ''}
 vrf forwarding MGMT
 ip address ${ip} 255.255.255.0
 no shutdown
ip access-list standard MGMT-ONLY
 permit ${MGMT_NET}.0 0.0.0.255${aaa ? '\n' + AAA_LIST : ''}
line vty 5 15
 access-class MGMT-ONLY in vrf-also
 privilege level 15${aaa ? '\n' + AAA_LINE : '\n no login'}
 rotary 1
 transport input telnet
 exec-timeout 0 0
 length 0`;
}

function build() {
  const baseF = opt('base'), stepsF = opt('steps'), outF = path.resolve(opt('out') || 'lab.yaml');
  if (!baseF || !fs.existsSync(baseF)) { console.error('지급 토폴로지 yaml(--base)이 필요합니다. 과제 폴더에 *.yaml 을 넣으세요.'); process.exit(1); }
  const T = parse(fs.readFileSync(baseF, 'utf8'));
  const steps = stepsF && fs.existsSync(stepsF) ? [].concat(JSON.parse(fs.readFileSync(stepsF, 'utf8').replace(/^﻿/, ''))) : [];
  const labDir = path.dirname(outF), pushDir = path.join(labDir, 'push');
  fs.rmSync(pushDir, { recursive: true, force: true });
  const mgmt = {}, warn = []; let ip = MGMT_FIRST;
  const byHost = {};
  for (const s of steps) { if (s.type !== 'ios' || !s.host) continue; const k = s.host.toLowerCase(); (byHost[k] = byHost[k] || []).push(s.text.replace(/\r/g, '')); }
  for (const k of Object.keys(byHost)) if (!T.nodes.find(n => n.label.toLowerCase() === k)) warn.push(`모범답안 장비 ${k}가 토폴로지에 없음`);
  const add = []; let snoopLate = false;
  const vnets = cmlVnets(), pc = pcNets(T, steps, pcMax(vnets)), toMgmt = [];
  for (const n of T.nodes.filter(n => n.def === 'external_connector' && pc.net[n.label])) {
    if (!pc.drop[n.label]) { n.conf = pc.net[n.label]; continue; }
    const l = T.links.find(l => l.n1 === n.id || l.n2 === n.id);
    if (pc.drop[n.label] === 'MGMT' && l) toMgmt.push(l.n1 === n.id ? { n: l.n2, i: l.i2 } : { n: l.n1, i: l.i1 });
    T.links = T.links.filter(x => x !== l); T.nodes = T.nodes.filter(x => x !== n);
  }
  // ASA 장애 조치 한 쌍(failover lan unit primary/secondary) → 주 장비의 관리 주소에 예비 장비 주소를 standby로
  const ansOf = n => (byHost[n.label.toLowerCase()] || []).join('\n'), nets = T.nodes.filter(n => n.def === 'asav' || (IOS.test(n.def) && /^(iosv|iosvl2|csr1000v)$/.test(n.def))), ipOf = n => `${MGMT_NET}.${MGMT_FIRST + nets.indexOf(n)}`;
  const sec = nets.filter(n => /^failover lan unit secondary/m.test(ansOf(n))), sbyOf = n => sec.length && /^failover lan unit primary/m.test(ansOf(n)) ? ipOf(sec[0]) : '';
  for (const n of T.nodes) {
    if (n.def === 'asav') { const a = `${MGMT_NET}.${ip++}`; mgmt[n.label] = a; n.conf = [args.includes('--bare') ? '' : n.conf, asaCfg(n, a, ansOf(n), sbyOf(n))].filter(Boolean).join('\n'); if (!args.includes('--bare')) warn.push(`${n.label}(asav): 관리 주소만 넣음 — 답안은 apply로`); add.push(n); continue; }
    if (!IOS.test(n.def)) continue;
    const ans = args.includes('--bare') ? '' : (byHost[n.label.toLowerCase()] || []).join('\n!\n');
    let conf = [n.conf, ans].filter(Boolean).join('\n!\n');
    if (!/^(iosv|iosvl2|csr1000v)$/.test(n.def)) { warn.push(`${n.label}(${n.def}): 관리망 자동 연결 미지원 — 콘솔로 확인`); n.conf = conf; continue; }
    const a = `${MGMT_NET}.${ip++}`; mgmt[n.label] = a;
    let mgc = mgmtCfg(n, a, conf); if (/^aaa new-model/m.test(conf)) mgc = 'aaa new-model\n' + mgc;
    // 답안의 '모든 장비' 단계는 이름을 한 장비로 적는다(hostname PUBLIC-R) → 이 장비 이름으로
    conf = conf.replace(/^hostname \S+.*$/gm, `hostname ${n.label}`); if (args.includes('--bare')) conf += `\nhostname ${n.label}\nno ip domain lookup`;
    let lines = (/^no ip routing/m.test(conf) ? conf + '\n' + mgc : mgc + '\n' + conf).split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim() && !/^\s*!/.test(l) && !/^(end|write( memory)?|wr|exit|configure terminal|conf t|enable)$/i.test(l.trim()));
    // iosvl2 기본 VTP server 모드는 부팅 때 startup-config의 vlan 정의를 쓰지 않는다(VLAN0030처럼 이름 없이 자동 생성됨)
    // → transparent로 VLAN을 만든 뒤 원래 모드(없으면 server)로 되돌린다. 모드를 바꿔도 VLAN은 남는다(CML 실측)
    if (n.def === 'iosvl2' && lines.some(l => /^vlan \d/.test(l))) {
      const modes = lines.filter(l => /^vtp mode /.test(l)), last = modes.length ? modes[modes.length - 1] : 'vtp mode server';
      lines = ['vtp mode transparent', ...lines.filter(l => !/^vtp mode /.test(l))];
      if (!/transparent/.test(last)) lines.push(last); // off도 되돌린다(빠뜨리면 transparent로 남음 — 03-hq 실측)
    }
    // iosvl2는 startup-config의 전역 `ip dhcp snooping …` 줄을 부팅 때 버린다(trust·DAI 줄은 남음, 03-hq 실측)
    // → 부팅 후 push로 넣고, DHCP 클라이언트는 그 뒤 인터페이스를 껐다 켜서 바인딩이 생기게 한다
    let late = [];
    if (n.def === 'iosvl2') { late = lines.filter(l => /^(no )?ip dhcp snooping\b/.test(l)); lines = lines.filter(l => !/^(no )?ip dhcp snooping\b/.test(l)); if (late.length) snoopLate = true; }
    let size = 0, cut = lines.length;
    for (let j = 0; j < lines.length; j++) { size += Buffer.byteLength(lines[j]) + 1; if (size > (n.def === 'csr1000v' ? 60000 : DAY0_MAX)) { cut = j; while (cut > 0 && /^ /.test(lines[cut])) cut--; break; } }
    n.conf = lines.slice(0, cut).join('\n');
    const rest = [...lines.slice(cut), ...late];
    if (rest.length) { fs.mkdirSync(pushDir, { recursive: true }); fs.writeFileSync(path.join(pushDir, n.label + '.txt'), rest.join('\n') + '\n', 'utf8'); }
    add.push(n);
  }
  // DHCP snooping을 부팅 후 넣는 랩이면, DHCP 클라이언트는 그 뒤(파일 이름 ~장비 → push 마지막) 인터페이스를 껐다 켜서 주소를 다시 받는다
  if (snoopLate) for (const n of add) {
    let cur = ''; const ifs = [];
    for (const l of n.conf.split('\n')) { const m = /^interface (\S+)/.exec(l); if (m) cur = m[1]; else if (/^\S/.test(l)) cur = ''; else if (cur && /^ ip address dhcp\b/.test(l)) ifs.push(cur); }
    if (ifs.length) { fs.mkdirSync(pushDir, { recursive: true }); fs.writeFileSync(path.join(pushDir, '~' + n.label + '.txt'), ifs.map(i => `interface ${i}\n shutdown\n no shutdown`).join('\n') + '\n', 'utf8'); }
  }
  // 관리망 노드
  let k = Math.max(...T.nodes.map(n => +n.id.slice(1))) + 1;
  const minX = Math.min(...T.nodes.map(n => n.x)), maxY = Math.max(...T.nodes.map(n => n.y));
  const ext = { id: `n${k++}`, label: 'MGMT', def: 'external_connector', x: minX, y: maxY + 240, conf: 'bridge0', ifs: [{ id: 'i0', label: 'port', slot: 0, type: 'physical' }] };
  const sw = { id: `n${k++}`, label: 'MGMT-SW', def: 'unmanaged_switch', x: minX + 240, y: maxY + 240, conf: '', ifs: Array.from({ length: 32 }, (_, s) => ({ id: `i${s}`, label: `port${s}`, slot: s, type: 'physical' })) };
  T.nodes.push(ext, sw); T.links.push({ n1: ext.id, n2: sw.id, i1: 'i0', i2: 'i0' });
  add.forEach((n, i) => { const f = ensureIf(n, mgmtOf(n)); T.links.push({ n1: n.id, n2: sw.id, i1: f.id, i2: `i${i + 1}` }); });
  toMgmt.forEach((p, i) => T.links.push({ n1: p.n, n2: sw.id, i1: p.i, i2: `i${add.length + 1 + i}` }));
  T.title = opt('title') || `${T.title} (풀이 랩)`;
  fs.mkdirSync(path.dirname(path.resolve(opt('out'))), { recursive: true });
  fs.writeFileSync(outF, emit(T), 'utf8');
  fs.writeFileSync(path.join(labDir, 'cml-mgmt.json'), JSON.stringify({ ...mgmt, ...Object.fromEntries(add.filter(n => n.def === 'asav').map(n => ['@' + n.label, 'asav'])) }, null, 1), 'utf8');
  console.log(`CML yaml: ${outF}`);
  console.log(`  관리 주소: ${Object.entries(mgmt).map(([a, b]) => `${a}=${b}`).join(' ')}`);
  for (const n of add) { const c = (byHost[n.label.toLowerCase()] || []).join('\n').split('\n').filter(l => l.trim()).length; console.log(`  ${n.label.padEnd(10)} 모범답안 ${c}줄${fs.existsSync(path.join(pushDir, n.label + '.txt')) ? ' (4KB 초과분은 부팅 후 push)' : ''}`); }
  if (fs.existsSync(pushDir)) console.log(`  ⚠ 일부 설정이 day-0 한도(4KB)를 넘거나 부팅 후에 넣어야 함(iosvl2 DHCP snooping) → START 후 메뉴 P(또는 node cml.js push --dir "${labDir}")`);
  if (Object.keys(pc.net).length) console.log(`  PC·서버 VM의 랜카드: ${Object.entries(pc.net).map(([a, b]) => `${a}=${vnets[b] || b}`).join(' ')}`);
  for (const [a, b] of Object.entries(pc.drop)) console.log(`  ${a}: ${b === 'MGMT' ? '관리망 스위치에 꽂음' : `${b}와(과) 같은 구역이라 ${b}의 구름을 같이 씀`}(CML VM의 랜카드가 모자람)`);
  for (const w of warn) console.log('  ⚠ ' + w);
}

function push() {
  const dir = path.resolve(opt('dir') || '.'), pd = path.join(dir, 'push');
  const mg = JSON.parse(fs.readFileSync(path.join(dir, 'cml-mgmt.json'), 'utf8'));
  if (!fs.existsSync(pd)) { console.log('넣을 설정 없음 (모두 day-0에 들어감)'); return; }
  for (const f of fs.readdirSync(pd).sort((x, y) => (x[0] === '~') - (y[0] === '~') || x.localeCompare(y))) {
    const dev = f.replace(/\.txt$/, '').replace(/^~/, ''); const lines = fs.readFileSync(path.join(pd, f), 'utf8').split('\n').filter(Boolean);
    try {
      const out = execFileSync(process.execPath, [path.join(__dirname, 'tel.js'), mg[dev], 'conf t', ...lines, 'end'], { encoding: 'utf8', timeout: 300000, env: { ...process.env, IDLE: '1500' } });
      const errs = out.split('\n').filter(l => /^%|Invalid input/i.test(l.trim()));
      console.log(`${dev}: ${lines.length}줄 적용${errs.length ? ' — 오류 ' + errs.length + '건\n  ' + errs.join('\n  ') : ''}`);
    } catch (e) { console.log(`${dev}: 접속 실패 (${mg[dev]}) — 장비가 부팅됐는지 확인`); }
  }
}

// L2 스위치에 `no ip routing`을 넣으면 관리용 VRF(MGMT)가 멈춰 telnet이 끊긴다(2026-12-24 CML 실측, 2025-3의 AS1~4)
// → 먼저 관리 포트 G3/3을 VRF에서 뺀다. 도중에 연결이 끊기므로 한 번에 붙여 넣고, 다시 접속될 때까지 기다린다
function flatMgmt(ip) {
  const code = `const net=require('net'),ip='${ip}',P=['conf t','interface GigabitEthernet3/3','no vrf forwarding','ip address '+ip+' 255.255.255.0','no shutdown','exit','no ip routing','end',''].join('\\r');
const s=net.connect(3001,ip);s.on('error',()=>{});setTimeout(()=>s.write(P),1500);setTimeout(()=>{s.destroy();let k=0;const t=()=>{const q=net.connect(3001,ip);q.setTimeout(3000,()=>{q.destroy();++k<15?setTimeout(t,3000):process.exit(1)});q.on('error',()=>{++k<15?setTimeout(t,3000):process.exit(1)});q.on('connect',()=>{q.destroy();process.exit(0)})};t()},5000);`;
  try { execFileSync(process.execPath, ['-e', code], { timeout: 120000 }); } catch { console.log('      ⚠ ' + ip + ': 관리 통로를 옮긴 뒤 다시 접속되지 않음'); }
}

// 켜진 장비에 답안 단계를 작업 순서대로 넣는다. 설정 모드에서 시작하고, 실행 모드 명령(show·write·clear·copy·crypto pki 확인 등)은 do를 붙인다
function apply() {
  const { spawnSync } = require('child_process'), cfg = require('./config.js')();
  const dir = path.resolve(opt('dir') || '.'), mg = JSON.parse(fs.readFileSync(path.join(dir, 'cml-mgmt.json'), 'utf8')), planF = opt('plan') && path.resolve(opt('plan'));
  const only = opt('only') && opt('only').toLowerCase().split(','), from = +(opt('from') || 1), pw = labPw();
  const steps = JSON.parse(fs.readFileSync(opt('steps'), 'utf8').replace(/^\uFEFF/, '')).filter(s => planF || s.type === 'ios'); let bad = 0;
  const log = path.join(dir, 'apply'); fs.mkdirSync(log, { recursive: true });
  const asaIp = Object.fromEntries(Object.keys(mg).filter(k => mg['@' + k]).map(k => [mg[k], 1]));
  const tel = (ip, cmds, env) => { try { return execFileSync(process.execPath, [path.join(__dirname, 'tel.js'), ip, ...cmds], { encoding: 'utf8', timeout: 900000, env: { ...process.env, IDLE: '3000', MAX: '580000', AUTO: '1', ...(asaIp[ip] ? { PORT: '23' } : {}), ...env }, maxBuffer: 1 << 26 }); } catch (e) { return String(e.stdout || '') + '\n% telnet 실패: ' + String(e.stderr || e.message).slice(0, 200); } };
  // 인증서 주고받기(사람은 화면에서 복사해 붙여 넣는다): csr = 라우터가 낸 요청서, pem = 인증 기관 서버의 인증서 파일, manual = 붙여넣기로 받는 trustpoint
  //   기록에 남겨 두어 --from으로 이어서 할 때도 쓴다
  const keepF = path.join(log, '_인증서.json'), keep = fs.existsSync(keepF) && from > 1 ? JSON.parse(fs.readFileSync(keepF, 'utf8')) : { csr: {}, pem: {}, manual: {}, last: '' };
  // req = 서버가 화면에 띄운 요청서(cat www.csr), signed = 라우터 인증 기관(crypto pki server … request pkcs10)이 서명해 낸 인증서 → 서버의 nano www.crt에 넣는다
  keep.req = keep.req || {}; keep.signed = keep.signed || {};
  const PEM = /-----BEGIN (?:TRUSTED )?CERTIFICATE-----[\s\S]+?-----END (?:TRUSTED )?CERTIFICATE-----/, REQ = /-----BEGIN (?:NEW )?CERTIFICATE REQUEST-----[\s\S]+?-----END (?:NEW )?CERTIFICATE REQUEST-----/;
  const stem = f => f.split(/[\\/]/).pop().replace(/\.\w+$/, '').toLowerCase(), saveKeep = () => fs.writeFileSync(keepF, JSON.stringify(keep, null, 1));
  const caPem = () => { const k = Object.keys(keep.pem).filter(f => /^(ca|root|rootca)$/.test(stem(f))).pop(); return k && keep.pem[k]; };
  const paste = (l, dev) => {
    const m = /^(?:do )?crypto (?:pki|ca) (authenticate|import)\s+(\S+)/i.exec(l); if (!m || !keep.manual[dev + '|' + m[2]]) return l;
    const k = Object.keys(keep.pem).filter(f => [dev.toLowerCase(), m[2].toLowerCase()].includes(stem(f))).pop(), p = /^auth/i.test(m[1]) ? caPem() : k && keep.pem[k];
    if (!p) { console.log('      ⚠ ' + dev + ': 붙여 넣을 인증서를 못 찾음 (' + l + ')'); return l; }
    return l + '|>' + p.trim() + '\nquit';
  };
  // 서버·PC 단계: 편집기로 요청서를 붙여 넣는 줄은 요청서를 쓰는 줄로, 인증서를 화면에 띄우는 줄은 파일 이름을 앞에 찍어 뒤에서 읽게
  const csrOf = f => keep.csr[Object.keys(keep.csr).find(k => k.split('|').some(x => x.toLowerCase() === stem(f)))] || keep.csr[keep.last];
  // '모든 클라이언트' 단계는 컴퓨터 이름을 한 장비로 적는다(Rename-Computer HUBWIN) → 그 장비 이름으로
  const hostsP = planF ? JSON.parse(fs.readFileSync(planF, 'utf8').replace(/^\uFEFF/, '')).hosts.map(h => h.name) : [];
  const ownName = s => ({ ...s, text: s.text && s.text.replace(/^(\s*(?:Rename-Computer(?:\s+-NewName)?|hostnamectl\s+set-hostname)\s+["']?)([\w-]+)/gm, (m, a, n) => n !== s.host && hostsP.includes(n) ? a + s.host : m) });
  const forVm = s0 => {
    const s = ownName(s0);
    if (s.type === 'sh') return { ...s, text: s.text.split('\n').map(l => { let m; if ((m = /^\s*(?:nano|vim?)\s+(\S+\.(?:csr|req))\s*$/.exec(l)) && csrOf(m[1])) return "cat > " + m[1] + " <<'WSCEOF'\n" + csrOf(m[1]) + '\nWSCEOF'; if ((m = /^\s*(?:nano|vim?)\s+(\S+\.(?:crt|cer|pem))\s*(?:#.*)?$/.exec(l)) && keep.signed[stem(m[1])]) return "cat > " + m[1] + " <<'WSCEOF'\n" + keep.signed[stem(m[1])] + '\nWSCEOF'; if ((m = /^\s*cat\s+(\S+\.(?:crt|cer|pem|csr))\s*(?:#.*)?$/.exec(l))) return "echo '##FILE " + m[1] + "'; cat " + m[1]; if ((m = /^\s*(?:fold|cat)\b.*?(\S+\.pub)\s*(?:#.*)?$/.exec(l))) return "echo '##FILE " + m[1] + "'; " + l; return l; }).join('\n') };
    if (s.type === 'ps') return { ...s, text: s.text.split('\n').map(l => { let m; if ((m = /^\s*notepad\s+(\S+\.(?:crt|cer|pem|txt))\s*$/i.exec(l))) return "'##FILE " + m[1] + "'; Get-Content " + m[1];
      if ((m = /^\s*certreq\s+-submit\b.*\s(\S+\.(?:req|csr|txt))\s+(\S+\.(?:cer|crt))\s*$/i.exec(l)) && csrOf(m[1])) return "@'\n" + csrOf(m[1]) + "\n'@ | Set-Content -Encoding ascii " + m[1] + '\n' + l + "\n'##FILE " + m[2] + "'; Get-Content " + m[2]; return l; }).join('\n') };
    return s;
  };
  // 실행 모드에서만 되는 명령 — 설정 모드 안에서는 do를 붙인다(ASA는 설정 모드에서도 됨)
  const EXEC = /^(show|write|wr|clear|copy|ping|traceroute|debug|undebug|clock set|vtp primary|delete|dir|more|terminal|test)\b/;
  const down = {}; // reload 중인 장비
  const wait = dev => { if (!down[dev]) return; const t0 = Date.now(); let ok = false; spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},' + Math.max(0, down[dev] + 90000 - Date.now()) + ')']);
    while (!ok && Date.now() - t0 < 20 * 60000) { ok = /#/.test(tel(mg[dev], ['show clock'], { MAX: '20000', IDLE: '4000' }).replace(/% telnet 실패[\s\S]*/, '')); if (!ok) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},15000)']); }
    console.log('      ' + dev + ': ' + (ok ? '다시 켜짐' : '20분이 지나도 응답 없음')); if (!ok) bad++; delete down[dev]; };
  const pick = (s, i) => i + 1 >= from && (!only || only.includes(String(s.host).toLowerCase())), devOf = s => Object.keys(mg).find(k => k.toLowerCase() === String(s.host).toLowerCase());
  // iosvl2는 이미 올라온 포트에 `switchport mode trunk`를 넣으면 설정만 trunk이고 실제로는 access로 남을 때가 있다(2026-12-24 CML 실측, 2025-3의 DS1~4)
  // → PC 단계 앞과 맨 끝에서 그런 포트를 찾아 껐다 켠다(사람은 shutdown → no shutdown)
  const trunkDev = new Set();
  const fixTrunk = () => { for (const d of trunkDev) { wait(d); let n = '', a = ''; const badP = [];
    for (const l of tel(mg[d], ['show interfaces switchport | include ^Name|^Administrative Mode|^Operational Mode']).split(/\r?\n/)) { let m;
      if ((m = /^Name: (\S+)/.exec(l))) n = m[1]; else if ((m = /^Administrative Mode: (.+)/.exec(l))) a = m[1].trim(); else if ((m = /^Operational Mode: (.+)/.exec(l)) && a === 'trunk' && /^static access/.test(m[1])) badP.push(n); }
    if (!badP.length) continue; const set = c => tel(mg[d], ['conf t', ...badP.flatMap(p => ['interface ' + p, c]), 'end']);
    set('shutdown'); set('no shutdown'); console.log('      ' + d + ': trunk로 안 바뀐 포트를 껐다 켬 (' + badP.join(', ') + ')'); } trunkDev.clear(); };
  // iosvl2의 VLAN 인터페이스 MAC은 장비 MAC 한 바이트로만 정해져 두 스위치가 우연히 같을 수 있다(그 VLAN만 서로 안 보임, HSRP Standby unknown) → 뒤 장비 것을 바꾼다
  const sviDev = new Set(), sviMac = {};
  const fixSvi = () => { for (const d of sviDev) { wait(d); let v = ''; for (const l of tel(mg[d], ['show interfaces | include ^Vlan|bia']).split(/\r?\n/)) { let m;
      if ((m = /^(\S+) is /.exec(l))) v = m[1]; else if (/^Vlan/.test(v) && (m = /address is (\S+) \(bia/.exec(l))) { const k = v + '|' + m[1], o = sviMac[k]; if (!o || o === d) { sviMac[k] = d; continue; }
        const nm = '0200.' + (+v.slice(4)).toString(16).padStart(4, '0') + '.' + (+mg[d].split('.').pop()).toString(16).padStart(4, '0'); tel(mg[d], ['conf t', 'interface ' + v, 'mac-address ' + nm, 'end']); console.log('      ' + d + ' ' + v + ': MAC이 ' + o + '와 같아 ' + nm + '로 바꿈'); } } } sviDev.clear(); };
  // ASA 이중화가 설정을 맞추는 중에는 명령마다 "계속할까?"를 물어 붙여 넣은 줄이 무시된다(2026-12-24 CML 실측, 2022-3의 PUBLIC-FW) → 다 맞춰질 때까지 기다린다
  const SYNC = /Configuration syncing is in progress/, asaSync = dev => { const t0 = Date.now(); let st = ''; const busy = () => { st = (/Other host: .*? - (.+)/.exec(tel(mg[dev], ['show failover | include host:']).replace(/\r/g, '')) || [])[1] || ''; return /sync|cold|bulk|negotiation|config/i.test(st); };
    while (busy() && Date.now() - t0 < 5 * 60000) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},10000)']); if (Date.now() - t0 > 15000) console.log('      ' + dev + ': 이중화가 맞춰지기를 기다림 ' + Math.round((Date.now() - t0) / 1000) + '초 (' + st.trim() + ')'); };
  // 답안의 보기 MAC(arp inside 192.168.0.1 000c.29aa.bbcc)은 사람이 그 서버의 것으로 바꿔 넣는 줄 → 그 IP를 가진 VM의 실제 MAC(lab.ps1의 MacOf와 같은 계산)
  const planO = planF ? JSON.parse(fs.readFileSync(planF, 'utf8').replace(/^\uFEFF/, '')) : { hosts: [] };
  const macOf = ip => { for (const h of planO.hosts) { if (/cml/.test(h.template)) continue; const k = (h.nics || []).findIndex(n => (n.ip4 || []).some(a => a.split('/')[0] === ip)); if (k < 0) continue; const x = require('crypto').createHash('md5').update(planO.task + '|' + h.name + '|' + k, 'utf8').digest(); return '0050.56' + [x[0] & 0x3f, x[1], x[2]].map(b => b.toString(16).padStart(2, '0')).join('').replace(/^(..)/, '$1.'); } };
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]; if (!pick(s, i)) continue; const tag = String(i + 1).padStart(3, '0');
    if (s.type !== 'ios') {
      fixTrunk(); fixSvi(); const batch = [s]; while (i + 1 < steps.length && steps[i + 1].type !== 'ios' && pick(steps[i + 1], i + 1)) batch.push(steps[++i]);
      const f = path.join(log, tag + '._서버.json'), lf = path.join(log, tag + '._서버.log'), g = path.join(path.dirname(planF), 'guest'); fs.writeFileSync(f, JSON.stringify(batch.map(forVm), null, 1)); fs.rmSync(lf, { force: true });
      batch.forEach((b, k) => fs.rmSync(path.join(g, String(k + 1).padStart(3, '0') + '.' + b.host + '.log'), { force: true }));
      const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'apply.ps1'), '-Plan', planF, '-Steps', f, '-Log', lf, '-NoGui'], { stdio: 'ignore', windowsHide: true });
      if (fs.existsSync(lf)) console.log(fs.readFileSync(lf, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => /[✓✗△↻…]/.test(l)).map(l => tag + l.replace(/^\[[\d:]+\]\s*/, ' ')).join('\n'));
      if (r.status) bad += r.status > 0 ? r.status : 1;
      batch.forEach((b, k) => { const x = path.join(g, String(k + 1).padStart(3, '0') + '.' + b.host + '.log'); if (!fs.existsSync(x)) return; for (const p of fs.readFileSync(x, 'utf8').split('##FILE ').slice(1)) { const c = PEM.exec(p.replace(/\r/g, '')); if (c) keep.pem[p.split(/\r?\n/)[0].trim()] = c[0]; const rq = REQ.exec(p.replace(/\r/g, '')); if (rq) { keep.reqLast = stem(p.split(/\r?\n/)[0].trim()); keep.req[keep.reqLast] = rq[0]; saveKeep(); } const k = /^\S+\.pub\n([\s\S]*)/.exec(p.replace(/\r/g, '')), b = k && /ssh-rsa ([A-Za-z0-9+/]+=*)/.exec(k[1].replace(/\n/g, '')); if (b) keep.pub = b[1]; } }); saveKeep(); continue;
    }
    const dev = devOf(s); if (!dev) { console.log(tag + ' ' + s.host + ': 관리 주소 없음 — 건너뜀'); continue; }
    wait(dev); const asa = /asav/.test(mg['@' + dev] || ''); if (/switchport mode trunk/.test(s.text)) trunkDev.add(dev); if (/^\s*interface vlan/im.test(s.text)) sviDev.add(dev);
    for (const m of s.text.matchAll(/^\s*crypto (?:pki|ca) trustpoint (\S+)((?:\r?\n[ \t]+.*)*)/gm)) if (/enrollment terminal/.test(m[2])) keep.manual[dev + '|' + m[1]] = 1;
    const L = s.text.replace(/\r/g, '').split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim() && !/^\s*!/.test(l) && !/^(en|enable|conf t|configure terminal|end)$/i.test(l.trim()))
      .flatMap(l => {
        // 관리 포트(iosvl2 Gi3/3)는 스위치 포트가 아니라서, 범위에 끼면 그 줄부터 통째로 거부된다 → 그 포트만 뺀다
        const g3 = !asa && /^(interface range .*\bgi[a-z]*\s*3\/[0-2])\s*-\s*3\b(.*)$/i.exec(l); if (g3) { console.log('      ' + dev + ': Gi3/3은 관리 포트라 범위에서 뺌'); return g3[1] + ' - 2' + g3[2]; }
        const hn = /^hostname (\S+)/.exec(l), sn = /^(\s*subject-name CN=)([\w-]+)(.*)$/.exec(l);
        if (hn && (!/^[\w.-]+$/.test(hn[1]) || devOf({ host: hn[1] }))) return 'hostname ' + dev;           // '모든 장비' 단계는 이름을 한 장비로 적는다
        if (sn && devOf({ host: sn[2] })) return sn[1] + dev + sn[3];                                       // "라우터 이름만 바꿔 넣는다"
        if (/^aaa new-model/.test(l) && !asa) return [l, 'aaa authentication login MGMT none', 'aaa authorization exec MGMT none', 'line vty 5 15', ' login authentication MGMT', ' authorization exec MGMT', ' exit']; // 관리 접속은 AAA에서 뺀다
        if (/^firewall transparent/.test(l) && asa && /Transparent/i.test(tel(mg[dev], ['show firewall']))) return [];  // 이미 투명 모드(다시 넣으면 설정이 지워질 수 있다)
        const am = asa && /^arp (\S+) ([\d.]+) [0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}(.*)$/i.exec(l), mac = am && macOf(am[2]); if (mac) return 'arp ' + am[1] + ' ' + am[2] + ' ' + mac + am[3];
        return EXEC.test(l) && !asa ? 'do ' + l : l;
      }), at = L.findIndex(l => /^\s*(do )?reload$/.test(l)), go = at >= 0 ? L.slice(0, at) : L;
    // SSH 공개키 붙여넣기(key-string 아래 보기 글) → 앞 단계의 서버가 화면에 띄운 .pub의 본문으로
    { const k = go.findIndex(l => /^\s*key-string$/.test(l)), e = k < 0 ? -1 : go.findIndex((l, n) => n > k && /^\s*exit$/.test(l)); if (e > k + 1 && go.slice(k + 1, e).some(l => /\.\.\./.test(l))) { if (keep.pub) go.splice(k + 1, e - k - 1, ...keep.pub.match(/.{1,72}/g)); else { console.log('      ⚠ ' + dev + ': 붙여 넣을 SSH 공개키를 못 찾음'); bad++; } } }
    if (go.some(l => /^no ip routing$/.test(l.trim())) && !asa) flatMgmt(mg[dev]);
    // 답안의 `clock set 09:00:00 16 December 2026`은 보기 날짜 — 사람은 지금 시각을 친다 → 이 PC의 지금 시각으로 바꿔 넣는다
    go.forEach((l, k) => { if (/^\s*(do )?clock set \d/.test(l)) { const d = new Date(); go[k] = l.replace(/clock set .*/, 'clock set ' + d.toTimeString().slice(0, 8) + ' ' + d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getFullYear()); } });
    // 서버를 이미 적은 장비에 `ntp master`만 넣는 단계: 서버에 맞춰진 뒤에 넣는다(먼저 넣으면 127.127.1.1끼리 순환으로 보여 서버를 끝까지 거부한다 — 2026-12-24 CML 실측, 2024-3의 SITE1-R).
    // 시간 서버(PUB-R1)는 `ntp master`를 넣고 15분(900초) 동안 자기 시계를 재느라 unsynchronized라서 그동안은 아무도 못 맞춘다 → 20분까지 기다린다(2027-01-01 CML 실측)
    if (!asa && go.some(l => /^ntp master/.test(l)) && !go.some(l => /^ntp server/.test(l)) && /^ntp server /m.test(tel(mg[dev], ['show run | include ^ntp server']).replace(/.*#.*/g, ''))) {
      const t0 = Date.now(); let ok = false; while (!ok && Date.now() - t0 < 20 * 60000) { ok = /^\s*\*~(?!127\.)/m.test(tel(mg[dev], ['show ntp associations'])); if (!ok) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},15000)']); }
      console.log('      ' + dev + ': 시간 서버에 ' + (ok ? '맞춰짐' : '20분이 지나도 안 맞음') + ' (' + Math.round((Date.now() - t0) / 1000) + '초)');
    }
    // 라우터 인증 기관·인증서 등록은 시계가 확정돼야 된다. NTP를 막 넣은 IOS-XE는 15분쯤 시각 앞에 *가 남고(Drift being measured) 그동안
    // "% Time has not been set. Cannot start the Certificate server"가 나온다 → 시간 서버를 고른 뒤 사람처럼 clock set으로 지금 시각을 한 번 넣는다(2026-12-25 CML 실측)
    if (!asa && ((go.some(l => /^crypto pki server /.test(l)) && go.some(l => /^\s*no shut/.test(l))) || go.some(l => /^crypto (pki|ca) (authenticate|enroll) /.test(l)))) {
      const clk = () => /^([*.]?)(\d\d:\d\d:\d\d)\.\d+ \S+ \w{3} (\w{3}) +(\d+) (\d{4})/m.exec(tel(mg[dev], ['show clock']).replace(/\r/g, '')), t0 = Date.now(); let c = clk();
      if (c && c[1]) {
        let peer = false, as = tel(mg[dev], ['show ntp associations']); while (/^.{0,2}~\d/m.test(as) && !(peer = /^\s*\*~/m.test(as)) && Date.now() - t0 < 2 * 60000) { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},10000)']); as = tel(mg[dev], ['show ntp associations']); }
        const d = new Date(), p = n => String(n).padStart(2, '0'), mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; c = clk() || c;
        if (c[1]) tel(mg[dev], [peer ? 'clock set ' + c[2] + ' ' + c[4] + ' ' + c[3] + ' ' + c[5] : 'clock set ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + ' ' + d.getDate() + ' ' + mon[d.getMonth()] + ' ' + d.getFullYear()]);
        console.log('      ' + dev + ': 인증서 일을 하기 전에 시각을 clock set으로 확정함' + (peer ? '' : ' (시간 서버에는 아직 안 맞음)') + ' (' + Math.round((Date.now() - t0) / 1000) + '초)');
      }
    }
    // 라우터 인증 기관이 서버의 요청서에 서명: 사람은 요청서를 붙여 넣고 빈 줄 → 나온 인증서를 복사한다
    let signOut = ''; { const k = go.findIndex(l => /^crypto pki server \S+ request pkcs10 terminal/.test(l)); if (k >= 0) { const [l] = go.splice(k, 1), rq = keep.req[keep.reqLast];
      if (!rq) { console.log('      ⚠ ' + dev + ': 서명할 요청서를 못 찾음'); bad++; } else { signOut = tel(mg[dev], [l + '|>' + rq.trim() + '\n']); const c = PEM.exec(signOut.replace(/\r/g, '')); if (c) { keep.signed[keep.reqLast] = c[0]; saveKeep(); } else signOut += '\n% Failed: 서명한 인증서를 화면에서 읽지 못함'; } } }
    if (asa) asaSync(dev);
    let out = signOut + (go.length ? tel(mg[dev], ['conf t', ...go.map(l => paste(l, dev)), 'end']) : '');
    if (asa && SYNC.test(out) && !go.some(l => /^failover$/.test(l.trim()))) { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},15000)']); asaSync(dev); out = tel(mg[dev], ['conf t', ...go.map(l => paste(l, dev)), 'end']); }
    // 인증 기관을 만들자마자 켜면 "Certificate server is busy, initial 'no shut' event unable to be processed, try again later"가 나올 때가 있다(2026-12-25 랩 N2) → 사람처럼 잠깐 뒤 다시
    { const BUSY = /Certificate server is busy[^\n]*/, ca = go.find(l => /^crypto pki server \S+$/.test(l.trim())); for (let n = 0; ca && n < 8 && BUSY.test(out); n++) { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},15000)']); out = out.replace(BUSY, '(인증 기관이 바빠 15초 뒤 다시)') + tel(mg[dev], ['conf t', ca, paste('no shutdown', dev), 'end']); } if (BUSY.test(out)) out += '\n% Failed: 인증 기관이 2분이 지나도 바쁨'; }
    const en = go.map(l => /^crypto (?:pki|ca) enroll\s+(\S+)/i.exec(l)).filter(Boolean).pop();
    if (en && keep.manual[dev + '|' + en[1]]) {
      const c = REQ.exec(out), b = !c && /(?:^|\n)((?:[A-Za-z0-9+/=]{40,}\s*\n)+[A-Za-z0-9+/=]*)/.exec(out.slice(Math.max(0, out.search(/Certificate Request (?:follows|to terminal)/i))));
      keep.last = dev + '|' + en[1]; if (c || b) keep.csr[keep.last] = c ? c[0] : '-----BEGIN CERTIFICATE REQUEST-----\n' + b[1].trim() + '\n-----END CERTIFICATE REQUEST-----'; else { out += '\n% 요청서를 화면에서 읽지 못함'; } saveKeep();
    }
    if (at >= 0) { out += '\n' + tel(mg[dev], ['reload'], { MAX: '25000', IDLE: '6000' }); down[dev] = Date.now(); }
    out = out.split(pw).join('(암호)'); fs.writeFileSync(path.join(log, tag + '.' + dev + '.txt'), out, 'utf8');
    // 진짜 오류만: IOS는 안내 글도 %로 시작한다("% The key modulus size is…", "% Generating…")
    const errs = out.split('\n').filter(l => /^\s*(ERROR:|%\s*(Invalid|Incomplete|Ambiguous|Unrecognized|Unknown|Error|Bad|Failed|Cannot|Can't|Not |No such|telnet 실패|요청서를|You must)|%.*\b(not (?:found|allowed|supported|configured|valid|permitted|enabled)|cannot be|failed|overlaps|rejected|denied|unable to|does not|already in use)\b)/i.test(l) && !/Some server settings cannot be changed|already have RSA|Warning: portfast/i.test(l)); if (errs.length) bad++;
    console.log(tag + ' ' + (errs.length ? '✗' : '✓') + ' ' + dev + ': ' + (go.find(l => !/^hostname/.test(l)) || (at < 0 && signOut ? '서버 요청서에 서명' : L[0])) + ' … ' + L.length + '줄' + (at >= 0 ? ' + reload' : '') + (errs.length ? '\n      ' + [...new Set(errs.map(x => x.trim()))].slice(0, 5).join('\n      ') : ''));
  }
  for (const d of Object.keys(down)) wait(d);
  fixTrunk(); fixSvi();
  console.log('적용 끝: 단계 ' + steps.length + '개, 오류 보인 단계 ' + bad + '개 (기록 ' + log + ')');
}

module.exports = { parse, emit, pcNets, cmlVnets, pcMax };
if (require.main === module) {
  if (args[0] === 'build') build();
  else if (args[0] === 'push') push();
  else if (args[0] === 'apply') apply();
  else { console.error('usage: cml.js build|apply|push ...'); process.exit(1); }
}
