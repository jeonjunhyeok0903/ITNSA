#!/usr/bin/env node
// 서비스×난이도 블록 자체 점검 (읽기 전용, Docker·VM 불필요 — 생성한 글자만 본다. 실제 서비스 동작 검증 아님)
//   node tools/blocks_check.js [--seeds 100] [--service dns,ssh] [--json] [--fails 20]
// 모든 블록(tools/blocks/*.js) × 난이도(하·중·상) × seed 1~N을 tools/blocks.js render로 만들어 아래를 센다
//   (a) 채점이 쓰는 값(IP·도메인·계정·경로·포트)이 과제지에 같은 문자열로 있음. 시스템 경로는 tools/path-rules.js 규칙(데비안 13 기본 경로·채점이 만드는 파일) 재사용,
//       포트는 서비스 기본 포트(WELL_KNOWN)면 과제지에 없어도 됨, 계정은 과제지 머리말의 root·sysop 포함
//   (b) 채점 장비(# 장비:)와 요구사항에 나오는 장비 이름(NS1·WEB2처럼 대문자+숫자, 또는 다른 블록의 장비 이름)이 시스템 구성표에 있고, 구성표 장비마다 서비스 칸이 있음
//   (c) 모순 없음: 한 절 안에서 같은 장비·같은 파일을 서로 다른 내용으로 두 번 씀, 같은 장비·같은 명령에 서로 다른 고정 값(^…$ 정규식)을 기대함
//       (절이 바뀌며 같은 파일을 다시 쓰는 건 단계 적용이라 모순 아님. 포트 충돌 같은 의미 모순은 보지 않음)
//   (d) 모범답안에 "작성 필요" 0곳, 채점 번호마다 모범답안 절 제목에 [번호]가 있음, 절마다 모범답안 내용이 있음
//   (e) 결정성: 같은 seed로 두 번 만든 파일 4개가 바이트 단위로 같음
//   (f) 난이도 단조성: 같은 seed에서 하 ≤ 중 ≤ 상 (요구사항 수·채점 항목 수·배점)
//   (g) 배점: 과제지 "배점: N점" = 채점 항목 배점 합 = 채점기준표 합 = 채점스크립트 "# 배점:" 합, 항목 배점 > 0
//       (블록은 연습 과제라 경기 총점 30에 맞추지 않음 — 블록의 총점은 과제지에 적힌 값)
//   (h) 채점 명령이 데비안 13 기본에 없는 파일·도구를 쓰지 않음: tools/rules/grading_env_deps.json 경로 + rsyslog 로그·isc-dhcp 리스·/proc/net/nf_conntrack·isc-dhcp-server
// 복합 과제(tools/compose.js, 서비스 이름 "compose")는 (a)~(h)에 더해
//   (i) 서비스 간 의존이 과제지에 설명됨(순서 가 → 나 → 다) + 의존 항목마다 채점기준표 의존 칸·채점스크립트 "# 의존:"·모범답안 "n번 ←"에 앞 번호가 있음
//   (j) 공유 값 일치: 과제지 FQDN이 모두 공유 도메인 아래, 주소가 모두 한 /24, DNS A 레코드 요구(사이트 → WEB)·PKI·웹 요구의 FQDN이 같음,
//       채점이 접속하는 주소(s_client -connect·--resolve·dig @)가 그 서비스 장비 주소
//   (k) 번호·배점 이어붙임: 채점스크립트·채점기준표 번호가 1..n 이어짐, 모범답안 [n]이 하나씩, 배점·시간 = 세 단일 블록 합
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const render0 = require('./blocks');
const { rng } = require('./gen-core');
const COMPOSE = require('./compose');
// 단일 블록(tools/blocks/*.js) + 복합 과제("compose") 같은 모양으로
const render = (svc, l, seed) => (svc === 'compose' ? COMPOSE.render(l, seed, undefined, rng) : render0(svc, l, seed));
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const rule = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'rules', f), 'utf8')); // 규칙 파일은 tools/rules/(공개) — data/는 비공개(ITNSA-private)
const PR = require('./path-rules')(rule('default_paths.json'), rule('grading_env_deps.json'));
const ENV_PATHS = rule('grading_env_deps.json').paths.map(x => x.path);

