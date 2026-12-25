#!/usr/bin/env node
// 모범답안·채점 검사 — 생성된 과제가 과제지만으로 풀리고 채점되는지 (연결표 data/spec이 있는 기출). 읽기만 한다
//   요구사항 하나와 딸린 것만 뽑은 과제(기출마다 × 요구사항마다) + seed 1~N 과제(연결표가 다 있는 과제만)를 만들어 본다:
//   (1) 코드 블록의 IPv4가 과제지 주소거나 과제지 구간 안 — 주소 바꾸기가 어긋나면 여기서 걸린다
//   (2) 코드 블록의 과제 도메인 이름(FQDN)이 과제지에 있음 (답안이 스스로 만드는 이름은 ALLOW에 이유와 함께)
//   (3) 설정하라는 장비(소제목)가 시스템 구성표에 있음
//   (4) 채점 번호마다 그것을 푸는 절이 있음([n] 표시)
//   (5) bash·PowerShell 블록이 문법에 맞음(bash -n, PowerShell 파서) — 없으면 건너뜀
//   (6) 채점이 쓰는 주소·이름(FQDN)이 과제지에 있음, 충돌 검사(conflict-core) 통과, 원본 암호가 안 남음
//   (7) AD 포리스트 이름이 겹치지 않고, LDAP 경로의 DC=가 장비 이름 바꾸기로 깨지지 않음
//   (8) 이 조합에 없는 장비에 접속·복제하거나 그 이름으로 바꾸는 명령이 없음(있으면 명령이 헛돌거나 장비 이름이 틀어진다)
//   (9) 전역에 넣을 명령을 인터페이스 안에서 치지 않음 — 인터페이스에도 같은 명령이 있으면 오류 없이 그 포트에만 들어간다
//   node tools/answer_check.js [--seeds 30] [--task 2022-1] [--json] [--selftest]
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const P = require('./package-core'), SP = require('./spec-core'), C = require('./conflict-core'), NET = require('./net-core');
const { steps } = require('./vmlab/kvm.js'); // 랩 도구가 답안을 읽는 방식 그대로
const ROOT = path.resolve(__dirname, '..'), YEARS = [2020, 2021, 2022, 2023, 2024, 2025];

// 과제 주소가 아닌 것: 루프백·전체·마스크·멀티캐스트, libvirt·docker 기본 망, 공인 DNS·루트 서버
const SPECIAL = /^(0\.|2\.5\.29\.|1\.3\.6\.1(?:\.|$)|127\.|22[4-9]\.|23\d\.|255\.|192\.168\.122\.|172\.1[78]\.|1\.1\.1\.1$|8\.8\.)/;
const n4 = s => s.split('.').reduce((a, b) => a * 256 + +b, 0);
const plain = h => h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\\(.)/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').toLowerCase();

// 답안 → 코드 블록 [{line, lang, head, text}]
function blocks(md) {
  const L = md.replace(/\r/g, '').split('\n'), out = []; let head = '';
  for (let i = 0; i < L.length; i++) {
    const m = /^```(\w*)/.exec(L[i]);
    if (!m) { if (/^#{2,6} /.test(L[i])) head = L[i].replace(/^#+ /, ''); continue; }
    const line = i + 1, b = []; for (i++; i < L.length && !/^```\s*$/.test(L[i]); i++) b.push(L[i]);
    out.push({ line, lang: m[1], head, text: b.join('\n') });
  }
  return out;
}

