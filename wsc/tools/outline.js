#!/usr/bin/env node
// 추출된 과제지 텍스트에서 목차(가./나./1./2.)와 주요 키워드를 뽑아 요약
// 사용법: node tools/outline.js <corpus의 txt 파일> [--deep]
'use strict';
const fs = require('fs');
const f = process.argv[2];
const deep = process.argv.includes('--deep');
const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
const out = [];
for (let l of lines) {
  const t = l.replace(/^[│\s]+/, '').trim();
  if (!t) continue;
  // 레이아웃 표 안에 " / "로 이어진 경우 분해
  for (const seg of t.split(/ \/ /)) {
    const s = seg.trim();
    if (/^[1-9]\.\s*\S/.test(s) && s.length < 60) out.push(s);
    else if (/^[가-하]\.\s*\S/.test(s) && s.length < 70) out.push('  ' + s);
    else if (deep && /^\d\)\s*\S/.test(s)) out.push('    ' + s.slice(0, 110));
  }
}
console.log(out.join('\n'));
