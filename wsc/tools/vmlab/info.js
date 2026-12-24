// 풀이 폴더 읽기: 과제지·모범답안·채점스크립트·토폴로지 파일을 찾고, 과제지 요구사항(가.~)과 모범답안 절을 짝지어 JSON으로
//   node tools/vmlab/info.js <폴더> [--hosts A,B] [--plan <계획.json>]
//   → { dir, files{paper,answer,script,yaml,pkt}, section, reqs[], items[{n,key,title,grades[],steps[]}], base{steps[]}, extra[], answerSections, missing }
//   extra = 과제지 요구사항과 짝이 안 맞아 적용되지 않는 모범답안 절, missing = extra 수(0이 아니면 run.ps1이 "적용됨" 대신 빠진 절 수를 보여 줌)
//   2과제는 모범답안의 "### 작업 순서" 표를 읽어 단계마다 ord(실제로 할 순서)를 준다 → run.ps1이 그 순서로 적용. 1·3과제도 순서 표가 있으면 그 순서(kvm.js와 같음), 4과제는 문서 순서 그대로
//   짝짓기: 모범답안 "## 나. …" ↔ 과제지 "나." / "## 3. …" ↔ 과제지 3번째 요구사항 / "## 0. …"(기본 구성) = base(항상 적용)
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { parse, reqs, forLab, nicTable } = require('./answer.js');
const pw = require('./config.js')().accounts.windows.password;
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')) || '.');

const all = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile());
const pick = (...res) => { for (const re of res) { const f = all.find(x => re.test(x)); if (f) return f; } return null; };
const files = {
  paper: pick(/^과제지.*\.md$/i, /^과제지.*\.pdf$/i, /과제지.*\.(md|pdf)$/i, /^(?!.*채점).*\.pdf$/i),
  answer: pick(/^모범답안.*\.md$/i, /모범답안.*\.md$/i, /answer.*\.md$/i),
  script: pick(/^채점스크립트.*\.txt$/i, /채점.*스크립트.*\.txt$/i),
  criteria: pick(/^채점기준표.*\.(md|pdf)$/i, /채점.*기준.*\.(md|pdf)$/i),
  yaml: pick(/\.ya?ml$/i),
  pkt: pick(/\.pk[at]$/i),
};
let text = '';
if (files.paper) {
  const p = path.join(dir, files.paper);
  text = /\.pdf$/i.test(p) ? execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', p, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 }) : fs.readFileSync(p, 'utf8');
}
const section = +((text.match(/제\s*([1-4])\s*과제/) || [])[1] || (/Linux Environments/i.test(text) ? 1 : /Windows Environments/i.test(text) ? 2 : /Network Environments/i.test(text) ? 3 : /Secret Challenge/i.test(text) ? 4 : 0));
const R = reqs(text);

// 장비 이름: --hosts > 계획.json > (없으면 모범답안 제목을 그대로 믿음)
let known = opt('hosts') ? opt('hosts').split(',').map(s => s.trim()).filter(Boolean) : null;
if (!known && opt('plan') && fs.existsSync(opt('plan'))) known = JSON.parse(fs.readFileSync(opt('plan'), 'utf8')).hosts.map(h => h.name);
// Packet Tracer 장비 이름에는 빈칸이 있을 수 있다(Wireless Router) → 지급 파일에서 그런 이름만 읽어 제목 해석에 쓴다
let spaced = [];
if (files.pkt && files.answer) try { spaced = require('./pka.js').names(path.join(dir, files.pkt)).filter(n => /\s/.test(n)); } catch { /* 못 열면 예전처럼 */ }
const S = files.answer ? parse(fs.readFileSync(path.join(dir, files.answer), 'utf8'), known, spaced) : [];

