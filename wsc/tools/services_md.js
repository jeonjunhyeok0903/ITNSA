#!/usr/bin/env node
// data/services.json → analysis/서비스요약.md
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const S = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/services.json'), 'utf8'));
const NAME = { 1: '1과제 — Linux Environments', 2: '2과제 — Windows Environments', 3: '3과제 — Network Environments', 4: '4과제 — Secret Challenges (Packet Tracer)' };
const YRS = Object.keys(S).map(id => +id.slice(0, 4));
const L = [`# 기출 과제별 주요 서비스 요약 (${Math.min(...YRS)}~${Math.max(...YRS)})`, '', '> 원본: `data/services.json` (랜덤과제생성기.html의 "과제별 요약" 탭과 같은 데이터). 재생성: `node tools/services_md.js`', ''];
for (const sec of [1, 2, 3, 4]) {
  L.push(`## ${NAME[sec]}`, '');
  for (const [id, s] of Object.entries(S).filter(([id]) => +id.split('-')[1] === sec)) {
    L.push(`### ${id} · ${s.title}`, `- 환경: ${s.env}`, `- 호스트: ${s.hosts}`, `- 주요 서비스: ${s.services.join(' / ')}`, `- 특징: ${s.point}`, '');
  }
}
fs.writeFileSync(path.join(ROOT, 'analysis/서비스요약.md'), L.join('\n'), 'utf8');
console.log('analysis/서비스요약.md 생성');
