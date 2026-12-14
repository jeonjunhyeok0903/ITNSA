// 모듈을 직접 골라 출제 패키지 만들기 (랜덤 대신) — random_task.js --package와 같은 출력
//   node tools/pick_package.js --section 1 --ids 2025-1-m01,2025-1-m07,... --dir tasks/1과제/02-xxx [--no-pdf]
//   → <dir>/ 과제지.md·채점기준표.md·채점스크립트.txt·출처.md·모범답안.md(초안)·토폴로지.svg/json (+PDF)
//   --hosts fw,int-srv,...  = 구성도·구성표에 남길 장비만 (없으면 자동)
//   --edits <json> = {"모듈ID": [["바꿀 글","새 글"], ...]} 정합성에 필요한 최소 문구 수정(표 셀 포함) — 출처.md에 직접 기록할 것
//   모듈 순서 = --ids 순서(과제지 가.나.다. 순서). 결과는 초안 — 손보고 /wsc-create 절차대로 확정
'use strict';
const fs = require('fs'), path = require('path');
const G = require('./gen-core'), P = require('./package-core');
const ROOT = path.resolve(__dirname, '..');
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = k => process.argv.includes('--' + k);
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const all = G.prepare(rd('modules.json'));
const ids = (arg('ids') || '').split(',').map(s => s.trim()).filter(Boolean);
const picks = ids.map(id => { const m = all.find(x => x.id === id); if (!m) { console.error('모듈 없음:', id); process.exit(1); } return m; });
const edits = arg('edits') ? JSON.parse(fs.readFileSync(arg('edits'), 'utf8')) : {};
for (const p of picks) for (const [a, b] of edits[p.id] || []) {
  const n0 = JSON.stringify(p).split(a).length - 1; if (!n0) console.error('  ⚠ 수정 대상 없음:', p.id, a);
  p.text = p.text.split(a).join(b); p.title = p.title.split(a).join(b);
  if (p.tables) p.tables = JSON.parse(JSON.stringify(p.tables).split(JSON.stringify(a).slice(1, -1)).join(JSON.stringify(b).slice(1, -1)));
}
const section = +(arg('section') || picks[0].section || 1);
const dir = path.resolve(ROOT, arg('dir') || `tasks/${section}과제/P-${Date.now()}`);
const res = { seed: path.basename(dir), section, years: [...new Set(picks.map(p => p.year))], count: picks.length, poolSize: picks.length, availableCats: [], picks, estPointsEach: 30 / picks.length, total: 30, only: arg('hosts') ? arg('hosts').split(',') : null };
const topoImages = {}; const td = path.join(ROOT, 'data/topo');
if (fs.existsSync(td)) for (const f of fs.readdirSync(td)) if (/\.jpe?g$/i.test(f)) topoImages[f.replace(/\.\w+$/, '')] = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(td, f)).toString('base64');
const pk = P.buildPackage(res, { grading: rd('grading.json'), hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: fs.existsSync(path.join(ROOT, 'data/solutions.json')) ? rd('solutions.json') : null, topoImages });
fs.mkdirSync(dir, { recursive: true });
const w = (n, c) => fs.writeFileSync(path.join(dir, n), c, 'utf8');
w('레시피.md', G.toRecipe(res)); w('과제지.md', pk.taskMd); w('채점기준표.md', pk.gradeMd); w('채점스크립트.txt', pk.scriptTxt); w('출처.md', pk.sourceMd);
if (pk.solutionMd) w('모범답안_초안.md', pk.solutionMd);
if (pk.svg) w('토폴로지.svg', pk.svg);
const t = pk.topo;
if (t) w('토폴로지.json', JSON.stringify({ hosts: t.hosts.map(h => ({ name: h.name, role: h.role, dhcp: !!h.dhcp, via: h.via || '', l2: !!h.l2, ifs: (h.ifs || []).map(f => ({ ip: f.ip, len: f.len, net: f.net })) })), segs: t.segs.map(x => ({ net: x.net, members: x.members, backbone: !!x.backbone })), backbone: t.backbone || null }, null, 1));
console.log(`패키지: ${path.relative(ROOT, dir)} (기준 기출 ${pk.baseTask}, 채점 항목 ${pk.flat.length}개, 장비 ${t ? t.hosts.length : 0}대: ${t ? t.hosts.map(h => h.name).join(' ') : ''})`);
if (!has('no-pdf')) {
  const { execFileSync } = require('child_process'); const os = require('os');
  const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
  for (const [n, html, k] of [['과제지', pk.taskHtml, 'task'], ['채점기준표', pk.gradeHtml, 'grade']]) {
    const tmp = path.join(os.tmpdir(), `wsc_pick_${process.pid}_${k}.html`); fs.writeFileSync(tmp, html, 'utf8');
    try { execFileSync(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(os.tmpdir(), 'wsc_render_profile'), '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=8000', `--print-to-pdf=${path.join(dir, n + '.pdf')}`, 'file:///' + tmp.replace(/\\/g, '/')], { stdio: 'pipe', timeout: 120000 }); } catch (e) { console.error('  Edge 오류:', String(e.stderr || e.message).slice(0, 200)); }
    fs.unlinkSync(tmp); console.log(' ', n + '.pdf', fs.existsSync(path.join(dir, n + '.pdf')) ? '생성' : '실패');
  }
}
