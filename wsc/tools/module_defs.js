// 모듈 의존 값 정의 문장 자동 생성 → data/module_grading.json addr (auto: true 항목만 다시 씀, 손으로 쓴 항목은 그대로)
//   node tools/module_defs.js [--dry] [--report <파일.json>] [--list <파일.md>]
// 어떤 모듈(사용 모듈)의 채점 명령이 쓰는 값(경로·FQDN·도메인·계정)이 그 모듈 본문에 없고, 같은 기출의 다른 모듈(정의 모듈) 본문에 있으면
// 사용 모듈에 정해진 틀의 문장을 붙인다. unless = 정의 모듈 id — 정의 모듈이 같이 뽑히면 붙이지 않음(package-core).
// 안전장치(수동 필요로 빼고 붙이지 않음): 대상 장비를 구성표(data/hosts.json)에서 못 찾음, 정의 모듈마다 가리키는 장비가 다름(서로 다른 정의 2개 이상),
//   이름 → 장비(T2)의 장비가 정의 모듈의 담당 장비로만 추정됨(DNS 서버일 수 있음), 경로가 드라이브 문자만(클라이언트 매핑 드라이브),
//   라우터·방화벽 주소인데 그 기출에 NAT 근거 문장이 없음, 도메인·계정의 장비가 정의 원문에 없거나 여러 대
// 틀(조사 받침을 추정하지 않도록 값·장비 뒤에 고정 낱말):
//   T1 FQDN 호스트  "<장비>의 FQDN으로 <값> 이름을 사용한다."  (값의 첫 이름이 구성표 장비)
//   T2 서비스 이름  "<값> 이름은 <장비>의 주소를 가리킨다."     (표 행은 같은 행 주소의 주인, 문장은 문장 속 장비 하나)
//   T2n NAT 주소    "<값> 이름은 <주소> 주소를 가리킨다."       (정의 행의 주소가 장비 자기 주소가 아니라 NAT·공인 주소: (A) 라우터·방화벽·ISP 자기 주소 + 그 기출에
//                   그 장비 이름이 든 들어오는 NAT 문장(NAPT·정적 맵핑·포트 포워딩…), (B) 이름으로 잡은 장비의 주소가 아님 + 그 주소가 든 NAT 문장)
//   T3 도메인       "<장비>의 <값> 도메인을 사용한다."           (점 하나짜리 영역 이름, 장비 = 정의 원문의 장비 한 대)
//   T4 경로         "<장비>의 <값> 경로를 사용한다."            (정의 모듈 원문에 나온 경로 — 채점 경로의 상위 경로일 수 있음)
//   T5 계정         "<장비>의 <값> 사용자(비밀번호 <암호>)를 사용한다." / 암호가 원문에 없으면 "<장비>의 <값> 사용자 계정을 사용한다." (장비 = 정의 원문의 장비 한 대)
//   T3·T5의 "정의 원문의 장비" = 값이 나온 문장의 장비·주소 주인, 표 행이면 표 바로 위 문장의 장비, 없으면 정의 모듈의 장비(모듈 머리) — 0대·여러 대면 수동 필요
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
// 손으로 쓴 문장이 그 값을 다루는지: 경로는 앞뒤가 경로 글자가 아닌 정확한 경로만("/dev/file/data" 문장은 "/data" 값을 다루지 않음), 그 밖은 글자 포함
const covers = (txt, t) => {
  const low = String(txt).toLowerCase(), v = t.v.toLowerCase();
  if (t.k !== 'path') return low.includes(v);
  const e = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w./\\\\-])${e}(?![\\w/\\\\-]|\\.\\w)`).test(low);
};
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
const DOM_RE = /[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const namedIn = (task, s) => devs(task).filter(h => wordRe(h.name).test(s.replace(DOM_RE, ' '))).map(h => h.name);
// 표 행의 머리 문장(표 바로 위 문장, 줄바꿈으로 나뉜 앞 줄 포함 — 번호·글머리 줄까지)의 장비
function leadText(txt, pos) {
  const up = txt.slice(0, pos).split('\n').slice(0, -1).reverse(); let k = 0; const ls = [];
  while (k < up.length && (up[k].includes('|') || !up[k].trim())) k++;
  for (; k < up.length && ls.length < 3 && !up[k].includes('|'); k++) { ls.unshift(up[k]); if (/^\s*(\d+\)|[-•]|\d+\.)/.test(up[k])) break; }
  return ls.join(' ');
}
const leadDevs = (task, txt, pos) => namedIn(task, leadText(txt, pos));
const ACCT_DEF = /추가|생성|만들|등록|create|add/i; // 계정을 정의하는 문장(그 장비에 계정을 만듦)
// 기출 본문을 항목(번호·글머리 줄 + 이어지는 줄) 단위 문장으로
const items = txt => { const out = []; for (const l of txt.split('\n')) { if (!out.length || /^\s*(\d+\)|[-•]|\d+\.)/.test(l) || l.includes('|') || out[out.length - 1].includes('|')) out.push(l); else out[out.length - 1] += ' ' + l.trim(); } return out; };
const INBOUND_NAT = /NAPT|정적\s*맵핑|정적\s*NAT|static\s*NAT|DNAT|포트\s*포워딩|port\s*forward/i;
const ipRe = ip => new RegExp(`(?<![\\w.:])${ip.replace(/[.]/g, '\\.')}(?![\\w:]|\\.\\d)`, 'i');
// NAT 근거: (A) dev 이름 + 들어오는 NAT 낱말, (B) 주소 + NAT 낱말 — 그 기출 모든 모듈 항목에서
function natEvidence(task, dev, ip) {
  for (const m of byTask[task] || []) for (const s of items(plain(m))) {
    if (dev && INBOUND_NAT.test(s) && namedIn(task, s).includes(dev)) return { id: m.id, s: s.trim() };
    if (ip && /NAT|NAPT/.test(s) && ipRe(ip).test(s)) return { id: m.id, s: s.trim() };
  }
  return null;
}
// 정의 원문의 암호(표 행의 암호 칸 또는 "비밀번호 X")
const ID = rd('identity.json'), PWS = [ID.password, ...(ID.passwords || [])];
function pwOf(sent) {
  let c = sent.includes('|') ? sent.split('|').map(x => x.trim()).find(x => PWS.includes(x)) : ((sent.match(/(?:비밀번호|암호|password)\s*(?:는|은|:)?\s*["“']?([^\s"”',]+)/i) || [])[1]);
  if (c) c = c.replace(/[가-힣]+$/, ''); // 붙은 조사("Passw0rd$를")는 뗌
  return c ? (PWS.includes(c) ? ID.password : c) : null; // 기출 암호는 통일 암호로(출제 관례)
}
// 정의 모듈에서 값이 나온 문장과 그 문장 속 장비
function defInfo(d, hit, acct) {
  const txt = plain(d), low = txt.toLowerCase(), cut = x => x.length > 160 ? x.slice(0, 157) + '…' : x;
  const occ = [];
  for (let i = low.indexOf(hit.toLowerCase()); i >= 0; i = low.indexOf(hit.toLowerCase(), i + 1)) { // 값이 나온 곳마다(표는 같은 행)
    if (acct && (/[a-z0-9_.-]/.test(low[i - 1] || '') || /[a-z0-9_-]/.test(low[i + hit.length] || ''))) continue; // 계정은 낱말 경계(user1 ≠ user10)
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
    occ.push({ sent, dev: cand.length === 1 ? cand[0] : null, how: cand.length === 1 ? (pick === 'ip' ? `정의 문장의 주소 ${own.ips.join(', ')}` : '정의 문장') : '', many: cand.length > 1 ? cand : null,
      ips: own.ips, orig: [...new Set([...inSent.map(h => h.name), ...own.names, ...(sent.includes('|') ? leadDevs(d.task, txt, a) : [])])], pw: pwOf(sent),
      defn: ACCT_DEF.test(sent + ' ' + (sent.includes('|') ? leadText(txt, a) : '')) });
  }
  if (!occ.length && /\./.test(hit)) { // 표에서 이름과 도메인이 다른 칸(www | A | 100.0.0.1 | alpha.com) → 첫 이름이 칸으로 나온 행
    const lab = hit.split('.')[0].toLowerCase(), rest = hit.slice(lab.length + 1).toLowerCase();
    const rows = txt.split('\n').filter(line => line.toLowerCase().split('|').map(c => c.trim()).includes(lab));
    const withDom = rows.filter(line => line.toLowerCase().split('|').map(c => c.trim()).includes(rest)); // 같은 행에 도메인 칸(정확히 같은 값)이 있으면 그 행, 없으면 그 이름 행이 하나뿐일 때만
    for (const line of withDom.length ? withDom : rows.length === 1 ? rows : []) {
      const own = owners(d.task, line);
      occ.push({ sent: line.trim(), dev: own.names.length === 1 ? own.names[0] : null, how: own.names.length === 1 ? `정의 표 행의 주소 ${own.ips.join(', ')}` : '', many: own.names.length > 1 ? own.names : null,
        ips: own.ips, orig: [...new Set([...own.names, ...leadDevs(d.task, txt, txt.indexOf(line))])], pw: pwOf(line), defn: ACCT_DEF.test(line + ' ' + leadText(txt, txt.indexOf(line))) });
    }
  }
  // 정의 원문의 장비(T3·T5): 문장·표 머리 문장의 장비, 없으면 정의 모듈 머리의 장비
  const hostDev = d.host ? (devs(d.task).find(x => wordRe(x.name).test(d.host)) || {}).name : null;
  const useOcc = acct ? occ.filter(o => o.defn) : occ; // 계정: 계정을 만드는 문장만(다른 장비에서 그 계정으로 접속하는 문장은 근거 아님)
  const origAll = [...new Set(useOcc.flatMap(o => o.orig))], orig = origAll.length ? origAll : (hostDev && (!acct || useOcc.length)) ? [hostDev] : [];
  const origHow = origAll.length ? '정의 원문' : hostDev ? '정의 모듈 장비(모듈 머리)' : '';
  const pw = [...new Set(useOcc.map(o => o.pw).filter(Boolean))];
  const ds = [...new Set(occ.map(o => o.dev).filter(Boolean))];
  if (ds.length > 1) return { sent: cut(occ[0].sent), dev: null, how: '', many: ds, ips: [], orig, origHow, pw };
  const o = occ.find(x => x.dev) || occ[0] || { sent: '', dev: null, how: '', many: null, ips: [] };
  let dev = o.dev, how = o.how;
  if (!dev && hostDev) { dev = hostDev; how = '정의 모듈 장비'; }
  if (!dev && !occ.some(x => x.many)) { const r = [...P.moduleRefs({ grading, hosts }, d.section)(d)].map(k => k.split('|')[1]); if (r.length === 1) { dev = r[0]; how = '정의 모듈이 가리키는 장비'; } }
  return { sent: cut(o.sent), dev, how, many: dev ? null : (occ.find(x => x.many) || {}).many || null, ips: o.ips || [], orig, origHow, pw };
}
const hostOfFqdn = (task, v) => { const first = v.split('.')[0]; return devs(task).find(h => (h.fqdn && h.fqdn.toLowerCase() === v) || h.name.toLowerCase() === v || h.name.toLowerCase() === first); };

const entries = {}, manual = [], tplCount = {}, samples = [];
const norm = x => String(x).split('/')[0].toLowerCase();
const cutS = x => x.length > 160 ? x.slice(0, 157) + '…' : x;
for (const u of mods) {
  const its = (P.mapGrading([u], grading, hosts, MG.links, null, MG.exact)[0]) || [];
  const utxt = plain(u) + '\n' + JSON.stringify(u.tables || {});
  const handMade = ((MG.addr || {})[u.id] || []).filter(e => !e.auto); // 손으로 쓴 항목(auto 아님)이 이미 그 값을 다루면 자동 문장을 만들지 않음
  for (const t of tokens(its.flatMap(it => it.cmds || []), u.section)) {
    if (found(utxt, t)) continue;
    if (handMade.some(e => covers(e.text, t))) continue;
    const defs = byTask[u.task].filter(o => o.id !== u.id).map(o => ({ o, hit: found(plain(o), t) })).filter(x => x.hit);
    if (!defs.length) continue; // 정의 모듈 없음(별도 목록)
    const info = defs.map(x => Object.assign({ id: x.o.id, title: x.o.title, hit: x.hit }, defInfo(x.o, x.hit, t.k === 'acct')));
    let tpl, dev = null, why = null, val = t.v, devHow = '', pw = null, nat = null, natIp = null;
    // T3·T5: 정의 원문의 장비가 정확히 한 대여야 함
    const origOne = kind => {
      const o = [...new Set(info.flatMap(x => x.orig))];
      if (o.length === 1) { dev = o[0]; devHow = info.find(x => x.orig.includes(dev)).origHow; return; }
      why = o.length ? `${kind}의 장비가 정의 원문에 여러 대(${o.join(', ')})` : `${kind}의 장비가 정의 원문에 없음`;
    };
    if (t.k === 'domain' && t.v.split('.').length === 2) { tpl = 'T3'; origOne('도메인'); }
    else if (t.k === 'domain' && hostOfFqdn(u.task, t.v)) { tpl = 'T1'; dev = hostOfFqdn(u.task, t.v).name; devHow = '값의 호스트 이름'; }
    else if (t.k === 'acct') {
      tpl = 'T5';
      const ds = [...new Set(info.map(x => x.dev).filter(Boolean))];
      if (ds.length > 1) why = `정의 모듈마다 장비가 다름(${info.filter(x => x.dev).map(x => `${x.id}:${x.dev}`).join(', ')})`; else origOne('계정');
      if (!why) { const ps = [...new Set(info.flatMap(x => x.pw))]; pw = ps.length === 1 ? ps[0] : null; }
    } else {
      const ds = [...new Set(info.map(x => x.dev).filter(Boolean))];
      if (ds.length > 1) why = `정의 모듈마다 장비가 다름(${info.filter(x => x.dev).map(x => `${x.id}:${x.dev}`).join(', ')})`;
      else if (ds.length === 1) dev = ds[0];
      if (t.k === 'path') { const hs = [...new Set(info.map(x => x.hit))]; val = hs.sort((a, b) => b.length - a.length)[0]; }
      tpl = t.k === 'domain' ? 'T2' : 'T4';
      devHow = dev ? info.find(x => x.dev === dev).how : '';
      if (!why && tpl === 'T2' && dev && /^정의 모듈/.test(devHow)) { why = `대상 장비가 정의 문장에 없음(정의 모듈의 장비 ${dev}는 DNS 서버일 수 있음)`; dev = null; }
      if (!why && tpl === 'T4' && dev && devHow === '정의 모듈이 가리키는 장비') { why = `대상 장비가 정의 문장에 없음(정의 모듈이 가리키는 장비 ${dev}로만 추정)`; dev = null; }
      if (!why && tpl === 'T4' && /^[A-Za-z]:\\?$/.test(val)) { why = '드라이브 문자만(클라이언트 매핑 드라이브)'; dev = null; }
      if (!why && !dev) why = info.some(x => x.many) ? `정의 문장에 장비가 여러 대(${info.find(x => x.many).many.join(', ')})` : '대상 장비를 구성표에서 못 찾음';
      // T2의 주소가 NAT·공인 주소면 장비 이름 대신 주소(T2n) — 근거 문장이 없으면 수동 필요
      if (!why && tpl === 'T2') {
        const h = devs(u.task).find(x => x.name === dev), ips = info.find(x => x.dev === dev).ips || [];
        const own = new Set([...(h.ip4 || []), ...(h.ip6 || [])].map(norm)), edge = /^(router|firewall|isp)$/.test(h.role);
        const mine = ips.filter(ip => own.has(ip.toLowerCase())), other = ips.filter(ip => !own.has(ip.toLowerCase()));
        if (ips.length > 1 && (edge || other.length)) why = `정의 행에 주소가 여러 개(${ips.join(', ')}) — NAT 주소인지 모호`;
        else if (ips.length === 1 && edge && mine.length) {
          nat = natEvidence(u.task, dev, null);
          if (nat) { tpl = 'T2n'; natIp = ips[0]; } else why = `${h.role} ${dev}의 자기 주소 ${ips[0]} — 그 기출에 ${dev}의 들어오는 NAT 문장이 없어 NAT 주소인지 모호`;
        } else if (ips.length === 1 && other.length) {
          nat = natEvidence(u.task, null, ips[0]);
          if (nat) { tpl = 'T2n'; natIp = ips[0]; } else why = `정의 행 주소 ${ips[0]}가 ${dev}의 주소가 아니고 그 주소의 NAT 문장도 없음`;
        }
      }
    }
    if (why) { manual.push({ user: u.id, k: t.k, v: t.v, why, def: info.map(x => x.id) }); continue; }
    let text = { T1: `${dev}의 FQDN으로 ${val} 이름을 사용한다.`, T2: `${val} 이름은 ${dev}의 주소를 가리킨다.`, T2n: `${val} 이름은 ${natIp} 주소를 가리킨다.`,
      T3: `${dev}의 ${val} 도메인을 사용한다.`, T4: `${dev}의 ${val} 경로를 사용한다.`,
      T5: pw ? `${dev}의 ${val} 사용자(비밀번호 ${pw})를 사용한다.` : `${dev}의 ${val} 사용자 계정을 사용한다.` }[tpl];
    text = '※ ' + text; // ※ = 새 줄로 시작(package-core logicalLines가 앞 줄에 붙이지 않음), 기출 과제지의 덧붙임 표기
    const list = entries[u.id] = entries[u.id] || [];
    const same = list.find(e => e.text === text);
    if (same) { same.unless = [...new Set([...same.unless, ...info.map(x => x.id)])]; continue; }
    const e0 = info.find(x => dev && (x.dev === dev || x.orig.includes(dev))) || info[0]; // 장비를 준 정의 모듈의 문장
    if (!e0.sent) { const lab = wordRe(t.v.split('.')[0]), o = defs.find(x => x.o.id === e0.id).o; e0.sent = (plain(o).split('\n').find(l => lab.test(l)) || '').trim().slice(0, 160); } // 값이 이름·도메인으로 나뉘어 나온 경우: 이름이 나온 줄
    const extra = tpl === 'T2n' ? ` (주소: 정의 행 ${natIp}, ${h0(u.task, dev, natIp)} — NAT 근거 ${nat.id}: "${cutS(nat.s).replace(/"/g, "'")}")` : dev ? ` (장비: ${devHow}${pw ? ', 암호: 원문 암호 칸·문장(통일 암호)' : ''})` : '';
    list.push({ text, src: `자동(tools/module_defs.js ${tpl}) — 채점 값 ${t.v}, 정의 모듈 ${e0.id} ${e0.title}: "${e0.sent.replace(/"/g, "'")}"${extra}`, unless: info.map(x => x.id), auto: true });
    tplCount[tpl] = (tplCount[tpl] || 0) + 1;
    samples.push({ user: `${u.id} ${u.title}`, v: t.v, text, def: `${e0.id} ${e0.title}`, sent: e0.sent, tpl, nat: nat ? `${nat.id}: ${cutS(nat.s)}` : '' });
  }
}
// T2n 주소가 구성표의 어디에 있는지(근거 표시용)
function h0(task, dev, ip) { const h = devs(task).find(x => [...(x.ip4 || []), ...(x.ip6 || [])].some(a => norm(a) === ip.toLowerCase())); return h ? `구성표 ${h.name}(${h.role})의 주소` : '구성표에 없는 주소(과제지 NAT 문장의 주소)'; }
const nAuto = Object.values(entries).reduce((a, l) => a + l.length, 0);
console.log(`정의 문장 ${nAuto}개(사용 모듈 ${Object.keys(entries).length}개) — 틀별 ${JSON.stringify(tplCount)} · 수동 필요 ${manual.length}건`);
if (arg('report')) fs.writeFileSync(arg('report'), JSON.stringify({ tplCount, manual, samples }, null, 1));
if (arg('list')) { const esc = x => String(x).replace(/\|/g, '\\|'); fs.writeFileSync(arg('list'), ['# 모듈 의존 값 정의 문장 (tools/module_defs.js 자동 생성)', '', `정의 문장 ${nAuto}개 — 틀별 ${JSON.stringify(tplCount)} · 수동 필요 ${manual.length}건`, '', '| 사용 모듈 | 틀 | 채점 값 | 문장 | 원문 근거(정의 모듈: 문장) | NAT 근거 |', '|---|---|---|---|---|---|', ...samples.map(x => `| ${esc(x.user)} | ${x.tpl} | ${esc(x.v)} | ${esc(x.text)} | ${esc(x.def)}: ${esc(x.sent)} | ${esc(x.nat)} |`), '', '## 수동 필요', '', '| 사용 모듈 | 종류 | 값 | 이유 | 정의 모듈 |', '|---|---|---|---|---|', ...manual.map(m => `| ${m.user} | ${m.k} | ${esc(m.v)} | ${esc(m.why)} | ${m.def.join(', ')} |`), ''].join('\n')); }
if (!process.argv.includes('--dry')) {
  const addr = {};
  for (const [k, list] of Object.entries(MG.addr || {})) { const keep = list.filter(e => !e.auto); if (keep.length) addr[k] = keep; } // 손으로 쓴 항목은 그대로
  for (const [k, list] of Object.entries(entries)) addr[k] = [...(addr[k] || []), ...list];
  MG.addr = addr;
  MG._addr = String(MG._addr || '').replace(/\s*\| auto:.*$/, '') + ' | auto: tools/module_defs.js가 만든 항목(unless = 정의 모듈 id — 그 모듈이 같이 뽑히면 붙이지 않음). 다시 만들 때 auto 항목만 바뀜';
  fs.writeFileSync(MGF, JSON.stringify(MG, null, 1));
  console.log('data/module_grading.json addr 갱신');
}
