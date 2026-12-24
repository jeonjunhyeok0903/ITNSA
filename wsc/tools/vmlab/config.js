// 풀이 랩 설정 읽기(node): config.json(저장소 공용) 위에 config.local.json(이 PC만, .gitignore)을 덮어씀 — cfg.ps1과 같은 규칙
//   객체는 키별로 합치고, 값·배열은 통째로 바꿈. 사용: const cfg = require('./config.js')()  (dir를 주면 그 폴더의 파일)
'use strict';
const fs = require('fs'), path = require('path');
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) { for (const [k, v] of Object.entries(over)) base[k] = isObj(base[k]) && isObj(v) ? merge(base[k], v) : v; return base; }
// CML은 외부 연결 랜카드를 VMware 번호가 아니라 PCI 슬롯 순서로 bridge1, bridge2 …라고 부른다(bridge0 = 관리용 ethernet0).
// CML VM 파일(cml.vmx)이 이 PC에 있으면 실제 순서를 읽는다 — config.local.json에 cml.vnets를 적으면 그것이 먼저(2026-12-24 확인: 10~15가 6·4·3·2·5·1번에 이어져 있었다)
function cmlVnets(vmx) {
  const n = {}; for (const m of fs.readFileSync(vmx, 'utf8').matchAll(/^ethernet(\d+)\.(vnet|pciSlotNumber) = "([^"]+)"/gim)) (n[m[1]] = n[m[1]] || {})[m[2].toLowerCase()] = m[3];
  const r = {}; if (n[0] && n[0].vnet) r.bridge0 = n[0].vnet;
  Object.entries(n).filter(([k, v]) => k !== '0' && v.vnet && v.pcislotnumber).sort((a, b) => a[1].pcislotnumber - b[1].pcislotnumber).forEach(([, v], i) => { r['bridge' + (i + 1)] = v.vnet; });
  return Object.keys(r).length > 1 ? r : null;
}
module.exports = (dir = __dirname) => {
  const rd = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, ''));
  const cfg = rd('config.json');
  const local = fs.existsSync(path.join(dir, 'config.local.json')) ? rd('config.local.json') : {};
  merge(cfg, local);
  if (cfg.cml && cfg.cml.vmx && !(local.cml && local.cml.vnets) && fs.existsSync(cfg.cml.vmx)) cfg.cml.vnets = cmlVnets(cfg.cml.vmx) || cfg.cml.vnets;
  return cfg;
};
module.exports.merge = merge;
module.exports.cmlVnets = cmlVnets;
