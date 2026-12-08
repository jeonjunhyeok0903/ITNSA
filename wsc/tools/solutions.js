#!/usr/bin/env node
// 기출솔루션/<연도-과제>/솔루션.md → data/solutions.json (출제 패키지 모범답안 초안용)
// 각 솔루션의 "## N. 제목  [채점번호]" 절을 잘라 채점 번호(tags)와 함께 저장한다.
//  - 채점 번호 = data/grading.json 의 items[].no (기출 채점기준표 번호)
//  - 구성표·작업 순서·issue·채점 확인·검증 결과 같은 안내 절은 빼고, 기본 구성 절은 basic:true 로 표시
// 사용법: node tools/solutions.js
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, '기출솔루션');

const SKIP = /⚠️|issue|채점 확인|부록|구성표|주소표|읽은 주소|주소 설계|^0\..*주소|장비 · 주소|VMnet|풀이 순서|작업 순서|^0\. 구성|^0\. 장비|^장비|달라진|달라지는|학습 정리|검증 결과|실검증|전체 흐름|저장 · 마무리|장비별 전체 설정|VM 설정|^0\. 연결|^0\. 2024-2|적색 제외\) —/;
const BASIC = /^(기본|Basic|공통|네트워크 기본|L3 Networking)/; // 장비 기본 설정·주소 절 → 모범답안 "0. 기본 구성"

// "[5] [7]~[9] [16]\~[20]" → [5,7,8,9,16..20]
function parseTags(s) {
  const out = new Set();
  const t = s.replace(/\\~/g, '~');
  for (const m of t.matchAll(/\[(\d+)\]\s*~\s*\[(\d+)\]/g)) for (let i = +m[1]; i <= +m[2] && i - m[1] < 60; i++) out.add(i);
  for (const m of t.matchAll(/\[(\d+)\]/g)) out.add(+m[1]);
  return [...out].sort((a, b) => a - b);
}
const stripTags = s => s.replace(/\\~/g, '~').replace(/\s*(\[[^\]\n]{1,12}\]\s*(~\s*\[[^\]\n]{1,12}\]\s*)?)+\s*$/, '').trim();

function parse(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const secs = []; let cur = null, fence = false;
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const h = !fence && /^## (?!#)(.*)$/.exec(l);
    if (h) {
      const raw = h[1].trim();
      const title = stripTags(raw);
      cur = { title, tags: parseTags(raw), body: [], skip: SKIP.test(title) };
      secs.push(cur);
      continue;
    }
    if (cur) cur.body.push(l);
  }
  return secs.filter(s => !s.skip).map(s => {
    let body = s.body.join('\n').replace(/^\n+|\s+$/g, '');
    body = body.replace(/\n-{3,}\s*$/, '');
    // 하위 제목(###)에 붙은 채점 번호도 이 절 소속으로 합친다
    const sub = new Set(s.tags); let f = false;
    for (const l of body.split('\n')) { if (/^\s*(```|~~~)/.test(l)) f = !f; if (!f && /^#{3,5} /.test(l)) parseTags(l).forEach(n => sub.add(n)); }
    const tags = [...sub].sort((a, b) => a - b);
    return { title: s.title.replace(/^\d+(-\d+)?\.\s*/, ''), no: (/^(\d+)\./.exec(s.title) || [])[1] || '', tags, basic: BASIC.test(s.title.replace(/^\d+(-\d+)?\.\s*/, '')), body };
  }).filter(s => s.body.length > 20);
}

const out = {};
for (const d of fs.readdirSync(DIR).sort()) {
  const f = path.join(DIR, d, '솔루션.md');
  if (!/^20\d\d-\d$/.test(d) || !fs.existsSync(f)) continue;
  if (d === '2020-4') continue; // 프로젝트 제외
  const md = fs.readFileSync(f, 'utf8');
  const head = (/^# (.*)$/m.exec(md) || [])[1] || d;
  out[d] = { title: head, secs: parse(md) };
}
fs.writeFileSync(path.join(ROOT, 'data/solutions.json'), JSON.stringify(out), 'utf8');
const n = Object.values(out).reduce((a, t) => a + t.secs.length, 0);
console.log(`data/solutions.json: 기출 ${Object.keys(out).length}개, 절 ${n}개, ${(fs.statSync(path.join(ROOT, 'data/solutions.json')).size / 1024).toFixed(0)} KB`);
for (const [t, v] of Object.entries(out)) console.log(' ', t, v.secs.map(s => `${s.no}.${s.title.slice(0, 14)}${s.tags.length ? '[' + s.tags.join(',') + ']' : s.basic ? '(기본)' : ''}`).join(' | '));
