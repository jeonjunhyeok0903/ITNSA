// 생성기 기준선 측정 — node tools/test/baseline.js [--seeds 150] [--vms 0]
//   1~3과제 × seed 1..N 기본 설정 패키지(CLI random_task.js --package 와 같은 기본값)를 메모리에서 만들어
//   ① VM(장비) 수: 기출 최대(data/hosts.json 같은 과제, 3과제는 서버·PC만, 중첩 VM 제외)를 넘는 패키지 수(최소 미만은 참고로만)
//   ② 요구사항이 "X 디바이스/장비/가상 머신"으로 가리키는 장비가 그 기출 hosts.json에 없는 요구사항 수(구성표에서 빠짐)
//   ③ 섞은 기출 구역을 잇는 INTERNET 구간이 있는데 모범답안의 연결 설정이 빈칸("(연결 구간 — 작성 필요)")이거나 경계 장비 2대 이상인데 경로가 없는 패키지 수
//   ④ 모범답안 초안에서 기출솔루션 절을 못 찾은 요구사항 수, ⑤ 채점 항목이 하나도 없는 요구사항 수(1~3과제), ⑥ 채점스크립트의 "명령 없음" 줄 수
//   ⑦ (참고) 예상 소요가 경기시간 80~95% 밖인 패키지 수
// 를 센다. 뽑기는 CLI와 같이 P.generateBalanced(요구사항 수 자동 조절). tasks/에 쓰지 않는다. --vms 0 = VM 수 맞춤 끔(예전 기본값과 비교용)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const G = require(path.join(ROOT, 'tools/gen-core.js'));
const P = require(path.join(ROOT, 'tools/package-core.js'));
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const modsRaw = rd('modules.json'), mods = Array.isArray(modsRaw) ? modsRaw : modsRaw.modules;
const data = { grading: rd('grading.json'), hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: rd('solutions.json'), topoImages: {} };
const argv = process.argv.slice(2), arg = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const SEEDS = +(arg('seeds') || 150), YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
const quiet = fn => { const l = console.log, w = console.warn; console.log = console.warn = () => {}; try { return fn(); } finally { console.log = l; console.warn = w; } };

const isInfra3 = h => h.l2 || h.role === 'switch' || /^(router|firewall|isp)$/.test(h.role);
const vmCount = (sec, hosts) => hosts.filter(h => !h.nested && (sec !== 3 || !isInfra3(h))).length;
// 요구사항 본문의 장비 이름 목록("STG1 및 STG2 디바이스", "FW1, FW2 장비")
const STOP = /^(DNS|DHCP|AD|CA|NTP|VPN|IP|GPO|OU|IIS|SSH|FTP|NAT|ACL|VLAN|OSPF|BGP|EIGRP|HSRP|STP|WWW|HTTPS?|SMB|NFS|LDAP|RADIUS|AAA|SNMP|TCP|UDP|ICMP|ID|PW|OS|GUI|CLI|CORP|LOCAL|COM|NET|USERS?|GROUP|SYSLOG|TFTP|SAMBA|WEB|MAIL|SMTP|IMAP|DFS|FSRM|NLB|RDS|ADFS|WAP|PKI|CRL|IPSEC|GRE|DMVPN|IKEV?2?|L2TP|SSL|TLS|LACP|VTP|CDP|LLDP|IPV[46]|LAN|WAN|DMZ|SVI|ROOT|ADMIN(ISTRATOR)?|CLUSTER|VDI|OpenVPN|Cisco|NPS|Gitea|Windows|Remote|Access|HUB|SPOKE|Hub|Spoke|PHONE|CALL|MANAGER|LDAP-)$/i;
function namedDevices(text) {
  const out = new Set();
  for (const mm of String(text).matchAll(/((?:[A-Za-z][A-Za-z0-9_-]{1,20}(?:\s*,\s*|\s+및\s+|\s+그리고\s+|\s+))+)(?:디바이스|장비|가상\s*머신)/g))
    for (const w of mm[1].split(/\s*,\s*|\s+및\s+|\s+그리고\s+|\s+/).filter(Boolean)) if (!STOP.test(w) && !/^\d/.test(w)) out.add(w);
  return out;
}
// 기출 오타로 확인된 이름(과제지 본문이 구성표와 다르게 씀): 2025-3 ISP1 = ISP, HQ-CLI1 = HQ1-CLI
const TYPO = { '2025-3': ['ISP1', 'HQ-CLI1'] };

