// 풀이 폴더 읽기: 과제지·모범답안·채점스크립트·토폴로지 파일을 찾고, 과제지 요구사항(가.~)과 모범답안 절을 짝지어 JSON으로
//   node tools/vmlab/info.js <폴더> [--hosts A,B] [--plan <계획.json>]
//   → { dir, files{paper,answer,script,yaml,pkt}, section, reqs[], items[{n,key,title,grades[],steps[]}], base{steps[]}, extra[], answerSections, missing }
//   extra = 과제지 요구사항과 짝이 안 맞아 적용되지 않는 모범답안 절, missing = extra 수(0이 아니면 run.ps1이 "적용됨" 대신 빠진 절 수를 보여 줌)
//   짝짓기: 모범답안 "## 나. …" ↔ 과제지 "나." / "## 3. …" ↔ 과제지 3번째 요구사항 / "## 0. …"(기본 구성) = base(항상 적용)
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { parse, reqs } = require('./answer.js');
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
  if (s.key === '0') { base.steps.push(...s.steps.map(x => ({ ...x, sec: '0', title: s.title }))); continue; }
  if (/^[가-힣]$/.test(s.key)) it = items.find(x => x.key === s.key);
  else if (/^\d+$/.test(s.key)) it = items[+s.key - 1];
  if (!it && !R.length) { it = items.find(x => x.key === s.key); if (!it) { it = { n: items.length + 1, key: s.key, title: s.title, grades: [], steps: [] }; items.push(it); } } // 과제지 요구사항을 못 읽으면(번호 없는 과제지, 2021-4) 모범답안 절마다 하나씩
  if (!it) { extra.push({ key: s.key, title: s.title, steps: s.steps.length }); continue; }
  it.steps.push(...s.steps.map(x => ({ ...x, sec: it.key, title: it.title })));
  for (const g of s.grades) if (!it.grades.includes(g)) it.grades.push(g);
}
process.stdout.write(JSON.stringify({ dir, files, section, reqs: R, items, base, extra, answerSections: S.length, missing: extra.length }, null, 1));
