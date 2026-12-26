#!/usr/bin/env node
// 완성도 측정 (읽기 전용 — 파일을 쓰지 않고 생성 동작도 바꾸지 않음. 결과는 화면에 Markdown 표로)
//   대상: random_task.js --package 기본값(고정 대역, VM 수 맞춤 = 기출 최대 + 같은 역할끼리)과 같은 조건으로 만든 1~3과제 × seed 1~N 패키지 중 충돌 검사(conflict-core)를 통과한 것
//   1. 읽고 풀 수 있음  (a) 채점이 쓰는 IP·장비(충돌 검사 결과)·파일 경로가 과제지에 있음
//                       (b) 요구사항이 가리키는 장비가 시스템 구성표(토폴로지)에 있음
//                       (c) 채점에 필요한 값(도메인·계정·대역)이 과제지에 있음
//                       (d) 같은 장비에 서로 모순될 수 있는 요구가 없음
//                           VM 수 맞춤이 기록한 합침(pk.merges)은 같은 역할이면 "의도된 합침(같은 역할)"(실패 아님), 역할이 다르면 실패
//      판정 = 실패 > 미확인 > 미확인(간접) > 의도된 합침(같은 역할) > 통과. 확인할 수 없는 것은 "미확인", 과제지에 값은 없고 요구사항·도구 기본값으로만
//      정해지는 것(축약 대역, ~/.ssh 기본 키 경로)은 "미확인(간접)"으로 따로 세고 둘 다 통과로 치지 않는다
//   2. 기출과 같은 구조·난이도: 장비 수·요구사항 수·배점 합·채점 항목 수를 data/의 실제 기출 분포(최소·중앙값·최대)와 비교
//   3. 빈칸 없음: 모범답안 "작성 필요" 0곳인 패키지 비율
// 사용법: node tools/quality_report.js [--seeds 150] [--sections 1,2,3] [--detail] [--vm-target none|max|median|N|1:13,2:16,3:9] [--any-role]
//   --detail = 패키지별 실패·미확인 값도 출력
//   옵션 없음 = random_task.js 기본값과 같음: --vm-target max(package-core defaultVmTarget) + 같은 역할끼리만 합침
//   --vm-target none = VM 수 맞춤 끔(random_task.js --no-vm-fit = 예전 기본 동작)
//   --vm-target = random_task.js --vms N 과 같은 조건(VM 수 맞춤)으로 측정. max·median = 과제별 기출 장비 수(data/hosts.json)의
//                 최대·중앙값(소수는 반올림), 또는 과제:대수 목록. 3과제는 package-core가 서버·PC만 세어 맞추므로(라우터·스위치 제외)
//                 max·median도 기출 3과제의 서버·PC 수(vmCountOf와 같은 기준)를 쓴다
//   --any-role = random_task.js --any-role 과 같음: 라우터·방화벽·ISP를 역할 구분 없이 합침(--same-role은 예전 플래그, 이제 기본)
//   요구사항 수: random_task.js·화면과 같이 package-core generateBalanced(예상 소요 80~95%가 되게 수를 고름) → 그 수·seed로 충돌 검사.
//   --no-balance = 요구사항 수를 기본값(gen-core DEFAULT_COUNT)으로 고정(2026-12-10 upstream merge 전 측정과 같은 조건)
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('./gen-core');
const P = require('./package-core');
const CC = require('./conflict-core');
const mergeGrading = require('./grading-merge');
const ROOT = path.resolve(__dirname, '..');
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));

const SEEDS = +(arg('seeds') || 150);
const SECTIONS = (arg('sections') || '1,2,3').split(',').map(Number);
const VM_TARGET = arg('vm-target') || 'max'; // 기본 = random_task.js 기본값(기출 최대), none = 맞춤 끔
const SAME_ROLE = !process.argv.includes('--any-role'); // 기본 = 같은 역할끼리만 합침
const YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
const modules = rd('modules.json');
const MG = rd('module_grading.json');
const rule = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'rules', f), 'utf8'));
const PR = require('./path-rules')(rule('default_paths.json'), rule('grading_env_deps.json')); // + 채점 환경 의존 목록 tools/rules/grading_env_deps.json(측정 보정 2026-12-11) // (a) 시스템 경로 판정(측정 보정 2026-12-11): 기본 경로·채점이 만드는 파일·도구 기본 이름 — tools/rules/default_paths.json
const sysPathLog = new Map(); // 경로 → { 과제 → { 판정 → 건수 }, why } — 보고서 "시스템 경로 판정" 목록
// random_task.js pkgData()와 같은 데이터(4과제 구성도 그림만 뺌 — 1~3과제는 쓰지 않음)
const data = { grading: mergeGrading(rd('grading.json')), links: MG.links, ungradable: MG.ungradable, exact: MG.exact, addr: MG.addr, graders: MG.graders, backbone: rd('backbone.json'), hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: fs.existsSync(path.join(ROOT, 'data/solutions.json')) ? rd('solutions.json') : null, topoImages: {}, ...require('./spec').load(ROOT, modules) };
const catalog = rd('catalog.json');
const rawGrading = rd('grading.json'); // 항목 수 기준: grading-merge 전 원본(적색 항목 포함)

