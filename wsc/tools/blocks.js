#!/usr/bin/env node
// 서비스 × 난이도 블록으로 새 과제 만들기
//   node tools/blocks.js --service dns --level 하|중|상 [--seed 7] [--out 폴더]
//   → 과제지.md · 모범답안.md · 채점스크립트.txt(자동 판정 줄 포함) · 채점기준표.md  (풀이 랩 tools/vmlab 형식)
'use strict';
const fs = require('fs');
const path = require('path');
const { rng } = require('./gen-core');
const ROOT = path.resolve(__dirname, '..');
const BC = require('./blocks-core');
const LEVELS = BC.LEVELS;

// 렌더링은 blocks-core.js(생성기 화면과 같은 코드). 여기서는 서비스 이름으로 블록 파일을 찾는다
function render(service, levelName, seed, override) {
  if (!LEVELS[levelName]) throw new Error('--level 은 하, 중, 상 중 하나');
  if (!fs.existsSync(path.join(__dirname, 'blocks', service + '.js'))) throw new Error('블록 없는 서비스: ' + service);
  return BC.render(require('./blocks/' + service), levelName, seed, override, rng);
}
// 블록 목록(tools/blocks/*.js)
render.services = () => fs.readdirSync(path.join(__dirname, 'blocks')).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort();
// 폴더에 파일 4개 쓰기 — blocks.js CLI와 random_task.js --block이 같이 씀
render.write = (service, level, seed, out) => {
  const r = render(service, level, seed);
  const dir = out || path.join(ROOT, 'tasks', `${r.block.section}과제`, BC.slug(service, level, seed));
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, c] of Object.entries(r.files)) fs.writeFileSync(path.join(dir, n), c, 'utf8');
  return { dir, r };
};

module.exports = render;

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
  const service = (arg('service') || 'dns').toLowerCase(), level = arg('level') || '중';
  const seed = +(arg('seed') || Math.floor(Math.random() * 1e6));
  const { dir, r } = render.write(service, level, seed, arg('out'));
  console.log(`생성: ${path.relative(ROOT, dir)} (${r.total}점, 예상 ${r.minutes}분)`);
}
