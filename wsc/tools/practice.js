#!/usr/bin/env node
// 학습용 실습 과제 생성 (CLI) — 로직은 tools/practice-core.js (생성기 화면 "학습용 실습" 탭과 같음)
//   node tools/practice.js --list [--section N]                  주제 목록
//   node tools/practice.js --section 1 --topics nat,dns [--vms 3] [--no-pdf]
//     → tasks/<N>과제/P-<주제>[-v<VM수>]/ 과제지·채점기준표(md+PDF)·채점스크립트.txt·모범답안.md·출처.md·토폴로지.svg/.json(+3과제 토폴로지.yaml)
//   주제 이름은 접두어(l-/w-/c-) 없이 써도 됨. 풀이 랩: 그 폴더의 과제풀이(run.ps1 -Dir <폴더>)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const PR = require('./practice-core');
const ROOT = path.resolve(__dirname, '..');
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = k => process.argv.includes('--' + k);

if (has('list')) {
  for (const s of arg('section') ? [+arg('section')] : [1, 2, 3]) {
    console.log(`\n[${s}과제 — ${PR.LAB[s].name}]`);
    for (const t of PR.list(s)) console.log(`  ${t.id.padEnd(16)} ${t.title.padEnd(22)} ${t.lv} ${String(t.min).padStart(3)}분${t.deps.length ? '  (먼저: ' + t.deps.join(', ') + ')' : ''}`);
  }
  process.exit(0);
}
const section = +(arg('section') || 0);
if (!section || !arg('topics')) { console.error('usage: node tools/practice.js --section N --topics a,b [--vms N] [--no-pdf]  |  --list'); process.exit(1); }
const pre = { 1: 'l-', 2: 'w-', 3: 'c-' }[section];
const topics = arg('topics').split(',').map(s => s.trim()).filter(Boolean).map(s => PR.T[s] ? s : pre + s);
const bad = topics.filter(t => !PR.T[t] || PR.T[t].sec !== section);
if (bad.length) { console.error('모르는 주제:', bad.join(', '), '— node tools/practice.js --list'); process.exit(1); }
const pk = PR.build({ section, topics, vmCount: +arg('vms') || 0 });
const dir = path.join(ROOT, 'tasks', `${section}과제`, pk.slug);
fs.mkdirSync(dir, { recursive: true });
const w = (n, c) => fs.writeFileSync(path.join(dir, n), c, 'utf8');
w('과제지.md', pk.taskMd); w('채점기준표.md', pk.gradeMd); w('채점스크립트.txt', pk.scriptTxt); w('모범답안.md', pk.answerMd); w('출처.md', pk.sourceMd);
w('토폴로지.svg', pk.svg); w('토폴로지.json', pk.topoJson);
if (pk.yaml) w('토폴로지.yaml', pk.yaml);
console.log(`실습 패키지: ${path.relative(ROOT, dir)}  (주제 ${pk.topics.length}개, 장비 ${pk.hosts.join(', ')}, ${pk.total}점, 경기시간 ${pk.time})`);
if (!has('no-pdf')) {
  const { execFileSync } = require('child_process');
  const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
  for (const [n, html, k] of [['과제지', pk.taskHtml, 'task'], ['채점기준표', pk.gradeHtml, 'grade']]) {
    const tmp = path.join(os.tmpdir(), `wsc_prac_${process.pid}_${k}.html`); fs.writeFileSync(tmp, html, 'utf8'); // 파일 URL에 한글이 들어가면 Edge가 못 연다
    try { execFileSync(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(os.tmpdir(), 'wsc_render_profile'), '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=8000', `--print-to-pdf=${path.join(dir, n + '.pdf')}`, 'file:///' + tmp.replace(/\\/g, '/')], { stdio: 'pipe', timeout: 120000 }); } catch (e) { console.error('  Edge 오류:', String(e.stderr || e.message).slice(0, 200)); }
    fs.unlinkSync(tmp);
    console.log(' ', n + '.pdf', fs.existsSync(path.join(dir, n + '.pdf')) ? '생성' : '실패 (PowerShell에서 다시 실행)');
  }
}