// ── 공용 ──
const unesc = s => String(s).replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\\([\\`*_{}\[\]<>|])/g, '$1');
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (n, flags) => new RegExp(`(^|[^A-Za-z0-9_-])${reEsc(n)}(?![A-Za-z0-9_-])`, flags || '');
const ip2n = ip => ip.split('.').reduce((a, x) => a * 256 + +x, 0);
const n2ip = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');
const netKey = (ip, len) => { const size = 2 ** (32 - len); return n2ip(Math.floor(ip2n(ip) / size) * size) + '/' + len; };
const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, b) => b ? (Math.round(a / b * 1000) / 10) + '%' : '-';
// 채점스크립트에서 실제 명령 줄만(# 번호·# 장비·# 기대·# → 메모 제외)
const cmdLines = s => s.split('\n').filter(l => l.trim() && !/^\s*#/.test(l));

// 장비 이름처럼 보이지만 서비스·프로토콜·일반 단어인 것 ("DNS 서버", "Web 서버" 등) — (b)의 "X 서버/디바이스" 패턴에서 뺀다
const NOT_DEVICE = new Set(('dns dhcp ntp ldap ldaps web www mail ftp ftps sftp ssh smtp imap imaps pop pop3 http https samba smb cifs nfs vpn openvpn wireguard ipsec radius syslog rsyslog proxy squid haproxy file files backup db sql mysql mariadb postgresql nginx apache apache2 iis ad ds adds ca pki kdc kerberos snmp tftp iscsi wds wsus rds print dfs fsrm hyper-v hyperv docker kvm linux windows debian ubuntu centos primary secondary master slave time root sub issuing enterprise standalone cockpit grafana zabbix prometheus nagios openssl cisco bind bind9 postfix dovecot roundcube kea isc chrony ldap-server dns-server web-server mail-server openldap freeradius ocsp crl git gitlab gitea jenkins nftables iptables firewalld ufw ikev1 ikev2 l2tp pptp sstp fs cs rms adfs adcs adds iis nps ras rras asterisk cme ci hub spoke ansible elk elastic kibana dhcpv6 ipv4 ipv6 vrrp hsrp glbp ospf eigrp bgp rip nat pat acl vlan stp aaa tacacs netflow ipsla qos lacp cdp lldp the a an all any each new local remote internal external public private cloud office core edge manager distribution access transparent phone'.split(' '))); // manager = "CALL MANAGER 디바이스", distribution·access = 계층 이름, transparent = "Transparent 방화벽"
const DEV_NOUN = '(?:디바이스|장비|서버|호스트|클라이언트|라우터|스위치|방화벽|노드|PC(?![A-Za-z0-9]))';
// 측정 보정(2026-12-11): "모든 라우터·스위치·방화벽", "각 라우터·스위치"도 대상 장비를 정하는 말로 봄 — (b)에서만 씀. (d) "모든 장비" 겹침 검사는 ALL_REF만 써서 그대로
const ALL_NET_REF = /모든\s*(?:라우터|스위치|방화벽)|Cisco\s*(?:장비|디바이스)|각\s*(?:라우터|스위치)|\ball\s+(?:routers|switches|firewalls)\b/i;
const ALL_REF = /모든\s*(?:디바이스|장비|서버|호스트|클라이언트|노드|리눅스|윈도우|시스템)|각\s*(?:디바이스|장비|서버|호스트|클라이언트)|\ball\s+(?:devices|hosts|servers|clients|machines|systems)\b/i;
// 측정 보정(2026-12-11): COMMON 가운데 이 이름은, 구성표에 그 이름 장비가 있으면 "ISP에"·"INET의"·표 칸(<td>DC</td>)도 장비 언급으로 봄
//   (대문자 그대로만 — DC=VDI(LDAP DN)·isp.net(도메인)·dc 같은 소문자는 아님). (b)에서만 씀
const COMMON_DEV = /^(ISP|INET|DC)$/;
const COMMON = /^(mail|file|public|private|client\d*|server|www|ns\d*|proxy|web\d*|db|dns|dc|ca|vpn|isp|inet|router|switch|host|monitor)$/i; // package-core와 같은 흔한 단어 이름
const WIN_CMD = /\b(ipconfig|gpupdate|gpresult|netsh|dism|certutil|w32tm|dcdiag|repadmin|klist|setspn|schtasks|wmic|bcdedit|dfsutil|icacls|robocopy|rasdial|net\s+(?:user|share|use|group|localgroup)|sc\s+query|findstr|nslookup)\b/i;
// 패키지 설치·서비스가 만드는 계정(과제지에 없어도 됨)
const SVC_ACCT = /^(root|administrator|sysop|postgres|www-data|mysql|nobody|bind|vmail|dovecot|postfix|apache|nginx|nagios|zabbix|sshd|daemon|guest|krbtgt|_chrony|ntp|openldap|squid|proxy|ftp|nfsnobody)$/;
// 과제지에 경로가 없어도 도구 기본값으로 정해지는 SSH 키 파일(ssh-keygen 기본 출력 등) — 간접값
const SSH_DEFAULT = /^\/(root|home\/[^/]+)\/\.ssh\/(id_(rsa|ecdsa|ed25519|dsa)(-cert)?(\.pub)?|authorized_keys|known_hosts)$/;
const SYS_PATH = /^(\/(etc|var|usr|proc|sys|run|lib|lib64|dev|bin|sbin|tmp|boot)(\/|$)|[a-z]:\\(windows|program files|programdata)(\\|$))/i;

// 과제지 "2. 과제 요구사항"을 요구사항(가.나.다.) 단위로 나눈다. 장비별 묶음(### A. 장비 → #### 가. 제목)이면 묶음 장비를 함께 기록
function leavesOf(taskMd, picks) {
  const s2 = (taskMd.split(/^## 2\. 과제 요구사항\s*$/m)[1] || '').split(/^## 3\. 부록\s*$/m)[0];
  const byHost = /^#### /m.test(s2);
  const out = []; let group = '', cur = null;
  for (const l of s2.split('\n')) {
    const g = byHost && l.match(/^### (?:[A-Z]|\d+)\. (.+)$/); if (g) { group = g[1].trim(); cur = null; continue; }
    const h = l.match(byHost ? /^#### \S+?\. (.+)$/ : /^### \S+?\. (.+)$/);
    if (h) { cur = { title: h[1], group, body: '' }; out.push(cur); continue; }
    if (cur) cur.body += l + '\n';
  }
  // 제목으로 뽑힌 모듈(기출)을 찾는다 — 같은 제목이 여러 개면 나온 순서대로
  const used = new Set();
  // 장비별 묶음이 아닐 때 제목 옆 " (담당 장비)"가 붙을 수 있음(package-core 2026-12-11) — 제목 비교에서는 떼고 봄(본문 검사는 붙은 채로)
  for (const lf of out) { const i = picks.findIndex((p, k) => !used.has(k) && (String(p.title) === lf.title || (p.host && lf.title.startsWith(String(p.title) + ' (') && lf.title.endsWith(')')))); if (i >= 0) { used.add(i); lf.pick = picks[i]; } }
  return out;
}

// --vm-target → 과제별 목표 VM 수 (0 = 지정 없음)
const vmDistCache = {};
function vmTargetOf(sec) {
  if (VM_TARGET === 'none') return 0;
  if (VM_TARGET === 'max') return P.defaultVmTarget(data.hosts, sec); // 기본 목표 VM 수와 같은 함수(package-core)
  if (VM_TARGET === 'median') { const dd = (vmDistCache[sec] = vmDistCache[sec] || pastDist(sec)), d = sec === 3 ? dd.vms : dd.dev; /* 3과제는 서버·PC 수(vmCountOf 기준) */ return Math.round(d.med); }
  if (/^\d+$/.test(VM_TARGET)) return +VM_TARGET;
  const m = VM_TARGET.split(',').map(x => x.split(':')).find(([s]) => +s === sec);
  return m ? +m[1] : 0;
}
const hostsOfCache = {};
function measure(sec, seed) {
  const vm = vmTargetOf(sec);
  // random_task.js와 같은 조건: --vms N 이면 뽑기 단계(fitVm)에 hosts·hostsOf(원본 grading.json 기준 moduleRefs)를 넘긴다
  const hostsOf = vm ? (hostsOfCache[sec] = hostsOfCache[sec] || P.moduleRefs({ grading: rawGrading, hosts: data.hosts, exact: data.exact }, sec)) : null;
  const genOpts = { section: sec, years: YEARS, seed, core: true, skip: MG.ungradable, vmCount: vm, hosts: vm ? data.hosts : null, hostsOf };
  const popts = Object.assign({ vmCount: vm, fixedIp: true }, vm && SAME_ROLE ? { sameRoleOnly: true } : {});
  const bal = process.argv.includes('--no-balance') ? null : P.generateBalanced(modules, genOpts, data, popts);
  const safe = CC.generateSafe(G, P, modules, bal ? Object.assign({}, genOpts, { count: bal.count, seed: bal.res.seed }) : genOpts, data, 0, popts);
  if (!safe.ok || !safe.pk) return { sec, seed, vm, tries: safe.tries, gateFail: true, issues: safe.issues };
  const pk = safe.pk, res = safe.res, topo = pk.topo;
  const TT = unesc(pk.taskMd), TTl = TT.toLowerCase();
  const inTask = s => TTl.includes(String(s).toLowerCase());
  const lines = cmdLines(pk.scriptTxt);
  const R = { a: [], b: [], c: [], d: [] }; // { v: 'fail'|'unk', why, ex }
  const add = (k, v, why, ex) => R[k].push({ v, why, ex: ex == null ? '' : String(ex) }); // v: fail | unk(미확인) | ind(미확인(간접) — 과제지에서 간접적으로만 정해짐, 통과로 치지 않음)

  // (a) IP·장비 = 충돌 검사(conflict-core check) 결과 그대로, 파일 경로는 새로 확인
  for (const x of CC.check(pk)) add('a', 'fail', '충돌 검사: ' + x.k, x.msg);
  const paths = new Set();
  for (const l0 of lines) {
    const l = (/\b(awk|sed|e?grep)\b/.test(l0) ? l0.replace(/'[^']*'/g, "''") : l0).replace(/\b(?:https?|ftps?):\/\/\S+/gi, "").replace(/[\w.-]+:\d+\/\S*/g, "").replace(/'\/[\w./-]+\.php'/g, m => (/https?:\/\//i.test(l0) ? "''" : m)); // 웹 주소에 이어 붙이는 경로('/api_jsonrpc.php')는 파일이 아님(측정 보정 2026-12-26)
    // awk·sed 프로그램 안의 /정규식/은 경로가 아님 + 주소(http://… , 127.0.0.1:9200/…/_count)는 URL 경로(측정 보정 2026-12-21)
    for (const m of l.matchAll(/(?<![\w.:/~$-])\/[A-Za-z_][\w.@+-]*(?:\/[\w.@+*-]*)*/g)) {
      const p = m[0].replace(/\*.*$/, '').replace(/[/.]+$/, '');
      if (/^\/dev\/(null|stdout|stderr|zero)$/.test(p)) continue; // 출력 버리기
      if (!/\/./.test(p.slice(1)) && (sec === 2 || WIN_CMD.test(l))) continue; // ipconfig /all, gpupdate /force 같은 Windows 스위치
      paths.add(p);
    }
    for (const m of l.matchAll(/(?<![\w])[A-Za-z]:\\[^\s"'|<>]*/g)) paths.add(m[0].replace(/\*.*$/, '').replace(/[\\.]+$/, ''));
  }
  for (const p of paths) {
    if (!p || p.length < 3) continue;
    const parts = p.split(/[\\/]/).filter(Boolean);
    const sep = p.includes('\\') ? '\\' : '/';
    // 경로 자체 또는 시스템 루트가 아닌 상위 경로가 과제지에 나오면 통과 (/backup/mailbox ← "/backup")
    let ok = false;
    for (let k = parts.length; k >= 1 && !ok; k--) {
      const q = (sep === '/' ? '/' : '') + parts.slice(0, k).join(sep);
      if (k < parts.length && SYS_PATH.test(q + sep)) break;
      if (inTask(q) || (/^[A-Za-z]:$/.test(q) && new RegExp(`(^|[^A-Za-z])${q[0]}\\s*드라이브`, 'i').test(TT))) ok = true; // 매핑 드라이브 "T 드라이브"
    }
    if (ok) continue;
    if (SSH_DEFAULT.test(p)) add('a', 'ind', 'SSH 키 기본 경로(과제지엔 없고 도구 기본값으로 정해짐)', p);
    else if (SYS_PATH.test(p)) {
      // 기본 경로·채점이 새로 만드는 파일·(상위 폴더 + 파일 이름/도구 기본 이름)이면 통과, 그 밖은 미확인(과제지에 있어야 함) — tools/path-rules.js
      const c = PR.classify(p, { TTl, lines });
      const e = sysPathLog.get(p) || { per: {}, why: {} }; const k = `${sec}|${c.cat}`; e.per[k] = (e.per[k] || 0) + 1; e.why[c.cat] = e.why[c.cat] || c.why; sysPathLog.set(p, e);
      if (c.cat === 'env') add('a', 'env', '채점이 쓰는 시스템 경로가 채점 환경에 의존(원본 과제지에도 없고 데비안 13 기본에 없거나 확인 못 함 — tools/rules/grading_env_deps.json)', p);
      else if (!c.ok) add('a', 'unk', c.cat === 'folder' ? '채점이 쓰는 시스템 경로가 과제지에 없음(상위 폴더만 있고 파일 이름 없음)' : '채점이 쓰는 시스템 경로가 과제지에 없음(과제지에 적어야 하는지 판단 불가)', p);
    }
    else add('a', 'fail', '채점이 쓰는 경로가 과제지에 없음', p);
  }

  // (b) 요구사항 → 장비
  const leaves = leavesOf(pk.taskMd, res.picks);
  const present = new Set();
  for (const h of topo.hosts) { present.add(h.name.toLowerCase()); present.add(h.name.toLowerCase().split('.')[0]); }
  for (const hs of Object.values(data.hosts || {})) for (const h of hs) if ((h.alias || []).some(x => present.has(String(x).toLowerCase()))) present.add(h.name.toLowerCase()); // 측정 보정(2026-12-21): 과제지 본문의 다른 이름 — 연결표는 FW1·FW2로 장비를 두고 본문은 PUBLIC-FW(=FW1/FW2)라고 부름(hosts.manual alias)
  const isPresent = n => { const l = n.toLowerCase(); return present.has(l) || present.has(l.split('.')[0]) || topo.hosts.some(h => h.name.toLowerCase().replace(/-?\d+~\d+$|-\d+$/, '') === l && h.name.toLowerCase() !== l); }; // VDI-1~3 ← "VDI"
  const allTopo = topo.hosts.map(h => h.name);
  for (const lf of leaves) {
    const task = lf.pick ? lf.pick.task : null;
    const own = task ? ((pk.spec && data.spec && data.spec[task] && data.spec[task].hosts) || data.hosts[task] || []).map(h => h.name) : []; // 연결표 방식은 연결표의 장비 이름(2022-1은 hosts.json의 KVM·CTN이 장비가 아니라 구역)
    const refs = new Set();
    // refsB = (b)에서만 쓰는 추가 장비 언급(측정 보정 2026-12-11). (d) 겹침 검사는 refs만 써서 이 보정으로 (d) 판정이 바뀌지 않게 함
    const refsB = new Set();
    if (lf.group && lf.group !== '공통') for (const g of isPresent(lf.group) ? [lf.group] : lf.group.split(/\s*,\s*/)) refs.add(g); // 여러 장비를 묶은 제목 "web01, web02"
    const body = unesc(lf.title + '\n' + lf.body);
    for (const n of new Set([...own, ...allTopo])) {
      if (COMMON.test(n.split('.')[0]) && !/\./.test(n)) {
        if (new RegExp(`(^|[^A-Za-z0-9_-])${reEsc(n)}\\.[a-z0-9-]+\\.[a-z]`, 'i').test(body) || new RegExp(`(^|[^A-Za-z0-9_-])${reEsc(n)}\\s*${DEV_NOUN}`).test(body)) refs.add(n);
        else if (COMMON_DEV.test(n) && isPresent(n) && new RegExp(`(^|[^A-Za-z0-9_.=/:-])${reEsc(n)}(?=\\s*(?:에|의|는|은|이|가|를|와|과|로|<|│|$))`, 'm').test(body)) refsB.add(n);
        else if (COMMON_DEV.test(n) && isPresent(n) && new RegExp(`<t[dh][^>]*>\\s*${reEsc(n)}\\s*</t[dh]>`).test(lf.body)) refsB.add(n); // 측정 보정(2026-12-14): 표 칸 하나가 통째로 장비 이름(Device 열의 DC·ISP)이면 장비 언급. 위 줄의 '<' 조건은 body에서 태그를 먼저 지워 맞을 수 없었음 — 표 HTML이 남은 lf.body에서 봄
      }
      else if (word(n).test(body)) refs.add(n);
      else if (isPresent(n) && new RegExp(`\\(\\s*${reEsc(n)}(?:\\.[A-Za-z0-9.-]+)?\\s*\\)`, 'i').test(lf.title)) refsB.add(n); // 측정 보정: 제목 끝 담당 장비 표시 "(file-srv.vdi.local)"는 대소문자 무시
    }
    for (const m of body.matchAll(new RegExp(`(?<![A-Za-z0-9._-])([A-Za-z][A-Za-z0-9._-]*[A-Za-z0-9])\\s*${DEV_NOUN}`, 'g'))) {
      const t = m[1], first = t.split('.')[0].toLowerCase();
      if (isPresent(t) || own.some(o => o.toLowerCase() === t.toLowerCase() || o.toLowerCase() === first)) { refs.add(t); continue; }
      if (NOT_DEVICE.has(t.toLowerCase()) || NOT_DEVICE.has(first) || /^\d/.test(t)) continue;
      refs.add(t);
    }
    lf.refs = [...refs]; lf.all = ALL_REF.test(body);
    const absent = r => new RegExp(`이 과제에서는 (?:[A-Za-z0-9-]+, )*${reEsc(r.split('.')[0])}(?:, [A-Za-z0-9-]+)* (?:장비|디바이스)를 구성하지 않습니다`).test(body); // 주소만 알려 주고 만들지 않는 장비라고 과제지에 밝힌 것
    // 측정 보정(2026-12-21): 이름이 DNS 레코드 값("ROAD-DC2.road.com")이나 제품 이름("Windows Defender")으로만 나오면 장비를 가리키는 것이 아님
    const onlyAsName = r => !word(r).test(body.replace(new RegExp(`(^|[^A-Za-z0-9_-])${reEsc(r)}(?=\\.[A-Za-z0-9-]+\\.[A-Za-z]{2,})`, 'g'), '$1').replace(/Windows\s+Defender/gi, ''));
    for (const r of lf.refs) if (!isPresent(r) && !absent(r) && !onlyAsName(r)) add('b', 'fail', '요구사항이 구성표에 없는 장비를 가리킴', r);
    if (!lf.refs.length && !refsB.size && !lf.all && !ALL_NET_REF.test(body)) add('b', 'unk', '요구사항에 장비 이름이 없음(대상 장비 판단 불가)', lf.title);
  }
  if (leaves.length !== res.picks.length) add('b', 'unk', '과제지 요구사항 수와 뽑은 모듈 수가 다름(나누기 실패)', `${leaves.length}/${res.picks.length}`);

  // (c) 채점에 필요한 값이 과제지에 있음
  let checked = 0;
  const words = new Set(TTl.match(/[a-z0-9][a-z0-9_-]*/g) || []);
  const fqdns = new Set();
  for (const l of lines) for (const m of l.matchAll(/(?<![\w.@/-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+(?:org|net|com|kr|local|lan|corp|internal|io|edu|gov|test|example)(?![\w-])/gi)) fqdns.add(m[0].toLowerCase());
  for (const f of fqdns) {
    if (/(^|\.)root-servers\.net$/.test(f)) continue; // 루트 힌트
    checked++;
    if (inTask(f)) continue;
    const lab = f.split('.'), parent = lab.slice(1).join('.');
    if (lab.length > 2 && inTask(parent) && words.has(lab[0])) continue; // www.example.org ← "example.org" + "www"
    if (lab.length > 2 && inTask(parent)) add('c', 'fail', '채점 FQDN의 호스트 이름이 과제지에 없음', f);
    else add('c', 'fail', '채점 도메인이 과제지에 없음', f);
  }
  const accts = new Set();
  for (const l of lines) {
    for (const m of l.matchAll(/\buser\d+\b/gi)) accts.add(m[0].toLowerCase());
    for (const re of [/\s-U\s+['"]?(?:[\w.-]+\\)?([A-Za-z][\w.-]*)/g, /\bid\s+([A-Za-z][\w.-]*)/g, /\bsu\s+-\s+([A-Za-z][\w.-]*)/g, /\bgetent\s+passwd\s+([A-Za-z][\w.-]*)/g, /\bssh\s+(?:-\S+\s+(?:\S+\s+)?)*([A-Za-z][\w.-]*)@/g])
      for (const m of l.matchAll(re)) accts.add(m[1].replace(/%.*$/, '').toLowerCase());
  }
  const ranges = [...TTl.matchAll(/user(\d+)\s*(?:~|-|–|부터)\s*(?:user)?(\d+)/g)].map(m => [+m[1], +m[2]]);
  for (const a of accts) {
    if (SVC_ACCT.test(a)) continue; // 기본 계정(관례)·서비스 계정 — 과제지에 없어도 됨
    checked++;
    if (word(a, 'i').test(TT)) continue;
    const n = a.match(/^user(\d+)$/); if (n && ranges.some(([x, y]) => +n[1] >= x && +n[1] <= y)) continue;
    add('c', 'fail', '채점 계정이 과제지에 없음', a);
  }
  const nets = new Set();
  for (const h of topo.hosts) for (const f of h.ifs || []) if (f.net) nets.add(f.net);
  for (const m of TT.matchAll(/\b(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})\b/g)) if (+m[2] <= 32) nets.add(netKey(m[1], +m[2]));
  for (const l of lines) for (const m of l.matchAll(/\b(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})\b/g)) {
    if (m[1] === '0.0.0.0' || +m[2] > 32 || m[1].split('.').some(x => +x > 255)) continue;
    checked++;
    if (TT.includes(m[0]) || nets.has(netKey(m[1], +m[2]))) continue;
    // 과제지 대역 2개 이상을 묶는 상위 대역(경로 축약 등) — 요구사항에서 계산되는 간접값
    const sup = netKey(m[1], +m[2]), size = 2 ** (32 - +m[2]), base = ip2n(sup.split('/')[0]);
    const inner = [...nets].filter(n => { const [ip, len] = n.split('/'); return +len > +m[2] && ip2n(ip) >= base && ip2n(ip) < base + size; });
    if (inner.length >= 2) add('c', 'ind', '과제지 대역들을 묶는 축약 대역(요구사항에서 계산됨)', m[0]);
    else add('c', 'fail', '채점 대역이 과제지에 없음', m[0]);
  }
  // 측정 보정(2026-12-26): 3과제는 "show ip nat translations"처럼 명령에 값이 없고 기대 출력에 있다 → 기대 줄의 주소·도메인이 과제지에서 나오는 값인지 본다
  if (!checked) for (const l of pk.scriptTxt.split('\n').filter(x => /^# 기대:/.test(x)).map(x => x.slice(5).replace(/\\\./g, '.'))) {
    for (const m of l.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g)) {
      if (m[1].split('.').some(x => +x > 255) || /^(?:0|255|127)\./.test(m[1])) continue; // 127.127.1.1 = 시스코 NTP 서버의 기본 표시값
      checked++; if (TT.includes(m[1]) || [...nets].some(n => netKey(m[1], +n.split('/')[1]) === n)) continue;
      // 과제지 대역의 앞 8·16비트만 남긴 값(6RD의 V4 Prefix 211.170.0.0)은 요구사항에서 계산되는 간접값
      const up = [8, 16].some(b => m[1].split('.').slice(b / 8).every(x => x === '0') && [...nets].some(n => +n.split('/')[1] > b && netKey(n.split('/')[0], b) === netKey(m[1], b)));
      add('c', up ? 'ind' : 'fail', up ? '과제지 대역들을 묶는 축약 대역(요구사항에서 계산됨)' : '채점 기대 출력의 주소가 과제지에 없음', m[1]);
    }
    for (const m of l.matchAll(/(?<![\w.@/-])(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+(?:org|net|com|kr|local|lan)(?![\w-])/gi)) { checked++; if (!inTask(m[0]) && !inTask(m[0].split('.').slice(1).join('.'))) add('c', 'fail', '채점 기대 출력의 도메인이 과제지에 없음', m[0]); }
  }
  const noCmd = (pk.scriptTxt.match(/^# \(명령 없음/gm) || []).length;
  if (noCmd) add('c', 'unk', '채점 명령이 없는 항목이 있음(값 확인 불가)', noCmd + '개');
  if (!checked && !noCmd) add('c', 'unk', '채점 명령에서 확인할 값(도메인·계정·대역)을 못 찾음', '');

  // (d) 같은 장비에 모순될 수 있는 요구
  // VM 수 맞춤이 기록한 합침(pk.merges = [기출, 원래 장비, 합친 장비]): 같은 역할끼리 = 의도된 합침(실패 아님), 역할이 다르면 실패
  const lc = s => String(s).toLowerCase();
  const roleOf = (t, n) => ((data.hosts[t] || []).find(x => lc(x.name) === lc(n)) || {}).role || '?';
  const topoRole = n => (topo.hosts.find(x => lc(x.name) === lc(n)) || {}).role || '?';
  const mergedInto = {}; // 합친 장비 → { 기출: 합친 수 }
  for (const [t, a, b] of pk.merges || []) {
    const ra = roleOf(t, a), rb = topoRole(b);
    (mergedInto[lc(b)] = mergedInto[lc(b)] || {})[t] = (mergedInto[lc(b)][t] || 0) + 1;
    if (rb === '?') add('d', 'unk', '합친 장비가 최종 구성도에 없어 역할 확인 불가(VM 수 맞춤 기록)', `${ra}→${b}`);
    else if (ra !== rb) add('d', 'fail', '역할이 다른 장비가 VM 수 맞춤으로 합쳐짐', `${ra}→${rb}`);
    else add('d', 'int', 'VM 수 맞춤이 같은 역할 장비를 합침', ra);
  }
  for (const h of topo.hosts) {
    const src = h.src || [];
    // 같은 기출 장비가 한 이름이 된 것 중 VM 수 맞춤 기록으로 설명되지 않는 것만 실패(예: 도메인 통일로 이름이 겹침)
    const cnt = {}; src.forEach(t => cnt[t] = (cnt[t] || 0) + 1);
    const unexplained = Object.keys(cnt).filter(t => cnt[t] > 1 && ((mergedInto[lc(h.name)] || {})[t] || 0) < cnt[t] - 1);
    if (unexplained.length) add('d', 'fail', '한 기출의 서로 다른 장비가 한 이름으로 합쳐짐', `${h.name}(${src.join('+')})`);
    const tasks = [...new Set(src)];
    if (tasks.length > 1) {
      const by = new Set(leaves.filter(lf => lf.pick && tasks.includes(lf.pick.task) && (lf.refs || []).some(r => r.toLowerCase() === h.name.toLowerCase() || r.toLowerCase().split('.')[0] === h.name.toLowerCase().split('.')[0])).map(lf => lf.pick.task));
      if (by.size > 1) add('d', 'unk', '다른 기출 장비가 한 장비로 합쳐졌고 양쪽 요구가 그 장비를 가리킴(모순 여부 사람 확인)', `${h.name}(${[...by].join('+')})`);
    }
  }
  const allTasks = new Set(leaves.filter(lf => lf.all && lf.pick).map(lf => lf.pick.task));
  if (allTasks.size > 1 && !/같은 구역의 장비를 뜻합니다/.test(pk.taskMd)) add('d', 'unk', '여러 기출의 "모든 장비" 요구가 겹침(모순 여부 사람 확인)', [...allTasks].join('+'));
  for (const c of (pk.vmInfo && pk.vmInfo.conflicts) || []) add('d', 'fail', 'VM 수 맞춤으로 한 요구사항의 장비가 합쳐짐', c.to);

  // 2. 구조·난이도
  const metrics = { vms: topo.hosts.filter(h => P.vmCountable(h, sec)).length, dev: topo.hosts.length, req: res.picks.length, pts: Math.round(pk.flat.reduce((a, f) => a + f.pts, 0) * 100) / 100, items: pk.flat.length };

  // 3. 빈칸
  const todos = [];
  for (const l of (pk.solutionMd || '').split('\n')) {
    if (!l.includes('작성 필요') || /^>/.test(l) || /^- "\(연결 구간 — 작성 필요\)" \d+곳/.test(l)) continue; // 머리말 안내·끝 점검 목록은 빈칸이 아님
    // 같은 "(연결 구간 — 작성 필요)" 표시를 두 경우에 쓰므로 줄 내용으로 나눈다
    const m = l.match(/\(([^()]*작성 필요[^()]*)\)/), mk = m ? m[1] : l.trim().slice(0, 40);
    todos.push(/찾지 못했/.test(l) ? `${mk} / 요구사항에 맞는 기출솔루션 절 없음` : /backbone\.json/.test(l) ? `${mk} / 경계 방화벽(data/backbone.json 항목 없음)` : mk);
  }
  return { sec, seed, vm, tries: safe.tries, vmInfo: pk.vmInfo || null, actual: res.seed, R, metrics, todos, hasSol: !!pk.solutionMd };
}

// ── 기출 분포 (항목 2 근거) ──
function pastDist(sec) {
  // 비교 기준은 재는 연도(YEARS, 2020~2025) 기출만 — 2018·2019를 넣으면 채점 항목 범위가 80개까지 넓어져 판정이 느슨해진다
  const tasks = catalog.tasks.filter(t => +t.section === sec && t.generator !== false && YEARS.includes(+t.id.slice(0, 4))).map(t => t.id);
  const prepared = G.prepare(modules);
  const rows = tasks.map(t => {
    const g = data.grading[t];
    const its = (g && g.items) || [];
    return { t, dev: (data.hosts[t] || []).length, vms: (data.hosts[t] || []).filter(h => P.vmCountable(h, sec)).length /* VM 수 맞춤 기준(package-core vmCountable) */, req: prepared.filter(m => m.task === t && m.cat !== '기타').length, pts: g && g.source !== 'reverse' ? g.total : null, items: ((rawGrading[t] || {}).items || []).length || null, itemsNoRed: its.length || null, src: g && g.source };
  });
  const out = {};
  for (const k of ['dev', 'vms', 'req', 'pts', 'items', 'itemsNoRed']) {
    const v = rows.filter(r => r[k] != null).map(r => r[k]);
    out[k] = { vals: rows.map(r => `${r.t.slice(2)}:${r[k] == null ? '-' : r[k]}`).join(' '), min: Math.min(...v), max: Math.max(...v), med: median(v), n: v.length };
  }
  return out;
}

// ── 실행 ──
const results = [];
for (const sec of SECTIONS) for (let s = 1; s <= SEEDS; s++) { results.push(measure(sec, s)); if (process.stderr.isTTY) process.stderr.write(`\r측정 ${sec}과제 seed ${s}/${SEEDS}   `); }
if (process.stderr.isTTY) process.stderr.write('\r' + ' '.repeat(40) + '\r');
const ok = results.filter(r => !r.gateFail);
const gateFail = results.filter(r => r.gateFail);
const dupSeeds = ok.length - new Set(ok.map(r => r.sec + '|' + r.actual)).size;

const L = [];
L.push(`# 완성도 측정 — ${SECTIONS.join('·')}과제 × seed 1~${SEEDS}`, '');
L.push(`- 대상: 충돌 검사 통과 패키지 ${ok.length}개 (요청 ${results.length}개 중 충돌 검사 통과 못 함 ${gateFail.length}개 제외${dupSeeds ? `, seed 대체로 같은 패키지가 된 것 ${dupSeeds}개 포함` : ''})`);
L.push(`- 조건: random_task.js --package 기본값(연도 2020~2025, 핵심 분류, 고정 대역, ${process.argv.includes('--no-balance') ? '요구사항 수 고정(--no-balance)' : '요구사항 수 자동 조절(generateBalanced)'}, ${VM_TARGET === 'none' ? 'VM 수 맞춤 끔 (--vm-target none = random_task.js --no-vm-fit, 예전 기본)' : `VM 수 맞춤 ${!arg('vm-target') ? '(random_task.js 기본값) ' : ''}--vm-target ${VM_TARGET}${SAME_ROLE ? ' + 같은 역할끼리만 합침' : ' --any-role'} → ${SECTIONS.map(s => `${s}과제 ${vmTargetOf(s)}대`).join(', ')}`}, ungradable 제외)`, '- 판정: 실패 > 미확인 > 미확인(간접) > 의도된 합침(같은 역할) > 통과 (미확인·미확인(간접)은 통과로 치지 않음. 간접 = 과제지에 값은 없지만 요구사항·도구 기본값으로 정해짐. 의도된 합침 = VM 수 맞춤이 같은 역할 장비를 합침 — 실패 아님, 통과율에도 안 넣고 따로 셈)', '');

// 0. 충돌 검사·VM 수 맞춤 (요청한 패키지 전체 기준)
{
  L.push('## 0. 충돌 검사·VM 수 맞춤', '', '| 과제 | 목표 VM | 충돌 검사 통과 | 통과율 | 평균 재시도(통과분) | 평균 재시도(전체) | VM 수 맞춤 합쳐짐 패키지 | 합쳐짐 건수 | 맞춘 VM 수 최소·중앙값·최대 | 목표 이하 |', '|---|---|---|---|---|---|---|---|---|---|');
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 100) / 100 : '-';
  for (const s of SECTIONS) {
    const all = results.filter(r => r.sec === s), o = ok.filter(r => r.sec === s);
    const cf = o.filter(r => ((r.vmInfo || {}).conflicts || []).length), cfN = o.reduce((a, r) => a + ((r.vmInfo || {}).conflicts || []).length, 0);
    const vm = vmTargetOf(s), af = o.filter(r => r.vmInfo && r.vmInfo.want).map(r => r.vmInfo.after);
    L.push(`| ${s} | ${vm || '지정 없음'} | ${o.length}/${all.length} | ${pct(o.length, all.length)} | ${avg(o.map(r => r.tries - 1))} | ${avg(all.map(r => (r.tries || 1) - 1))} | ${cf.length} | ${cfN} | ${af.length ? `${Math.min(...af)} · ${median(af)} · ${Math.max(...af)}` : '-'} | ${af.length ? `${af.filter(x => x <= vm).length}/${af.length}` : '-'} |`);
  }
  L.push('', '- 재시도 = 충돌 검사 때문에 seed를 바꿔 다시 뽑은 횟수(generateSafe tries − 1, 최대 79). 맞춘 VM 수 = package-core vmInfo.after(3과제는 서버·PC만)', '');
}

// 1
// int = 의도된 합침(같은 역할): VM 수 맞춤이 기록한 같은 역할 장비 합침. 실패로 치지 않고 따로 센다(통과율에는 안 넣고 '통과+의도된 합침'을 따로 보임)
// env = 채점 환경 의존(측정 보정 2026-12-11): 원본 과제지에도 없고 데비안 13 기본에 없거나 확인 못 한 경로를 채점이 씀 — 과제지 문제(미확인)와 따로 셈.
//   a~d는 두 가지: ① 지금 방식(env도 통과 아님) ② env를 뺀 방식(noEnv — env 항목을 없는 것으로 보고 판정)
const VN = { fail: '실패', unk: '미확인', env: '채점 환경 의존', ind: '미확인(간접)', int: '의도된 합침(같은 역할)' };
const VORD = ['fail', 'unk', 'env', 'ind', 'int'];
const verdict = (r, k, noEnv) => VORD.find(v => r.R[k].some(x => x.v === v && !(noEnv && x.v === 'env'))) || 'pass';
const NAMES = { a: '(a) 채점 IP·장비·파일이 과제지에 있음', b: '(b) 요구사항의 장비가 구성표에 있음', c: '(c) 채점에 필요한 값(도메인·계정·대역)이 과제지에 있음', d: '(d) 같은 장비에 모순된 요구 없음' };
L.push('## 1. 읽고 풀 수 있음', '', `| 검사 | 통과 | 실패 | 미확인 | 채점 환경 의존 | 미확인(간접) | 의도된 합침(같은 역할) | 통과율 | 통과+의도된 합침 | ${SECTIONS.map(s => s + '과제').join(' | ')} |`, `|---|---|---|---|---|---|---|---|---|${SECTIONS.map(() => '---').join('|')}|`);
const vRow = (name, vf) => {
  const c = { pass: 0, fail: 0, unk: 0, env: 0, ind: 0, int: 0 }; ok.forEach(r => c[vf(r)]++);
  L.push(`| ${name} | ${c.pass} | ${c.fail} | ${c.unk} | ${c.env} | ${c.ind} | ${c.int} | ${pct(c.pass, ok.length)} | ${pct(c.pass + c.int, ok.length)} | ${SECTIONS.map(s => { const o = ok.filter(r => r.sec === s); return pct(o.filter(r => vf(r) === 'pass').length, o.length); }).join(' | ')} |`);
};
for (const k of ['a', 'b', 'c', 'd']) vRow(NAMES[k], r => verdict(r, k));
vRow('(a) — ② 채점 환경 의존 제외', r => verdict(r, 'a', true));
{
  const worst = noEnv => r => VORD.find(v => ['a', 'b', 'c', 'd'].some(k => verdict(r, k, noEnv) === v)) || 'pass';
  vRow('**1 전체 (a~d 모두 통과) ① 채점 환경 의존도 미확인으로 셈**', worst(false));
  vRow('**1 전체 (a~d 모두 통과) ② 채점 환경 의존 제외**', worst(true));
}
L.push('', '- 채점 환경 의존: 채점이 쓰는 시스템 경로가 원본 과제지에도 없고 데비안 13 기본에 없거나 확인 못 함(tools/rules/grading_env_deps.json — rsyslog 로그·isc-dhcp 리스·nf_conntrack·openvpn 로그 파일). 과제지 문장이 아니라 채점 명령을 데비안 13에 맞게 바꿀 일이라 미확인과 따로 셈. ②는 이 항목을 없는 것으로 보고 다시 판정(실제 VM 확인 아님)');
L.push('', '### 1. 사유별 패키지 수 (한 패키지가 여러 사유에 들 수 있음)', '', '| 검사 | 판정 | 사유 | 패키지 | 자주 나온 값 |', '|---|---|---|---|---|');
for (const k of ['a', 'b', 'c', 'd']) {
  const by = {};
  for (const r of ok) { const seen = new Set(); for (const x of r.R[k]) { const key = x.v + '|' + x.why; const b = by[key] = by[key] || { n: 0, ex: {} }; if (!seen.has(key)) { b.n++; seen.add(key); } if (x.ex) b.ex[x.ex] = (b.ex[x.ex] || 0) + 1; } }
  const ord = { fail: 0, unk: 1, env: 2, ind: 3, int: 4 };
  const keys = Object.keys(by).sort((x, y) => ord[x.split('|')[0]] - ord[y.split('|')[0]] || by[y].n - by[x].n);
  if (!keys.length) L.push(`| ${k} | - | (없음) | 0 | |`);
  for (const key of keys) { const [v, why] = key.split('|'); const ex = Object.entries(by[key].ex).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([e, n]) => `${e.replace(/\|/g, '\\|')} ×${n}`).join(', '); L.push(`| ${k} | ${VN[v]} | ${why} | ${by[key].n} | ${ex} |`); }
}

