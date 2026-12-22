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
'use strict';
const fs = require('fs');
const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const hi = args.indexOf('--hosts');
const known = hi >= 0 ? args[hi + 1].split(',').map(s => s.trim()).filter(Boolean) : null;

// spaced = 빈칸이 든 장비 이름(Packet Tracer "Wireless Router" 등) — 제목에서 통째로 먼저 찾는다
function parse(md, known, spaced) {
  const lines = md.replace(/\r/g, '').split('\n');
  const sections = []; let sec = null, hosts = [], pendingPath = null;
  const isHost = t => !known || known.some(k => k.toLowerCase() === t.toLowerCase());
  const canon = t => (known && known.find(k => k.toLowerCase() === t.toLowerCase())) || t;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if ((m = l.match(/^##\s+(.+?)\s*$/)) && !/^###/.test(l)) {
      const title = m[1].replace(/\s*(\[\d+\]\s*)+$/, '').trim();
      const grades = [...m[1].matchAll(/\[(\d+)\]/g)].map(x => +x[1]);
      const km = title.match(/^([가-힣]|\d+)(?:-(\d+))?[.)]/);
      const key = km ? km[1] : String(sections.length + 1);
      sec = { key, title, grades, steps: [] };
      if (km && km[2]) sec.sub = km[2]; sections.push(sec); hosts = []; pendingPath = null; continue;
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
      if (hs.length) hosts = hs; else if (/^####/.test(l)) hosts = []; // 장비 아닌 #### 제목이면 장비 지정 해제
      pendingPath = null; continue;
    }
    if (/^@reboot\b/.test(l.trim())) { for (const h of hosts) sec.steps.push({ host: h, type: 'reboot' }); continue; }
    if ((m = l.match(/^>\s*수동\s*:\s*(.+)$/))) { sec.steps.push({ host: hosts.join(',') || null, type: 'manual', text: m[1].trim() }); continue; }
    if ((m = l.match(/^`([^`\s]+)`\s*$/)) && /[\/\\]/.test(m[1])) { pendingPath = m[1]; continue; }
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
        if (!hosts.length) sec.steps.push({ host: null, type: 'manual', text: `장비가 지정되지 않은 ${type} 블록 — 제목에 장비 이름을 넣으세요` });
        for (const h of hosts) sec.steps.push(type === 'file' ? { host: h, type, path: pendingPath, text: text + '\n' } : { host: h, type, text });
      }
      pendingPath = null; continue;
    }
    if (l.trim() && !/^\s*[-*]|^\s*$/.test(l)) { /* 설명 문장 — 무시 */ }
  }
  return sections;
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
    const m = l.match(/^\s*(?:#{2,4}\s*)?([가-힣])\.\s*(.+?)\s*$/);
    if (m && m[2].length < 60 && !/[다요]\.$/.test(m[2])) out.push({ key: m[1], title: `${m[1]}. ${m[2].replace(/\s*\(\s*\d+\s*점\s*\)\s*$/, '')}${grp ? ` (${grp})` : ''}` });
  }
  return out;
}
module.exports = { parse, reqs };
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
