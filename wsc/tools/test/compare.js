#!/usr/bin/env node
// snapshot.js로 찍은 두 폴더(전 A·후 B)를 비교한다.
//   node tools/test/compare.js <A 폴더> <B 폴더> [--all] [--strict]
//   1) 랜덤 패키지: 모드(기본·none)·과제별 "해시·뽑힘 다름" 수, 뽑힘이 같은 seed 중 (a)~(d) 판정이 나빠진/좋아진 수
//      — 판정 순위: 실패 > 미확인 > 채점 환경 의존 > 미확인(간접) > 의도된 합침 > 통과. 뽑힘이 바뀐 seed는 "뽑힘 변화"로 따로 셈
//   2) 보고서 지표(quality_report) 중 바뀐 줄(--all이면 전부)
//   3) 서비스 블록·복합 과제 출력 해시 다름 수(서비스별)
//   4) 모듈 × 채점 항목 연결이 바뀐 모듈
//   --strict: 1)·3)·4)에 차이가 하나라도 있으면 종료 코드 1 (출력이 안 바뀌어야 하는 리팩터링·화면 작업 확인용)
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), [A, B] = args.filter(a => !a.startsWith('--'));
if (!A || !B) { console.error('사용법: node tools/test/compare.js <A 폴더> <B 폴더> [--all] [--strict]'); process.exit(2); }
const rd = (d, f) => { const p = path.join(d, f); return fs.existsSync(p) ? (f.endsWith('.json') ? JSON.parse(fs.readFileSync(p, 'utf8')) : fs.readFileSync(p, 'utf8')) : null; };
const metaA = rd(A, 'meta.json') || {}, metaB = rd(B, 'meta.json') || {};
console.log(`A ${A} (커밋 ${metaA.commit || '?'}) → B ${B} (커밋 ${metaB.commit || '?'})\n`);
let diffs = 0;

// 1) 랜덤 패키지
const RK = { fail: 5, unk: 4, env: 3, ind: 2, int: 1 };
const worst = l => Math.max(0, ...(l || []).map(s => RK[s.split('|')[0]] || 0));
for (const [tag, name] of [['', '기본'], ['_none', 'none(VM 수 맞춤 끔)']]) {
  const a = rd(A, `packages${tag}.json`), b = rd(B, `packages${tag}.json`);
  if (!a || !b) { console.log(`[패키지 ${name}] 한쪽에 없음(--no-packages로 찍었으면 정상)`); continue; }
  const key = r => r.sec + '-' + r.seed, BM = new Map(b.map(r => [key(r), r]));
  let tot = 0, hd = 0; const lines = [];
  for (const sec of [1, 2, 3]) {
    let n = 0, chg = 0, hch = 0; const worse = [], better = [];
    for (const x of a.filter(r => r.sec === sec)) {
      const y = BM.get(key(x)); if (!y) continue; n++; tot++;
      if (x.h !== y.h || JSON.stringify(x.picks) !== JSON.stringify(y.picks)) hd++;
      if (x.gate || y.gate || JSON.stringify(x.picks) !== JSON.stringify(y.picks)) { chg++; continue; }
      if (x.h !== y.h) hch++;
      for (const c of 'abcd') { const wa = worst(x.R && x.R[c]), wb = worst(y.R && y.R[c]); if (wb > wa) worse.push(`${x.seed}${c}`); else if (wb < wa) better.push(`${x.seed}${c}`); }
    }
    lines.push(`  ${sec}과제: 뽑힘 바뀐 seed ${chg}/${n}, 같은 뽑힘 중 해시 바뀐 ${hch}, 판정 나빠짐 ${worse.length}${worse.length ? ' [' + worse.slice(0, 15).join(' ') + ']' : ''}, 좋아짐 ${better.length}`);
  }
  diffs += hd;
  console.log(`[패키지 ${name}] ${tot}개 중 해시·뽑힘 다름 ${hd}`); lines.forEach(l => console.log(l));
}

