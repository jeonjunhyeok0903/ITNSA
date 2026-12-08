// node tools/notion_style_print.js <style 폴더> <id> [건너뛸 파일...]  → 페이지 ID별 수정 목록 출력
const fs = require('fs'), path = require('path');
const [dir, id, ...skip] = process.argv.slice(2);
const ids = require('../data/notion_solution_pages.json')[id];
const ops = require(path.resolve(dir, id, 'ops.json'));
const files = Object.keys(ops).filter((f) => f !== '_start').sort();
if (ids.length !== files.length) throw new Error(`페이지 수 불일치 ${ids.length} vs ${files.length}`);
files.forEach((f, i) => {
  if (skip.includes(f)) return;
  const st = ops._start.includes(f) ? ' START' : '';
  console.log(`${f} ${ids[i]}${st} ${ops[f].length ? JSON.stringify(ops[f]) : '-'}`);
});
