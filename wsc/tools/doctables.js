#!/usr/bin/env node
// 2027 WSC — 기출 과제지의 표를 "구조째"(행·열·병합·정렬) 추출
//   출력: corpus/<원본 경로>.mod.txt   — 본문 텍스트(적색 제외). 표는 [[표:k]] 한 줄로 대체(레이아웃용 큰 표는 내용을 풀어 씀)
//         corpus/<원본 경로>.tables.json — k번째 표 { rows: [[{t, rs, cs, al}]] }  (al: L|C|R)
//   modules.js 가 .mod.txt 를 읽어 모듈에 표를 붙이고, package-core.js 가 기출과 같은 표로 다시 그린다.
// 지원: .hwp(HWP 5.x) .hwpx .docx .pdf(pdftotext -bbox-layout 좌표로 표 추정)
// 사용법: node tools/doctables.js            → data/catalog.json 의 과제지(+채점지) 전부
//         node tools/doctables.js --only 2018-1,2019-2 → 그 기출만(나머지 corpus는 건드리지 않음)
//         node tools/doctables.js <파일> [--keep-red]  → 표준출력(확인용)
// 카탈로그에 keepRed: true인 기출(2018 — 적색이 정정·강조)은 적색도 본문으로 읽는다
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const CFB = require('cfb');
const JSZip = require('jszip');

const ROOT = path.resolve(__dirname, '..');
const SRC = require('./originals')(); // 기출 원본 폴더(tools/originals.js)

// ───── 적색(무시 대상) 판별 — extract.js 와 같은 기준 ─────
let keepRed = process.argv.includes('--keep-red');
const isRedRGB = (r, g, b) => !keepRed && r >= 0xb0 && g <= 0x70 && b <= 0x70;
const isRedHex = hex => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); return !!m && isRedRGB(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)); };

// ───── 공통: 문서 빌더 (본문 줄 + 중첩 표) ─────
function Builder() {
  const out = [], tables = [], stack = [];
  const target = () => { const t = stack[stack.length - 1]; return t && t.cur ? t.cur.lines : out; };
  return {
    line(s, tgt) { (tgt || target()).push(s); },
    target,
    open(level) { const id = tables.length; tables.push(null); const parent = target(); stack.push({ id, level, cells: [], cur: null, parent }); return id; },
    cell(c) { const t = stack[stack.length - 1]; if (!t) return; t.cur = Object.assign({ lines: [], al: 'L' }, c); t.cells.push(t.cur); },
    top() { return stack[stack.length - 1]; },
    depth() { return stack.length; },
    close() {
      const t = stack.pop(); if (!t) return;
      this._close(t);
      // 표 조판 부호 뒤에 같은 문단으로 이어진 글(HWP)은 표 다음 줄로 — 예: 2020-3 부록 "ELEC-PC"가 ELEC-SRV 표 앞에 붙던 밀림
      if (t.after) for (const l of t.after.split('\n')) t.parent.push(l);
    },
    _close(t) {
      const txt = c => c.lines.join('\n').replace(/[ \t]+$/gm, '').replace(/^\n+|\n+$/g, '');
      const nested = t.cells.some(c => c.lines.some(l => /^\[\[표(:\d+)?\]\]$/.test(l)));
      const big = t.cells.some(c => c.lines.filter(l => l.trim()).length > 6 || txt(c).length > 220);
      if (nested || big || !t.cells.length) {       // 레이아웃 표 → 내용을 그대로 풀어 쓴다
        for (const c of t.cells) for (const l of c.lines) t.parent.push(l);
        return;
      }
      // 격자 만들기
      const nr = Math.max(...t.cells.map(c => c.row + c.rs)), nc = Math.max(...t.cells.map(c => c.col + c.cs));
      const grid = Array.from({ length: nr }, () => Array(nc).fill(undefined));
      for (const c of t.cells) {
        const x = { t: txt(c), rs: c.rs, cs: c.cs, al: c.al, red: !!c.red };
        for (let r = c.row; r < c.row + c.rs; r++) for (let k = c.col; k < c.col + c.cs; k++) if (r < nr && k < nc) grid[r][k] = { cov: x };
        grid[c.row][c.col] = x;
      }
      for (const r of grid) for (let k = 0; k < nc; k++) if (r[k] === undefined) r[k] = { t: '', rs: 1, cs: 1, al: 'L' };
      // 적색만 있던 행(적색 제외 후 빈 행)은 뺀다
      const anchorRow = (row) => row.filter(x => !x.cov);
      let rows = grid.filter(r => !(anchorRow(r).some(x => x.red) && anchorRow(r).every(x => !x.t)));
      if (!rows.length || rows.every(r => anchorRow(r).every(x => !x.t))) { return; }
      // 행을 뺐으면 세로 병합 수를 다시 센다(병합 시작 칸이 빠졌으면 첫 번째 남은 칸이 이어받음)
      const seen = new Set();
      for (let r = 0; r < rows.length; r++) for (let k = 0; k < nc; k++) {
        const x = rows[r][k]; const own = x.cov || x;
        if (seen.has(own)) continue;
        if (x.cov) { // 시작 칸이 빠짐 → 여기가 새 시작
          rows[r][k] = own;
        }
        seen.add(own);
        let n = 1; while (r + n < rows.length && rows[r + n][k].cov === own) n++;
        own.rs = n; delete own.red;
      }
      rows = rows.map(r => r.map(x => x.cov ? null : x));
      tables[t.id] = { rows };
      t.parent.push(`[[표:${t.id}]]`);
    },
    result() { while (stack.length) this.close(); return { lines: out, tables }; },
  };
}

