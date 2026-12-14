#!/usr/bin/env node
// 기출 과제지·채점기준표 → PDF 모음 (기록 폴더 2027 WSC/기출PDF/<연도>/<N>과제/)
// 사용법: node tools/exam_pdf.js --list <목록.tsv> [--only 2020-1]
//   hwp/hwpx/docx → 목록(원본<TAB>출력<TAB>delete|recolor|hybrid)에 적고, 변환은 PowerShell에서
//     tools/hwp2pdf.ps1 -ListFile <목록> -StripRed  /  node tools/docx2pdf.js <목록> --strip-red
//   pdf → tools/strip_red.js pdf 로 적색 제거본 저장 / 채점스크립트 txt → 그대로 복사
// 적색 처리(사용자 지시 2026-12-03: 적색 표시 제거, 지역별 추가과제는 쓰지 않고 카탈로그의 대표 과제 하나만):
//   기본 = 적색 글자 삭제(나중에 추가된 요구사항/0.10점 항목). RED_POLICY의 파일은 적색이 '기대 출력 강조'라
//   지우면 채점 기준이 사라지므로 검정으로만 바꾼다(del: 점수표 쪽은 추가 항목이라 삭제).
// 기출 원본은 읽기 전용: 원본 폴더에는 아무것도 쓰지 않는다. 2020-4는 카탈로그에서 제외되어 있다.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = require('./originals')(); // 기출 원본 폴더(tools/originals.js)
const OUT = path.join(SRC, '2027 WSC', '기출PDF');
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const only = arg('--only');
// 원본 폴더 이름이 바뀐 경우 대응 (2025년 전국 → 2025 전국, 2026-12-03 확인). catalog·corpus는 옛 이름 그대로 둔다.
const srcPath = (rel) => {
  const p = path.join(SRC, rel);
  if (fs.existsSync(p)) return p;
  const q = path.join(SRC, rel.replace(/^2025년 전국/, '2025 전국'));
  if (fs.existsSync(q)) return q;
  throw new Error('원본 없음: ' + rel);
};
const RED_POLICY = {
  // 2018: 적색이 정정·강조(빼면 배점 25점이 안 맞음), 2019-3 채점지: 적색은 '※' 채점 안내
  '2018-1 task': { recolor: true }, '2018-1 grading': { recolor: true }, '2018-2 task': { recolor: true }, '2018-2 grading': { recolor: true },
  '2018-3 task': { recolor: true }, '2018-3 grading': { recolor: true }, '2019-3 grading': { recolor: true },
  '2023-3 grading': { recolor: true, del: '1-2' },
  '2025-1 grading': { recolor: true }, '2025-2 grading': { recolor: true },
  '2025-3 grading': { recolor: true }, '2025-4 grading': { recolor: true },
  '2021-4 grading': { recolor: true },
  // hwp 혼합: 점수표의 적색(추가 항목)은 삭제, 채점 상세의 적색(기대 출력 강조)은 검정
  '2024-1 grading': { hybrid: true }, '2024-3 grading': { hybrid: true }, '2024-4 grading': { hybrid: true },
};
const { execFileSync } = require('child_process');
const lines = [];
for (const t of cat.tasks) {
  if (only && t.id !== only) continue;
  const dir = path.join(OUT, String(t.year), `${t.section}과제`);
  fs.mkdirSync(dir, { recursive: true });
  // parts: 한 과제가 지역별 여러 장(2019-4)이면 과제지-경북.pdf 처럼 나눠 만든다
  const jobs = t.parts ? t.parts.flatMap(p => [['task', '과제지-' + p.region, p.task], ['grading', '채점기준표-' + p.region, p.grading]]) : [['task', '과제지', t.task], ['grading', '채점기준표', t.grading]];
  for (const [key, name, rel] of jobs) {
    if (!rel) continue;
    const src = srcPath(rel);
    const dst = path.join(dir, `${name}.pdf`);
    const pol = RED_POLICY[`${t.id} ${key}`] || {};
    if (path.extname(src).toLowerCase() === '.pdf') {
      const a = [path.join(__dirname, 'strip_red.js'), 'pdf', src, dst]; if (pol.recolor) a.push('--recolor'); if (pol.del) a.push('--delete-pages=' + pol.del);
      process.stdout.write(`${t.id} ${name}: ` + execFileSync(process.execPath, a, { encoding: 'utf8' }));
    } else lines.push(`${src}\t${dst}\t${pol.recolor ? 'recolor' : pol.hybrid ? 'hybrid' : 'delete'}`);
  }
  if (t.script) { fs.copyFileSync(srcPath(t.script), path.join(dir, '채점스크립트.txt')); console.log('copy', t.id, '채점스크립트'); }
}
const list = arg('--list');
if (list) { fs.writeFileSync(list, '﻿' + lines.join('\n') + '\n'); console.log(`변환 목록 ${lines.length}개 → ${list}`); }
