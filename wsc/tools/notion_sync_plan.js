// 연도 묶음 노션 동기화 계획 출력: node tools/notion_sync_plan.js <old 폴더> <new 폴더> <id> [--merge]
// 한 줄씩(값은 JSON): OPS <page> <file> <ops json> / START <page> <file> <md json> / END <page> <file> <길이>
//          REPLACE <page> <file> <이유> / NEW <file> <title> / TITLE <page> <n> <title>
const fs = require('fs'), path = require('path'), cp = require('child_process');
const [o, n, id] = process.argv.slice(2); const P = require('../data/notion_solution_pages.json')[id];
const out = cp.execFileSync('node', [path.join(__dirname, 'notion_diff_ops.js'), o, n, id, ...(process.argv.includes('--merge') ? ['--merge'] : [])], { encoding: 'utf8', maxBuffer: 1e8 }).trim().split('\n').map((l) => JSON.parse(l));
const io = JSON.parse(fs.readFileSync(path.join(o, id, 'index.json'))), inw = JSON.parse(fs.readFileSync(path.join(n, id, 'index.json')));
for (const r of out) {
  if (r.mode === 'none') continue;
  if (r.mode === 'new') { const e = inw.find((x) => x.n + '.md' === r.file); console.log('NEW', r.file, JSON.stringify(e ? e.title : '?'), JSON.stringify(fs.readFileSync(path.join(n, id, r.file), 'utf8'))); continue; }
  if (r.mode === 'replace') { console.log('REPLACE', r.page, r.file, r.why); continue; }
  if (r.ops.length) console.log('OPS', r.page, r.file, JSON.stringify(r.ops.map(({ old_str, new_str }) => ({ old_str, new_str }))));
  if (r.start) console.log('START', r.page, r.file, JSON.stringify(r.start));
  if (r.end) console.log('END', r.page, r.file, JSON.stringify(r.end));
}
inw.forEach((e) => { const a = io.find((x) => x.n === e.n); if (a && a.title !== e.title) console.log('TITLE', P[parseInt(e.n, 10)], e.n, e.title); });