// 전역에도 인터페이스에도 있는 명령: `interface …` 뒤에 exit 없이 치면 그 인터페이스에만 들어간다 (2020-3 NAT64 접두사에서 실제로 남)
const BOTH = /^nat64 prefix stateful\s/;
function modeIssues(text) {
  const out = []; let inIf = '';
  for (const l of text.split('\n')) {
    if (/^interface\s/.test(l)) inIf = l.trim(); else if (/^\s*(exit|end)\s*$/.test(l)) inIf = '';
    else if (/^\S/.test(l) && !/^!/.test(l)) { if (inIf && BOTH.test(l)) out.push(`${l.trim()} ← ${inIf} 안에서 침(앞에 exit)`); else inIf = ''; }
  }
  return out;
}
const lineAt = (t, i) => t.slice(t.lastIndexOf('\n', i - 1) + 1, (t.indexOf('\n', i) + 1 || t.length + 1) - 1).trim().slice(0, 110);
// 없는 장비를 부르는 명령: 원격 접속·복제 대상, 장비 이름 바꾸기 (2021-2 Sync-Road, 2022-3 hostname에서 실제로 남)
const CALL = n => new RegExp(`(?:-(?:ComputerName|Server|Node|Cluster|DestinationComputerName|SourceComputerName|ReplicationSourceDC)\\s+(?:[\\w.'"-]+\\s*,\\s*)*|\\brepadmin\\s+/\\w+\\s+(?:[\\w.-]+\\s+)?|\\bInvoke-Command\\s+|\\b(?:ssh|scp)\\s+(?:-\\S+\\s+)*(?:\\w+@)?|^\\s*hostname\\s+|\\bRename-Computer\\s+(?:-NewName\\s+)?)['"]?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i');
function check(pk, hostDB, pwds, taskHosts) {
  const iss = [], T = plain(pk.taskMd), B = blocks(pk.solutionMd);
  const nets = [], add = (ip, len) => { const s = 2 ** (32 - len), n = n4(ip); nets.push([Math.floor(n / s) * s, s]); };
  for (const h of pk.topo.hosts) for (const x of h.ip4 || []) { const [ip, l] = String(x.ip || x).split('/'); if (/^\d+(\.\d+){3}$/.test(ip)) add(ip, +(l || x.len || 24)); }
  for (const m of T.matchAll(/(\d{1,3}(?:\.\d{1,3}){3})\s*\/\s*(\d{1,2})\b/g)) if (+m[2] >= 8 && +m[2] <= 32) add(m[1], +m[2]);
  // 답안이 스스로 정하는 값: VPN 클라이언트 주소 풀(과제지가 정하지 않으면 푸는 사람이 고른다)
  const all = B.map(b => b.text).join('\n');
  for (const m of all.matchAll(/^\s*server (\d+(?:\.\d+){3}) (255(?:\.\d+){3})/gm)) nets.push([n4(m[1]), 2 ** 32 - n4(m[2])]);
  for (const m of all.matchAll(/^\s*addrs\s*=\s*(\d+(?:\.\d+){3})\/(\d+)/gm)) add(m[1], +m[2]);
  const inNet = ip => T.includes(ip) || nets.some(([a, s]) => n4(ip) >= a && n4(ip) < a + s);
  // 과제지에 나온 도메인(마지막 두 마디) 아래의 이름만 본다
  const doms = new Set([...T.matchAll(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\b/g)].map(m => m[0].split('.').slice(-2).join('.')).filter(d => /\.(local|com|net|org|kr|internal|lan)$/.test(d)));
  const known = w => T.includes(w) || (T.includes(w.replace(/^[^.]+\./, '')) && new RegExp(`(?<![a-z0-9-])${w.split('.')[0]}(?![a-z0-9-])`).test(T));
  for (const b of B) {
    for (const m of b.text.matchAll(/(?<![\d.\\-])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.]*\.in-addr)(?![\d.-]*\d)/g)) {
      const ip = m[0]; if (m.slice(1).some(o => +o > 255) || SPECIAL.test(ip)) continue;
      if (inNet(ip)) continue;
      // 요약 구간(예: 10.20.0.0/16)은 과제지 망을 하나라도 품으면 됨
      const len = /^\/(\d{1,2})\b/.exec(b.text.slice(m.index + ip.length)), mk = /^\s+(?:netmask\s+)?(255(?:\.\d+){3})\b/.exec(b.text.slice(m.index + ip.length)), sz = len ? 2 ** (32 - len[1]) : mk ? 2 ** 32 - n4(mk[1]) : 0;
      if (sz > 1 && nets.some(([a, s]) => a < n4(ip) + sz && n4(ip) < a + s)) continue;
      iss.push({ k: '주소', v: ip, line: b.line, head: b.head, text: lineAt(b.text, m.index) });
    }
    for (const m of b.text.toLowerCase().matchAll(/(?<![a-z0-9@._$}-])(?<!(?<!\/)\/)[a-z0-9-]+(?:\.[a-z0-9-]+){2,}(?![a-z0-9-])/g)) {
      const w = m[0]; if (!doms.has(w.split('.').slice(-2).join('.')) || /\.(crt|key|csr|pem|conf|cnf|crl)$/.test(w)) continue;
      const ln = lineAt(b.text, m.index); if (!known(w) && !(/^ns\d?\./.test(w) && /\b(SOA|NS)\b/.test(ln))) iss.push({ k: '이름', v: w, line: b.line, head: b.head, text: lineAt(b.text, m.index) });
    }
    if (b.lang === 'ios') for (const v of modeIssues(b.text)) iss.push({ k: '모드', v, line: b.line, head: b.head });
    const names = b.head.split(/ — | \(|  \[/)[0].split(/\s*,\s*| · /);
    if (pk.net && b.lang === 'ios') for (const x of NET.portIssues(names.filter(n => pk.topo.hosts.some(h => h.name === n)), b.text, pk.net.links, pk.net.addrs)) iss.push({ k: '배선', v: x.v, line: b.line, head: b.head });
    for (const n of names) if (hostDB.has(n.toLowerCase()) && !pk.topo.hosts.some(h => h.name.toLowerCase() === n.toLowerCase())) iss.push({ k: '장비', v: n, line: b.line, head: b.head });
  }
  const gone = [...(taskHosts ? new Set(pk.flat.flatMap(x => taskHosts(x.task))) : hostDB)].filter(n => !pk.topo.hosts.some(h => h.name.toLowerCase() === n)).map(n => [n, CALL(n)]);
  if (gone.length) for (const b of B) for (const l0 of b.text.split('\n')) {
    const l = l0.replace(/(^|\s)[#!](\s.*)?$/, ''), g = l.trim() && gone.find(([, re]) => re.test(l));
    if (g) iss.push({ k: '없는장비', v: `${g[0]}: ${l.trim().slice(0, 80)}`, line: b.line, head: b.head });
  }
  // 채점 번호마다 답안의 어느 절이 푸는지 적혀 있어야 한다([n])
  for (const x of pk.flat) if (!x.src.placeholder && !new RegExp(`\\[${x.no}\\]`).test(pk.solutionMd)) iss.push({ k: '번호', v: `원본 ${x.src.no}번 ${x.src.title}`, head: x.task, line: 0 });
  // 코드 블록 짝: 치환 규칙이 여는 줄이나 닫는 줄만 남기면 그 뒤 명령이 글로 읽혀 실행되지 않는다
  let open = 0;
  pk.solutionMd.split(/\r?\n/).some((l, i) => { if (!l.startsWith('```')) return false; if (open && /^```\w/.test(l)) { iss.push({ k: '블록', v: `닫히지 않은 코드 블록(${open}행)`, line: open, head: '' }); open = 0; return true; } open = open ? 0 : i + 1; return false; });
  if (open) iss.push({ k: '블록', v: `닫히지 않은 코드 블록(${open}행)`, line: open, head: '' });
  // 1과제: 장비 제목이 없는 명령 블록은 풀이 랩이 어디서 칠지 몰라 건너뛴다
  if (pk.flat.length && pk.flat.every(x => String(x.task).endsWith('-1')))
    for (const x of steps(pk.solutionMd, pk.topo.hosts.map(h => h.name))) if (x.type === 'manual' && /장비가 지정되지 않은/.test(x.text)) iss.push({ k: '장비없음', v: x.text.split('첫 줄: ')[1] || x.text, line: 0, head: x.title });
  // 안 풀어도 O가 되는 채점: ls 오류 메시지(경로가 들어 있음)에 기대 값이 맞거나, 명령이 실패하기만 하면 맞는 것
  for (const part of pk.scriptTxt.split(/^(?=# \d+번)/m)) {
    const h = /^# (\d+)번/.exec(part); if (!h) continue; const L = part.split('\n');
    const exp = L.filter(l => /^# 기대:/.test(l)).map(l => { try { return new RegExp(l.slice(5).trim(), 'im'); } catch (e) { return null; } }).filter(Boolean); if (!exp.length) continue;
    let err = ''; for (const c of L.filter(l => !/^#/.test(l) && !/2>\s*\/dev\/null/.test(l))) for (const m of c.matchAll(/\bls (?:-\w+ )*(\/[^\s;|&]+)/g)) err += `ls: cannot access '${m[1]}': No such file or directory\n`;
    const byLs = err && exp.every(r => r.test(err)), byRc = exp.some(r => /rc=|exit /.test(r.source)) && exp.every(r => r.test('rc=7\nexit 7\n0\n'));
    if (byLs || byRc) iss.push({ k: '약한채점', v: `${h[1]}번은 안 풀어도 O (${byLs ? 'ls 오류 메시지가 기대 값에 맞음' : '실패하기만 하면 맞음'})`, head: '채점스크립트', line: 0, text: '' });
  }
  // 자동 줄(풀이 랩 grade.ps1이 읽음): 아는 문법이고, 장비·망이 구성표에 있어야 한다. "입력 N"은 같은 장비 부분에 "# 직접 입력:" 줄이 있어야 한다
  for (const p of pk.scriptTxt.split(/^(?=# 장비:|# \d+번)/m)) if (/^# 자동: 입력 \d+$/m.test(p) && !/^# 직접 입력: /m.test(p)) iss.push({ k: '자동', v: `칠 줄이 없는 '입력': ${p.split('\n')[0].slice(0, 70)}`, head: '채점스크립트', line: 0 });
  for (const l of pk.scriptTxt.split('\n').filter(l => /^# 자동:/.test(l))) {
    const t = l.slice(5).trim(), d = /^(장비|로그온|사용자|끄기|켜기|망)\s+(\S+)(?:\s+(\S.*))?$/.exec(t), bad = v => iss.push({ k: '자동', v: `${v}: ${t.slice(0, 70)}`, head: '채점스크립트', line: 0 });
    if (!d) { if (!/^(\$ .+|!?~ .+|시간 \d+|다시 \d+|입력 \d+|뒤|남음 .+)$/.test(t)) bad('모르는 자동 줄'); else if (/^!?~ /.test(t)) { try { new RegExp(t.replace(/^!?~ /, ''), 'im'); } catch (e) { bad('깨진 정규식'); } } continue; }
    if (!pk.topo.hosts.some(h => h.name === d[2])) bad('구성표에 없는 장비'); else if (/^(로그온|사용자|망)$/.test(d[1]) && !d[3]) bad('값이 빠짐');
    if (d[1] === '망' && d[3] && !pk.topo.hosts.some(h => h.name === d[3]) && !nets.some(([a, n]) => a === n4(d[3].split('/')[0]) && n === 2 ** (32 - +d[3].split('/')[1]))) bad('과제지에 없는 망');
  }
  // 채점 명령·기대 값의 주소·이름은 과제지에 있어야 한다
  let no = 0; const seen = new Set();
  for (const l of pk.scriptTxt.split('\n')) {
    const h = /^# (\d+)번/.exec(l); if (h) { no = +h[1]; continue; }
    if (/^# 기대:/.test(l)) { try { new RegExp(l.slice(5).trim(), 'im'); } catch (e) { iss.push({ k: '정규식', v: `${no}번 기대 값이 깨진 정규식: ${l.slice(5).trim().slice(0, 60)}`, head: '채점스크립트', line: 0 }); } } // 풀이 랩 채점이 정규식으로 읽는다(2026-12-21 — 암호 바꾸기가 Skill39\\*\\*를 깨뜨린 적 있음)
    const c = /^# 기대:/.test(l) ? l.slice(5).replace(/\\(.)/g, '$1') : /^# 자동: \$ /.test(l) ? l.slice(8) : /^# 자동: !?~ /.test(l) ? l.slice(6).replace(/\\(.)/g, '$1') : /^#/.test(l) ? '' : l;
    // 기대 정규식에 세 자리까지만 적은 주소(10\.2\.4\.(…)도 과제지의 망이어야 함 — 주소를 바꿔 뽑을 때 안 바뀌면 여기서 걸림
    if (/^# 기대:/.test(l)) for (const [w] of c.matchAll(/(?<![\d.])\d{1,3}\.\d{1,3}\.\d{1,3}(?!\d|\.\d)/g)) {
      const a = n4(`${w}.0`); if (parseInt(w, 10) < 10 || SPECIAL.test(`${w}.0`) || T.includes(`${w}.`) || nets.some(([x, n]) => a < x + n && x < a + 256) || seen.has(no + w)) continue;
      seen.add(no + w); iss.push({ k: '채점', v: `${no}번 ${w}.*`, head: '채점스크립트', line: 0, text: l.slice(0, 110) });
    }
    for (const [w] of c.toLowerCase().matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|local|kr|internal|lan)\b/g)) {
      if (/^\d/.test(w) && (SPECIAL.test(w) || /\.0$/.test(w) || nets.some(([a]) => a === n4(w))) || T.includes(w) || /[a-z]/.test(w) && known(w) || seen.has(no + w)) continue;
      seen.add(no + w); iss.push({ k: '채점', v: `${no}번 ${w}`, head: '채점스크립트', line: 0, text: l.slice(0, 110) });
    }
  }
  const fo = [...all.matchAll(/Install-ADDSForest\s+-DomainName\s+"?([\w.-]+)/gi)].map(m => m[1].toLowerCase()), dup = fo.find((x, i) => fo.indexOf(x) !== i);
  if (dup) iss.push({ k: '포리스트', v: `${dup}을 두 번 만듦`, head: '', line: 0 });
  const dn = /\bDC-?\d+=\w+/i.exec(pk.taskMd + pk.gradeMd + pk.scriptTxt + pk.solutionMd); if (dn) iss.push({ k: 'LDAP', v: dn[0], head: '', line: 0 });
  for (const x of C.check(pk)) iss.push({ k: '충돌', v: `${x.k}: ${x.msg}`, head: '', line: 0 });
  for (const x of pwds || []) if (new RegExp(`(?<!_)${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!_)`).test(pk.taskMd + pk.gradeMd + pk.scriptTxt + pk.solutionMd)) iss.push({ k: '암호', v: x, head: '', line: 0 });
  return { iss, B };
}

function load() {
  const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8')), raw = rd('modules.json'), mods = Array.isArray(raw) ? raw : raw.modules, MG = rd('module_grading.json');
  const { spec, specMods } = require('./spec.js').load(ROOT, mods), data = { hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: rd('solutions.json'), spec, specMods,
    grading: require('./grading-merge.js')(rd('grading.json')), links: MG.links, exact: MG.exact, addr: MG.addr, graders: MG.graders, ungradable: MG.ungradable };
  return { mods, data };
}
const quiet = f => { const w = console.warn, l = console.log; console.warn = console.log = () => {}; try { return f(); } finally { console.warn = w; console.log = l; } };

// PowerShell 블록 문법(실행하지 않고 파서로만 본다). PowerShell이 없으면 모두 통과로 본다
function psErrors(list) {
  const os = require('os'), tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wsc-ps-')), 'b.json');
  fs.writeFileSync(tmp, JSON.stringify(list));
  const code = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $l = ConvertFrom-Json ([IO.File]::ReadAllText('${tmp.replace(/'/g, "''")}')); $o = foreach ($x in $l) { $e = $null; [void][Management.Automation.Language.Parser]::ParseInput($x, [ref]$null, [ref]$e); if ($e.Count) { 'E' + $e[0].Extent.StartLineNumber + ' ' + ($e[0].Message -replace '\\s+', ' ') } else { '-' } }; $o -join [char]10`;
  let out = null;
  for (const exe of ['pwsh', 'powershell']) { const r = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-Command', code], { encoding: 'utf8' }); if (!r.error && !r.status) { out = r.stdout.replace(/\r/g, '').replace(/\n$/, '').split('\n'); break; } }
  fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  return out && out.length === list.length ? out.map(x => x === '-' ? '' : x) : list.map(() => '');
}

// 연결표의 같은 키를 두 번 적으면 JS가 앞의 것을 조용히 버려 답안 고침이 사라진다(2021-1 sol '3'에서 실제로 남)
function dupKeys(text) {
  const t = String(text).replace(/\r/g, ''), out = [];
  for (const name of ['sol', 'mods', 'items']) {
    const i = t.indexOf(`\n  ${name}: {`); if (i < 0) continue;
    const j = t.indexOf('\n  },', i), seen = new Set();
    for (const m of t.slice(i, j < 0 ? undefined : j).matchAll(/^    ['"]?([\w.-]+)['"]?\s*:/gm)) { if (seen.has(m[1])) out.push(`${name}.${m[1]}`); seen.add(m[1]); }
  }
  return out;
}

function run({ seeds = 30, task } = {}) {
  const { mods, data } = load(), byId = SP.byIdOf(mods, data), all = [], cases = [];
  for (const t of Object.keys(data.spec)) { if (task && t !== task) continue; const ex = SP.exam(data, t, byId); for (const id of Object.keys(ex.spec.mods)) cases.push({ name: `${t} ${id.split('-').pop()}`, ex, set: new Set(SP.closure(ex, id)) }); cases.push({ name: `${t} 전부`, ex, set: new Set(Object.keys(ex.spec.mods)) }); }
  const build = res => quiet(() => P.buildPackage(res, data, { fixedIp: true, sameRoleOnly: true }));
  const hosts = new Set(Object.values(data.spec).flatMap(s => (s.hosts || []).map(h => h.name.toLowerCase())));
  for (const c of cases) { const picks = Object.keys(c.ex.spec.mods).filter(i => c.set.has(i)).map(i => Object.assign({}, c.ex.mods.get(i))); all.push([c.name, () => build({ section: +c.ex.task.slice(5), seed: 1, years: YEARS, picks, spec: true })]); }
  for (const sec of [1, 2, 3]) if (!task && SP.usable(mods, { section: sec, years: YEARS }, data)) for (let s = 1; s <= seeds; s++) all.push([`${sec}과제 seed ${s}`, () => build(P.pick(mods, { section: sec, years: YEARS, seed: s, vmCount: P.defaultVmTarget(data.hosts, sec) }, data))]);
  const taskHosts = t => ((data.spec[t] || {}).hosts || data.hosts[t] || []).filter(h => !h.nested).map(h => h.name.toLowerCase());
  const found = new Map(), sh = new Map(); let n = 0;
  for (const [t, s] of Object.entries(data.spec)) if (s.net && (!task || t === task)) for (const v of NET.check(s.net, (s.hosts || data.hosts[t]).map(h => h.name))) found.set('net ' + t + v, { k: '배선표', v, where: [t] });
  for (const t of Object.keys(data.spec)) {
    const f = path.join(ROOT, 'data', 'spec', t + '.js');
    if ((task && t !== task) || !fs.existsSync(f)) continue;
    for (const k of dupKeys(fs.readFileSync(f, 'utf8'))) found.set(`중복 ${t} ${k}`, { k: '연결표', v: `${t}에 같은 키 ${k}가 두 번 — 앞의 것이 버려짐`, where: [t] });
  }
  for (const [name, f] of all) {
    let r; try { r = check(f(), hosts, data.identity.passwords, taskHosts); } catch (e) { found.set('예외 ' + e.message, { k: '예외', v: e.message, where: [name] }); continue; }
    n++;
    for (const x of r.iss) { const k = `${x.k}|${x.v}|${x.head}`, o = found.get(k) || { ...x, where: [] }; o.where.push(name); found.set(k, o); }
    for (const b of r.B) if (/^(bash|powershell|ps1?)$/.test(b.lang) && !sh.has(b.text)) sh.set(b.text, { name, b });
  }
  const hasBash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' }).stdout === 'ok\n';
  const bashN = [...sh].filter(x => x[1].b.lang === 'bash'), psN = [...sh].filter(x => x[1].b.lang !== 'bash');
  if (psN.length) psErrors(psN.map(x => x[0])).forEach((e, i) => { const { name, b } = psN[i][1]; if (e) found.set('문법|' + b.head + b.line, { k: '문법', v: e.slice(0, 160), line: b.line, head: b.head, where: [name] }); });
  if (hasBash) for (const [text, { name, b }] of bashN) { const r = spawnSync('bash', ['-n'], { input: text + '\n', encoding: 'utf8' }); if (r.status) found.set('문법|' + b.head + b.line, { k: '문법', v: (r.stderr || '').split('\n')[0].slice(0, 120), line: b.line, head: b.head, where: [name] }); }
  return { packages: n, bash: hasBash ? bashN.length : 0, ps: psN.length, issues: [...found.values()] };
}

// 일부러 망친 답안을 잡는지
function selftest() {
  const { mods, data } = load(), pk = quiet(() => P.buildPackage(P.pick(mods, { section: 1, years: YEARS, seed: 1, vmCount: P.defaultVmTarget(data.hosts, 1) }, data), data, { fixedIp: true, sameRoleOnly: true }));
  const hosts = new Set([...pk.topo.hosts.map(h => h.name.toLowerCase()), 'ghost-srv']), dom = /[a-z0-9-]+\.(?:local|com|net|org)\b/.exec(plain(pk.taskMd))[0].split('.').slice(-2).join('.');
  const bad = { 블록: '\n```bash\ntrue\n', 장비없음: '\n## 99. x\n\n```bash\ntrue\n```\n', 주소: '\n#### x\n```bash\nping 10.250.250.9\n```\n', 이름: `\n#### x\n\`\`\`bash\ncurl https://nowhere-xyz.${dom}/\n\`\`\`\n`, 장비: '\n#### ghost-srv — 설정\n```bash\ntrue\n```\n', 없는장비: '\n#### x\n```powershell\nrepadmin /replicate DC1 ghost-srv dc=x /force\n```\n', 모드: '\n#### x\n```ios\ninterface Tunnel0\n nat64 enable\nnat64 prefix stateful 64:ff9b::/96\n```\n' };
  const miss = Object.entries(bad).filter(([k, x]) => !check({ ...pk, solutionMd: pk.solutionMd + x }, hosts).iss.some(i => i.k === k)).map(([k]) => k);
  if (!check({ ...pk, solutionMd: pk.solutionMd.split(`[${pk.flat[0].no}]`).join('') }, hosts).iss.some(i => i.k === '번호')) miss.push('번호');
  if (!check({ ...pk, scriptTxt: pk.scriptTxt + '\n# 99번 x\nping 10.250.250.9\n' }, hosts).iss.some(i => i.k === '채점')) miss.push('채점');
  if (!check({ ...pk, scriptTxt: pk.scriptTxt + '\n# 99번 x\n# 자동: 로그온 NOHOST a\\b\n' }, hosts).iss.some(i => i.k === '자동')) miss.push('자동');
  if (!check({ ...pk, solutionMd: pk.solutionMd + '\n```powershell\nInstall-ADDSForest -DomainName a.b\nInstall-ADDSForest -DomainName a.b\n```\n' }, hosts).iss.some(i => i.k === '포리스트')) miss.push('포리스트');
  const ps = psErrors(['Get-Item C:\\', 'if ($a { 1 }']); if (ps[0] || (process.platform === 'win32' && !ps[1])) miss.push('PowerShell 문법');
  if (check(pk, hosts).iss.length) miss.push('멀쩡한 답안을 틀렸다고 함');
  return miss;
}
module.exports = { blocks, check, run, selftest, psErrors, dupKeys };

if (require.main === module) {
  if (process.argv.includes('--selftest')) { const m = selftest(); console.log(m.length ? '✗ 못 잡음: ' + m.join(', ') : '망친 답안·채점 10종 모두 잡음'); process.exit(m.length ? 1 : 0); }
  const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
  const r = run({ seeds: +(arg('seeds') || 30), task: arg('task') });
  if (process.argv.includes('--json')) console.log(JSON.stringify(r)); else {
    for (const x of r.issues) console.log(`✗ ${x.k}  ${x.v}  [${(x.head || '').slice(0, 45)}]  ${new Set(x.where).size}곳: ${[...new Set(x.where)].slice(0, 3).join(', ')}${x.text ? '\n      ' + x.text : ''}`);
    console.log(`모범답안 ${r.packages}개 · bash 블록 ${r.bash}개 · PowerShell 블록 ${r.ps}개 — 문제 ${r.issues.length}종`);
  }
  if (r.issues.length) process.exitCode = 1;
}