// ───── HWP 5.x ─────
const T = { CHAR_SHAPE: 21, PARA_SHAPE: 25, PARA_HEADER: 66, PARA_TEXT: 67, PARA_CS: 68, CTRL: 71, LIST: 72, TABLE: 77 };
function hwpRecords(buf, on) {
  let p = 0;
  while (p + 4 <= buf.length) {
    const h = buf.readUInt32LE(p); p += 4;
    const tag = h & 0x3ff, level = (h >>> 10) & 0x3ff; let size = (h >>> 20) & 0xfff;
    if (size === 0xfff) { size = buf.readUInt32LE(p); p += 4; }
    on(tag, level, buf.subarray(p, p + size)); p += size;
  }
}
const inflate = (b, c) => { if (!c) return b; try { return zlib.inflateRawSync(b); } catch (_) { try { return zlib.inflateSync(b); } catch (e) { return b; } } };
function hwpText(buf, runs, red) {
  let out = '', rd = '', ri = 0, cr = false;
  for (let i = 0; i + 1 < buf.length;) {
    const pos = i / 2;
    if (runs) while (ri < runs.length && runs[ri][0] <= pos) { cr = red.has(runs[ri][1]); ri++; }
    const c = buf.readUInt16LE(i);
    const add = s => { if (cr) rd += s; else out += s; };
    if (c < 32) {
      if (c === 13) { i += 2; continue; }
      if (c === 10) { add('\n'); i += 2; continue; }
      if (c === 24 || c === 30 || c === 31) { add(c === 24 ? '-' : ' '); i += 2; continue; }
      if (c === 11) { out += '\u0001'; i += 16; continue; } // 표·그리기 개체 자리(문단 안 위치를 살림)
      if (c === 9) { add('\t'); i += 16; continue; }
      if ([0, 25, 26, 27, 28, 29].includes(c)) { i += 2; continue; }
      i += 16; continue;
    }
    add(String.fromCharCode(c)); i += 2;
  }
  return { out, red: rd };
}
function parseHwp(file) {
  const cfb = CFB.read(fs.readFileSync(file), { type: 'buffer' });
  const get = n => { const p = cfb.FullPaths.find(x => x.toLowerCase().endsWith(n.toLowerCase())); const e = p && CFB.find(cfb, p); return e && e.content ? Buffer.from(e.content) : null; };
  const head = get('FileHeader'); const comp = !!((head ? head.readUInt32LE(36) : 0) & 1);
  const red = new Set(), align = [];
  let csId = 0;
  hwpRecords(inflate(get('DocInfo'), comp), (tag, lv, d) => {
    if (tag === T.CHAR_SHAPE) { if (d.length >= 56) { const col = d.readUInt32LE(52); if (isRedRGB(col & 0xff, (col >>> 8) & 0xff, (col >>> 16) & 0xff)) red.add(csId); } csId++; }
    else if (tag === T.PARA_SHAPE) align.push(['L', 'L', 'R', 'C', 'C', 'C'][(d.readUInt32LE(0) >>> 2) & 7] || 'L');
  });
  const B = Builder();
  const secs = cfb.FullPaths.filter(p => /BodyText\/Section\d+$/i.test(p)).sort((a, b) => +a.match(/(\d+)$/)[1] - +b.match(/(\d+)$/)[1]);
  let pend = null, paraAl = 'L', firstParaInCell = false;
  // 문단 글 속 표 부호(\u0001) 뒤 조각들 — 그 문단에 딸린 표가 열릴 때 하나씩 표에 넘기고, 다음 문단이 오면 남은 것은 그냥 쓴다
  let after = null;
  const dropAfter = () => { if (!after) return; for (const s of after.parts) if (s.trim()) for (const l of s.split('\n')) B.line(l, after.tgt); after = null; };
  const flush = runs => {
    if (!pend) return;
    const r = hwpText(pend.d, runs, red); const tgt = pend.tgt; pend = null;
    const parts = r.out.split('\u0001');
    if (r.red.trim() && !parts.join('').trim()) { if (tgt.redFlag) tgt.redFlag(); return; }
    for (const l of parts[0].split('\n')) B.line(l, tgt);
    if (parts.length > 1) after = { tgt, depth: B.depth(), parts: parts.slice(1) };
  };
  for (const sp of secs) {
    const buf = inflate(Buffer.from(CFB.find(cfb, sp).content), comp);
    hwpRecords(buf, (tag, lv, d) => {
      // 표 닫기: 표 레코드 수준보다 얕은 레코드가 나오면 그 표는 끝
      while (B.depth() && lv < B.top().level) { flush(null); B.close(); }
      if (tag === T.PARA_TEXT) { flush(null); const tgt = B.target(); const top = B.top(); const cur = top && top.cur; if (cur) tgt.redFlag = () => { cur.red = true; }; pend = { d, tgt }; }
      else if (tag === T.PARA_CS) { const runs = []; for (let o = 0; o + 8 <= d.length; o += 8) runs.push([d.readUInt32LE(o), d.readUInt32LE(o + 4)]); flush(runs); }
      else if (tag === T.PARA_HEADER) { flush(null); if (after && B.depth() <= after.depth) dropAfter(); paraAl = align[d.readUInt16LE(8)] || 'L'; const top = B.top(); if (top && top.cur && firstParaInCell) { top.cur.al = paraAl; firstParaInCell = false; } }
      else if (tag === T.TABLE) {
        flush(null);
        const seg = after && B.depth() === after.depth ? after.parts.shift() : undefined;
        if (after && !after.parts.length) after = null;
        B.open(lv);
        if (seg && seg.trim()) B.top().after = seg;
      }
      else if (tag === T.LIST && B.depth() && lv === B.top().level && d.length >= 16) {
        flush(null);
        B.cell({ col: d.readUInt16LE(8), row: d.readUInt16LE(10), cs: d.readUInt16LE(12) || 1, rs: d.readUInt16LE(14) || 1 });
        firstParaInCell = true;
      }
    });
    flush(null);
    while (B.depth()) B.close();
    dropAfter();
  }
  return B.result();
}