// 2
const MN = { dev: '장비 수', req: '요구사항 수', pts: '배점 합', items: '채점 항목 수' };
const BASIS = { dev: 'data/hosts.json 기출별 장비 수', req: "data/modules.json 기출별 모듈 수('기타' 제외 — 생성기가 뽑지 않는 분류)", pts: 'data/grading.json 기출별 total (2022는 채점지가 없어 역설계 값이라 제외)', items: 'data/grading.json 기출별 items 수(원본, 적색 항목 포함 — 2022는 과제지에서 역설계한 항목). 예상 시간 대신 쓰는 작업량 지표(시간 자체는 아님)' };
L.push('', '## 2. 기출과 같은 구조·난이도', '', '### 기출 분포 (범위 = 같은 과제 기출의 최소~최대)', '', '| 과제 | 지표 | 최소 | 중앙값 | 최대 | 기출 값 (연도-과제:값) | 근거 |', '|---|---|---|---|---|---|---|');
const dist = {};
for (const s of SECTIONS) { dist[s] = pastDist(s); if (s === 3) { const d = dist[s].vms; L.push(`| 3 | 서버·PC 수 (VM 수 맞춤 기준) | ${d.min} | ${d.med} | ${d.max} | ${d.vals} | data/hosts.json 기출별 장비 중 라우터·방화벽·ISP·스위치를 뺀 수(package-core vmCountable·vmCountOf와 같은 기준). 최대 = 기본 목표 VM 수(package-core defaultVmTarget), --vm-target median은 중앙값 |`); } for (const k of Object.keys(MN)) { const d = dist[s][k]; L.push(`| ${s} | ${MN[k]} | ${d.min} | ${d.med} | ${d.max} | ${d.vals} | ${BASIS[k]}${k === 'items' ? ` 적색 제외(grading-merge 후) 기준이면 ${dist[s].itemsNoRed.min}~${dist[s].itemsNoRed.max}` : ''} |`); } }
L.push('', '### 패키지 비교', '', '| 과제 | 지표 | 패키지 최소 | 중앙값 | 최대 | 범위 안 | 아래 | 위 | 통과율 |', '|---|---|---|---|---|---|---|---|---|');
// 채점 항목 수 아래 경계 = 기출 최소 × 0.8(올림) — 측정 보정 2026-12-15. 생성기는 예상 소요를 경기시간 80~95%로 맞추므로(품질 기준 3,
// package-core generateBalanced) 채점 항목 수도 기출 한 과제의 80~95% 분량이 정상. 위 경계는 그대로 기출 최대(시간 목표는 양을 늘리지 않음).
// 배점 합은 패키지가 30·33.5점으로 다시 나누므로 그대로 비교
const ITEMS_LOW = 0.8;
const lowOf = (sec, k) => k === 'items' ? Math.ceil(dist[sec][k].min * ITEMS_LOW) : dist[sec][k].min;
const inRange = (r, k) => { const d = dist[r.sec][k]; return r.metrics[k] < lowOf(r.sec, k) ? 'low' : r.metrics[k] > d.max ? 'high' : 'in'; };
for (const s of SECTIONS) {
  const o = ok.filter(r => r.sec === s);
  for (const k of Object.keys(MN)) {
    const v = o.map(r => r.metrics[k]);
    const c = { in: 0, low: 0, high: 0 }; o.forEach(r => c[inRange(r, k)]++);
    L.push(`| ${s} | ${MN[k]} | ${Math.min(...v)} | ${median(v)} | ${Math.max(...v)} | ${c.in} | ${c.low} | ${c.high} | ${pct(c.in, o.length)} |`);
  }
  const all = o.filter(r => Object.keys(MN).every(k => inRange(r, k) === 'in')).length;
  L.push(`| ${s} | **4개 지표 모두 범위 안** | | | | ${all} | | | ${pct(all, o.length)} |`);
  { // 참고: VM 수(중첩 VM 제외, 3과제는 서버·PC만) — VM 수 맞춤이 맞추는 수. 4개 지표에는 안 넣음
    const v = o.map(r => r.metrics.vms), c = { in: 0, low: 0, high: 0 }; o.forEach(r => c[inRange(r, 'vms')]++);
    L.push(`| ${s} | (참고) VM 수 — 중첩 VM 제외${s === 3 ? ', 서버·PC만' : ''} | ${Math.min(...v)} | ${median(v)} | ${Math.max(...v)} | ${c.in} | ${c.low} | ${c.high} | ${pct(c.in, o.length)} |`);
  }
}
L.push('', '- (참고) VM 수: 장비 수에서 hosts.manual `nested`(다른 VM 안의 Hyper-V 중첩 VM — 구성표엔 나오지만 VMware VM이 아님)를 뺀 수(package-core vmCountable). 기출 범위도 같은 기준. 2023-2는 장비 16대 중 중첩 6대');
L.push('', `- 채점 항목 수 범위 = 기출 최소 × ${ITEMS_LOW}(올림) ~ 기출 최대(측정 보정 2026-12-15): 생성기가 예상 소요를 경기시간 80~95%로 맞추므로 기출 한 과제보다 적은 것이 정상 — ${SECTIONS.map(s => `${s}과제 ${lowOf(s, 'items')}~${dist[s].items.max}`).join(', ')}. 다른 지표는 기출 최소~최대`);
L.push('', '- 채점 항목 수: 예전 "예상 시간"(240분 × 원본 배점 ÷ 총점)은 기출 자신에 대해 항상 약 240분이 나오는 순환 정의라 채점 항목 수로 바꿈');

