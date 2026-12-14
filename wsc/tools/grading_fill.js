#!/usr/bin/env node
// data/grading.json 의 빈 채점 명령(cmds)을 기록 폴더 기출PDF/<연도>/<N>과제/채점스크립트.txt 로 채운다
//   (2022 역설계·그림으로 된 채점지 명령을 손으로 옮긴 것 — tools/exam_fill.js 결과). grading.js 를 다시 돌린 뒤 실행.
//   사용법: node tools/grading_fill.js [--dry]
//   스크립트 형식: "<배점번호 N> 제목" / "# N번" / "N." 머리 줄, "[ 장비 ]" 줄, "# → 기대" 줄, 그 밖의 줄 = 명령
//   장비가 여러 대면 "## 장비" 줄로 나눈다(채점스크립트 관례), 그림 항목 안내("# 채점지의 명령·출력이 그림…")는 명령이 아니므로 detail 로만 남긴다
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(require('./originals')(), '2027 WSC', '기출PDF'); // 기록 폴더(tools/originals.js)
const file = path.join(ROOT, 'data/grading.json');
const G = JSON.parse(fs.readFileSync(file, 'utf8'));
const dry = process.argv.includes('--dry');

function parse(txt) {
  const out = {}; let cur = null;
  for (const raw of txt.split(/\r?\n/)) {
    const l = raw.replace(/\s+$/, '');
    const h = l.match(/^<배점번호\s*(\d+)>/) || l.match(/^#\s*(\d+)번\s*$/) || l.match(/^(\d+)\.\s*$/);
    if (h) { cur = out[+h[1]] = { devs: [], note: [] }; continue; }
    if (!cur || !l.trim()) continue;
    const d = l.match(/^\s*\[\s*(.+?)\s*\](?:\s*and\s*\[\s*(.+?)\s*\])?\s*$/);
    if (d) { cur.devs.push({ name: [d[1], d[2]].filter(Boolean).join(', '), cmds: [], exp: [] }); continue; }
    if (/^#/.test(l)) { const e = l.match(/^#\s*→\s*(.*)$/); if (e && cur.devs.length) cur.devs[cur.devs.length - 1].exp.push(e[1]); else if (!e) cur.note.push(l.replace(/^#\s*/, '')); continue; }
    if (/^={3,}|^-{3,}/.test(l)) continue;
    if (!cur.devs.length) cur.devs.push({ name: '', cmds: [], exp: [] });
    cur.devs[cur.devs.length - 1].cmds.push(l.trim());
  }
  return out;
}

let filled = 0, items = 0, still = 0;
for (const [id, g] of Object.entries(G)) {
  const [y, s] = id.split('-');
  const f = path.join(SRC, y, `${s}과제`, '채점스크립트.txt');
  if (!fs.existsSync(f)) continue;
  const sc = parse(fs.readFileSync(f, 'utf8'));
  for (const it of g.items || []) {
    if ((it.cmds || []).length) continue;
    items++;
    const b = sc[it.no];
    const devs = b ? b.devs.filter(d => d.cmds.length) : [];
    if (!devs.length) { still++; if (b && b.note.length && !it.detail) it.detail = b.note.join('\n'); continue; }
    const multi = new Set(devs.map(d => d.name)).size > 1;
    it.cmds = devs.flatMap(d => [...(multi && d.name ? [`## ${d.name}`] : []), ...d.cmds]);
    if (!it.host && devs[0].name) it.host = devs[0].name;
    const exp = devs.flatMap(d => d.exp.map(e => (multi && d.name ? `${d.name}: ` : '') + e));
    if (exp.length && !/기대/.test(it.detail || '')) it.detail = [it.detail, '기대: ' + exp.join(' / ')].filter(Boolean).join('\n');
    it.cmdSrc = '기출PDF 채점스크립트';
    filled++;
  }
}
console.log(`빈 명령 ${items}개 중 ${filled}개 채움, 남은 ${still}개(채점지가 그림·화면 확인 항목)`);

// 수동 연결표 data/grading_links.json → g.links(모듈 제목 → 원본 배점번호), 추가 작성 항목(no 101~, extra:true, 모듈 하나에만 연결)
const LK = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/grading_links.json'), 'utf8'));
const H = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hosts.json'), 'utf8'));
let nl = 0, ne = 0;
for (const g of Object.values(G)) { delete g.links; g.items = (g.items || []).filter(i => !i.extra); }
for (const [id, map] of Object.entries(LK.links || {})) {
  const g = G[id]; if (!g) throw new Error(`grading_links: 없는 과제 ${id}`);
  for (const [mod, nos] of Object.entries(map)) for (const n of nos) if (!g.items.some(i => i.no === n)) throw new Error(`grading_links: ${id} ${n}번 없음 (${mod})`);
  g.links = map; nl += Object.keys(map).length;
}
for (const [id, list] of Object.entries(LK.extra || {})) {
  const g = G[id]; if (!g) throw new Error(`grading_links: 없는 과제 ${id}`);
  const names = new Set((H[id] || []).map(h => h.name));
  list.forEach((x, k) => {
    for (const c of x.cmds) { const m = c.match(/^## (.+)$/); if (m && !names.has(m[1])) throw new Error(`grading_links: ${id} 장비 ${m[1]} 가 hosts.json에 없음`); }
    if (x.host && !names.has(x.host)) throw new Error(`grading_links: ${id} 장비 ${x.host} 가 hosts.json에 없음`);
    g.items.push({ no: 101 + k, group: '추가 작성', title: x.title, pts: x.pts || 1, host: x.host || '', detail: x.detail || '', cmds: x.cmds, extra: true, module: x.module });
    g.links = Object.assign({}, g.links, { [x.module]: [...((g.links || {})[x.module] || []), 101 + k] }); ne++;
  });
}
console.log(`수동 연결 ${nl}개 모듈, 추가 작성 항목 ${ne}개`);
if (!dry) fs.writeFileSync(file, JSON.stringify(G, null, 1), 'utf8');