const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const SEEDS = +(arg('seeds') || 100);
const SERVICES = arg('service') ? arg('service').split(',') : [...render0.services(), 'compose'];
const LEVELS = ['하', '중', '상'];
const CHECKS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
const CHECKS_OF = svc => (svc === 'compose' ? CHECKS : CHECKS.slice(0, 8)); // (i)~(k)는 복합만
const NAME = { a: '채점 값이 과제지에 있음', b: '장비·서비스가 구성표에 있음', c: '같은 장비 모순 없음', d: '모범답안 빈칸 없음·절 있음', e: '결정성(같은 seed 같은 출력)', f: '난이도 단조성(하≤중≤상)', g: '배점 합 일치·양수', h: '데비안 13 기본에 없는 파일·도구 안 씀', i: '복합: 서비스 간 의존 설명', j: '복합: 공유 값(도메인·주소) 일치', k: '복합: 번호·배점 이어붙임' };

// 서비스 기본 포트 — 과제지에 숫자가 없어도 도구 기본값으로 정해짐
const WELL_KNOWN = new Set([21, 22, 25, 53, 80, 110, 123, 143, 389, 443, 465, 587, 636, 993, 995, 3306, 5432]);
const TLD = /\.(com|net|org|local|kr|ru|arpa|lan|io|internal|test|example)\.?$/i;
const ENV_RE = [/\/var\/log\/(syslog|auth\.log|mail\.log|messages|daemon\.log|kern\.log)\b/, /dhcpd\.leases|dhclient[^\s]*\.leases/, /\/proc\/net\/nf_conntrack/, /isc-dhcp-server/, /\brsyslog\b/];
const unre = s => s.replace(/\\s[*+?]?/g, ' ').replace(/\\([.\-\/:@])/g, '$1').replace(/[\^$]/g, '');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 채점 명령·기대 값에서 값 뽑기
function valuesOf(c) {
  const cmd = c.cmds.join('\n'), exp = c.expect.map(unre).join('\n');
  const v = { ip: new Set(), fqdn: new Set(), path: new Set(), port: new Set(), user: new Set() };
  for (const s of [cmd, exp]) for (const m of s.matchAll(/(?<![\w.])(\d{1,3}(?:\.\d{1,3}){3})(?![\w.]*\d)/g)) v.ip.add(m[1]);
  const noPath = s => s.replace(/(^|[\s='"(])\/[^\s'"`;|)]*/g, '$1');
  for (const s of [noPath(cmd), noPath(exp)]) for (const m of s.matchAll(/(?<![\w@.-])((?:[a-z0-9-]+\.)+[a-z]{2,})\.?(?![\w-])/gi)) if (TLD.test(m[1])) v.fqdn.add(m[1].toLowerCase());
  for (const m of cmd.matchAll(/(?:^|[\s='"(])(\/(?:[\w.@+-]+\/?)+)/g)) if (!/^\/dev\/null$/.test(m[1])) v.path.add(m[1]);
  for (const m of cmd.matchAll(/(?:\s-p\s*|--dport\s+|\bport\s+|:)(\d{2,5})\b/g)) { const n = +m[1]; if (n > 0 && n < 65536) v.port.add(n); }
  for (const m of cmd.matchAll(/(?:\s-u\s+|\bid\s+|\bsu\s+-\s+|getent\s+passwd\s+|\b)([a-z_][a-z0-9_-]*)@(?=[\w.-])/g)) v.user.add(m[1]);
  for (const m of cmd.matchAll(/(?:\bsudo\s+-u\s+|\bid\s+|\bsu\s+-\s+|getent\s+passwd\s+)([a-z_][a-z0-9_-]*)/g)) v.user.add(m[1]);
  for (const m of cmd.matchAll(/\s-u\s+'?([a-z_][a-z0-9_-]*):/g)) v.user.add(m[1]); // curl -u 사용자:암호
  return v;
}

function checkOne(service, level, seed, mut) {
  const fail = {}; CHECKS.forEach(k => fail[k] = []);
  const r = render(service, level, seed), r2 = render(service, level, seed);
  if (mut) mut(r); // --selftest: 일부러 틀린 출력
  const F = r.files, B = r.block, task = F['과제지.md'], TT = task.toLowerCase();
  const checks = B.sections.flatMap(s => s.checks);
  const scriptLines = F['채점스크립트.txt'].split('\n').filter(l => l.trim() && !l.startsWith('#'));
  // (a)
  for (const [i, c] of checks.entries()) {
    const v = valuesOf(c), no = i + 1;
    for (const ip of v.ip) if (!new RegExp(`(^|[^\\d.])${esc(ip)}(?![\\d])`).test(task)) fail.a.push(`${no}번 IP ${ip}`);
    for (const d of v.fqdn) if (!TT.includes(d)) fail.a.push(`${no}번 도메인 ${d}`);
    for (const p of v.path) if (!TT.includes(p.toLowerCase().replace(/\/$/, ''))) { const k = PR.classify(p, { TTl: TT, lines: scriptLines }); if (!k.ok) fail.a.push(`${no}번 경로 ${p} (${k.cat})`); }
    for (const n of v.port) if (!WELL_KNOWN.has(n) && !new RegExp(`(^|\\D)${n}(\\D|$)`).test(task)) fail.a.push(`${no}번 포트 ${n}`);
    for (const u of v.user) if (!new RegExp(`(^|[^\\w-])${esc(u)}([^\\w-]|$)`).test(task)) fail.a.push(`${no}번 계정 ${u}`);
  }
  // (b)
  const devs = new Set(B.devices.map(d => d.name));
  for (const d of B.devices) { if (!d.svc) fail.b.push(`구성표 ${d.name} 서비스 칸 비어 있음`); if (!task.includes(`<td>${d.name}</td>`)) fail.b.push(`구성표에 ${d.name} 행 없음`); }
  for (const [i, c] of checks.entries()) if (!devs.has(c.host)) fail.b.push(`${i + 1}번 장비 ${c.host}가 구성표에 없음`);
  // 따옴표 안 글자("WSC2027 web service" 같은 표시 문구·값)는 장비 이름이 아님 — 웹 블록 오탐(2026-12-12)으로 뺌
  const reqText = B.sections.flatMap(s => s.req).join('\n').replace(/"[^"\n]*"/g, '""');
  // 대문자+숫자 이름 중 소프트웨어·알고리즘·프로토콜 이름(BIND9·SHA256·HTTP2…)은 장비가 아님 — DNS 블록 "BIND9 DNS 서비스" 오탐(2026-12-12)으로 넣음
  for (const m of reqText.matchAll(/(?<![\w-])([A-Z][A-Z]*\d+|[A-Z]{2,}(?:-[A-Z0-9]+)*)(?![\w-])/g)) {
    const n = m[1];
    if ((/^[A-Z]+\d+$/.test(n) && !/^(SHA|MD|AES|RSA|ECDSA|P|TLS|SSL|HTTP|IPV|X|BIND|PHP|PYTHON|NGINX|APACHE|POSTGRESQL|MARIADB|DOVECOT|POSTFIX|OPENSSL|SAMBA|SMB|NFS|NFSV|DEBIAN|UBUNTU|WINDOWS|IIS|TCP|UDP|ICMP)\d+$/.test(n)) || ALL_DEVICES.has(n)) if (!devs.has(n)) fail.b.push(`요구사항의 장비 ${n}가 구성표에 없음`);
  }
  // (c)
  for (const s of B.sections) {
    const md = s.answer().join('\n'), seen = {}; let host = null;
    for (const m of md.matchAll(/^#### (\S+)\s*$|^`(\/[^`]+)`\n```\n([\s\S]*?)^```$/gm)) {
      if (m[1]) { host = m[1]; continue; }
      const k = host + '|' + m[2];
      if (seen[k] != null && seen[k] !== m[3]) fail.c.push(`${s.title}: ${host} ${m[2]}를 다른 내용으로 두 번 씀`);
      seen[k] = m[3];
    }
  }
  const byCmd = {};
  for (const [i, c] of checks.entries()) {
    // 같은 명령 출력의 다른 줄(Server: 헤더와 Location: 헤더)은 모순이 아님 → 같은 머리(첫 ':'·'='·공백 앞 글자, 머리 없는 값끼리는 '')의 줄에 다른 고정 값을 기대할 때만 모순 — 웹 블록 오탐(2026-12-12)으로 좁힘
    const head = e => { const m = unre(e).match(/^([A-Za-z][\w-]*)\s*[:=]/); return m ? m[1].toLowerCase() : ''; };
    const k = c.host + '|' + c.cmds.join('\n'), fixed = c.expect.filter(e => /^\^.*\$$/.test(e.replace(/\\s\*\$$/, '$')));
    if (byCmd[k]) for (const e of fixed) for (const o of byCmd[k].fixed) if (e !== o && head(e) === head(o)) fail.c.push(`${byCmd[k].no}번·${i + 1}번: 같은 명령에 다른 고정 값`);
    byCmd[k] = byCmd[k] || { no: i + 1, fixed: [] }; byCmd[k].fixed.push(...fixed);
  }
  // (d)
  const ans = F['모범답안.md'];
  if (/작성 필요/.test(ans)) fail.d.push('모범답안에 "작성 필요"');
  checks.forEach((c, i) => { if (!new RegExp(`^## .*\\[${i + 1}\\]`, 'm').test(ans)) fail.d.push(`${i + 1}번 모범답안 절 없음`); });
  B.sections.forEach(s => { if (!s.answer().join('').trim()) fail.d.push(`${s.title} 모범답안 비어 있음`); });
  // (e)
  for (const n of Object.keys(F)) if (F[n] !== r2.files[n]) fail.e.push(`${n} 다름`);
  // (g)
  const sum = checks.reduce((a, c) => a + c.pts, 0), rnd = x => Math.round(x * 100) / 100;
  const stated = +((task.match(/배점:\s*([\d.]+)점/) || [])[1]);
  const gradeSum = F['채점기준표.md'].split('\n').filter(l => /^\| \d+ \|/.test(l)).reduce((a, l) => a + +l.split('|').slice(-2, -1)[0].trim(), 0);
  const scriptSum = [...F['채점스크립트.txt'].matchAll(/^# 배점:\s*([\d.]+)/gm)].reduce((a, m) => a + +m[1], 0);
  if (rnd(stated) !== rnd(sum) || rnd(gradeSum) !== rnd(sum) || rnd(scriptSum) !== rnd(sum)) fail.g.push(`과제지 ${stated} / 항목 합 ${rnd(sum)} / 채점기준표 ${rnd(gradeSum)} / 스크립트 ${rnd(scriptSum)}`);
  checks.forEach((c, i) => { if (!(c.pts > 0)) fail.g.push(`${i + 1}번 배점 ${c.pts}`); });
  // (h)
  for (const [i, c] of checks.entries()) {
    const cmd = c.cmds.join('\n');
    for (const p of ENV_PATHS) if (cmd.includes(p)) fail.h.push(`${i + 1}번 ${p}`);
    for (const re of ENV_RE) { const m = cmd.match(re); if (m && !ENV_PATHS.some(p => m[0] === p)) fail.h.push(`${i + 1}번 ${m[0]}`); }
  }
  if (service === 'compose') composeChecks(r, level, checks, fail);
  return { fail, stat: { req: B.sections.reduce((a, s) => a + s.req.length, 0), items: checks.length, pts: rnd(sum) } };
}

// 복합 과제 (i)·(j)·(k)
function composeChecks(r, level, checks, fail) {
  const F = r.files, task = F['과제지.md'], S = r.shared, n = checks.length;
  const scriptBlocks = F['채점스크립트.txt'].split(/^(?=# \d+번$)/m).filter(b => /^# \d+번$/m.test(b));
  const gradeRows = F['채점기준표.md'].split('\n').filter(l => /^\| \d+ \|/.test(l)).map(l => l.split('|').map(x => x.trim()));
  // (i)
  if (!/서비스 간 의존/.test(task) || !/가\. DNS → 나\. 인증기관 → 다\. 웹/.test(task)) fail.i.push('과제지에 서비스 간 의존·구성 순서 설명 없음');
  if (!Object.keys(r.deps).length) fail.i.push('의존 항목 0개');
  for (const [no, ds] of Object.entries(r.deps)) {
    const row = gradeRows.find(c => c[1] === no), blk = scriptBlocks.find(b => b.startsWith(`# ${no}번\n`)) || '';
    for (const d of ds) {
      if (!(d < +no)) fail.i.push(`${no}번이 뒤 번호 ${d}에 의존`);
      if (!row || !row[row.length - 3].split(/,\s*/).includes(String(d))) fail.i.push(`${no}번 채점기준표 의존 칸에 ${d} 없음`);
    }
    if (!new RegExp(`^# 의존: ${ds.join(', ')}번`, 'm').test(blk)) fail.i.push(`${no}번 채점스크립트 "# 의존:" 없음`);
    if (!F['모범답안.md'].includes(`${no}번 ← ${ds.join(', ')}번`)) fail.i.push(`${no}번 모범답안 의존 표시 없음`);
  }
  // (j)
  const dom = S.domain.toLowerCase();
  for (const m of task.matchAll(/(?<![\w@.-])((?:[a-z0-9-]+\.)+[a-z]{2,})(?![\w-])/gi)) {
    const d = m[1].toLowerCase(); if (!TLD.test(d) || /\.(crt|key|conf|log|html|ext|csr|pem)$/.test(d)) continue;
    if (d !== dom && !d.endsWith('.' + dom)) fail.j.push(`과제지 FQDN ${d}가 공유 도메인 ${dom} 밖`);
  }
  for (const m of task.matchAll(/(?<![\w.])(\d{1,3}(?:\.\d{1,3}){3})(?![\w.]*\d)/g)) if (!m[1].startsWith(S.net + '.')) fail.j.push(`과제지 주소 ${m[1]}가 ${S.net}.0/24 밖`);
  if (!task.includes(`${S.fqdn} → ${S.web}`)) fail.j.push(`DNS A 레코드 요구에 ${S.fqdn} → ${S.web} 없음`);
  if (!task.includes(`<td>WEB</td><td>${S.web}/24</td>`)) fail.j.push('구성표 WEB 주소가 공유 값과 다름');
  const secReq = svc => r.block.sections.filter(s => s.svc === svc).flatMap(s => s.req).join('\n');
  if (level !== '하' && !secReq('pki').includes(`"${S.fqdn}"`)) fail.j.push(`PKI 요구사항에 "${S.fqdn}" 없음`); // 하는 PKI에 서버 인증서 절이 없음
  if (!secReq('web').includes(`"${S.fqdn}"`)) fail.j.push(`웹 요구사항에 "${S.fqdn}" 없음`);
  const devIp = Object.fromEntries(r.block.devices.map(d => [d.name, d.ip]));
  checks.forEach((c, i) => {
    const cmd = c.cmds.join('\n');
    for (const m of cmd.matchAll(/-connect (\S+):\d+/g)) if (m[1] !== S.web) fail.j.push(`${i + 1}번 s_client 접속 주소 ${m[1]} ≠ WEB ${S.web}`);
    for (const m of cmd.matchAll(/--resolve ([^:\s]+):\d+:(\S+)/g)) if (m[1] !== S.fqdn || m[2] !== S.web) fail.j.push(`${i + 1}번 --resolve ${m[1]} → ${m[2]} ≠ ${S.fqdn} → ${S.web}`);
    for (const m of cmd.matchAll(/dig @(\S+)/g)) if (m[1] !== devIp.NS1 && m[1] !== devIp.NS2) fail.j.push(`${i + 1}번 dig 서버 ${m[1]}가 NS1·NS2 아님`);
  });
  // (k)
  const sNums = scriptBlocks.map(b => +b.match(/^# (\d+)번/)[1]), gNums = gradeRows.map(c => +c[1]);
  const seq = a => a.length === n && a.every((x, i) => x === i + 1);
  if (!seq(sNums)) fail.k.push(`채점스크립트 번호가 1..${n} 이어지지 않음`);
  if (!seq(gNums)) fail.k.push(`채점기준표 번호가 1..${n} 이어지지 않음`);
  for (let no = 1; no <= n; no++) { const c = (F['모범답안.md'].split('\n').filter(l => /^#/.test(l)).join('\n').match(new RegExp(`\\[${no}\\]`, 'g')) || []).length; /* 제목 줄만 — 확인 목록의 정규식 [34]를 번호로 세지 않게 */ if (c !== 1) fail.k.push(`모범답안 [${no}] ${c}번`); }
  const singles = ['dns', 'pki', 'web'].map(s => render0(s, level, 1)), rnd = x => Math.round(x * 100) / 100;
  if (rnd(singles.reduce((a, x) => a + x.total, 0)) !== rnd(r.total)) fail.k.push(`배점 ${r.total} ≠ 단일 블록 합 ${singles.reduce((a, x) => a + x.total, 0)}`);
  if (singles.reduce((a, x) => a + x.minutes, 0) !== r.minutes) fail.k.push(`시간 ${r.minutes} ≠ 단일 블록 합`);
}

// 다른 블록의 장비 이름도 (b) 장비 후보로 본다
const ALL_DEVICES = new Set();
for (const s of SERVICES) for (const l of LEVELS) render(s, l, 1).block.devices.forEach(d => ALL_DEVICES.add(d.name));

// --selftest: 일부러 틀린 블록 출력을 넣어 검사마다 실제로 실패를 잡는지 확인(검사가 늘 통과만 하는 건 아닌지). (f)는 난이도 사이 비교라 아래 본 점검에서만 봄
if (process.argv.includes('--selftest')) {
  const FENCE = '```';
  const cases = {
    a: r => { const c = r.block.sections[0].checks[0]; c.cmds = c.cmds.map(x => x + ' 203.0.113.77'); },
    b: r => { r.block.sections[0].checks[0].host = 'GHOST1'; },
    c: r => { const s = r.block.sections[0], a0 = s.answer; s.answer = () => [...a0(), '#### X', `\`/etc/x.conf\`\n${FENCE}\na\n${FENCE}`, `\`/etc/x.conf\`\n${FENCE}\nb\n${FENCE}`]; },
    d: r => { r.files['모범답안.md'] += '\n(작성 필요)\n'; },
    e: r => { r.files['채점기준표.md'] += ' '; },
    g: r => { r.block.sections[0].checks[0].pts = 0; },
    h: r => { const c = r.block.sections[0].checks[0]; c.cmds = c.cmds.concat('grep x /var/log/syslog'); },
  };
  // 복합 전용: 도메인 불일치·의존 설명 빠짐·번호 겹침
  const composeCases = {
    j: r => { const S = r.shared, t = r.files['과제지.md'], i = t.lastIndexOf(`"${S.fqdn}"`); r.files['과제지.md'] = t.slice(0, i) + `"${S.site}.mismatch.org"` + t.slice(i + S.fqdn.length + 2); },
    i: r => { r.files['과제지.md'] = r.files['과제지.md'].replace(/### ※ 서비스 간 의존[^\n]*\n[\s\S]*?(?=\n### 가\.)/, ''); },
    k: r => { r.files['채점스크립트.txt'] = r.files['채점스크립트.txt'].replace(/^# 2번$/m, '# 1번'); },
  };
  let bad = 0;
  for (const svc of SERVICES) {
    if (svc === 'compose') for (const [k, mut] of Object.entries(composeCases)) { const got = checkOne(svc, '중', 1, mut).fail[k]; console.log(`${got.length ? 'PASS' : 'FAIL'}  ${svc} (${k}) 틀린 출력을 잡음: ${got[0] || '못 잡음'}`); if (!got.length) bad++; }
    for (const [k, mut] of Object.entries(cases)) { const got = checkOne(svc, '중', 1, mut).fail[k]; console.log(`${got.length ? 'PASS' : 'FAIL'}  ${svc} (${k}) 틀린 출력을 잡음: ${got[0] || '못 잡음'}`); if (!got.length) bad++; }
    const clean = checkOne(svc, '중', 1), noise = CHECKS_OF(svc).filter(k => clean.fail[k].length);
    console.log(`${noise.length ? 'FAIL' : 'PASS'}  ${svc} 고치지 않은 출력은 통과${noise.length ? ': ' + noise.join(',') : ''}`); if (noise.length) bad++;
  }
  process.exit(bad ? 1 : 0);
}

const out = { seeds: SEEDS, services: {}, fails: [] };
for (const svc of SERVICES) {
  out.services[svc] = {};
  for (const l of LEVELS) out.services[svc][l] = { n: 0, pass: Object.fromEntries(CHECKS_OF(svc).map(k => [k, 0])), all: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    const per = {};
    for (const l of LEVELS) per[l] = checkOne(svc, l, seed);
    // (f) 같은 seed 난이도 비교 — 내려간 난이도 쪽에 실패로 셈
    for (const [a, b] of [['하', '중'], ['중', '상']]) for (const k of ['req', 'items', 'pts']) if (per[b].stat[k] < per[a].stat[k]) per[b].fail.f.push(`${k} ${a} ${per[a].stat[k]} > ${b} ${per[b].stat[k]}`);
    for (const l of LEVELS) {
      const S = out.services[svc][l]; S.n++;
      let allOk = true;
      for (const k of CHECKS_OF(svc)) { if (!per[l].fail[k].length) S.pass[k]++; else { allOk = false; for (const x of per[l].fail[k]) out.fails.push({ service: svc, level: l, seed, check: k, detail: x }); } }
      if (allOk) S.all++;
      S.stat = per[l].stat;
    }
  }
}

if (process.argv.includes('--json')) { console.log(JSON.stringify(out, null, 1)); process.exit(out.fails.length ? 1 : 0); }
const pct = (a, n) => (Math.round(a / n * 1000) / 10) + '%';
console.log(`블록 자체 점검 — seed 1~${SEEDS} (자동 점검: 생성한 글자만 봄, 실제 서비스 동작은 blocks_test.js·실검증 필요)\n`);
console.log('| 블록 | 난이도 | 요구사항·항목·배점(seed ' + SEEDS + ') | ' + CHECKS.map(k => `(${k})`).join(' | ') + ' | 전부 통과 |');
console.log('|---|---|---|' + CHECKS.map(() => '---|').join('') + '---|');
for (const [svc, L] of Object.entries(out.services)) for (const [l, S] of Object.entries(L)) console.log(`| ${svc} | ${l} | ${S.stat.req} · ${S.stat.items} · ${S.stat.pts}점 | ${CHECKS.map(k => (k in S.pass ? pct(S.pass[k], S.n) : '—')).join(' | ')} | ${pct(S.all, S.n)} |`);
console.log('\n' + CHECKS.map(k => `(${k}) ${NAME[k]}`).join(' · '));
if (out.fails.length) {
  const by = {}; for (const f of out.fails) { const k = `${f.service} ${f.level} (${f.check}) ${f.detail.replace(/\d+(\.\d+){3}/g, '<IP>').replace(/\b[\w-]+\.(com|net|org|local)\b/g, '<도메인>')}`; (by[k] = by[k] || []).push(f.seed); }
  console.log(`\n실패 ${out.fails.length}건 (같은 모양끼리 묶음, 앞 ${+(arg('fails') || 20)}개):`);
  Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, +(arg('fails') || 20)).forEach(([k, s]) => console.log(`- ${k} — seed ${s.slice(0, 8).join(',')}${s.length > 8 ? ` 외 ${s.length - 8}` : ''}`));
  process.exit(1);
}
console.log('\n실패 0건');