// 3
L.push('', '## 3. 빈칸 없음 (모범답안 "작성 필요" 0곳)', '', '| 과제 | 패키지 | 0곳 | 비율 | 1곳 이상 | 모범답안 없음(미확인) |', '|---|---|---|---|---|---|');
for (const s of [...SECTIONS, 0]) {
  const o = ok.filter(r => !s || r.sec === s);
  const zero = o.filter(r => r.hasSol && !r.todos.length).length, some = o.filter(r => r.hasSol && r.todos.length).length, none = o.filter(r => !r.hasSol).length;
  L.push(`| ${s ? s : '**전체**'} | ${o.length} | ${zero} | ${pct(zero, o.length)} | ${some} | ${none} |`);
}
{
  const by = {}; for (const r of ok) for (const t of new Set(r.todos)) by[t] = (by[t] || 0) + 1;
  const cnt = {}; for (const r of ok) for (const t of r.todos) cnt[t] = (cnt[t] || 0) + 1;
  L.push('', '| 사유 | 패키지 | 곳 수 |', '|---|---|---|');
  Object.entries(by).sort((a, b) => b[1] - a[1]).forEach(([t, n]) => L.push(`| ${t.replace(/\|/g, '\\|')} | ${n} | ${cnt[t]} |`));
}
{ // (a) 시스템 경로 판정 목록 — 어떤 경로를 기본 경로·채점이 만드는 파일 등으로 통과시켰는지 (측정 보정, tools/path-rules.js)
  const CAT = { default: '통과 — 기본 경로', created: '통과 — 채점이 새로 만듦', toolname: '통과 — 상위 폴더 + 도구 기본 이름', name: '통과 — 상위 폴더와 이름이 과제지에 있음', folder: '미확인 — 상위 폴더만 있음', none: '미확인 — 과제지에 있어야 함', env: '채점 환경 의존 — tools/rules/grading_env_deps.json' };
  L.push('', '## 4. (a) 시스템 경로 판정 (tools/path-rules.js · tools/rules/default_paths.json — 과제지에 경로가 그대로 없을 때)', '', '| 경로 | 판정 (과제: 건수) | 근거 |', '|---|---|---|');
  const rows = [...sysPathLog.entries()].map(([p, e]) => ({ p, e, n: Object.values(e.per).reduce((a, b) => a + b, 0) })).sort((a, b) => b.n - a.n);
  for (const { p, e } of rows) {
    const cats = {}; for (const [k, n] of Object.entries(e.per)) { const [s, c] = k.split('|'); (cats[c] = cats[c] || []).push(`${s}과제 ${n}`); }
    L.push(`| ${p.replace(/\|/g, '\\|')} | ${Object.entries(cats).map(([c, l]) => `${CAT[c]} (${l.join(', ')})`).join('<br>')} | ${Object.values(e.why).join(' / ').replace(/\|/g, '\\|')} |`);
  }
}
if (process.argv.includes('--detail')) { // 패키지별 실패·미확인 값 (판정 확인용)
  L.push('', '## 패키지별 상세', '');
  for (const r of ok) for (const k of ['a', 'b', 'c', 'd']) for (const x of r.R[k]) L.push(`- ${r.sec}과제 seed ${r.actual} (${k}) ${VN[x.v]}:${x.why} — ${x.ex}`);
}
console.log(L.join('\n'));
