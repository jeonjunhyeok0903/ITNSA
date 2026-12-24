// 모범답안.md → 요구사항(절)별 · 장비별 실행 단계 JSON
//   node tools/vmlab/answer.js <모범답안.md> [--hosts A,B,C]
// 형식 (templates/모범답안.md 참고)
//   ## 나. DNS 구성  [2] [3]      요구사항 절 (key = "나", 채점 번호 = 2,3). "## 0." 처럼 숫자로 시작하면 key = "0"
//   ## 가-1. DNS — 기본 구성 [1]   복합 과제(tools/compose.js) 형식 — key = "가", sub = "1"(과제지 "가."의 1번째 하위 절). 같은 key 절은 한 요구사항으로 묶임
//   제목에서 key를 못 읽으면 key = 절 순번(문자열) — 예전과 같음
//   #### SRV1, SRV2 (설명)         장비 지정 — 첫머리의 장비 이름(쉼표·가운뎃점·공백 구분)이 --hosts 에 있으면 그 장비
//   ```bash / ```sh               Linux에서 실행        ```powershell / ```ps1   Windows에서 실행
//   ```ios / ```cisco             Cisco 설정 모드 명령(3·4과제)
//   ```pt                        Packet Tracer PC·서버 화면 설정(4과제, 명령은 pka.js 머리말)
//   `/etc/x.conf` (한 줄) + ``` (언어 없음)   그 파일을 이 내용으로 씀
//   @reboot (한 줄)               이 장비 재부팅 후 다음 단계
//   > 수동: ...                   자동으로 못 하는 단계 (목록으로 알려 줌)
//   ### 작업 순서 표의 마지막 칸 "2025-2 §4" / `2024-2 §14 "클라이언트 가입"` + 절 제목 "(출처 2025-2 §4)" → 단계마다 rank(몇 번째로 할지)
'use strict';
const fs = require('fs');
const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const hi = args.indexOf('--hosts');
const known = hi >= 0 ? args[hi + 1].split(',').map(s => s.trim()).filter(Boolean) : null;