// ───── HWPX ─────
async function parseHwpx(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const names = Object.keys(zip.files);
  const hdr = names.find(n => /^Contents\/header\.xml$/i.test(n));
  const hx = hdr ? await zip.file(hdr).async('string') : '';
  const red = new Set(), al = {};
  for (const m of hx.matchAll(/<hh:charPr\s[^>]*>/g)) { const id = (m[0].match(/\sid="(\d+)"/) || [])[1]; if (id && isRedHex((m[0].match(/textColor="(#[0-9A-Fa-f]{6})"/) || [])[1])) red.add(+id); }
  for (const m of hx.matchAll(/<hh:paraPr\s[^>]*\sid="(\d+)"[\s\S]*?<hh:align\s[^>]*horizontal="(\w+)"/g)) al[m[1]] = { RIGHT: 'R', CENTER: 'C', DISTRIBUTE: 'C' }[m[2]] || 'L';
  const B = Builder();
  const parts = names.filter(n => /^Contents\/section\d+\.xml$/i.test(n)).sort((a, b) => +a.match(/(\d+)/)[1] - +b.match(/(\d+)/)[1]);
  for (const p of parts) {
    const xml = await zip.file(p).async('string');
    const re = /<hp:t(?:\s[^>]*)?>([\s\S]*?)<\/hp:t>|<hp:t\/>|<hp:tab[^>]*\/>|<hp:lineBreak[^>]*\/>|<hp:p\s[^>]*>|<\/hp:p>|<hp:tbl[\s>]|<\/hp:tbl>|<hp:tc[\s>]|<hp:cellAddr\s[^>]*\/>|<hp:cellSpan\s[^>]*\/>|<hp:run\s[^>]*?\/>|<hp:run\s[^>]*>|<\/hp:run>/g;
    let cur = '', curRed = '', runs = [], m, pendCell = null, firstP = false;
    const endPara = () => { const top = B.top(); if (curRed.trim() && !cur.trim()) { if (top && top.cur) top.cur.red = true; } else for (const l of cur.split('\n')) B.line(l); cur = ''; curRed = ''; };
    while ((m = re.exec(xml))) {
      const t = m[0];
      if (m[1] !== undefined) { const s = m[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); if (runs[runs.length - 1]) curRed += s; else cur += s; }
      else if (/^<hp:run\s/.test(t)) { if (!t.endsWith('/>')) { const id = (t.match(/charPrIDRef="(\d+)"/) || [])[1]; runs.push(id !== undefined && red.has(+id)); } }
      else if (t === '</hp:run>') runs.pop();
      else if (/^<hp:tab/.test(t)) cur += '\t';
      else if (/^<hp:lineBreak/.test(t)) cur += '\n';
      else if (/^<hp:p\s/.test(t)) { const top = B.top(); if (top && top.cur && firstP) { top.cur.al = al[(t.match(/paraPrIDRef="(\d+)"/) || [])[1]] || 'L'; firstP = false; } }
      else if (t === '</hp:p>') endPara();
      else if (/^<hp:tbl/.test(t)) { if (cur || curRed) endPara(); B.open(B.depth() + 1); }
      else if (t === '</hp:tbl>') { if (cur || curRed) endPara(); B.close(); }
      else if (/^<hp:tc/.test(t)) { if (cur || curRed) endPara(); pendCell = { col: 0, row: 0, cs: 1, rs: 1 }; B.cell(pendCell); firstP = true; }
      else if (/^<hp:cellAddr/.test(t) && B.top() && B.top().cur) { B.top().cur.col = +(t.match(/colAddr="(\d+)"/) || [0, 0])[1]; B.top().cur.row = +(t.match(/rowAddr="(\d+)"/) || [0, 0])[1]; }
      else if (/^<hp:cellSpan/.test(t) && B.top() && B.top().cur) { B.top().cur.cs = +(t.match(/colSpan="(\d+)"/) || [0, 1])[1]; B.top().cur.rs = +(t.match(/rowSpan="(\d+)"/) || [0, 1])[1]; }
    }
    if (cur || curRed) endPara();
  }
  return B.result();
}

