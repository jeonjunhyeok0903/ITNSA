#!/usr/bin/env node
// 지금 저장소 상태의 "출력 지문"을 폴더에 저장한다 — 고치기 전·후(또는 main·내 브랜치) 두 번 찍고 compare.js로 비교.
//   node tools/test/snapshot.js <저장 폴더> [--seeds 150] [--root <다른 저장소·작업 트리>] [--no-packages]
//   저장하는 것
//     packages.json·packages_none.json  랜덤 패키지(1~3과제 × seed 1~N) 뽑힘·해시·(a)~(d) 판정 — 기본 모드 / --vm-target none
//     report.md·report_none.md           quality_report.js 보고서 그대로(compare.js가 지표 차이를 뽑음)
//     blocks.json                        서비스 블록(dns·web·pki·mail) × 하·중·상 × seed 1~100, 복합 과제 × 하·중·상 × seed 1~100 출력 해시
//     map.json                           모듈 × 채점 항목 연결(기출마다 모듈끼리 경쟁 together / 모듈 하나씩 single)
//     meta.json                          커밋·시각·옵션
//   시간: 패키지 두 모드를 동시에 돌려 이 PC 기준 약 4~5분(--no-packages면 수 초)
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn, execFileSync } = require('child_process');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const OUT = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
if (!OUT) { console.error('사용법: node tools/test/snapshot.js <저장 폴더> [--seeds 150] [--root <저장소>] [--no-packages]'); process.exit(2); }
const ROOT = path.resolve(opt('root') || path.join(__dirname, '..', '..'));
const SEEDS = String(+(opt('seeds') || 150));
fs.mkdirSync(OUT, { recursive: true });
const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const quiet = fn => { const l = console.log, w = console.warn; console.log = console.warn = () => {}; try { return fn(); } finally { console.log = l; console.warn = w; } };

// 1) 서비스 블록·복합 과제 출력 해시
function blocks() {
  const out = {}, T = f => path.join(ROOT, 'tools', f);
  if (!fs.existsSync(T('blocks.js'))) return out;
  const B = require(T('blocks.js'));
  const files = r => Object.keys(r.files).sort().map(k => k + '\0' + r.files[k]).join('\0');
  for (const s of B.services()) for (const l of ['하', '중', '상']) for (let seed = 1; seed <= 100; seed++) out[`${s}|${l}|${seed}`] = sha(files(B(s, l, seed)));
  if (fs.existsSync(T('compose.js'))) {
    const C = require(T('compose.js')), { rng } = require(T('gen-core.js'));
    for (const l of ['하', '중', '상']) for (let seed = 1; seed <= 100; seed++) out[`compose|${l}|${seed}`] = sha(files(C.render(l, seed, undefined, rng)));
  }
  return out;
}

// 2) 모듈 × 채점 항목 연결
function mapdump() {
  const T = f => path.join(ROOT, 'tools', f), rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
  const G = require(T('gen-core.js')), P = require(T('package-core.js')), mg = require(T('grading-merge.js'));
  const MG = rd('module_grading.json'), mr = rd('modules.json'), modules = Array.isArray(mr) ? mr : mr.modules, hosts = rd('hosts.json');
  const grading = mg(rd('grading.json')), prep = G.prepare(modules);
  const key = it => `${it.no}${it.shared ? '(공유)' : ''}${it.part ? '(일부)' : ''}`;
  const out = { together: {}, single: {} }, byTask = {};
  for (const m of prep) (byTask[m.task] = byTask[m.task] || []).push(m);
  for (const ms of Object.values(byTask)) {
    const r = quiet(() => P.mapGrading(ms, grading, hosts, MG.links, null, MG.exact));
    ms.forEach((m, i) => { out.together[m.id] = (r[i] || []).map(key).sort(); });
    for (const m of ms) out.single[m.id] = (quiet(() => P.mapGrading([m], grading, hosts, MG.links, null, MG.exact))[0] || []).map(key).sort();
  }
  return out;
}

// 3) 랜덤 패키지 — qr_wrap.js를 기본·none 두 모드로 동시에
function packages() {
  const run = (tag, extra) => new Promise((ok, no) => {
    const md = fs.createWriteStream(path.join(OUT, `report${tag}.md`));
    const p = spawn(process.execPath, [path.join(__dirname, 'qr_wrap.js'), path.join(OUT, `packages${tag}.json`), '--seeds', SEEDS, '--detail', ...extra],
      { env: { ...process.env, WSC_ROOT: ROOT }, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; p.stdout.pipe(md); p.stderr.on('data', d => { err += d; });
    p.on('close', c => (c === 0 ? ok() : no(new Error(`quality_report${tag} 실패(${c}): ${err.slice(-400)}`))));
  });
  return Promise.all([run('', []), run('_none', ['--vm-target', 'none'])]);
}

(async () => {
  const t0 = Date.now();
  let commit = ''; try { commit = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch (e) { /* git 없음 */ }
  let dirty = ''; try { dirty = execFileSync('git', ['-C', ROOT, 'status', '--porcelain'], { encoding: 'utf8' }).trim() ? ' (커밋 안 한 변경 있음)' : ''; } catch (e) { /* git 없음 */ }
  const b = blocks(); fs.writeFileSync(path.join(OUT, 'blocks.json'), JSON.stringify(b));
  fs.writeFileSync(path.join(OUT, 'map.json'), JSON.stringify(mapdump()));
  if (!args.includes('--no-packages')) await packages();
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ root: ROOT, commit: commit + dirty, seeds: +SEEDS, packages: !args.includes('--no-packages'), at: new Date().toISOString() }, null, 1));
  console.log(`저장: ${OUT} — 커밋 ${commit}${dirty}, 블록·복합 출력 ${Object.keys(b).length}개${args.includes('--no-packages') ? '' : `, 랜덤 패키지 seed 1~${SEEDS} × 1~3과제 × 기본·none`} (${Math.round((Date.now() - t0) / 1000)}초)`);
})().catch(e => { console.error(e.message); process.exit(1); });