// spaced = 빈칸이 든 장비 이름(Packet Tracer "Wireless Router" 등) — 제목에서 통째로 먼저 찾는다
function parse(md, known, spaced) {
  const lines = md.replace(/\r/g, '').split('\n');
  const sections = []; let sec = null, hosts = [], pendingPath = null, append = false;
  const order = []; let src = null, heads = []; // 작업 순서 표의 줄, 지금 절의 출처와 그 아래 제목들
  const WIN = '*windows'; let at = '', near = null, only = false;
  const isHost = t => !known || known.some(k => k.toLowerCase() === t.toLowerCase());
  const canon = t => (known && known.find(k => k.toLowerCase() === t.toLowerCase())) || t;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (!sec && (m = l.match(/^\|\s*\d+\s*\|.*\|\s*(\d{4}-\d(?:-\S+)? §\S+?)(?:\s+"([^"|]+)")?\s*\|\s*$/))) { order.push({ src: m[1], sub: m[2] || null, base: /\|\s*0\. 기본 구성/.test(l) }); continue; }
    if ((m = l.match(/^(#{2,6})\s+(.+?)\s*$/))) {
      const s = m[2].match(/\(출처 (\d{4}-\d\S* §[^\s)]+)\)$/), n = m[1].length;
      if (s || /\(기본 구성 뒤\)$/.test(m[2])) { src = { at: s ? s[1] : '@after-base', n }; heads = []; } else if (src && n <= src.n) { src = null; heads = []; } else { heads = heads.filter(h => h.n < n); heads.push({ n, t: m[2] }); }
    }
    if ((m = l.match(/^##\s+(.+?)\s*$/)) && !/^###/.test(l)) {
      const title = m[1].replace(/\s*(\[\d+\]\s*)+$/, '').trim();
      const grades = [...m[1].matchAll(/\[(\d+)\]/g)].map(x => +x[1]);
      const km = title.match(/^([가-힣]|\d+)(?:-(\d+))?[.)]/);
      const key = km ? km[1] : String(sections.length + 1);
      sec = { key, title, grades, steps: [] };
      if (km && km[2]) sec.sub = km[2]; sections.push(sec); hosts = []; at = title; near = null; pendingPath = null; continue;
    }
    if (!sec) continue;
    if ((m = l.match(/^#{3,6}\s+(.+)$/))) {
      // "#### SRV1, SRV2 (설명)" / "#### SRV1 · SRV2 — 설명" → 앞쪽에서 장비 이름만
      const head = m[1].replace(/\s*\[\d+\].*$/, '').split(/[(—–:]/)[0];
      const sp = [...(spaced || [])].sort((x, y) => y.length - x.length), keep = [];
      const h2 = sp.reduce((s, n) => s.replace(new RegExp(`(^|[,·/]\\s*)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s*([,·/]|$))`, 'gi'), (x, p) => `${p}\u0001${keep.push(n) - 1}`), head);
      const toks = h2.split(/[,·/]|\s+/).map(s => s.trim()).filter(Boolean);
      // "공통 기본 설정 — 모든 Linux 호스트"처럼 장비 이름 대신 전체를 가리키는 제목("SERVER를 뺀 모든 장비"의 SERVER는 뺌)
      if (known && /모든\s*(Linux\s*|리눅스\s*)?(호스트|장비)/i.test(m[1]) && !toks.some(t => t[0] === '\u0001' || isHost(t))) {
        const ex = ((/^(.+?)\s*(?:을|를)\s*(?:뺀|제외한)\s*모든/.exec(m[1]) || [])[1] || '').split(/[,·\/\s]+/).map(x => x.toLowerCase());
        toks.splice(0, toks.length, ...known.filter(k => !ex.includes(k.toLowerCase())));
      }
      const hs = []; for (const t of toks) { if (t[0] === '\u0001') hs.push(keep[+t.slice(1)]); else if (isHost(t)) hs.push(canon(t)); else if (hs.length) break; }
      if (hs.length) hosts = hs; else if (/모든 Windows (호스트|장비)/.test(m[1])) hosts = [WIN]; else if (/^####/.test(l)) hosts = []; // 장비 아닌 #### 제목이면 장비 지정 해제
      at = m[1]; near = null; pendingPath = null; continue;
    }
    const push = s => { if (order.length) { s.rank = rankOf(order, src && src.at, heads, sec); if (!src && sec.key !== '0') s.note = true; } sec.steps.push(s); };
    // 장비 제목이 없는 절에서 명령 바로 위에 적은 장비: `CLI` — BR-R 먼저 → 그 블록 하나에만
    //   `CLI` — 장비 한 줄만이면(뒤에 다른 글 없이) 장비 제목 아래여도 그 블록은 그 장비에서(예: LA-Router 절 안에서 WEB-SRV가 파일을 보내는 명령)
    if ((m = l.match(/^`CLI`\s*[—–-]\s*([\w.-]+)(\s*)$/))) { near = known && isHost(m[1]) ? canon(m[1]) : null; only = !!near; continue; }
    if ((m = l.match(/^`CLI`\s*[—–-]\s*([\w.-]+)/))) { near = known && isHost(m[1]) ? canon(m[1]) : null; only = false; continue; }
    if (/^@reboot\b/.test(l.trim())) { for (const h of hosts) push({ host: h, type: 'reboot' }); continue; }
    if ((m = l.match(/^>\s*수동\s*:\s*(.+)$/))) { push({ host: hosts.join(',') || null, type: 'manual', text: m[1].trim() }); continue; }
    if ((m = l.match(/^`([^`\s]+)`\s*$/)) && /[\/\\]/.test(m[1])) { pendingPath = m[1]; append = false; continue; }
    // 설명 문장 속 경로: "… `/etc/wireguard/wg0.conf`를 열어 아래처럼 쓴다" · "`/etc/postfix/master.cf` 맨 아래에 추가한다(붙인다)" · "`/etc/…/default` (파일 전체)"
    if ((m = l.match(/`(\/[^`\s]+|[A-Z]:\\[^`\s]+)`.*?(아래처럼 쓴다|파일 전체|메모장으로 만들|맨 (?:아래|끝)에 (?:추가|붙))/))) { pendingPath = m[1]; append = /^맨/.test(m[2]); continue; }
    if ((m = l.match(/^```\s*([\w-]*)\s*$/))) {
      const lang = m[1].toLowerCase(); const body = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      const text = body.join('\n');
      let type = null;
      if (/^(bash|sh|shell)$/.test(lang)) type = 'sh';
      else if (/^(powershell|ps1|ps|pwsh)$/.test(lang)) type = 'ps';
      else if (/^(ios|cisco)$/.test(lang)) type = 'ios';
      else if (lang === 'pt') type = 'pt';
      else if (!lang && pendingPath) type = 'file';
      if (type) {
        const to = only && near ? [near] : hosts.length ? hosts : near ? [near] : []; near = null; only = false;
        if (!to.length) push({ host: null, type: 'manual', text: `장비가 지정되지 않은 ${type} 블록 — 제목에 장비 이름을 넣으세요("${at}" 아래 첫 줄: ${(body.find(x => x.trim() && !/^\s*#/.test(x)) || '').trim().slice(0, 60)})` });
        for (const h of to) push(type !== 'file' ? { host: h, type, text } : append ? { host: h, type: 'sh', text: `cat >> ${pendingPath} <<'WSCEOF'\n${text}\nWSCEOF` } : { host: h, type, path: pendingPath, text: text + '\n' });
      }
      pendingPath = null; continue;
    }
    if (l.trim() && !/^\s*[-*]|^\s*$/.test(l)) { /* 설명 문장 — 무시 */ }
  }
  // "모든 Windows 호스트" 제목의 블록 → sh·/경로 파일 단계가 없는(= Linux가 아닌) 장비마다 하나씩
  const nix = new Set(sections.flatMap(s => s.steps).filter(s => s.type === 'sh' || (s.type === 'file' && s.path[0] === '/')).map(s => s.host));
  for (const s of sections) s.steps = s.steps.flatMap(x => x.host !== WIN ? [x] : known ? known.filter(k => !nix.has(k)).map(host => ({ ...x, host })) : [{ ...x, host: null, type: 'manual', text: '모든 Windows 장비: ' + x.text }]);
  return sections;
}
// 작업 순서 표에서 몇 번째인지. 소제목까지 적힌 줄이 먼저, 표에 없는 절은 맨 뒤(기본 구성은 맨 앞)
function rankOf(order, at, heads, sec) {
  if (at === '@after-base') return order.filter(o => o.base).length - 0.5; // 기본 구성 절을 모두 한 뒤, 요구사항 앞
  if (!at) return sec.key === '0' ? -1 : sec.steps.length ? sec.steps[sec.steps.length - 1].rank : order.length;
  const k = order.findIndex(o => o.src === at && o.sub && heads.some(h => h.t.startsWith(o.sub)));
  if (k >= 0) return k;
  const j = order.findIndex(o => o.src === at && !o.sub); return j >= 0 ? j : order.length;
}
// 사람이 칠 때는 되지만 랩 도구(vmrun)로 돌리면 끝없이 기다리는 PowerShell 고치기
//   - 스스로 다시 시작하는 명령(-Restart, Restart-Computer, Install-ADDS…): vmrun이 끝났다는 답을 못 받는다 → 다시 시작은 빼고 따로 'reboot' 단계로
//     다시 시작 뒤에 이어지는 명령은 켜진 다음에 실행한다
//   - 암호 창(Get-Credential, -Credential 도메인\계정): 누를 사람이 없다 → pw가 있으면 그 암호로 만든 자격 증명으로
function forLab(steps, pw) {
  const out = [];
  const reboot = s => { const l = out[out.length - 1]; if (l && l.type === 'reboot' && l.host === s.host) return; const r = { ...s, type: 'reboot' }; delete r.text; delete r.path; out.push(r); };
  const cred = u => `(New-Object PSCredential('${u}', (ConvertTo-SecureString '${pw}' -AsPlainText -Force)))`;
  for (const s of steps) {
    if (s.type === 'reboot') { reboot(s); continue; }
    if (s.type !== 'ps') { out.push(s); continue; }
    let part = [], depth = 0, here = false, late = false;
    const flush = () => { if (part.some(x => x.trim() && !/^\s*#/.test(x))) out.push({ ...s, text: part.join('\n') }); part = []; };
    const L = s.text.replace(/\r/g, '').split('\n');
    for (let i = 0; i < L.length; i++) {
      if (here) { part.push(L[i]); if (/^['"]@/.test(L[i])) here = false; continue; }
      if (/^\s*#/.test(L[i])) { part.push(L[i]); continue; }
      let t = L[i]; while (/`\s*$/.test(t.split('\n').pop()) && i + 1 < L.length) t += '\n' + L[++i]; // 줄 끝 ` = 한 명령
      if (/@['"]\s*$/.test(t)) here = true;
      if (pw) t = t.replace(/\(?Get-Credential\s+['"]?([\w.-]+\\[\w.-]+)['"]?\)?/g, (x, u) => cred(u)).replace(/(-Credential\s+)['"]?([\w.-]+\\[\w.-]+)['"]?(?=\s|$)/g, (x, a, u) => a + cred(u));
      // 전화 접속 창(rasphone -d 이름   # 도메인\사용자 / 암호 …)도 누를 사람이 없다 → 같은 자격 증명을 저장하는 도우미를 그 자리에서 실행
      const dial = /^\s*rasphone\s+-d\s+['"]?([\w.-]+)['"]?\s*#\s*([\w.-]+\\[\w.-]+)\s*\/\s*(\S+)/.exec(t);
      if (dial) t = '& {\n' + fs.readFileSync(require('path').join(__dirname, 'vpn-save.ps1'), 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, '') + `\n} '${dial[1]}' '${dial[2]}' '${dial[3]}'`;
      const away = /-ComputerName\b|-VMName\b|\bInvoke-Command\b/.test(t); // 다른 장비를 다시 시작하는 것은 그대로
      let again = false;
      if (!away && /^\s*Restart-Computer\b/.test(t)) { if (depth) late = true; else { flush(); reboot(s); } continue; }
      if (!away && /\b(Add-Computer|Rename-Computer|(Install|Add)-WindowsFeature)\b/.test(t) && /\s-Restart\b/.test(t)) { t = t.replace(/\s-Restart\b(:\$true)?/g, ''); again = true; }
      if (!away && /\bInstall-ADDS(Forest|DomainController|Domain)\b/.test(t) && !/-NoRebootOnCompletion\b/.test(t)) { t = t.replace(/\bInstall-ADDS(Forest|DomainController|Domain)\b/, '$& -NoRebootOnCompletion'); again = true; }
      // WS2025: 역할을 설치하고 다시 시작하지 않으면 승격이 "역할 변경이 진행 중이거나…" 오류로 막힌다 → 설치와 승격 사이에 다시 시작(앞에 만든 변수가 있으면 끊지 않음)
      if (!away && !depth && /\bInstall-WindowsFeature\b/.test(t) && !part.some(x => /^\s*\$/.test(x)) && L.slice(i + 1).some(x => /^\s*Install-ADDS(Forest|Domain)/.test(x))) again = true;
      part.push(t); if (!here) depth = Math.max(0, depth + (t.match(/\{/g) || []).length - (t.match(/\}/g) || []).length);
      if (again) { if (depth) late = true; else { flush(); reboot(s); } }
    }
    flush(); if (late) reboot(s);
  }
  return out;
}
// 모범답안의 주소 표(| 장비 | 어댑터 | IP | 게이트웨이 | DNS |) → { IP: { host, name: 'Ethernet0', gw: 주소|null, dns: [주소] } }. 게이트웨이·DNS가 "없음"이면 null·[], "〃" = 윗줄과 같음
//   표가 없으면 명령에서 읽는다: Ethernet0 = '새 이름|IP|게이트웨이|DNS' (2021-2), New-NetIPAddress -InterfaceAlias Ethernet0 -IPAddress …(이름만)
const IP = /(?<![\d.])\d+\.\d+\.\d+\.\d+(?![\d.])/g;
function nicTable(md) {
  const out = {}; let on = false, up = [];
  for (const l of md.replace(/\r/g, '').split('\n')) {
    if (!/^\|/.test(l)) { on = false; continue; }
    const c = l.split('|').slice(1, -1).map(s => s.trim());
    if (/^장비/.test(c[0]) && c[1] === '어댑터' && /^IP/.test(c[2] || '')) { on = true; up = []; continue; }
    if (!on || /^[-: ]+$/.test(c[0])) continue;
    for (const k of [3, 4]) if (c[k] === '〃') c[k] = up[k];
    up = c;
    const ip = (c[2].match(IP) || [])[0]; if (!ip || !/^Ethernet ?\d+$/.test(c[1])) continue;
    out[ip] = { host: c[0], name: c[1], gw: ((c[3] || '').match(IP) || [null])[0], dns: (c[4] || '').replace(/\(.*?\)/g, '').match(IP) || [] };
  }
  for (const m of md.matchAll(/\b(Ethernet\d+)\s*=\s*'[^'|]*\|([\d.]+)\|([\d.]*)\|([\d.]*)'/g)) out[m[2]] = out[m[2]] || { name: m[1], gw: m[3] || null, dns: m[4] ? [m[4]] : [] };
  for (const m of md.matchAll(/-InterfaceAlias\s+"?(Ethernet\d+)"?\s+-IPAddress\s+([\d.]+)/g)) out[m[2]] = out[m[2]] || { name: m[1] };
  return out;
}
// 과제지(md 또는 pdftotext 결과)의 "2. 과제 요구사항" 아래 가.~하. 제목 목록
function reqs(text) {
  const t = text.replace(/\r/g, '');
  const s = t.search(/^\s*#*\s*2\.\s*과제\s*요구\s*사항/m); if (s < 0) return [];
  const rest = t.slice(s).split('\n').slice(1);
  const out = []; let grp = '';
  for (const l of rest) {
    if (/^\s*#*\s*3\.\s*(부록|과제\s*부록)/.test(l)) break;
    // 장비별로 묶인 과제지(### A. fw.worldskills.org / #### 가. …) → 제목 뒤에 장비 이름(같은 "가. DNS 서비스"가 여러 번 나와도 구분)
    const g = l.match(/^\s*(?:#{2,4}\s*)?[A-Z]\.\s+(\S+)/); if (g) { grp = g[1].split('.')[0]; continue; }
    // 제목(###) 끝의 장비 목록은 길이에서 뺀다 — "라. Spanning Tree Protocol (DS1, … AS4)"를 놓치면 그 뒤 답안 절이 모두 한 칸씩 밀린다. '하.' 다음은 15.부터 숫자로 이어진다(3과제)
    const num = out.length >= 14 && l.match(/^\s*#{3,4}\s+(\d{2})\.\s*(.+?)\s*$/);
    const m = l.match(/^\s*(?:#{2,4}\s*)?([가-힣])\.\s*(.+?)\s*$/) || (num && +num[1] === out.length + 1 ? num : null);
    if (m && (/^\s*#/.test(l) ? m[2].replace(/\s*\([^()]*\)$/, '') : m[2]).length < 60 && !/[다요]\.$/.test(m[2])) out.push({ key: m[1], title: `${m[1]}. ${m[2].replace(/\s*\(\s*\d+\s*점\s*\)\s*$/, '')}${grp ? ` (${grp})` : ''}` });
  }
  return out;
}
module.exports = { parse, reqs, forLab, nicTable };
if (require.main === module && args[0] === '--reqs') {
  const f = args[1]; let text;
  if (/\.pdf$/i.test(f)) text = require('child_process').execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  else text = fs.readFileSync(f, 'utf8');
  process.stdout.write(JSON.stringify(reqs(text), null, 1)); process.exit(0);
}
if (require.main === module) {
  if (!file) { console.error('usage: answer.js <모범답안.md> [--hosts A,B]'); process.exit(1); }
  process.stdout.write(JSON.stringify(parse(fs.readFileSync(file, 'utf8'), known), null, 1));
}