// ───── DOCX ─────
async function parseDocx(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const xml = await zip.file('word/document.xml').async('string');
  const B = Builder();
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br[^>]*\/>|<w:p[\s>]|<\/w:p>|<w:tbl>|<\/w:tbl>|<w:tr[\s>]|<w:tc>|<w:tc\s[^>]*>|<\/w:tc>|<w:gridSpan\s[^>]*\/>|<w:vMerge(?:\s[^>]*)?\/>|<w:jc\s[^>]*\/>|<w:r>|<w:r\s[^>]*>|<w:color\s[^>]*\/>|<w:pPr>|<\/w:pPr>/g;
  let cur = '', curRed = '', red = false, m, inPPr = false, firstP = false;
  const st = []; // 표마다 { row, col, colRows: {col: cellRef} }
  const endPara = () => { const top = B.top(); if (curRed.trim() && !cur.trim()) { if (top && top.cur) top.cur.red = true; } else for (const l of cur.split('\n')) B.line(l); cur = ''; curRed = ''; };
  while ((m = re.exec(xml))) {
    const t = m[0];
    if (m[1] !== undefined) { const s = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); if (red) curRed += s; else cur += s; }
    else if (t === '<w:r>' || /^<w:r\s/.test(t)) red = false;
    else if (/^<w:color/.test(t)) red = isRedHex((t.match(/w:val="([0-9A-Fa-f]{6})"/) || [])[1]);
    else if (t === '<w:tab/>') cur += '\t';
    else if (/^<w:br/.test(t)) cur += '\n';
    else if (t === '<w:pPr>') inPPr = true; else if (t === '</w:pPr>') inPPr = false;
    else if (/^<w:jc/.test(t) && inPPr && firstP) { const top = B.top(); if (top && top.cur) top.cur.al = { right: 'R', end: 'R', center: 'C' }[(t.match(/w:val="(\w+)"/) || [])[1]] || 'L'; }
    else if (/^<w:p[\s>]/.test(t)) { /* paragraph start */ }
    else if (t === '</w:p>') { endPara(); firstP = false; }
    else if (t === '<w:tbl>') { if (cur || curRed) endPara(); B.open(B.depth() + 1); st.push({ row: -1, col: 0, above: {} }); }
    else if (t === '</w:tbl>') { if (cur || curRed) endPara(); st.pop(); B.close(); }
    else if (/^<w:tr[\s>]/.test(t)) { const s = st[st.length - 1]; if (s) { s.row++; s.col = 0; } }
    else if (t === '<w:tc>' || /^<w:tc\s/.test(t)) { const s = st[st.length - 1]; if (!s) continue; s.pending = { col: s.col, row: s.row, cs: 1, rs: 1 }; B.cell(s.pending); firstP = true; }
    else if (/^<w:gridSpan/.test(t)) { const s = st[st.length - 1]; if (s && s.pending) s.pending.cs = +(t.match(/w:val="(\d+)"/) || [0, 1])[1]; }
    else if (/^<w:vMerge/.test(t)) { const s = st[st.length - 1]; if (s && s.pending) s.pending.vm = /restart/.test(t) ? 'start' : 'cont'; }
    else if (t === '</w:tc>') {
      if (cur || curRed) endPara();
      const s = st[st.length - 1]; if (!s || !s.pending) continue;
      const c = s.pending;
      if (c.vm === 'cont' && s.above[c.col]) { s.above[c.col].rs++; const top = B.top(); top.cells.pop(); }
      else s.above[c.col] = c;
      if (c.vm !== 'cont' && c.vm !== 'start') { /* 세로 병합 아님 */ }
      s.col += c.cs; s.pending = null;
    }
  }
  if (cur || curRed) endPara();
  return B.result();
}

