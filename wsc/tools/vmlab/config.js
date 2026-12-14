// 풀이 랩 설정 읽기(node): config.json(저장소 공용) 위에 config.local.json(이 PC만, .gitignore)을 덮어씀 — cfg.ps1과 같은 규칙
//   객체는 키별로 합치고, 값·배열은 통째로 바꿈. 사용: const cfg = require('./config.js')()  (dir를 주면 그 폴더의 파일)
'use strict';
const fs = require('fs'), path = require('path');
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) { for (const [k, v] of Object.entries(over)) base[k] = isObj(base[k]) && isObj(v) ? merge(base[k], v) : v; return base; }
module.exports = (dir = __dirname) => {
  const rd = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, ''));
  const cfg = rd('config.json');
  return fs.existsSync(path.join(dir, 'config.local.json')) ? merge(cfg, rd('config.local.json')) : cfg;
};
module.exports.merge = merge;
