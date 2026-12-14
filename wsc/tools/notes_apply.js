// 솔루션 재구성: 본문 = 만점에 필요한 설정만, 나머지는 "issue" / "채점 확인" 장으로 이동 (사용자 지시 2026-12-03)
// node tools/notes_apply.js [--dry] [id...]
//   입력: data/restructure/<id>.cls.tsv (notes_classify.js) + data/restructure/overrides.txt (사람 검토)
//   분류: D 그대로 · K 본문 작업 줄로 유지(// → "- ") · I issue 로 · C 채점 확인 으로 · 뒤에 + = 아래 블록까지
//   "**검증 [N]**" 줄과 "### 검증 포인트" / "### 채점지 원문…" 소제목 블록은 통째로 채점 확인으로.
//   기존 "N. 자주 막히는 곳" → "N. issue", "N. 채점 체크리스트(…)"/"N. 전체 체크리스트(…)" → "N. 채점 확인(…)". 없으면 끝에 새 장.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2); const DRY = args.includes('--dry');
let ids = args.filter((a) => a !== '--dry');
const RS = path.join(ROOT, 'data', 'restructure');
if (!ids.length) ids = fs.readdirSync(RS).filter((f) => /^\d{4}-\d\.cls\.tsv$/.test(f)).map((f) => f.slice(0, 6));
const OV = {};
for (const l of fs.readFileSync(path.join(RS, 'overrides.txt'), 'utf8').split('\n')) {
  const m = l.match(/^(\d{4}-\d)\s+(\d+)\s+([DKIC])(\+?)/); if (m) (OV[m[1]] ||= {})[m[2]] = m[3] + m[4];
}
const isFence = (l) => /^\s*(`{3,}|~{3,})/.test(l);
const secName = (h) => h.replace(/^#+\s*/, '').replace(/(\s*\[[^\]]+\](?:\s*~\s*\[[^\]]+\])?)+\s*$/, '').replace(/\s*\((?:[A-Z]-[가-힣])\)\s*$/, '').trim();

for (const id of ids) {
  const file = path.join(ROOT, '기출솔루션', id, '솔루션.md');
  const L = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const cls = {};
  for (const r of fs.readFileSync(path.join(RS, id + '.cls.tsv'), 'utf8').trim().split('\n')) { const [n, c, kind] = r.split('\t'); cls[n] = { c, kind }; }
  for (const [n, c] of Object.entries(OV[id] || {})) cls[n] = { ...(cls[n] || {}), c };
  for (const v of Object.values(cls)) if (v.kind === 'SEC' || v.kind === 'H3') v.c = v.c === 'I' && v.kind === 'H3' ? 'I' : 'D';

  const body = []; const moved = { I: [], C: [] }; // [장 이름, 줄들]
  let sec = '과제 개요', fence = false, i = 0;
  const push = (k, lines, where = sec) => { const last = moved[k][moved[k].length - 1]; if (last && last[0] === where) last[1].push(...lines); else moved[k].push([where, [...lines]]); };
  const takeBlock = (start) => { // start 줄 다음의 붙어 있는 블록(코드 펜스는 닫힐 때까지)
    const out = []; let j = start + 1, inF = false;
    while (j < L.length) { const l = L[j]; if (!inF && l.trim() === '') break; if (!inF && /^#{1,6} /.test(l)) break; if (isFence(l)) inF = !inF; out.push(l); j++; if (!inF && out.length && isFence(l) && L[j] !== undefined && L[j].trim() === '') break; }
    return [out, j];
  };
  while (i < L.length) {
    const l = L[i];
    if (fence) { body.push(l); if (isFence(l)) fence = false; i++; continue; }
    if (isFence(l)) { fence = true; body.push(l); i++; continue; }
    if (/^## /.test(l)) { sec = secName(l); body.push(l); i++; continue; }
    if (/^### (검증 포인트|채점지 원문)/.test(l)) { // 소제목 블록 통째로
      let j = i + 1, inF = false; while (j < L.length && (inF || !/^#{2,3} /.test(L[j]))) { if (isFence(L[j])) inF = !inF; j++; }
      push('C', ['#' + l, ...L.slice(i + 1, j).map((x) => (/^#### /.test(x) ? '#' + x : x))]); i = j; continue;
    }
    let v = cls[String(i + 1)];
    if ((!v || v.c === 'C') && /^(- )?\*\*(검증|확인)/.test(l)) v = { c: 'C+' }; // "**검증 [N]**" 확인 줄 + 바로 아래 붙은 목록·코드
    if (!v || v.c === 'D') { body.push(l); i++; continue; }
    const c = v.c[0], plus = v.c.endsWith('+');
    if (c === 'K') { body.push(l.replace(/^(\s*)\/\/\s*/, '$1- ')); i++; continue; }
    let lines = [l.replace(/^\s*\/\/\s*/, '- ')], j = i + 1;
    if (plus) { const [b, e] = takeBlock(i); lines.push(...b); j = e; }
    else if (/^\s*- /.test(l)) { const ind = l.match(/^\s*/)[0].length; while (j < L.length && L[j].trim() && L[j].match(/^\s*/)[0].length > ind) lines.push(L[j++]); }
    { let inF = false; lines = lines.map((x) => { if (isFence(x)) { inF = !inF; return x; } return !inF && x.trim() && !/^\s*(- |\d+\. |#|\|)/.test(x) ? '- ' + x.trim() : x; }); }
    push(c, lines); i = j;
  }

  // 장 이름 바꾸기 + 메모 붙이기
  const out = []; let issueAt = -1, checkAt = -1;
  for (const l of body) {
    let x = l;
    if (/^## (\d+\. )?자주 막히는 곳/.test(x)) x = x.replace(/자주 막히는 곳.*$/, 'issue');
    if (/^## (\d+\. )?(채점|전체) 체크리스트/.test(x)) x = x.replace(/(채점|전체) 체크리스트/, '채점 확인');
    out.push(x);
  }
  const fmt = (groups) => groups.flatMap(([s, ls]) => ['', `### ${s}`, ...ls]);
  const insertAfterSection = (re, lines, title) => {
    let s = out.findIndex((x) => re.test(x));
    if (s < 0) { out.push('', `## ${title}`, ...lines); return 'new'; }
    let e = s + 1, inF = false; while (e < out.length && (inF || !/^## /.test(out[e]))) { if (isFence(out[e])) inF = !inF; e++; }
    while (e > s + 1 && out[e - 1].trim() === '') e--;
    out.splice(e, 0, ...lines); return 'append';
  };
  const r1 = moved.C.length ? insertAfterSection(/^## (\d+\. )?채점 확인/, fmt(moved.C), '채점 확인') : '-';
  const r2 = moved.I.length ? insertAfterSection(/^## (\d+\. )?issue\s*$/, fmt(moved.I), 'issue') : '-';
  const text = out.join('\n').replace(/\n{3,}/g, (m, off, s) => '\n\n'); // 코드 밖 빈 줄 정리는 아래에서
  // 코드 블록 안 빈 줄은 보존: 원래 줄 기준으로 다시 조립
  const fin = []; let inF = false, blank = 0;
  for (const x of out) { if (isFence(x)) inF = !inF; if (!inF && x.trim() === '') { if (++blank > 1) continue; } else blank = 0; fin.push(x); }
  const nI = moved.I.reduce((a, g) => a + g[1].length, 0), nC = moved.C.reduce((a, g) => a + g[1].length, 0);
  console.log(id, `issue ${nI}줄(${r2})`, `채점확인 ${nC}줄(${r1})`, `본문 ${L.length}→${fin.length - nI - nC}`);
  if (!DRY) fs.writeFileSync(file, fin.join('\n'));
  else fs.writeFileSync(path.join(RS, id + '.dry.md'), fin.join('\n'));
}
