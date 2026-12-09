// 3과제 CML 풀이 랩: 지급 토폴로지 yaml + 고른 요구사항까지의 모범답안(ios 블록) + 관리망 → 가져오기용 yaml
//   node tools/vmlab/cml.js build --base <지급 토폴로지.yaml> --steps <단계-장비.json> --out <랩\ID.yaml> [--title 제목]
//       → <out> + <out 폴더>\cml-mgmt.json {장비: 관리 IP} (grade.ps1이 telnet 채점에 씀) + push\<장비>.txt(4KB 넘친 설정)
//   node tools/vmlab/cml.js push --dir <랩 폴더>      부팅 후 day-0에서 넘친 설정을 telnet으로 넣기
// 관리망: 외부 연결 bridge0(CML 관리 NIC) + 비관리 스위치, 장비마다 VRF MGMT 192.168.254.201~(--mgmt-first) (iosv G0/15, iosvl2 G3/3), telnet 로그인 없음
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
const mgmtIf = def => def === 'iosvl2' ? 'GigabitEthernet3/3' : 'GigabitEthernet0/15';
function ensureIf(n, label) {
  let f = n.ifs.find(x => x.label === label); if (f) return f;
  const want = n.def === 'iosvl2' ? 15 : 15;
  for (let s = 0; s <= want; s++) {
    const lb = ifName(n.def, s);
    if (!n.ifs.find(x => x.label === lb)) n.ifs.push({ id: `i${n.ifs.length}`, label: lb, slot: s, type: 'physical' });
  }
  return n.ifs.find(x => x.label === label);
}
function mgmtCfg(n, ip, conf) {
  const aaa = /^aaa new-model/m.test(conf);
  const vty = /^line vty 0 [1-4]\b/m.test(conf) ? '5 15' : '0 15'; // 요구사항이 vty 0 4를 쓰면 관리용은 5 15
  return `vrf definition MGMT
 address-family ipv4
 exit-address-family
interface ${mgmtIf(n.def)}${n.def === 'iosvl2' ? '\n no switchport' : ''}
 vrf forwarding MGMT
 ip address ${ip} 255.255.255.0
 no shutdown
ip access-list standard MGMT-ONLY
 permit ${MGMT_NET}.0 0.0.0.255${aaa ? '\naaa authentication login MGMT none' : ''}
line vty ${vty}
 access-class MGMT-ONLY in vrf-also
 privilege level 15${aaa ? '\n login authentication MGMT' : '\n no login'}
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
  for (const n of T.nodes) {
    if (!IOS.test(n.def)) continue;
    const ans = (byHost[n.label.toLowerCase()] || []).join('\n!\n');
    let conf = [n.conf, ans].filter(Boolean).join('\n!\n');
    if (!/^(iosv|iosvl2)$/.test(n.def)) { warn.push(`${n.label}(${n.def}): 관리망 자동 연결 미지원 — 콘솔로 확인`); n.conf = conf; continue; }
    const a = `${MGMT_NET}.${ip++}`; mgmt[n.label] = a;
    let mgc = mgmtCfg(n, a, conf); if (/^aaa new-model/m.test(conf)) mgc = 'aaa new-model\n' + mgc;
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
    for (let j = 0; j < lines.length; j++) { size += Buffer.byteLength(lines[j]) + 1; if (size > DAY0_MAX) { cut = j; while (cut > 0 && /^ /.test(lines[cut])) cut--; break; } }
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
  add.forEach((n, i) => { const f = ensureIf(n, mgmtIf(n.def)); T.links.push({ n1: n.id, n2: sw.id, i1: f.id, i2: `i${i + 1}` }); });
  T.title = opt('title') || `${T.title} (풀이 랩)`;
  fs.mkdirSync(path.dirname(path.resolve(opt('out'))), { recursive: true });
  fs.writeFileSync(outF, emit(T), 'utf8');
  fs.writeFileSync(path.join(labDir, 'cml-mgmt.json'), JSON.stringify(mgmt, null, 1), 'utf8');
  console.log(`CML yaml: ${outF}`);
  console.log(`  관리 주소: ${Object.entries(mgmt).map(([a, b]) => `${a}=${b}`).join(' ')}`);
  for (const n of add) { const c = (byHost[n.label.toLowerCase()] || []).join('\n').split('\n').filter(l => l.trim()).length; console.log(`  ${n.label.padEnd(10)} 모범답안 ${c}줄${fs.existsSync(path.join(pushDir, n.label + '.txt')) ? ' (4KB 초과분은 부팅 후 push)' : ''}`); }
  if (fs.existsSync(pushDir)) console.log(`  ⚠ 일부 설정이 day-0 한도(4KB)를 넘거나 부팅 후에 넣어야 함(iosvl2 DHCP snooping) → START 후 메뉴 P(또는 node cml.js push --dir "${labDir}")`);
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

module.exports = { parse, emit };
if (require.main === module) {
  if (args[0] === 'build') build();
  else if (args[0] === 'push') push();
  else { console.error('usage: cml.js build|push ...'); process.exit(1); }
}