// 2) 보고서 지표
function metrics(md) {
  const m = new Map(); if (!md) return m; let sec = '';
  for (const l of md.split(/\r?\n/)) {
    if (/^## /.test(l)) sec = l.slice(3, 5).trim();
    if (/^## 패키지별/.test(l)) break;
    if (!l.startsWith('|') || /^\|---/.test(l)) continue;
    const c = l.split('|').slice(1, -1).map(s => s.trim());
    if (sec === '0' && /^\d$/.test(c[0])) { m.set(`0 ${c[0]}과제 충돌 통과`, c[2]); m.set(`0 ${c[0]}과제 VM 목표 이하`, c[9]); }
    if (/^1\.?$/.test(sec) && c.length === 12 && c[0] !== '검사') { const k = c[0].replace(/\*\*/g, ''); m.set(`1 ${k} 전체`, c[7]); for (const [i, s] of [[9, 1], [10, 2], [11, 3]]) m.set(`1 ${k} ${s}과제`, c[i]); m.set(`1 ${k} 실패/미확인/환경`, `${c[2]}/${c[3]}/${c[4]}`); }
    if (/^1\.?$/.test(sec) && c.length === 5 && /^[abcd]$/.test(c[0])) m.set(`1사유 ${c[0]} ${c[1]} ${c[2].slice(0, 30)}`, c[3]);
    if (/^2\.?$/.test(sec) && c.length === 9 && /^\d$/.test(c[0])) m.set(`2 ${c[0]}과제 ${c[1].replace(/\*\*/g, '')}`, `${c[8]} (최소${c[2]}·중앙${c[3]}·최대${c[4]})`);
  }
  return m;
}
for (const [tag, name] of [['', '기본'], ['_none', 'none']]) {
  const a = metrics(rd(A, `report${tag}.md`)), b = metrics(rd(B, `report${tag}.md`));
  if (!a.size || !b.size) continue;
  const rows = [...new Set([...a.keys(), ...b.keys()])].filter(k => args.includes('--all') || a.get(k) !== b.get(k));
  console.log(`\n[보고서 ${name}] ${rows.length ? '' : '바뀐 지표 없음'}`);
  for (const k of rows) console.log(`  ${k}: ${a.get(k) ?? '—'} → ${b.get(k) ?? '—'}${a.get(k) !== b.get(k) ? ' ◀' : ''}`);
}

// 3) 블록·복합 출력
const ba = rd(A, 'blocks.json'), bb = rd(B, 'blocks.json');
if (ba && bb) {
  const by = {}; for (const k of new Set([...Object.keys(ba), ...Object.keys(bb)])) { const s = k.split('|')[0]; by[s] = by[s] || [0, 0]; by[s][0]++; if (ba[k] !== bb[k]) by[s][1]++; }
  const n = Object.values(by).reduce((x, v) => x + v[1], 0); diffs += n;
  console.log(`\n[블록·복합 출력] 다름 ${n} — ` + Object.entries(by).map(([s, [t, d]]) => `${s} ${d}/${t}`).join(', '));
}

// 4) 모듈 × 채점 항목 연결
const ma = rd(A, 'map.json'), mb = rd(B, 'map.json');
if (ma && mb) for (const mode of ['together', 'single']) {
  const rows = [];
  for (const id of new Set([...Object.keys(ma[mode]), ...Object.keys(mb[mode])])) { const x = (ma[mode][id] || []).join(','), y = (mb[mode][id] || []).join(','); if (x !== y) rows.push(`  ${id}: [${x}] → [${y}]`); }
  diffs += rows.length;
  console.log(`\n[채점 연결 ${mode}] 바뀐 모듈 ${rows.length}`); rows.slice(0, 30).forEach(r => console.log(r));
}
if (args.includes('--strict') && diffs) { console.log(`\n--strict: 차이 ${diffs}건 → 실패`); process.exit(1); }
