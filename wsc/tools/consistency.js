#!/usr/bin/env node
// 출제안 정합성 검사: 과제지 / 채점기준표 / 채점스크립트 / 모범답안 에서 IPv4·IPv6·FQDN·경로·포트 값을 뽑아 서로 대조
// 사용법: node tools/consistency.js tasks/1과제/01-xxx
'use strict';
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const files = { 과제지: '과제지.md', 채점기준표: '채점기준표.md', 채점스크립트: '채점스크립트.txt', 모범답안: '모범답안.md' };
const read = f => { const p = path.join(dir, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };

const PAT = {
  ipv4: /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g,
  ipv6: /\b2001:db8(?::[0-9a-f]{0,4}){1,6}(?:\/\d{1,3})?/gi,
  fqdn: /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.worldskills\.org\b/gi,
  path: /(?<![\w.])\/(?:etc|opt|var|backup|root)\/[\w./-]+/g,
};
// 문서용 예시/무시 값
const IGNORE = new Set(['127.0.0.1', '0.0.0.0', '0.0.0.0/0', '127.0.1.1']);
const norm = (k, v) => {
  v = v.replace(/[.,;:)]+$/, '');
  if (k === 'ipv4' || k === 'ipv6') v = v.replace(/\/\d+$/, '').toLowerCase(); // 프리픽스 길이는 비교에서 제외
  if (k === 'fqdn') v = v.toLowerCase();
  return v;
};

const data = {};
for (const [name, f] of Object.entries(files)) {
  const t = read(f);
  data[name] = {};
  for (const [k, re] of Object.entries(PAT)) {
    data[name][k] = new Set((t.match(re) || []).map(v => norm(k, v)).filter(v => !IGNORE.has(v) && !/^\d+\.\d+\.\d+\.\d+$/.test(v) || (k === 'ipv4' && !IGNORE.has(v) && /^\d+\.\d+\.\d+\.\d+$/.test(v) && v.split('.').every(o => +o <= 255))));
  }
}
let problems = 0;
const report = (title, list) => { if (!list.length) return; problems += list.length; console.log(`\n■ ${title}`); list.forEach(x => console.log('  - ' + x)); };

for (const k of ['ipv4', 'ipv6', 'fqdn']) {
  const task = data['과제지'][k];
  // 채점기준/스크립트에 나오는 값은 과제지에 근거가 있어야 함 (네트워크 주소·버전 문자열 등은 수동 판단)
  for (const src of ['채점기준표', '채점스크립트']) {
    const miss = [...data[src][k]].filter(v => !task.has(v) && !data['모범답안'][k].has(v));
    report(`${src}의 ${k} 값 중 과제지·모범답안 어디에도 없는 값`, miss);
  }
  // 모범답안에서 쓰는 값이 과제지에 없으면 설계 누락 가능성
  const extra = [...data['모범답안'][k]].filter(v => !task.has(v) && !data['채점기준표'][k].has(v));
  report(`모범답안의 ${k} 값 중 과제지·채점기준표에 없는 값 (내부 구현값이면 무시 가능)`, extra);
}
const pathsGrade = [...data['채점기준표'].path].filter(v => !data['과제지'].path.has(v) && !data['모범답안'].path.has(v));
report('채점기준표 경로 중 과제지·모범답안에 없는 경로', pathsGrade);
console.log(`\n검사 완료: 확인 필요 ${problems}건 (모두 오류는 아님 — 사람이 판단)`);