// ───── PDF (pdfjs-dist: 셀마다 그려진 클립 사각형 = 표 칸, 글자 좌표로 칸에 배정) ─────
// 한글 프로그램이 만든 PDF는 표 칸마다 클립 사각형을 남긴다 → 사각형 경계로 격자·병합을 복원한다.
async function parsePdf(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const O = pdfjs.OPS;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const B = Builder();
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  for (let pn = 1; pn <= doc.numPages; pn++) {
    const page = await doc.getPage(pn);
    const vw = page.view[2] - page.view[0];
    const ol = await page.getOperatorList();
    // 선분 수집: 칠하지 않고 그은 선 + 아주 얇게 칠한 사각형 = 표 테두리
    let ctm = [1, 0, 0, 1, 0, 0], path = []; const st = [], H = [], V = [];
    const addSeg = (x0, y0, x1, y1) => {
      if (Math.abs(y0 - y1) < 1.2 && Math.abs(x1 - x0) > 3) H.push({ y: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1) });
      else if (Math.abs(x0 - x1) < 1.2 && Math.abs(y1 - y0) > 3) V.push({ x: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1) });
    };
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i], a = ol.argsArray[i];
      if (fn === O.save) st.push(ctm); else if (fn === O.restore) ctm = st.pop() || ctm;
      else if (fn === O.transform) ctm = mul(ctm, a);
      else if (fn === O.constructPath) {
        const ops = a[0], cs = a[1]; let k = 0, cx = 0, cy = 0, sx = 0, sy = 0;
        for (const op of ops) {
          if (op === O.moveTo) { [cx, cy] = ap(ctm, cs[k], cs[k + 1]); sx = cx; sy = cy; k += 2; }
          else if (op === O.lineTo) { const [nx, ny] = ap(ctm, cs[k], cs[k + 1]); path.push(['l', cx, cy, nx, ny]); cx = nx; cy = ny; k += 2; }
          else if (op === O.curveTo) k += 6; else if (op === O.curveTo2 || op === O.curveTo3) k += 4;
          else if (op === O.rectangle) { const [x0, y0] = ap(ctm, cs[k], cs[k + 1]), [x1, y1] = ap(ctm, cs[k] + cs[k + 2], cs[k + 1] + cs[k + 3]); path.push(['r', Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]); k += 4; }
          else if (op === O.closePath) { if (cx !== sx || cy !== sy) path.push(['l', cx, cy, sx, sy]); cx = sx; cy = sy; }
        }
      }
      else if (fn === O.stroke || fn === O.closeStroke || fn === O.fillStroke || fn === O.eoFillStroke || fn === O.closeFillStroke) {
        for (const p of path) { if (p[0] === 'l') addSeg(p[1], p[2], p[3], p[4]); else { addSeg(p[1], p[2], p[3], p[2]); addSeg(p[1], p[4], p[3], p[4]); addSeg(p[1], p[2], p[1], p[4]); addSeg(p[3], p[2], p[3], p[4]); } }
        path = [];
      }
      else if (fn === O.fill || fn === O.eoFill) {
        for (const p of path) {
          let x0, y0, x1, y1;
          if (p[0] === 'r') [, x0, y0, x1, y1] = p; else continue;
          if (y1 - y0 < 2 && x1 - x0 > 3) addSeg(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2);
          else if (x1 - x0 < 2 && y1 - y0 > 3) addSeg((x0 + x1) / 2, y0, (x0 + x1) / 2, y1);
        }
        // 폴리곤으로 칠한 얇은 선(4점 닫힌 경로)
        const ls = path.filter(p => p[0] === 'l');
        if (ls.length >= 3 && ls.length <= 5) { const xs = ls.flatMap(p => [p[1], p[3]]), ys = ls.flatMap(p => [p[2], p[4]]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); if (y1 - y0 < 2 && x1 - x0 > 3) addSeg(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2); else if (x1 - x0 < 2 && y1 - y0 > 3) addSeg((x0 + x1) / 2, y0, (x0 + x1) / 2, y1); }
        path = [];
      }
      else if (fn === O.endPath || fn === O.clip || fn === O.eoClip) { if (fn === O.endPath) path = []; }
    }
    // 선분 → 표: 서로 닿는 가로·세로 선을 묶고, 묶음마다 격자 + 병합(칸 사이 선이 없으면 병합)
    const segs = [...H.map(h => ({ h })), ...V.map(v => ({ v }))];
    const par = segs.map((_, i) => i); const fd = i => par[i] === i ? i : (par[i] = fd(par[i]));
    const hits = (h, v) => v.x >= h.a - 2 && v.x <= h.b + 2 && h.y >= v.a - 2 && h.y <= v.b + 2;
    for (let i = 0; i < segs.length; i++) for (let j = 0; j < segs.length; j++) if (segs[i].h && segs[j].v && hits(segs[i].h, segs[j].v)) par[fd(i)] = fd(j);
    const grp = {}; segs.forEach((g, i) => (grp[fd(i)] = grp[fd(i)] || []).push(g));
    const tbls = [];
    for (const g of Object.values(grp)) {
      const hs = g.filter(x => x.h).map(x => x.h), vs = g.filter(x => x.v).map(x => x.v);
      if (hs.length < 2 || vs.length < 2) continue;
      const uniq = (arr, desc) => { const o = []; for (const v of arr.slice().sort((p, q) => desc ? q - p : p - q)) if (!o.length || Math.abs(o[o.length - 1] - v) > 2) o.push(v); return o; };
      const ys = uniq(hs.map(h => h.y), true), xs = uniq(vs.map(v => v.x));
      if (ys.length < 2 || xs.length < 2) continue;
      const nr = ys.length - 1, nc = xs.length - 1;
      // 칸 사이 선 존재 여부
      const hasH = (y, xa, xb) => hs.some(h => Math.abs(h.y - y) <= 2 && h.a <= xa + 2 && h.b >= xb - 2);
      const hasV = (x, ya, yb) => vs.some(v => Math.abs(v.x - x) <= 2 && v.a <= ya + 2 && v.b >= yb - 2);
      const own = Array.from({ length: nr }, () => Array(nc).fill(-1)); const cells = [];
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
        if (own[r][c] >= 0) continue;
        let cs = 1; while (c + cs < nc && !hasV(xs[c + cs], ys[r + 1], ys[r]) && own[r][c + cs] < 0) cs++;
        let rs = 1; while (r + rs < nr && !hasH(ys[r + rs], xs[c], xs[c + cs])) rs++;
        const id = cells.length; cells.push({ row: r, col: c, rs, cs, x0: xs[c], x1: xs[c + cs], y1: ys[r], y0: ys[r + rs] });
        for (let q = r; q < r + rs; q++) for (let k = c; k < c + cs; k++) own[q][k] = id;
      }
      tbls.push({ cells, x0: xs[0], x1: xs[nc], y1: ys[0], y0: ys[nr] });
    }
    // 글자
    const tc = await page.getTextContent();
    const items = tc.items.filter(t => t.str !== undefined && t.str.length).map(t => ({ s: t.str, x: t.transform[4], y: t.transform[5], w: t.width, h: Math.abs(t.transform[3]) || 10 }));
    const inT = it => tbls.find(t => it.x + it.w / 2 >= t.x0 && it.x + it.w / 2 <= t.x1 && it.y + it.h * 0.3 >= t.y0 && it.y + it.h * 0.3 <= t.y1);
    const joinLine = arr => { arr.sort((p, q) => p.x - q.x); let o = '', px = null; for (const it of arr) { if (px !== null && it.x - px > it.h * 0.25 && !o.endsWith(' ') && !it.s.startsWith(' ')) o += ' '; o += it.s; px = it.x + it.w; } return o.replace(/ {2,}/g, ' ').replace(/(\S) ([.,])(?=\s|$)/g, '$1$2'); };
    const toLines = arr => { const ls = []; for (const it of arr.slice().sort((p, q) => q.y - p.y || p.x - q.x)) { const l = ls.find(z => Math.abs(z.y - it.y) < it.h * 0.45); if (l) l.items.push(it); else ls.push({ y: it.y, items: [it] }); } return ls.sort((p, q) => q.y - p.y).map(l => ({ y: l.y, t: joinLine(l.items) })); };
    // 쪽 흐름: 표 밖 줄 + 표(위→아래)
    const flow = toLines(items.filter(it => !inT(it))).map(l => ({ y: l.y, line: l.t }));
    for (const t of tbls) flow.push({ y: t.y1, tbl: t });
    flow.sort((p, q) => q.y - p.y);
    for (const f of flow) {
      if (f.line !== undefined) { if (/^\s*-\s*\d+\s*-\s*$/.test(f.line)) continue; B.line(f.line.trim() ? f.line : ''); continue; }
      const t = f.tbl;
      B.open(B.depth() + 1);
      const tItems = items.filter(it => inT(it) === t);
      for (const c of t.cells) {
        const { col, row, cs, rs } = c;
        const mine = tItems.filter(it => it.x + it.w / 2 >= c.x0 && it.x + it.w / 2 <= c.x1 && it.y + it.h * 0.3 >= c.y0 && it.y + it.h * 0.3 <= c.y1);
        const ls = toLines(mine);
        B.cell({ col, row, cs, rs });
        const top = B.top();
        for (const l of ls) if (l.t.trim()) top.cur.lines.push(l.t.trim());
        if (mine.length) { const lx = Math.min(...mine.map(m => m.x)), rx = Math.max(...mine.map(m => m.x + m.w)); const lg = lx - c.x0, rg = c.x1 - rx; top.cur.al = Math.abs(lg - rg) < 4 ? 'C' : rg < lg ? 'R' : 'L'; }
      }
      B.close();
    }
  }
  return B.result();
}

