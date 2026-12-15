#!/usr/bin/env node
// 생성기 화면(랜덤과제생성기.html에 인라인된 스크립트)과 CLI가 같은 seed에서 같은 파일을 내는지 비교한다.
//   node tools/test/screen_cli.js
//   서비스 블록: dns·web·pki·mail × seed 1·7·42·123·9999 × 하·중·상 (화면 BC.render ↔ random_task.js --block)
//   복합 과제:   seed 1·7·42·123·9999 × 하·중·상 (화면 WSCCompose.render ↔ random_task.js --compose)
//   다르면 종료 코드 1. 화면 소스(tools/generator/·blocks·compose)를 고친 뒤 --build를 잊으면 여기서 걸린다
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const HTML = path.join(ROOT, '랜덤과제생성기.html');
if (!fs.existsSync(HTML)) { console.log('빌드된 생성기(랜덤과제생성기.html, ITNSA-private) 없음 → 화면=CLI 비교를 건너뜀'); process.exit(0); }
const html = fs.readFileSync(HTML, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const pick = re => { const s = scripts.filter(x => re.test(x)); if (s.length !== 1) throw new Error(`화면에서 스크립트 ${re}를 ${s.length}개 찾음(1개여야 함)`); return s[0]; };
const ctx = {}; ctx.self = ctx; ctx.window = ctx; vm.createContext(ctx);
for (const re of [/root\.WSCGen = factory/, /root\.WSCBlocksCore = factory/, /\/\/ ── tools\/blocks\/dns\.js ──/, /root\.WSCCompose = factory/]) vm.runInContext(pick(re), ctx);
const BK = ctx.WSCBlocks, BC = ctx.WSCBlocksCore, G = ctx.WSCGen, C = ctx.WSCCompose;
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wsc-screen-cli-'));
const SEEDS = [1, 7, 42, 123, 9999], LV = ['하', '중', '상'];
const same = (files, cliArgs) => {
  fs.rmSync(out, { recursive: true, force: true });
  execFileSync(process.execPath, [path.join(ROOT, 'tools/random_task.js'), ...cliArgs, '--out', out], { stdio: 'ignore' });
  return Object.keys(files).every(n => fs.readFileSync(path.join(out, n), 'utf8') === files[n]);
};
let ok = 0, bad = 0;
try {
  for (const svc of Object.keys(BK).sort()) for (const seed of SEEDS) for (const lv of LV) {
    if (same(BC.render(BK[svc], lv, seed, undefined, G.rng).files, ['--block', svc, '--level', lv, '--seed', String(seed)])) ok++; else { bad++; console.log(`다름: 블록 ${svc} ${lv} seed ${seed}`); }
  }
  const nb = ok + bad;
  console.log(`서비스 블록 화면=CLI 같음 ${ok} / 다름 ${bad} (서비스 ${Object.keys(BK).length} × seed ${SEEDS.length} × 난이도 3)`);
  let ok2 = 0, bad2 = 0;
  if (C) for (const seed of SEEDS) for (const lv of LV) {
    if (same(C.render(lv, seed, undefined, G.rng).files, ['--compose', '--level', lv, '--seed', String(seed)])) ok2++; else { bad2++; console.log(`다름: 복합 ${lv} seed ${seed}`); }
  }
  console.log(`복합 과제 화면=CLI 같음 ${ok2} / 다름 ${bad2} (seed ${SEEDS.length} × 난이도 3)`);
  bad += bad2; if (nb === 0) bad++;
} finally { fs.rmSync(out, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
