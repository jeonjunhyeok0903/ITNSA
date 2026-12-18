// 요구사항 ↔ 채점 연결표(data/spec/<기출>.js, 비공개 자료) 읽기 — random_task.js·quality_report.js·테스트가 같이 쓴다
//   load(ROOT, modules) → { spec: { '2024-1': {…} }, specMods: { 모듈 id: 모듈 } }
//   specMods = 연결표는 쓰지만 너무 짧아 gen-core prepare가 빼는 모듈(화면 데이터에 따로 넣어야 화면과 CLI가 같은 과제를 뽑음)
'use strict';
const fs = require('fs'), path = require('path');
const G = require('./gen-core');
function load(root, modules) {
  const dir = path.join(root, 'data', 'spec'), spec = {}, specMods = {};
  if (!fs.existsSync(dir)) return { spec: null, specMods };
  for (const f of fs.readdirSync(dir).sort()) if (/^\d{4}-\d\.js$/.test(f)) spec[f.slice(0, -3)] = require(path.join(dir, f));
  // 만드는 중인 표(<기출>.draft.js)는 WSC_SPEC_DRAFT=1(모두) 또는 =기출 이름일 때만 읽는다
  const D = process.env.WSC_SPEC_DRAFT;
  if (D) for (const f of fs.readdirSync(dir).sort()) { const m = /^(\d{4}-\d)\.draft\.js$/.exec(f); if (m && (D === '1' || D.split(',').includes(m[1]))) spec[m[1]] = require(path.join(dir, f)); }
  const prepared = new Set(G.prepare(modules).map(m => m.id));
  for (const m of modules) if (spec[m.task] && spec[m.task].mods[m.id.slice(m.task.length + 1)] && !prepared.has(m.id)) specMods[m.id] = m;
  return { spec, specMods };
}
module.exports = { load };
