#!/usr/bin/env node
// 기출 과제별 "요약 카드"(analysis/cards/<id>.md) 자동 생성
// 내용: 기본 정보, 개요, 목차, 탐지 기술, 배점 합계, 채점 항목 후보, 원본/추출 파일 경로
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
const matrix = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/topic_matrix.json'), 'utf8'));
const SRC = require('./originals')(); // 기출 원본 폴더(tools/originals.js)
// keepRed: 적색이 정정·강조인 과제(2018)는 적색 포함 원문(.full.txt)을 읽는다
const read = (rel, keepRed) => { const f = x => path.join(ROOT, 'corpus', rel + x); const p = keepRed && fs.existsSync(f('.full.txt')) ? f('.full.txt') : f('.txt'); return rel && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null; // 새로 넣은 과제 카드만: --only 2018-1,2018-2 (다른 카드의 수동 메모를 안 덮음)

function outline(s) {
  const out = [];
  for (const l of s.split(/\r?\n/)) for (const seg of l.replace(/^[│\s]+/, '').split(/ \/ /)) {
    const t = seg.trim();
    if (/^[가-하]\.\s*\S/.test(t) && t.length < 60) out.push(t);
  }
  return [...new Set(out)];
}

function gradingItems(s) {
  // "│ 번호 │ 항목명 │ 배점" 패턴에서 (번호, 항목명, 배점) 후보를 추출
  const items = [];
  const re = /│\s*(\d{1,2})\s*│\s*([^│\n]{2,40}?)\s*│\s*(\d+\.\d{1,2})\s*(?=│|\n|$)/g;
  let m; while ((m = re.exec(s))) items.push(`${m[1]}. ${m[2].trim()} (${m[3]})`);
  return items;
}

fs.mkdirSync(path.join(ROOT, 'analysis/cards'), { recursive: true });
const index = [];
for (const t of cat.tasks) {
  if (only && !only.includes(t.id)) continue;
  const task = [t.task, ...(t.variants || [])].map(f => read(f, t.keepRed)).join('\n');
  const grading = read(t.grading, t.keepRed);
  const sec = matrix[String(t.section)];
  const col = sec.tasks.indexOf(t.id);
  const techs = sec.rows.filter(r => r.marks[col]).sort((a, b) => b.marks[col] - a.marks[col]).map(r => `${r.name}${r.marks[col] >= 5 ? '★' : ''}`);
  const ov = (task.match(/과제 ?개요[\s\S]{0,60}?\n?([^\n]{20,600})/) || [])[1] || '';
  const pw = (task.match(/"([^"]{4,20})"\s*(?:을|를|으로|로)?\s*(?:기본값|default)/) || task.match(/password:\s*(\S+)/i) || [])[1] || '?';
  const os = [...new Set((task.match(/(Debian(?: Linux)? \d[\d.x]*|Windows Server \d{4}[^\n│]{0,12}|Windows 1[01][^\n│]{0,10}|Packet ?Tracer[ \d.]*|CML[^\n│]{0,10}|IOS[^\n│]{0,15})/gi) || []).map(x => x.trim()))].slice(0, 5);
  const tot = (grading.match(/합\s*계[^0-9]{0,12}([0-9]+(?:\.[0-9]+)?)/) || [])[1] || '?';
  const items = gradingItems(grading);
  const md = [
    `# ${t.id} — ${cat.sections[t.section].name} (${t.region})`, '',
    '| 항목 | 내용 |', '|---|---|',
    `| 연도/과제 | ${t.year}년 제${t.section}과제 |`,
    `| 플랫폼/버전 | ${os.join(', ') || '-'} |`,
    `| 기본 암호 | \`${pw}\` |`,
    `| 배점 합계 | ${grading ? tot : '채점지 없음'} |`,
    `| 채점 스크립트 | ${t.script ? '있음' : '없음'} |`,
    t.note ? `| 비고 | ${t.note} |` : '', '',
    '## 과제 개요', '', ov.replace(/\s+/g, ' ').trim() || '(자동 추출 실패 — 원문 참고)', '',
    '## 목차(요구사항 영역)', '', ...outline(task).map(x => `- ${x}`), '',
    '## 탐지된 기술 (★=핵심)', '', techs.join(', ') || '-', '',
    '## 채점 항목 (자동 추출 후보)', '', items.length ? items.map(x => `- ${x}`).join('\n') : '(표 형식이 달라 자동 추출 실패 — 원문 참고)', '',
    '## 파일', '',
    `- 과제지: \`${SRC}/${t.task}\``,
    t.grading ? `- 채점기준: \`${SRC}/${t.grading}\`` : '- 채점기준: 없음',
    t.script ? `- 채점스크립트: \`${SRC}/${t.script}\`` : '',
    ...(t.variants || []).map(v => `- 변형 과제: \`${SRC}/${v}\``),
    ...(t.alternates || []).map(v => `- 다른 판(참고): \`${SRC}/${v}\``),
    ...(t.extras || []).map(v => `- 추가/예비 과제: \`${SRC}/${v}\``),
    t.pkt ? `- PT 파일: \`${SRC}/${t.pkt}\`` : '', t.topology ? `- 토폴로지: \`${SRC}/${t.topology}\`` : '', t.solution ? `- 기존 풀이: \`${SRC}/${t.solution}\`` : '',
    `- 추출 텍스트: \`corpus/${t.task}.txt\``, '',
    '## 분석 메모 (수동)', '', '- 난이도: (미평가)', '- 특징/함정:', '- 출제 재활용 포인트:', '',
  ].filter(x => x !== null).join('\n').replace(/\n{3,}/g, '\n\n');
  fs.writeFileSync(path.join(ROOT, 'analysis/cards', `${t.id}.md`), md, 'utf8');
  index.push({ id: t.id, techs: techs.length, items: items.length, tot });
}
console.log(index.map(x => `${x.id}: 기술 ${x.techs}개, 채점항목 ${x.items}개 추출, 합계 ${x.tot}`).join('\n'));
