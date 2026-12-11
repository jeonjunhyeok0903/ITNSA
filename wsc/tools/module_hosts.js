// 모듈 담당 장비(host) 수동 지정 data/module_hosts.json → data/modules.json (재파싱 없이 host 칸만 채움)
//   node tools/module_hosts.js        — data/modules.json에 적용
//   modules.js가 모듈을 다시 만들 때도 끝에서 apply()를 부름
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
function apply(mods) {
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/module_hosts.json'), 'utf8')).hosts || {};
  let n = 0;
  for (const m of mods) { const e = map[m.id]; if (e && !m.host) { m.host = e.host; n++; } }
  return n;
}
module.exports = { apply };
if (require.main === module) {
  const F = path.join(ROOT, 'data/modules.json'), all = JSON.parse(fs.readFileSync(F, 'utf8'));
  const n = apply(Array.isArray(all) ? all : all.modules);
  fs.writeFileSync(F, JSON.stringify(all, null, 1), 'utf8');
  console.log(`모듈 host 수동 지정 ${n}개 적용 → data/modules.json`);
}
