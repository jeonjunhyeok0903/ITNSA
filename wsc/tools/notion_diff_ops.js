// 노션에 올라가 있는 판(old)과 새 판(new)의 블록 차이로 update_content 목록 만들기
// node tools/notion_diff_ops.js <old 폴더> <new 폴더> <id> [file...]  → stdout: 파일마다 한 줄 JSON
//   {file, page, mode: none|ops|replace|new, ops?, start?, end?, why?}
//   노션 저장형: `x` → <code>x</code>, **x** → <b>x</b>, [ ] → \[ \], 붙은 줄은 <br /> 로 한 블록.
//   표·코드 블록이 바뀌거나 같은 블록이 여러 번 나오면 replace(통째 교체)로 돌린다.
const fs = require('fs'), path = require('path');
const argv = process.argv.slice(2); const MERGE = argv.includes('--merge');
const [oldDir, newDir, id, ...only] = argv.filter((a) => a !== '--merge');
const PAGES = require('../data/notion_solution_pages.json')[id] || [];
const isF = (l) => /^\s*(`{3,}|~{3,})/.test(l);
function blocks(text) {
  const L = text.replace(/\n$/, '').split('\n'); const B = []; let cur = null, fence = false;
  const close = () => { if (cur) B.push(cur); cur = null; };
  for (const l of L) {
    if (fence) { cur.lines.push(l); if (isF(l)) { fence = false; close(); } continue; }
    if (isF(l)) { close(); cur = { t: 'code', lines: [l] }; fence = true; continue; }
    if (!l.trim()) { close(); continue; }
    if (/^#{1,6} /.test(l) || l.trim() === '---') { close(); B.push({ t: 'h', lines: [l] }); continue; }
    if (/^\s*\|/.test(l)) { if (!cur || cur.t !== 'table') { close(); cur = { t: 'table', lines: [] }; } cur.lines.push(l); continue; }
    if (/^\s*(- |\d+\. )/.test(l)) { close(); cur = { t: 'li', lines: [l] }; continue; }
    if (cur && (cur.t === 'p' || cur.t === 'li')) { cur.lines.push(l); continue; }
    close(); cur = { t: 'p', lines: [l] };
  }
  close(); return B.map((b) => ({ ...b, md: b.lines.join('\n') }));
}
function conv(b) { // md 블록 → 노션 저장형 (문단·목록만)
  const inl = (s) => s.split(/(`[^`]+`)/).map((seg, i) => (i % 2 ? `<code>${seg.slice(1, -1)}</code>` : seg.replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>'))).join('')
    .replace(/\*\*(<code>[^<]*<\/code>)\*\*/g, '<b>$1</b>')
    .split(/(<code>.*?<\/code>)/).map((seg, i) => (i % 2 ? seg : seg.replace(/(?<!\\)\*/g, '\\*'))).join(''); // 코드 밖 * → \*
  return b.lines.map((l, i) => (i === 0 ? inl(l.trimEnd()) : inl(l.trim()))).join('<br />');
}
// 노션은 문단의 도메인을 자동 링크로 저장한다 → [x](http://x) 변형도 함께 보낸다(안 맞는 쪽은 경고만 남음)
const DOM = /(?<![\w@:[-])([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(com|net|org|kr|ru|io|plus|co|local|cf|paris))(?![\w-]|\.[A-Za-z])/gi;
const MAIL = /(?<![\w.[-])([\w.-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g; // 메일 주소 → [x](mailto:x)
const URL = /(?<![[(])(https?:\/\/[^\s<]+)/g; // URL(뒤에 붙은 한글까지) → [x](퍼센트 인코딩)
function linkVariants(s) {
  const seg = s.split(/(<code>.*?<\/code>)/);
  const mk = (loc) => seg.map((x, i) => (i % 2 ? x : x
    .replace(URL, (m) => `\u0000${m}\u0000`)
    .replace(MAIL, (m) => `\u0001${m}\u0001`)
    .split(/(\u0000[^\u0000]*\u0000|\u0001[^\u0001]*\u0001)/).map((y) => (y[0] === '\u0000' ? `[${y.slice(1, -1)}](${encodeURI(y.slice(1, -1))})` : y[0] === '\u0001' ? `[${y.slice(1, -1)}](mailto:${y.slice(1, -1)})` : y.replace(DOM, (m, d, tld) => (tld.toLowerCase() === 'local' && !loc ? m : `[${m}](http://${m})`)))).join(''))).join('');
  return [...new Set([mk(true), mk(false)])].filter((v) => v !== s);
}
function lcs(a, b) {
  const n = a.length, m = b.length, d = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) d[i][j] = a[i] === b[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { out.push(['=', i, j]); i++; j++; } else if (d[i + 1][j] >= d[i][j + 1]) out.push(['-', i++, -1]); else out.push(['+', -1, j++]); }
  while (i < n) out.push(['-', i++, -1]); while (j < m) out.push(['+', -1, j++]); return out;
}
const files = only.length ? only : fs.readdirSync(path.join(newDir, id)).filter((f) => f.endsWith('.md')).sort();
for (const f of files) {
  const n = f === '00.md' ? 0 : parseInt(f, 10) + 0;
  const page = /^\d\d\.md$/.test(f) ? PAGES[f === '00.md' ? 0 : n] : null;
  const nf = path.join(newDir, id, f), of = path.join(oldDir, id, f);
  if (!fs.existsSync(of)) { console.log(JSON.stringify({ file: f, page, mode: 'new' })); continue; }
  const A = blocks(fs.readFileSync(of, 'utf8')), Bn = blocks(fs.readFileSync(nf, 'utf8'));
  const d = lcs(A.map((x) => x.md), Bn.map((x) => x.md));
  if (d.every((x) => x[0] === '=')) { console.log(JSON.stringify({ file: f, page, mode: 'none' })); continue; }
  const ops = []; let start = [], end = [], why = '';
  // 변경 묶음(hunk) 단위: 연속된 -/+ 를 모아 처리
  let k = 0;
  const firstEq = d.findIndex((x) => x[0] === '='); const lastEq = d.length - 1 - [...d].reverse().findIndex((x) => x[0] === '=');
  while (k < d.length) {
    if (d[k][0] === '=') { k++; continue; }
    let e = k; while (e < d.length && d[e][0] !== '=') e++;
    const del = d.slice(k, e).filter((x) => x[0] === '-').map((x) => A[x[1]]), add = d.slice(k, e).filter((x) => x[0] === '+').map((x) => Bn[x[2]]);
    const prev = k > 0 ? A[d[k - 1][1]] : null;
    if ([...del].some((b) => b.t === 'code' || b.t === 'table')) { why = 'code/table 삭제·변경'; break; }
    if (!del.length) { // 순수 삽입
      if (k === 0 || firstEq < 0 || k < firstEq) { start.push(...add.map((b) => b.md)); }
      else if (e >= d.length || k > lastEq) { end.push(...add.map((b) => b.md)); }
      else if (prev && (prev.t === 'p' || prev.t === 'li' || prev.t === 'h')) ops.push({ old_str: conv(prev), new_str: [prev.md, ...add.map((b) => b.md)].join('\n\n'), _p: prev });
      else { why = '코드 뒤 삽입'; break; }
    } else {
      del.forEach((b, i) => {
        const nw = i === del.length - 1 ? add.map((x) => x.md).join('\n\n') : '';
        ops.push({ old_str: conv(b), new_str: nw, _p: b });
      });
    }
    k = e;
  }
  if (!why && MERGE) { // START/END 를 첫·끝 블록 op 에 합쳐 update_content 한 번으로 (코드·표·중복이면 그대로 둠)
    const allc = A.filter((b) => b.t !== 'code' && b.t !== 'table').map(conv);
    const glue = (b, pre, post) => {
      if (!b || b.t === 'code' || b.t === 'table' || allc.filter((x) => x === conv(b)).length !== 1) return false;
      const o = ops.find((x) => x._p === b);
      if (o) o.new_str = [pre, o.new_str, post].filter(Boolean).join('\n\n');
      else ops.push({ old_str: conv(b), new_str: [pre, b.md, post].filter(Boolean).join('\n\n'), _p: b });
      return true;
    };
    if (start.length && glue(A[0], start.join('\n\n'), '')) start = [];
    if (end.length && A.length > 1 && glue(A[A.length - 1], '', end.join('\n\n'))) end = [];
  }
  if (!why) {
    // 유일성: 노션 저장형이 페이지에 한 번만 나와야 함(제목은 "## x" 그대로, 노션은 색칠 등으로 다를 수 있어 제외)
    const all = A.filter((b) => b.t !== 'code' && b.t !== 'table').map(conv);
    for (const o of ops) {
      if (all.filter((x) => x === o.old_str).length > 1) { why = '중복 블록'; break; }
      if (all.join('\n').split(o.old_str).length > 2) { why = '다른 블록 안에도 있는 짧은 블록(Multiple matches)'; break; } // 노션은 부분 문자열로 찾는다
      if (/\\[<~$*]|<[A-Za-z]|https?:|[A-Za-z0-9-]+\.[a-z]{2,}\b/.test(o.old_str.replace(/<\/?(code|b|br \/)>/g, ''))) { o._risky = true; }
      delete o._p;
    }
    if (!why) for (const o of [...ops]) for (const v of linkVariants(o.old_str)) ops.push({ old_str: v, new_str: o.new_str });
  }
  if (why) { console.log(JSON.stringify({ file: f, page, mode: 'replace', why })); continue; }
  console.log(JSON.stringify({ file: f, page, mode: 'ops', ops, start: start.join('\n\n'), end: end.join('\n\n') }));
}