async function parse(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.hwp') { const fd = fs.openSync(file, 'r'); const mg = Buffer.alloc(2); fs.readSync(fd, mg, 0, 2, 0); fs.closeSync(fd); return mg[0] === 0x50 && mg[1] === 0x4b ? parseHwpx(file) : parseHwp(file); }
  if (ext === '.hwpx') return parseHwpx(file);
  if (ext === '.docx') return parseDocx(file);
  if (ext === '.pdf') return parsePdf(file);
  return null;
}

function srcPath(rel) {
  const a = path.join(SRC, rel);
  if (fs.existsSync(a)) return a;
  const b = path.join(SRC, rel.replace(/^2025년 전국/, '2025 전국'));
  return fs.existsSync(b) ? b : null;
}

(async () => {
  const a = process.argv.slice(2);
  if (a[0] === '--json' && a[1]) { const r = await parse(path.resolve(a[1])); process.stdout.write(JSON.stringify(r)); return; } // vmlab/plan.js가 과제지 PDF 구성표를 읽을 때
  if (a[0] && a[0] !== '--only') {
    const r = await parse(path.resolve(a[0]));
    console.log(r.lines.join('\n'));
    r.tables.forEach((t, k) => { if (!t) return; console.log(`\n--- 표 ${k}`); for (const row of t.rows) console.log(row.map(c => c === null ? '·' : `${c.t.replace(/\n/g, '⏎')}${c.rs > 1 ? `[r${c.rs}]` : ''}${c.cs > 1 ? `[c${c.cs}]` : ''}`).join(' | ')); });
    return;
  }
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
  const only = a[0] === '--only' ? String(a[1] || '').split(',').filter(Boolean) : null;
  if (only && !only.length) { console.error('--only 뒤에 기출 번호(예: 2018-1,2019-2)를 적으세요'); process.exit(1); }
  for (const t of cat.tasks.filter(x => x.generator !== false && (!only || only.includes(x.id)))) {
    keepRed = !!t.keepRed;
    for (const rel of [...new Set([t.task, t.grading, ...(t.parts || []).map(p => p.task)])].filter(Boolean)) {
      const f = srcPath(rel);
      if (!f) { console.log('없음  ', rel); continue; }
      try {
        const r = await parse(f);
        if (!r) continue;
        const base = path.join(ROOT, 'corpus', rel);
        fs.mkdirSync(path.dirname(base), { recursive: true });
        fs.writeFileSync(base + '.mod.txt', r.lines.join('\n').replace(/\n{3,}/g, '\n\n'), 'utf8');
        fs.writeFileSync(base + '.tables.json', JSON.stringify(r.tables), 'utf8');
        console.log('OK   ', t.id, path.basename(rel), '표', r.tables.filter(Boolean).length);
      } catch (e) { console.log('ERR  ', rel, e.message); }
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
