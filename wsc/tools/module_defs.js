// 모듈 의존 값 정의 문장 자동 생성 → data/module_grading.json addr (auto: true 항목만 다시 씀, 손으로 쓴 항목은 그대로)
//   node tools/module_defs.js [--dry] [--report <파일.md>]
// 어떤 모듈(사용 모듈)의 채점 명령이 쓰는 값(경로·FQDN·도메인·계정)이 그 모듈 본문에 없고, 같은 기출의 다른 모듈(정의 모듈) 본문에 있으면
// 사용 모듈에 정해진 틀의 문장을 붙인다. unless = 정의 모듈 id — 정의 모듈이 같이 뽑히면 붙이지 않음(package-core).
// 안전장치(수동 필요로 빼고 붙이지 않음): 대상 장비를 구성표(data/hosts.json)에서 못 찾음, 정의 모듈마다 가리키는 장비가 다름(서로 다른 정의 2개 이상),
//   이름 → 장비(T2)의 장비가 정의 모듈의 담당 장비로만 추정됨(DNS 서버일 수 있음), 경로가 드라이브 문자만(클라이언트 매핑 드라이브)
// 틀(조사 받침을 추정하지 않도록 값·장비 뒤에 고정 낱말):
//   T1 FQDN 호스트  "<장비>의 FQDN으로 <값> 이름을 사용한다."  (값의 첫 이름이 구성표 장비)
//   T2 서비스 이름  "<값> 이름은 <장비>의 주소를 가리킨다."     (표 행은 같은 행 주소의 주인, 문장은 문장 속 장비 하나)
//   T3 도메인       "<값> 도메인을 사용한다."                   (점 하나짜리 영역 이름)
//   T4 경로         "<장비>의 <값> 경로를 사용한다."            (정의 모듈 원문에 나온 경로 — 채점 경로의 상위 경로일 수 있음)
//   T5 계정         "<장비>에서 <값> 사용자 계정을 사용한다." / 장비를 못 찾으면 T5b "<값> 사용자 계정을 사용한다."
//   (붙일 때 앞에 "※ " — 앞 줄에 이어 붙지 않고 새 줄로 나옴)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const G = require('./gen-core'), P = require('./package-core'), mergeGrading = require('./grading-merge');
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const MGF = path.join(ROOT, 'data/module_grading.json');
const MG = JSON.parse(fs.readFileSync(MGF, 'utf8'));
const mr = rd('modules.json'), grading = mergeGrading(rd('grading.json')), hosts = rd('hosts.json');
const mods = G.prepare(Array.isArray(mr) ? mr : mr.modules).filter(m => m.section <= 3);
const byId = new Map(mods.map(m => [m.id, m])), byTask = {};
for (const m of mods) (byTask[m.task] = byTask[m.task] || []).push(m);

