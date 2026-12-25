#!/usr/bin/env node
// 기출솔루션/<연도-과제>/솔루션.md → data/solutions.json (출제 패키지 모범답안 초안용)
// 각 솔루션의 "## N. 제목  [채점번호]" 절을 잘라 채점 번호(tags)와 함께 저장한다.
//  - 채점 번호 = data/grading.json 의 items[].no (기출 채점기준표 번호)
//  - 구성표·작업 순서·issue·채점 확인·검증 결과 같은 안내 절은 빼고, 기본 구성 절은 basic:true 로 표시
//  - 지역마다 과제가 다른 기출(catalog parts, 2019-4)은 "## A. 서울" 장을 지역별로 떼어 "### A-n" 절을 한 절로 저장한다(번호 연결 = data/grading_manual.js sections)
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

// 3과제는 "0. 연결 · 주소"·"13. VM 설정" 같은 절에 실제 장비 설정(#### 장비 + 코드)이 들어 있다 → 제목이 SKIP에 걸려도 남긴다(표만 있는 절은 그대로 뺌)
const hasConfig = s => /^\d+\./.test(s.title) && !/채점 확인|실검증|검증 결과|issue/.test(s.title) && /\n#### .+\n(?:(?!#{1,4} ).*\n)*?```/.test('\n' + s.body.join('\n') + '\n');

function parse(md, net) {
  // 노션에만 넣는 화면 캡처 줄("<!-- 화면: 이름 | 설명 -->")은 모범답안에 필요 없음
  const lines = md.replace(/\r/g, '').replace(/^[ \t]*<!-- 화면: .*-->[ \t]*\n/gm, '').split('\n');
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
  return secs.filter(s => !s.skip || (net && hasConfig(s))).map(s => {
    let body = s.body.join('\n').replace(/^\n+|\s+$/g, '');
    body = body.replace(/\n-{3,}\s*$/, '');
    // 하위 제목(###)에 붙은 채점 번호도 이 절 소속으로 합친다
    const sub = new Set(s.tags); let f = false;
    for (const l of body.split('\n')) { if (/^\s*(```|~~~)/.test(l)) f = !f; if (!f && /^#{3,5} /.test(l)) parseTags(l).forEach(n => sub.add(n)); }
    const tags = [...sub].sort((a, b) => a - b);
    return { title: s.title.replace(/^\d+(-\d+)?\.\s*/, ''), no: (/^(\d+)\./.exec(s.title) || [])[1] || '', tags, basic: BASIC.test(s.title.replace(/^\d+(-\d+)?\.\s*/, '')), body };
  }).filter(s => s.body.length > 20);
}

// "## B. 경북 — …" 장 → "### B-n. 제목" 절들. 채점 번호는 솔루션에 없으므로(역설계) sections 표를 제목 끝에 붙여 같은 parse로 읽는다
function parseRegion(md, region, sections) {
  const m = new RegExp(`^## ([A-Z])\\. ${region}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(md.replace(/\r/g, ''));
  if (!m) throw new Error(`솔루션.md에 "## ?. ${region}" 장이 없음`);
  const left = new Set(Object.keys(sections)), secs = [];
  const body = m[2].replace(/^### (([A-Z]-\d+)\. .*)$/gm, (l, t, no) => { left.delete(no); return `## ${t}` + (sections[no] || []).map(n => ` [${n}]`).join(''); });
  if (left.size) throw new Error(`${region}: 솔루션.md에 없는 절 ${[...left].join(', ')} (data/grading_manual.js sections)`);
  for (const s of parse(body)) { const no = /^([A-Z]-\d+)\.\s*/.exec(s.title); const title = s.title.slice(no[0].length); secs.push(Object.assign(s, { title, no: no[1], basic: BASIC.test(title) || no[1].endsWith('-0') /* 주소표 = 그 지역 구성도 값 */ })); }
  return secs;
}

// 단계별 형식("**확인**" 칸이 있는 솔루션)은 본문에도 원본 채점 번호 [n]과 "9장" 같은 절 번호가 나온다.
// 패키지에서는 번호가 달라지므로 [n]은 지우고, 절 번호는 절 이름으로 바꾼다(연결표 과제는 package-core가 새 번호로 바꾸니 그대로)
function bodyRefs(id, secs, md) {
  if (!/^\*\*확인\*\*/m.test(md)) return secs;
  const spec = fs.existsSync(path.join(ROOT, 'data/spec', `${id}.js`));
  const name = {}; for (const m of md.matchAll(/^## (\d+)\. (.*)$/gm)) name[m[1]] = stripTags(m[2]).split(/ [—(]/)[0].trim();
  for (const s of secs) {
    let f = false;
    s.body = s.body.split('\n').map(l => {
      if (/^\s*(```|~~~)/.test(l)) { f = !f; return l; }
      if (f || /^#/.test(l)) return l;
      l = l.replace(/\*\*(\[\d+\][\s~·,]*)+\*\*:? ?/g, '');   // "- **[31]**: 확인" → "- 확인" (번호만 지우면 "****:"가 남는다)
      if (/^\s*- *$/.test(l)) l = l.replace(/ *$/, ' 확인할 것');   // 번호만 있던 줄(아래에 딸린 항목이 있다)
      l = l.replace(/ *\[\d+\](\s*~\s*\[\d+\])?/g, '');
      return spec ? l : l.replace(/(?<![\d.-])(\d{1,2})장(?![가-힣]*\d)/g, (m, n) => name[n] ? `"${name[n]}" 절` : m);
    }).join('\n');
  }
  return secs;
}

const tasks = require('./units')(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8')));
const MANUAL = require(path.join(ROOT, 'data/grading_manual.js'));
const out = {};
for (const d of fs.readdirSync(DIR).sort()) {
  const f = path.join(DIR, d, '솔루션.md');
  if (!/^20\d\d-\d$/.test(d) || !fs.existsSync(f)) continue;
  if (d === '2020-4') continue; // 프로젝트 제외
  const md = fs.readFileSync(f, 'utf8');
  const head = (/^# (.*)$/m.exec(md) || [])[1] || d;
  const parts = tasks.filter(t => t.region && t.id === `${d}-${t.region}`);
  if (parts.length) { for (const t of parts) out[t.id] = { title: `${head} — ${t.region}`, secs: parseRegion(md, t.region, MANUAL[t.id].sections) }; continue; }
  out[d] = { title: head, secs: bodyRefs(d, parse(md, /-3$/.test(d)), md) };
}
fs.writeFileSync(path.join(ROOT, 'data/solutions.json'), JSON.stringify(out), 'utf8');
const n = Object.values(out).reduce((a, t) => a + t.secs.length, 0);
console.log(`data/solutions.json: 기출 ${Object.keys(out).length}개, 절 ${n}개, ${(fs.statSync(path.join(ROOT, 'data/solutions.json')).size / 1024).toFixed(0)} KB`);
for (const [t, v] of Object.entries(out)) console.log(' ', t, v.secs.map(s => `${s.no}.${s.title.slice(0, 14)}${s.tags.length ? '[' + s.tags.join(',') + ']' : s.basic ? '(기본)' : ''}`).join(' | '));
