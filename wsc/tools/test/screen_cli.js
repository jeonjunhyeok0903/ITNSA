#!/usr/bin/env node
// 생성기 화면(랜덤과제생성기.html에 인라인된 스크립트)과 CLI가 같은 seed에서 같은 파일을 내는지 비교한다.
//   node tools/test/screen_cli.js
//   서비스 블록: dns·web·pki·mail × seed 1·7·42·123·9999 × 하·중·상 (화면 BC.render ↔ random_task.js --block)
//   복합 과제:   seed 1·7·42·123·9999 × 하·중·상 (화면 WSCCompose.render ↔ random_task.js --compose)
//   랜덤 과제:   1과제 seed 1·7·12·42·901, 2·3과제 seed 7 (화면 gen()과 같은 순서 generateBalanced → generateSafe ↔ random_task.js --package)
//   다르면 종료 코드 1. 화면 소스(tools/generator/·blocks·compose)를 고친 뒤 --build를 잊으면 여기서 걸린다
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const HTML = path.join(ROOT, '랜덤과제생성기.html');
if (!fs.existsSync(HTML)) { console.log('빌드된 생성기(랜덤과제생성기.html, ITNSA-private) 없음 → 화면=CLI 비교를 건너뜀'); process.exit(0); }
const html = fs.readFileSync(HTML, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const pick = re => { const s = scripts.filter(x => re.test(x)); if (s.length !== 1) throw new Error(`화면에서 스크립트 ${re}를 ${s.length}개 찾음(1개여야 함)`); return s[0]; };
const ctx = {}; ctx.self = ctx; ctx.window = ctx; Object.assign(ctx, { atob, TextDecoder }); vm.createContext(ctx);
for (const re of [/root\.WSCGen = factory/, /root\.WSCCmdHelp = make/, /root\.WSCBlocksCore = factory/, /\/\/ ── tools\/blocks\/dns\.js ──/, /root\.WSCCompose = factory/]) vm.runInContext(pick(re), ctx);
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
  // 랜덤 과제: 화면에 심은 데이터(D)와 코어로 화면 gen()과 같은 옵션·순서로 만든 것 = CLI가 쓴 파일
  for (const re of [/root\.WSCInflate = factory/, /root\.WSCSpec = factory/, /root\.WSCNet = factory/, /root\.WSCPkg = factory/, /root\.WSCConflict = factory/, /window\.WSC_DATA ?=/]) vm.runInContext(pick(re), ctx);
  const D = ctx.WSC_DATA, P = ctx.WSCPkg; let ok3 = 0, bad3 = 0;
  for (const [section, seed] of [[1, 1], [1, 7], [1, 12], [1, 42], [1, 901], [2, 7], [3, 7]]) {
    const vmCount = P.defaultVmTarget(D.pkg.hosts, section), vo = { vmCount, fixedIp: true, sameRoleOnly: true };
    const g = { section, years: [2020, 2021, 2022, 2023, 2024, 2025], count: '', maxTasks: '', seed: String(seed), core: true, exclude: [], skip: D.pkg.ungradable, vmCount, hosts: D.pkg.hosts, hostsOf: m => { const r = D.refs[section][m.id] || [0]; const o = new Set(r.slice(1)); o.graded = !!r[0]; return o; } }; // index.html refsOf와 같음
    const bal = P.generateBalanced(D.modules, g, D.pkg, vo), safe = ctx.WSCConflict.generateSafe(G, P, D.modules, Object.assign({}, g, { count: bal.count, seed: bal.res.seed }), D.pkg, 0, vo);
    const pk = safe.pk || P.buildPackage(safe.res, D.pkg, vo);
    if (same({ '과제지.md': pk.taskMd, '채점기준표.md': pk.gradeMd, '채점스크립트.txt': pk.scriptTxt, '모범답안.md': pk.solutionMd, '출처.md': pk.sourceMd }, ['--section', String(section), '--seed', String(seed), '--package', '--no-pdf'])) ok3++; else { bad3++; console.log(`다름: 랜덤 ${section}과제 seed ${seed}`); }
  }
  console.log(`랜덤 과제 화면=CLI 같음 ${ok3} / 다름 ${bad3} (1과제 seed 5개, 2·3과제 1개씩)`);
  bad += bad3;
} finally { fs.rmSync(out, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