const items = R.map((r, i) => ({ n: i + 1, key: r.key, title: r.title, grades: [], steps: [] }));
const base = { steps: [], grades: [] }, extra = [];
for (const s of S) {
  let it = null;
  if (s.key === '0') { base.steps.push(...forLab(s.steps, pw).map(x => ({ ...x, sec: '0', title: s.title }))); continue; }
  if (/^확인 필요$/.test(s.title) && !s.steps.length) continue; // 생성기가 끝에 붙이는 메모 절
  if (/^[가-힣]$/.test(s.key)) it = items.find(x => x.key === s.key);
  else if (/^\d+$/.test(s.key)) it = items[+s.key - 1];
  if (!it && !R.length) { it = items.find(x => x.key === s.key); if (!it) { it = { n: items.length + 1, key: s.key, title: s.title, grades: [], steps: [] }; items.push(it); } } // 과제지 요구사항을 못 읽으면(번호 없는 과제지, 2021-4) 모범답안 절마다 하나씩
  if (!it && section === 1 && /^마무리/.test(s.title)) it = items[items.length - 1]; // 1과제 끝의 '마무리 — DHCP 클라이언트 주소 다시 받기'
  if (!it) { extra.push({ key: s.key, title: s.title, steps: s.steps.length }); continue; }
  it.steps.push(...forLab(s.steps, pw).map(x => ({ ...x, sec: it.key, title: it.title })));
  for (const g of s.grades) if (!it.grades.includes(g)) it.grades.push(g);
}
// 2과제 기본 구성: 컴퓨터 이름·고정 주소는 lab.ps1이 이미 넣었다 → 그 명령은 뺀다("장비 이름" 같은 자리 글자나 보기로 적은 다른 장비 주소가 그대로 실행되는 것도 막음).
//   답안 주소 표의 DNS는 명령으로 만들어 맨 앞에 넣는다. 다른 VM 안에 만드는 장비(New-VM)의 단계는 그 VM을 만든 다음으로 미룬다
const made = {}; // 장비 → 그 VM을 만드는 단계
if (section === 2) {
  for (const s of [...base.steps, ...items.flatMap(x => x.steps)]) if (s.type === 'ps' && /\bNew-VM\b/.test(s.text)) for (const h of known || []) if (h !== s.host && !made[h] && new RegExp(`(?<![\\w-])${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(s.text)) made[h] = s;
  const own = /^\s*(New-NetIPAddress\b(?!.*@)|Rename-Computer\b)/;
  base.steps = base.steps.map(s => s.type !== 'ps' ? s : { ...s, text: made[s.host]
    ? s.text.replace(/(Rename-Computer\s+(?:-NewName\s+)?)(["'<])[^"'>]*[가-힣][^"'>]*["'>]/g, `$1${s.host}`) // 안쪽 VM은 랩이 이름을 붙이지 않으므로 자리 글자만 채운다
    : s.text.split('\n').filter(l => !own.test(l)).join('\n').replace(/New-NetIPAddress @(\w+)/g, 'New-NetIPAddress @$1 -ErrorAction SilentlyContinue') }).filter(s => s.type !== 'ps' || s.text.split('\n').some(l => l.trim() && !/^\s*#/.test(l)));
  base.steps = base.steps.filter((s, i, a) => s.type !== 'reboot' || a.slice(0, i).some(x => x.host === s.host && x.type !== 'reboot'));
  const T = (files.answer ? Object.values(nicTable(fs.readFileSync(path.join(dir, files.answer), 'utf8'))) : []).filter(t => t.host && t.dns.length && !made[t.host] && (!known || known.includes(t.host)));
  const dns = [...new Set(T.map(t => t.host))].map(host => ({ host, type: 'ps', text: T.filter(t => t.host === host).map(t => `Set-DnsClientServerAddress -InterfaceAlias ${t.name} -ServerAddresses ${t.dns.join(',')}`).join('\n'), sec: '0', title: '기본 구성 — DNS(주소 표)', rank: -1 }));
  base.steps.unshift(...dns);
}
if (section === 2 && files.answer) { // 다른 절에 다시 적힌 이름·주소 명령 중 주소 표와 같은 것도 뺀다(이미 있는 주소·이름이라 오류가 난다. Hyper-V 가상 스위치 vEthernet의 주소는 그대로 둔다)
  const md = fs.readFileSync(path.join(dir, files.answer), 'utf8'), ips = nicTable(md);
  const own = (h, ip) => (ips[ip] && ips[ip].host === h) || md.split('\n').some(l => l.startsWith(`| ${h} |`) && l.split('|')[2].split('<br>').some(a => a.trim().split('/')[0] === ip));
  for (const x of items) for (const s of x.steps) if (s.type === 'ps' && s.host && !made[s.host]) s.text = s.text.split('\n').filter(l => { const m = l.match(/^\s*New-NetIPAddress\s+-InterfaceAlias\s+"?Ethernet ?\d+"?\s+-IPAddress\s+([\d.]+)/); return !(m && !/`\s*$/.test(l) && own(s.host, m[1])); }).join('\n').replace(/(Add-Computer\b.*?)\s-NewName\s+([\w-]+)/g, (a, b, n) => n === s.host ? b : a);
}
const flat = [...base.steps, ...items.flatMap(x => x.steps)];
if (section === 2 && flat.some(s => s.rank >= 0)) flat.map((s, k) => [s, k]).sort((a, b) => a[0].rank - b[0].rank || a[1] - b[1]).forEach(([s], k) => { s.ord = k; });
for (const h in made) { const at = flat.find(s => s.host === made[h].host && s.text === made[h].text); if (at && at.ord >= 0) for (const s of flat) if (s.host === h && s.ord < at.ord) s.ord = at.ord + (s.ord + 1) / 1e4; }
// 절 첫머리의 "이 조합에서 달라지는 점" 명령(note)은 작업 순서 표에 없다 → 그 요구사항의 첫 단계 앞으로, 도메인 가입은 그 장비의 첫 작업 앞으로(포리스트를 만든 뒤)
if (section === 2) {
  for (const s of flat) if (s.ord >= 0) s.ord++; // 맨 앞에도 끼울 자리
  const all = flat.filter(s => s.ord >= 0), fo = all.filter(s => /^\s*Install-ADDSForest\b/m.test(s.text || '')).map(s => s.ord)[0];
  const floor = fo >= 0 ? fo + 1.5 : 0; let k = 0;
  // 다른 장비가 먼저 원격으로 접속하는 것도 '첫 작업'이다(2020-2: DC1이 WEB으로 인증서를 보냄 — 가입 전이면 New-PSSession이 이름을 못 찾는다)
  const remote = (t, h) => t.type === 'ps' && new RegExp('(?:New-PSSession|Invoke-Command)(?:\\s+-ComputerName)?\\s+' + h + '\\b', 'i').test(t.text || '');
  for (const x of items) {
    const N = x.steps.filter(s => s.note && s.ord >= 0); if (!N.length) continue;
    const sec0 = Math.min(...x.steps.filter(s => !s.note).map(s => s.ord), Math.min(...N.map(s => s.ord)));
    for (const s of N) {
      const at = s.type === 'reboot' ? null : /^\s*Add-Computer\b/m.test(s.text || '') ? Math.min(...all.filter(t => (t.host === s.host || remote(t, s.host)) && !t.note && t.sec !== '0' && t.ord > floor).map(t => t.ord), N[0].ord) : sec0;
      if (at !== null) s.to = Math.max(at - 0.4, floor);
      else { const p = N[N.indexOf(s) - 1]; s.to = p ? p.to : s.ord; }
      s.to += ++k * 1e-3;
    }
  }
  for (const s of all) if (s.to >= 0) { s.ord = s.to; delete s.to; }
}
// 도메인 인증서 요청(Get-Certificate -Template)이 그 장비의 도메인 가입보다 앞이면 가입(과 그 뒤 다시 시작) 바로 뒤로 옮긴다 — 템플릿 등록은 도메인 컴퓨터만 된다(2022-2 HYPER-V)
if (section === 2) {
  const all = flat.filter(s => s.ord >= 0), join = s => /^\s*Add-Computer\b[^\n]*-DomainName\b/m.test(s.text || ''); let k = 0;
  for (const s of all) {
    if (s.type !== 'ps' || !/\bGet-Certificate\b[^\n]*-Template\b/.test(s.text || '') || all.some(t => t.host === s.host && t.ord < s.ord && join(t))) continue;
    const j = all.filter(t => t.host === s.host && t.ord > s.ord && join(t)).sort((a, b) => a.ord - b.ord)[0]; if (!j) continue;
    const rb = all.filter(t => t.host === s.host && t.type === 'reboot' && t.ord > j.ord).sort((a, b) => a.ord - b.ord)[0];
    s.ord = (rb && !all.some(t => t.host === s.host && t.ord > j.ord && t.ord < rb.ord && t.type !== 'reboot') ? rb : j).ord + 0.01 + ++k * 1e-4;
  }
}
// 역할 설치와 승격(Install-ADDS…)이 다른 단계에 있고 그 사이에 다시 시작이 없으면 승격 바로 앞에 넣는다(이유는 answer.js forLab)
if (section === 2) {
  const wait = new Set(), seq = flat.some(s => s.ord >= 0) ? [...flat].sort((a, b) => a.ord - b.ord) : flat;
  for (const s of seq) {
    if (s.type === 'reboot') wait.delete(s.host);
    if (s.type !== 'ps') continue;
    if (wait.has(s.host) && /^\s*Install-ADDS(Forest|Domain)/m.test(s.text)) {
      const r = { ...s, type: 'reboot', ...(s.ord >= 0 ? { ord: s.ord - 0.5 } : {}) }; delete r.text;
      for (const l of [base.steps, ...items.map(x => x.steps)]) if (l.includes(s)) l.splice(l.indexOf(s), 0, r);
      wait.delete(s.host);
    }
    if (/\bInstall-WindowsFeature\b/.test(s.text)) wait.add(s.host);
  }
}
// 1과제: 학교 서버 랩(kvm.js)과 같은 규칙 — 대화 창·장치가 없는 명령을 같은 결과가 나게 고치고, 끝의 reboot는 재부팅 단계로 나누고, 답안의 작업 순서대로
if (section === 1) {
  const { labSh, splitReboot } = require('./kvm.js');
  const fix = l => l.flatMap(s => s.type !== 'sh' ? [s] : splitReboot(s).map(x => x.type === 'sh' ? { ...x, text: labSh(x.text) } : { ...s, type: 'reboot', text: undefined }));
  base.steps = fix(base.steps); for (const x of items) x.steps = fix(x.steps);
  const all = [...base.steps, ...items.flatMap(x => x.steps)];
  if (all.some(s => s.rank > 0)) all.map((s, k) => [s, k]).sort((a, b) => (a[0].rank || 0) - (b[0].rank || 0) || a[1] - b[1]).forEach(([s], k) => { s.ord = k; });
}
// 3과제: 네트워크 장비와 서버·PC 단계를 답안의 작업 순서대로 섞는다(인증 기관 서버를 먼저 만들고 라우터가 인증서를 받는 식) — cml.js apply --plan
if (section === 3 && flat.some(s => s.rank > 0)) flat.map((s, k) => [s, k]).sort((a, b) => (a[0].rank || 0) - (b[0].rank || 0) || a[1] - b[1]).forEach(([s], k) => { s.ord = k; });
for (const l of [base.steps, ...items.map(x => x.steps)]) for (const s of l) { delete s.rank; delete s.note; }
process.stdout.write(JSON.stringify({ dir, files, section, reqs: R, items, base, extra, answerSections: S.length, missing: extra.length }, null, 1));
