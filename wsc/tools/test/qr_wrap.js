#!/usr/bin/env node
// quality_report.js를 고치지 않고 그대로 실행하면서, 패키지마다 {요청 seed, 실제 seed, 뽑힌 모듈, 과제지·채점·모범답안 해시, 판정}을 JSON으로 남긴다.
//   node tools/test/qr_wrap.js <out.json> [quality_report 인자…]      (stdout = quality_report 보고서 그대로)
//   환경 변수 WSC_ROOT = 측정할 저장소 위치(기본: 이 파일이 있는 저장소). snapshot.js가 다른 작업 트리(main 등)를 잴 때 씀
//   QR_PATCH = [[찾을 글, 바꿀 글], …]를 내보내는 js 파일 — 측정 규칙만 시험으로 바꿔 볼 때(코드는 그대로)
// 동작: quality_report.js 소스의 return 줄에 picks·해시를 덧붙이고 끝에 결과 저장 줄을 붙여, 그 저장소 위치에서 모듈로 컴파일해 실행
'use strict';
const fs = require('fs'), path = require('path'), Module = require('module');
const [OUT, ...rest] = process.argv.slice(2);
if (!OUT) { console.error('사용법: node tools/test/qr_wrap.js <out.json> [quality_report 인자…]'); process.exit(2); }
const ROOT = path.resolve(process.env.WSC_ROOT || path.join(__dirname, '..', '..'));
const file = path.join(ROOT, 'tools', 'quality_report.js');
let src = fs.readFileSync(file, 'utf8').replace(/^#!.*\n/, '').replace(/\r\n/g, '\n');
const R0 = 'return { sec, seed, vm, tries: safe.tries, vmInfo: pk.vmInfo || null, actual: res.seed,';
if (!src.includes(R0)) { console.error('qr_wrap: quality_report.js의 return 줄을 못 찾음 — quality_report가 바뀌었으면 R0를 맞춰 주세요'); process.exit(2); }
src = src.replace(R0, "return { picks: res.picks.map(p => p.id), h: require('crypto').createHash('sha1').update(pk.taskMd + '\\u0000' + pk.gradeMd + '\\u0000' + pk.scriptTxt + '\\u0000' + (pk.solutionMd || '')).digest('hex').slice(0, 12), sec, seed, vm, tries: safe.tries, vmInfo: pk.vmInfo || null, actual: res.seed,");
src += '\nfs.writeFileSync(' + JSON.stringify(path.resolve(OUT)) + ', JSON.stringify(results.map(r => ({ sec: r.sec, seed: r.seed, actual: r.actual, gate: !!r.gateFail, picks: r.picks, h: r.h, todos: r.todos, R: r.R ? Object.fromEntries(Object.entries(r.R).map(([k, v]) => [k, v.map(x => x.v + "|" + x.why + "|" + x.ex)])) : null }))));\n';
if (process.env.QR_PATCH) for (const [a, b] of require(path.resolve(process.env.QR_PATCH))) { if (!src.includes(a)) throw new Error('QR_PATCH 대상 없음: ' + a.slice(0, 60)); src = src.split(a).join(b); }
process.argv = [process.argv[0], file, ...rest];
const m = new Module(file, null); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file)); m._compile(src, file);