const range = {};
for (const sec of [1, 2, 3]) {
  const v = Object.entries(data.hosts).filter(([t]) => +t.split('-')[1] === sec).map(([, l]) => vmCount(sec, l));
  range[sec] = [Math.min(...v), Math.max(...v)];
}
const out = [];
let bad = 0;
for (const sec of [1, 2, 3]) {
  const vms = arg('vms') !== undefined ? G.vmsOf(sec, arg('vms')) : G.vmsOf(sec);
  const counts = []; let solNone = 0, noItem = 0, noCmd = 0, offTime = 0, bbBlank = 0, bbN = 0, under = 0, outside = 0, missReq = 0, reqs = 0; const missNames = {};
  for (let seed = 1; seed <= SEEDS; seed++) {
    const res = quiet(() => P.generateBalanced(mods, { section: sec, years: YEARS, seed, vmCount: vms, hosts: vms ? data.hosts : null, hostsOf: vms ? P.moduleRefs(data, sec) : null }, data, { vmCount: vms, fixedIp: true }).res);
    const pk = quiet(() => P.buildPackage(res, data, { vmCount: vms, fixedIp: true }));
    const n = vmCount(sec, pk.topo.hosts); counts.push(n);
    if (pk.topo.backbone) { bbN++; const sm = pk.solutionMd || ''; const blocks = (sm.match(/\*\*[^*\n]+\*\* — INTERNET 구간/g) || []).length; if (!sm.includes('기출 구역 연결 (') || /\(연결 구간 — 작성 필요\)\*\* 섞은/.test(sm) || (blocks >= 2 && !/경로 \d+개/.test(sm))) bbBlank++; }
    solNone += ((pk.solutionMd || '').match(/에서 이 요구사항에 맞는 절을 찾지 못했습니다/g) || []).length;
    noItem += pk.flat.filter(x => x.src.placeholder).length;
    noCmd += (pk.scriptTxt.match(/^# \(명령 없음/gm) || []).length;
    if (pk.balance.ratio < 0.8 || pk.balance.ratio > 0.95) offTime++;
    if (n > range[sec][1]) outside++; else if (n < range[sec][0]) under++;
    for (const p of res.picks) {
      reqs++;
      const names = new Set((data.hosts[p.task] || []).flatMap(h => [h.name, ...(h.alias || [])]).map(x => x.toLowerCase()));
      const miss = [...namedDevices(`${p.title}\n${p.text || ''}`)].filter(w => !names.has(w.toLowerCase()) && !(TYPO[p.task] || []).includes(w));
      if (miss.length) { missReq++; miss.forEach(w => missNames[`${p.task} ${w}`] = (missNames[`${p.task} ${w}`] || 0) + 1); }
    }
  }
  counts.sort((a, b) => a - b);
  bad += outside + missReq + bbBlank + solNone + noItem + noCmd;
  out.push(`${sec}과제  VM 기본 ${vms || '맞춤 끔'}  장비 수 중앙값 ${counts[counts.length >> 1]}·최대 ${counts[counts.length - 1]} (기출 ${range[sec][0]}~${range[sec][1]}) → 기출 최대 초과 ${outside}/${SEEDS} (최소 미만 ${under}, 요구사항이 적은 조합)  |  구성표에 없는 장비를 가리키는 요구사항 ${missReq}/${reqs}  |  구역 연결 빈칸 ${bbBlank}/${bbN}  |  솔루션 절 없음 ${solNone} · 채점 항목 없는 요구사항 ${noItem} · 명령 없음 ${noCmd}  |  (참고) 시간 80~95% 밖 ${offTime}/${SEEDS}` +
    (missReq ? '  ' + Object.entries(missNames).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x.join(':')).join(' ') : ''));
}
console.log(out.join('\n'));
process.exit(bad ? 1 : 0);
