// 솔루션.md 본문에서 "만점 설정"이 아닌 후보 줄 뽑기 → data/restructure/<id>.tsv (줄번호 \t 장 \t 종류 \t 원문)
// 종류: HDR 머리말 bullet, SEC/H3 ⚠️ 제목, // 해설, WARN ⚠️ 줄, P 일반 문단 (뒤에 F = 바로 다음 줄이 코드 블록)
// node tools/notes_extract.js [id...]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '기출솔루션');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(root).filter((d) => /^\d{4}-\d$/.test(d));
for (const id of ids) {
  const L = fs.readFileSync(path.join(root, id, '솔루션.md'), 'utf8').replace(/\r\n/g, '\n').split('\n');
  let fence = null, sec = '(머리말)'; const rows = [];
  L.forEach((l, i) => {
    const m = l.match(/^\s*(`{3,}|~{3,})/);
    if (fence) { if (m && /^\s*(`{3,}|~{3,})\s*$/.test(l) && l.trim()[0] === fence[0] && l.trim().length >= fence.length) fence = null; return; }
    if (m) { fence = m[1]; return; }
    if (/^## /.test(l)) { sec = l.slice(3); if (l.includes('⚠️')) rows.push([i + 1, sec, 'SEC', l]); return; }
    if (/^###/.test(l)) { if (l.includes('⚠️')) rows.push([i + 1, sec, 'H3', l]); return; }
    if (/^\s*\|/.test(l)) return;
    const nf = /^\s*(`{3,}|~{3,})/.test(L[i + 1] || '') ? 'F' : '';
    if (/^\s*\/\//.test(l)) rows.push([i + 1, sec, '//' + nf, l]);
    else if (l.includes('⚠️')) rows.push([i + 1, sec, 'WARN' + nf, l]);
    else if (sec === '(머리말)') { if (/^- /.test(l)) rows.push([i + 1, sec, 'HDR', l]); }
    else if (l.trim() && !/^\s*([-*#<>]|\d+\.|`|\[)/.test(l)) rows.push([i + 1, sec, 'P' + nf, l]);
  });
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'restructure', id + '.tsv'), rows.map((r) => r.join('\t')).join('\n') + '\n');
  const c = {}; rows.forEach((r) => (c[r[2]] = (c[r[2]] || 0) + 1));
  console.log(id, rows.length, JSON.stringify(c));
}
