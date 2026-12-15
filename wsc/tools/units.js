// 카탈로그 과제 → 생성기가 다루는 단위. 지역마다 구성도가 다른 과제(parts, 예: 2019-4)는 지역별로 나눈다("2019-4-서울")
'use strict';
module.exports = cat => cat.tasks.filter(t => t.generator !== false).flatMap(t =>
  t.parts ? t.parts.map(p => Object.assign({}, t, { grading: null, script: null, parts: undefined, variants: undefined }, p, { id: `${t.id}-${p.region}` })) : [t]);
