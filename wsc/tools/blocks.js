#!/usr/bin/env node
// 서비스 × 난이도 블록으로 새 과제 만들기
//   node tools/blocks.js --service dns --level 하|중|상 [--seed 7] [--out 폴더]
//   → 과제지.md · 모범답안.md · 채점스크립트.txt(자동 판정 줄 포함) · 채점기준표.md  (풀이 랩 tools/vmlab 형식)
'use strict';
const fs = require('fs');
const path = require('path');
const { rng } = require('./gen-core');
const ROOT = path.resolve(__dirname, '..');
const LEVELS = { 하: 1, 중: 2, 상: 3 };
const GA = ['가', '나', '다', '라', '마', '바'];

function render(service, levelName, seed, override) {
  const level = LEVELS[levelName];
  if (!level) throw new Error('--level 은 하, 중, 상 중 하나');
  if (!fs.existsSync(path.join(__dirname, 'blocks', service + '.js'))) throw new Error('블록 없는 서비스: ' + service);
  const mod = require('./blocks/' + service);
  const block = mod.build(mod.params(rng(seed), override), level);
  const total = block.sections.reduce((s, x) => s + x.checks.reduce((a, c) => a + c.pts, 0), 0);
  const minutes = block.sections.reduce((s, x) => s + x.minutes, 0);
  const title = `${block.name} 연습 과제 (난이도 ${levelName}, seed ${seed})`;

  const cover = `<table class="cover keep"><tbody><tr><td>직 종 명</td><td>IT네트워크시스템</td><td>과 제 명</td><td>Linux Environments</td><td>과제번호</td><td>제${block.section}과제</td></tr></tbody></table>`;
  const task = [`# ${title}`, '', cover, '', `- 예상 소요: ${minutes}분 · 배점: ${total}점 · Debian 13.2`, '- 관리자 "root", 기본 사용자 "sysop", 암호 "Skill39\\*\\*"', '',
    '## 2. 과제 요구사항', ''];
  const answer = [`# ${title} — 모범답안`, ''];
  const script = [`# ${title} 채점 스크립트`, ''];
  const grade = [`# ${title} — 채점기준표`, '', '| 번호 | 항목 | 장비 | 명령 | 기대 출력(정규식) | 배점 |', '|---|---|---|---|---|---|'];
  let no = 0;
  block.sections.forEach((s, i) => {
    task.push(`### ${GA[i]}. ${s.title}`, '', ...s.req.map(r => `- ${r}`), '');
    const nums = s.checks.map(c => {
      no++;
      script.push(`# ${no}번`, `# 장비: ${c.host}`, ...c.expect.map(e => `# 기대: ${e}`), `# 배점: ${c.pts}`, ...c.cmds, '');
      const cell = x => x.replace(/\|/g, '\\|');
      grade.push(`| ${no} | ${c.title} | ${c.host} | \`${cell(c.cmds.join(' ; '))}\` | \`${cell(c.expect.join('  &  '))}\` | ${c.pts} |`);
      return `[${no}]`;
    });
    answer.push(`## ${GA[i]}. ${s.title}  ${nums.join(' ')}`, '', ...s.answer().flatMap(x => [x, '']));
  });
  task.push('## 3. 부록', '', '### 가. 시스템 구성표', '', '<table><thead><tr><th>Device</th><th>IP Address</th><th>Services</th><th>Note</th></tr></thead><tbody>',
    ...block.devices.map(d => `<tr><td>${d.name}</td><td>${d.ip}/24</td><td>${d.svc}</td><td></td></tr>`), '</tbody></table>', '');
  return { block, total, minutes, files: { '과제지.md': task.join('\n'), '모범답안.md': answer.join('\n'), '채점스크립트.txt': script.join('\n'), '채점기준표.md': grade.join('\n') + '\n' } };
}

module.exports = render;

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
  const service = (arg('service') || 'dns').toLowerCase(), level = arg('level') || '중';
  const seed = +(arg('seed') || Math.floor(Math.random() * 1e6));
  const r = render(service, level, seed);
  const dir = arg('out') || path.join(ROOT, 'tasks', `${r.block.section}과제`, `B-${service.toUpperCase()}-L${LEVELS[level]}-${seed}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, c] of Object.entries(r.files)) fs.writeFileSync(path.join(dir, n), c, 'utf8');
  console.log(`생성: ${path.relative(ROOT, dir)} (${r.total}점, 예상 ${r.minutes}분)`);
}