// 값 뽑기 — tools/quality_report.js (a)·(c)와 같은 규칙
const WIN_CMD = /\b(ipconfig|gpupdate|gpresult|netsh|dism|certutil|w32tm|dcdiag|repadmin|klist|setspn|schtasks|wmic|bcdedit|dfsutil|icacls|robocopy|net\s+(?:user|share|use|group|localgroup)|sc\s+query|findstr|nslookup)\b/i;
const SVC_ACCT = /^(root|administrator|sysop|postgres|www-data|mysql|nobody|bind|vmail|dovecot|postfix|apache|nginx|nagios|zabbix|sshd|daemon|guest|krbtgt|_chrony|ntp|openldap|squid|proxy|ftp|nfsnobody)$/;
const SSH_DEFAULT = /^\/(root|home\/[^/]+)\/\.ssh\//;
const SYS_PATH = /^(\/(etc|var|usr|proc|sys|run|lib|lib64|dev|bin|sbin|tmp|boot)(\/|$)|[a-z]:\\(windows|program files|programdata)(\\|$))/i;
function tokens(cmds, sec) {
  const out = [];
  for (const l0 of cmds.flatMap(c => String(c).split('\n')).filter(l => l.trim() && !/^\s*#/.test(l))) {
    const l = /\b(awk|sed)\b/.test(l0) ? l0.replace(/'[^']*'/g, "''") : l0;
    for (const m of l.matchAll(/(?<![\w.:/~$-])\/[A-Za-z_][\w.@+-]*(?:\/[\w.@+*-]*)*/g)) {
      const p = m[0].replace(/\*.*$/, '').replace(/[/.]+$/, '');
      if (/^\/dev\//.test(p) || (!/\/./.test(p.slice(1)) && (sec === 2 || WIN_CMD.test(l)))) continue;
      if (p.length >= 3 && !SYS_PATH.test(p) && !SSH_DEFAULT.test(p)) out.push({ k: 'path', v: p });
    }
    for (const m of l.matchAll(/(?<![\w])[A-Za-z]:\\[^\s"'|<>]*/g)) { const p = m[0].replace(/\*.*$/, '').replace(/[\\.]+$/, ''); if (p.length >= 3 && !SYS_PATH.test(p)) out.push({ k: 'path', v: p }); }
    for (const m of l.matchAll(/(?<![\w.@/-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+(?:org|net|com|kr|local|lan|corp|internal|io|edu|gov|test|example)(?![\w-])/gi)) if (!/root-servers\.net$/i.test(m[0])) out.push({ k: 'domain', v: m[0].toLowerCase() });
    for (const m of l.matchAll(/\buser\d+\b/gi)) out.push({ k: 'acct', v: m[0].toLowerCase() });
    for (const re of [/\s-U\s+['"]?(?:[\w.-]+\\)?([A-Za-z][\w.-]*)/g, /\bid\s+([A-Za-z][\w.-]*)/g, /\bsu\s+-\s+([A-Za-z][\w.-]*)/g, /\bgetent\s+passwd\s+([A-Za-z][\w.-]*)/g, /\bssh\s+(?:-\S+\s+(?:\S+\s+)?)*([A-Za-z][\w.-]*)@/g])
      for (const m of l.matchAll(re)) { const a = m[1].replace(/%.*$/, '').toLowerCase(); if (!SVC_ACCT.test(a)) out.push({ k: 'acct', v: a }); }
  }
  const seen = new Set(); return out.filter(t => !seen.has(t.k + t.v) && seen.add(t.k + t.v));
}
// 본문(표는 행마다 한 줄, 칸은 " | ")
// 표는 행마다 " | "로 이은 줄. 첫 칸이 빈 행은 윗행의 첫 칸을 이어받음(DNS 표의 도메인 칸처럼 묶음 표시)
const plain = m => String([m.title, m.text].join('\n')).replace(/\[\[표:(\w+)\]\]/g, (x, k) => { let up = ''; return ((m.tables || {})[k] || { rows: [] }).rows.map(r => { const cs = r.map(c => String((c && c.t) || '').replace(/\n/g, ' ').trim()); if (cs.length > 2 && !cs[0] && up) cs[0] = up; else up = cs[0]; return cs.join(' | '); }).join('\n'); });
// 값이 본문에 있는지: 있으면 본문에 실제로 나온 형태(경로는 상위 경로일 수 있음)
function found(txt, t) {
  const low = txt.toLowerCase();
  if (t.k !== 'path') {
    if (t.k === 'acct' ? new RegExp(`(^|[^a-z0-9_.-])${t.v.replace(/[.]/g, '\\.')}([^a-z0-9_-]|$)`).test(low) : low.includes(t.v)) return t.v;
    const lab = t.v.split('.');
    if (t.k === 'domain' && lab.length > 2 && low.includes(lab.slice(1).join('.')) && new RegExp(`(^|[^a-z0-9-])${lab[0]}([^a-z0-9-]|$)`).test(low)) return t.v;
    return null;
  }
  const sep = t.v.includes('\\') ? '\\' : '/', parts = t.v.split(/[\\/]/).filter(Boolean);
  for (let k = parts.length; k >= 1; k--) {
    const q = (sep === '/' ? '/' : '') + parts.slice(0, k).join(sep);
    if (k < parts.length && SYS_PATH.test(q + sep)) break;
    const i = low.indexOf(q.toLowerCase());
    if (i >= 0 && (sep === '\\' || !/[\w.-]/.test(low[i + q.length] || ''))) return txt.substr(i, q.length);
  }
  return null;
}
const wordRe = n => new RegExp(`(^|[^A-Za-z0-9_-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`, 'i');
const devs = task => (hosts[task] || []).filter(h => !h.l2 && h.role !== 'switch' && !(h.uplink && h.uplink.length));
// 글에 나온 IPv4·IPv6 주소 → 그 주소를 가진 구성표 장비
function owners(task, line) {
  const ips = [...new Set([...(line.match(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g) || []), ...(line.match(/(?<![\w:])[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:])/gi) || [])])];
  const norm = x => x.split('/')[0].toLowerCase();
  const names = [...new Set(ips.flatMap(ip => devs(task).filter(h => [...(h.ip4 || []), ...(h.ip6 || [])].some(x => norm(x) === ip.toLowerCase())).map(h => h.name)))];
  return { ips, names };
}
// 정의 모듈에서 값이 나온 문장과 그 문장 속 장비
function defInfo(d, hit) {
  const txt = plain(d), low = txt.toLowerCase(), cut = x => x.length > 160 ? x.slice(0, 157) + '…' : x;
  const occ = [];
  for (let i = low.indexOf(hit.toLowerCase()); i >= 0; i = low.indexOf(hit.toLowerCase(), i + 1)) { // 값이 나온 곳마다(표는 같은 행)
    let a = i, b = i + hit.length;
    while (a > 0 && txt[a - 1] !== '\n' && !(/[.。]/.test(txt[a - 1]) && /\s/.test(txt[a] || ''))) a--;
    while (b < txt.length && txt[b] !== '\n' && !(/[.。]/.test(txt[b]) && (b + 1 >= txt.length || /\s/.test(txt[b + 1])))) b++;
    const sent = txt.slice(a, b + 1).trim();
    const bare = sent.replace(/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, ' ');
    const inSent = devs(d.task).filter(h => wordRe(h.name).test(bare) || (h.fqdn && sent.toLowerCase().includes(h.fqdn.toLowerCase())));
    const own = owners(d.task, sent);
    // 표 행은 주소의 주인이 먼저(첫 칸은 DNS 서버 이름일 수 있음), 문장은 이름이 먼저
    const pick = sent.includes('|') && own.names.length ? 'ip' : inSent.length ? 'name' : own.names.length ? 'ip' : '';
    const cand = pick === 'ip' ? own.names : pick === 'name' ? inSent.map(h => h.name) : [];
    occ.push({ sent, dev: cand.length === 1 ? cand[0] : null, how: cand.length === 1 ? (pick === 'ip' ? `정의 문장의 주소 ${own.ips.join(', ')}` : '정의 문장') : '', many: cand.length > 1 ? cand : null });
  }
  if (!occ.length && /\./.test(hit)) { // 표에서 이름과 도메인이 다른 칸(www | A | 100.0.0.1 | alpha.com) → 첫 이름이 칸으로 나온 행
    const lab = hit.split('.')[0].toLowerCase(), rest = hit.slice(lab.length + 1).toLowerCase();
    const rows = txt.split('\n').filter(line => line.toLowerCase().split('|').map(c => c.trim()).includes(lab));
    const withDom = rows.filter(line => line.toLowerCase().split('|').map(c => c.trim()).includes(rest)); // 같은 행에 도메인 칸(정확히 같은 값)이 있으면 그 행, 없으면 그 이름 행이 하나뿐일 때만
    for (const line of withDom.length ? withDom : rows.length === 1 ? rows : []) {
      const own = owners(d.task, line);
      occ.push({ sent: line.trim(), dev: own.names.length === 1 ? own.names[0] : null, how: own.names.length === 1 ? `정의 표 행의 주소 ${own.ips.join(', ')}` : '', many: own.names.length > 1 ? own.names : null });
    }
  }
  const ds = [...new Set(occ.map(o => o.dev).filter(Boolean))];
  if (ds.length > 1) return { sent: cut(occ[0].sent), dev: null, how: '', many: ds };
  const o = occ.find(x => x.dev) || occ[0] || { sent: '', dev: null, how: '', many: null };
  let dev = o.dev, how = o.how;
  if (!dev && d.host) { const h = devs(d.task).find(x => wordRe(x.name).test(d.host)); if (h) { dev = h.name; how = '정의 모듈 장비'; } }
  if (!dev && !occ.some(x => x.many)) { const r = [...P.moduleRefs({ grading, hosts }, d.section)(d)].map(k => k.split('|')[1]); if (r.length === 1) { dev = r[0]; how = '정의 모듈이 가리키는 장비'; } }
  return { sent: cut(o.sent), dev, how, many: dev ? null : (occ.find(x => x.many) || {}).many || null };
}
const hostOfFqdn = (task, v) => { const first = v.split('.')[0]; return devs(task).find(h => (h.fqdn && h.fqdn.toLowerCase() === v) || h.name.toLowerCase() === v || h.name.toLowerCase() === first); };

const entries = {}, manual = [], tplCount = {}, samples = [];
for (const u of mods) {
  const its = (P.mapGrading([u], grading, hosts, MG.links, null, MG.exact)[0]) || [];
  const utxt = plain(u) + '\n' + JSON.stringify(u.tables || {});
  for (const t of tokens(its.flatMap(it => it.cmds || []), u.section)) {
    if (found(utxt, t)) continue;
    const defs = byTask[u.task].filter(o => o.id !== u.id).map(o => ({ o, hit: found(plain(o), t) })).filter(x => x.hit);
    if (!defs.length) continue; // 정의 모듈 없음(별도 목록)
    const info = defs.map(x => Object.assign({ id: x.o.id, title: x.o.title, hit: x.hit }, defInfo(x.o, x.hit)));
    let tpl, dev = null, why = null, val = t.v;
    if (t.k === 'domain' && t.v.split('.').length === 2) tpl = 'T3';
    else if (t.k === 'domain' && hostOfFqdn(u.task, t.v)) { tpl = 'T1'; dev = hostOfFqdn(u.task, t.v).name; }
    else {
      const ds = [...new Set(info.map(x => x.dev).filter(Boolean))];
      if (ds.length > 1) why = `정의 모듈마다 장비가 다름(${info.filter(x => x.dev).map(x => `${x.id}:${x.dev}`).join(', ')})`;
      else if (ds.length === 1) dev = ds[0];
      if (t.k === 'path') { const hs = [...new Set(info.map(x => x.hit))]; val = hs.sort((a, b) => b.length - a.length)[0]; }
      tpl = t.k === 'domain' ? 'T2' : t.k === 'path' ? 'T4' : dev ? 'T5' : 'T5b';
      const how = dev ? info.find(x => x.dev === dev).how : '';
      if (!why && tpl === 'T2' && dev && /^정의 모듈/.test(how)) { why = `대상 장비가 정의 문장에 없음(정의 모듈의 장비 ${dev}는 DNS 서버일 수 있음)`; dev = null; }
      if (!why && tpl === 'T4' && dev && how === '정의 모듈이 가리키는 장비') { why = `대상 장비가 정의 문장에 없음(정의 모듈이 가리키는 장비 ${dev}로만 추정)`; dev = null; }
      if (!why && tpl === 'T4' && /^[A-Za-z]:\\?$/.test(val)) { why = '드라이브 문자만(클라이언트 매핑 드라이브)'; dev = null; }
      if (!why && !dev && tpl !== 'T5b') why = info.some(x => x.many) ? `정의 문장에 장비가 여러 대(${info.find(x => x.many).many.join(', ')})` : '대상 장비를 구성표에서 못 찾음';
    }
    if (why) { manual.push({ user: u.id, k: t.k, v: t.v, why, def: info.map(x => x.id) }); continue; }
    let text = { T1: `${dev}의 FQDN으로 ${val} 이름을 사용한다.`, T2: `${val} 이름은 ${dev}의 주소를 가리킨다.`, T3: `${val} 도메인을 사용한다.`,
      T4: `${dev}의 ${val} 경로를 사용한다.`, T5: `${dev}에서 ${val} 사용자 계정을 사용한다.`, T5b: `${val} 사용자 계정을 사용한다.` }[tpl];
    text = '※ ' + text; // ※ = 새 줄로 시작(package-core logicalLines가 앞 줄에 붙이지 않음), 기출 과제지의 덧붙임 표기
    const list = entries[u.id] = entries[u.id] || [];
    const same = list.find(e => e.text === text);
    if (same) { same.unless = [...new Set([...same.unless, ...info.map(x => x.id)])]; continue; }
    const e0 = info.find(x => dev && x.dev === dev) || info[0]; // 장비를 준 정의 모듈의 문장
    if (!e0.sent) { const lab = wordRe(t.v.split('.')[0]), o = defs.find(x => x.o.id === e0.id).o; e0.sent = (plain(o).split('\n').find(l => lab.test(l)) || '').trim().slice(0, 160); } // 값이 이름·도메인으로 나뉘어 나온 경우: 이름이 나온 줄
    list.push({ text, src: `자동(tools/module_defs.js ${tpl}) — 채점 값 ${t.v}, 정의 모듈 ${e0.id} ${e0.title}: "${e0.sent.replace(/"/g, "'")}"${dev ? ` (장비: ${tpl === 'T1' ? '값의 호스트 이름' : info.find(x => x.dev === dev).how})` : ''}`, unless: info.map(x => x.id), auto: true });
    tplCount[tpl] = (tplCount[tpl] || 0) + 1;
    samples.push({ user: `${u.id} ${u.title}`, text, def: `${e0.id} ${e0.title}`, sent: e0.sent, tpl });
  }
}
const nAuto = Object.values(entries).reduce((a, l) => a + l.length, 0);
console.log(`정의 문장 ${nAuto}개(사용 모듈 ${Object.keys(entries).length}개) — 틀별 ${JSON.stringify(tplCount)} · 수동 필요 ${manual.length}건`);
if (arg('report')) fs.writeFileSync(arg('report'), JSON.stringify({ tplCount, manual, samples }, null, 1));
if (!process.argv.includes('--dry')) {
  const addr = {};
  for (const [k, list] of Object.entries(MG.addr || {})) { const keep = list.filter(e => !e.auto); if (keep.length) addr[k] = keep; } // 손으로 쓴 항목은 그대로
  for (const [k, list] of Object.entries(entries)) addr[k] = [...(addr[k] || []), ...list];
  MG.addr = addr;
  MG._addr = String(MG._addr || '').replace(/\s*\| auto:.*$/, '') + ' | auto: tools/module_defs.js가 만든 항목(unless = 정의 모듈 id — 그 모듈이 같이 뽑히면 붙이지 않음). 다시 만들 때 auto 항목만 바뀜';
  fs.writeFileSync(MGF, JSON.stringify(MG, null, 1));
  console.log('data/module_grading.json addr 갱신');
}
