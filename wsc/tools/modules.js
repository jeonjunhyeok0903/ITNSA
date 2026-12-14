#!/usr/bin/env node
// 기출 과제지를 "요구사항 모듈"(호스트/서비스 단위 블록)로 분해 → data/modules.json
// 사용법: node tools/modules.js [--titles]   (--titles: 과제별 모듈 제목만 출력)
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
// 표를 구조째 살린 본문(.mod.txt, tools/doctables.js)이 있으면 그것을 쓴다 — 표는 [[표:k]] 한 줄, 구조는 .tables.json
const read = rel => { for (const ext of ['.mod.txt', '.txt']) { const p = path.join(ROOT, 'corpus', rel + ext); if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); } return ''; };
const readTables = rel => { const p = path.join(ROOT, 'corpus', rel + '.tables.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : []; };

// 레이아웃 표 안의 " / " 연결을 풀고 줄 단위로 정규화
function lines(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    for (const seg of raw.replace(/^[│\s]+/, '').split(/ \/ /)) {
      const s = seg.replace(/\s+$/, '');
      if (s.trim()) out.push(s.trim());
    }
  }
  return out;
}

const HOST_RE = /^([A-H])\.\s+([A-Za-z0-9][\w.-]*(?:\s*\/\s*[\w.-]+)*)\s*$/;   // 2025형: "A. fw.worldskills.org"
const AREA_RE = /^([가-하])\.\s*(.{2,40})$/;                                    // "가. DNS 서비스"
const SKIP_AREA = /과제 ?개요|소프트웨어|지급 ?재료|주의 ?사항|네트워크 ?구성도|시스템 ?구성표|논리적 ?연결도|라우팅 ?구성도|주소 ?할당표|배포 ?자료/;

function splitModules(t) {
  const L = lines(read(t.task));
  // "2. 과제 요구사항" ~ "3. 부록" 구간만 (없으면 전체)
  let s = L.findIndex(l => /^2\.\s*과제\s*요구\s*사항/.test(l));
  let e = L.findIndex((l, i) => i > s && /^3\.\s*부록/.test(l));
  const body = L.slice(s >= 0 ? s + 1 : 0, e > 0 ? e : L.length);
  const mods = [];
  let host = '', cur = null;
  const push = () => { if (cur && cur.text.length) mods.push(cur); };
  for (const l of body) {
    const h = HOST_RE.exec(l);
    if (h) { push(); cur = null; host = h[2]; continue; }
    const a = AREA_RE.exec(l);
    if (a && !SKIP_AREA.test(a[2])) {
      push();
      cur = { title: a[2].trim(), host, text: [] };
      continue;
    }
    if (cur) cur.text.push(l);
  }
  push();
  // 2020/2021처럼 "가." 체계가 없으면 짧은 제목 줄 기준으로 분해
  if (mods.length < 4) {
    const alt = [];
    let c = null;
    // 따옴표로 시작하는 줄(“This is ELECTPLUS Page.” 같은 웹 페이지 문구)은 제목이 아니다
    const isTitle = l => l.length <= 28 && !/[다요]\.?$|[.:;,)]$|^\d|^-|^│|^\[\[|^["“‘']/.test(l) && /[A-Za-z가-힣]/.test(l);
    // 번호 붙은 부록 제목("4. IP Address Table" 등)에서 앞 모듈을 끝낸다 — 주소표가 마지막 장비 모듈(2020-3 remote)에 붙던 것
    const isAppendix = l => /^\d+\.\s*(IP\s*Address\s*Table|주소\s*할당표|IP\s*주소\s*표)/i.test(l) || (/^\d+\.\s*\S/.test(l) && SKIP_AREA.test(l) && l.length <= 28);
    for (const l of L) {
      if (isAppendix(l)) { if (c && c.text.length >= 1) alt.push(c); c = null; continue; }
      if (isTitle(l)) { if (c && c.text.length >= 1) alt.push(c); c = { title: l, host: '', text: [] }; }
      else if (c) c.text.push(l);
    }
    if (c && c.text.length) alt.push(c);
    return alt.filter(m => m.text.join(' ').replace(/\[\[표:\d+\]\]/g, ' '.repeat(100)).length > 40); // 표 한 줄([[표:k]])은 긴 내용으로 친다
  }
  return mods;
}

const all = [];
for (const t of cat.tasks.filter(x => x.generator !== false)) {
  const mods = splitModules(t);
  const tbls = readTables(t.task);
  mods.forEach((m, i) => {
    // 끝에 붙어 온 다음 대단원 제목("E. VPN 및 보안" 같은 영문 대문자 장 제목)은 뗀다
    const text = m.text.join('\n').replace(/(\n\s*[A-Z]\.\s+[^\n]{1,40}\s*)+$/, '');
    const tables = {};
    for (const k of text.matchAll(/^\[\[표:(\d+)\]\]$/gm)) if (tbls[+k[1]]) tables[k[1]] = tbls[+k[1]];
    // 글자 수는 표 내용을 펼친 길이로 센다(모듈 거르기 기준이 예전과 같도록)
    const plain = text.replace(/^\[\[표:(\d+)\]\]$/gm, (x, k) => tbls[+k] ? tbls[+k].rows.map(r => r.filter(Boolean).map(c => c.t.replace(/\n/g, ' ')).join(' │ ')).join('\n') : '');
    all.push({
      id: `${t.id}-m${String(i + 1).padStart(2, '0')}`, task: t.id, year: t.year, section: t.section,
      host: m.host, title: m.title, text, chars: plain.length, ...(Object.keys(tables).length ? { tables } : {}),
    });
  });
}
require('./module_hosts').apply(all); // 장비 머리 줄을 못 읽은 모듈의 host 수동 지정(data/module_hosts.json)
fs.writeFileSync(path.join(ROOT, 'data/modules.json'), JSON.stringify(all, null, 1), 'utf8');
if (process.argv.includes('--titles')) {
  for (const t of cat.tasks.filter(x => x.generator !== false)) {
    const ms = all.filter(m => m.task === t.id);
    console.log(`\n## ${t.id} (${ms.length}개)`);
    console.log(ms.map(m => `${m.host ? m.host + ' › ' : ''}${m.title} [${m.chars}]`).join(' | '));
  }
} else console.log(`모듈 ${all.length}개 → data/modules.json`);
