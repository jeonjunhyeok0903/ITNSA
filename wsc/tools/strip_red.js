#!/usr/bin/env node
// 기출 원본에서 적색(빨간 글씨) 표시를 지운 사본을 만든다 (사용자 규칙: 적색 무시 → PDF에서도 제거)
// 사용법:
//   node tools/strip_red.js hwpx <입력.hwpx> <출력.hwpx> [--recolor]   적색 글자 삭제(--recolor면 삭제 대신 검정으로)
//   node tools/strip_red.js pdf  <입력.pdf>  <출력.pdf>  [--recolor] [--delete-pages=1-2]   PDF 내용 스트림에서 적색 텍스트 삭제(지정 쪽은 recolor여도 삭제)
// 적색 판정은 tools/extract.js와 같다: R>=0xB0, G<=0x70, B<=0x70
// hwp → hwpx 변환과 hwpx → pdf 인쇄는 tools/hwp2pdf.ps1(-StripRed)이 한컴 COM으로 처리하고 이 스크립트를 중간에 부른다.
'use strict';
const fs = require('fs');
const JSZip = require('jszip');

const isRedRGB = (r, g, b) => r >= 0xb0 && g <= 0x70 && b <= 0x70;
const isRedHex = h => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || ''); return !!m && isRedRGB(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)); };

// ---------- HWPX section XML 처리 (xmldom) ----------
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
const els = (n, ln) => Array.from(n.getElementsByTagNameNS(HP, ln));
const kidsOf = (n, ln) => Array.from(n.childNodes).filter(c => c.nodeType === 1 && c.localName === ln);
const CTRL = /^(tbl|pic|container|ctrl|secPr|rect|line|ellipse|arc|polygon|curve|connectLine|equation|ole|video|textart|chart|footNote|endNote|header|footer|colPr)$/;
const hasCtrl = n => { let f = false; (function w(x) { for (const c of Array.from(x.childNodes)) if (c.nodeType === 1) { if (CTRL.test(c.localName)) f = true; else w(c); } })(n); return f; };
const txt = n => els(n, 't').map(t => t.textContent).join('').trim();
const scoreCache = new Map();
function inScoreTable(n) {
  let top = null; for (let a = n.parentNode; a; a = a.parentNode) if (a.localName === 'tbl') top = a;
  if (!top) return false;
  if (!scoreCache.has(top)) scoreCache.set(top, /합\s*계/.test(txt(top)) && /배\s*점/.test(txt(top)));
  return scoreCache.get(top);
}

// scoreOnly: 점수표(합계가 있는 표) 안의 적색만 삭제 (상세 부분 적색은 기대 출력 강조라 남기고 헤더에서 검정으로 바꿈)
function stripSection(xml, red, scoreOnly) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  // 문단별 "원래 글자가 있었는가" 기록
  const paraHad = new Map();
  for (const p of els(doc, 'p')) paraHad.set(p, !!txt(p));
  const redCells = new Set();
  let n = 0;
  for (const r of els(doc, 'run')) {
    const id = r.getAttribute('charPrIDRef');
    if (id === '' || !red.has(+id)) continue;
    if (scoreOnly && !inScoreTable(r)) continue;
    for (const t of kidsOf(r, 't')) {
      if (!t.textContent.trim()) continue;
      r.removeChild(t); n++;
      for (let a = r.parentNode; a; a = a.parentNode) if (a.localName === 'tc') { redCells.add(a); break; }
    }
  }
  if (!n) return { xml, n: 0, p: 0, rows: 0 };
  // 적색만 있던 문단 삭제 (같은 목록에 다른 문단이 남을 때, 컨트롤 없는 문단만)
  let pn = 0;
  for (const p of els(doc, 'p')) {
    if (!p.parentNode || !paraHad.get(p) || txt(p) || hasCtrl(p)) continue;
    const sibs = kidsOf(p.parentNode, 'p');
    if (sibs.length > 1) { p.parentNode.removeChild(p); pn++; }
  }
  // 표: 적색 항목만 있던 행 삭제 (행 병합·주소·행 수 다시 계산)
  let rn = 0;
  for (const tbl of els(doc, 'tbl').reverse()) rn += dropRedRows(tbl, redCells);
  return { xml: new XMLSerializer().serializeToString(doc), n, p: pn, rows: rn };
}

function dropRedRows(tbl, redCells) {
  const trs = kidsOf(tbl, 'tr');
  const cells = [];
  for (const tr of trs) for (const tc of kidsOf(tr, 'tc')) {
    const ad = kidsOf(tc, 'cellAddr')[0], sp = kidsOf(tc, 'cellSpan')[0];
    if (!ad || !sp) return 0;
    const sub = kidsOf(tc, 'subList')[0];
    cells.push({ tc, tr, r: +ad.getAttribute('rowAddr'), c: +ad.getAttribute('colAddr'), rs: +sp.getAttribute('rowSpan') || 1, ad, sp,
      left: sub ? txt(sub) : '', ctrl: !!(sub && hasCtrl(sub)), red: redCells.has(tc) });
  }
  const R = Math.max(trs.length, ...cells.map(x => x.r + x.rs));
  const del = [];
  for (let r = 0; r < R; r++) {
    const own = cells.filter(x => x.r === r && x.rs === 1);
    // 적색이 지워진 행에서 남은 글자가 없거나, 항목 번호 하나(숫자)만 남으면 행 삭제
    const left = own.filter(x => x.left || x.ctrl);
    del[r] = own.length > 0 && own.some(x => x.red) && !left.some(x => x.ctrl) &&
      (left.length === 0 || (left.length === 1 && /^\d{1,3}\.?$/.test(left[0].left)));
  }
  const keepRows = [...Array(R).keys()].filter(r => !del[r]);
  if (keepRows.length === R) return 0;
  if (!keepRows.length) return 0; // 표 전체가 적색이면 손대지 않음
  const map = new Map(keepRows.map((r, i) => [r, i]));
  const rowH = []; // 병합 안 된 셀의 높이 = 그 행의 높이
  for (const x of cells) if (x.rs === 1) { const sz = kidsOf(x.tc, 'cellSz')[0]; if (sz) rowH[x.r] = Math.max(rowH[x.r] || 0, +sz.getAttribute('height') || 0); }
  const trAt = r => trs[r];
  for (const x of cells) {
    const span = [...Array(x.rs).keys()].map(k => x.r + k).filter(r => !del[r]);
    if (!span.length) { x.tr.removeChild(x.tc); continue; }
    if (del[x.r]) { // 시작 행이 지워지면 남는 첫 행으로 옮긴다
      const to = trAt(span[0]);
      x.tr.removeChild(x.tc);
      const after = kidsOf(to, 'tc').find(t => +kidsOf(t, 'cellAddr')[0].getAttribute('colAddr') > x.c);
      to.insertBefore(x.tc, after || null);
    }
    x.ad.setAttribute('rowAddr', String(map.get(span[0])));
    if (span.length !== x.rs) {
      x.sp.setAttribute('rowSpan', String(span.length));
      const sz = kidsOf(x.tc, 'cellSz')[0];
      if (sz && span.every(r => rowH[r])) sz.setAttribute('height', String(span.reduce((a, r) => a + rowH[r], 0)));
    }
  }
  for (let r = 0; r < trs.length; r++) if (del[r]) tbl.removeChild(trs[r]);
  tbl.setAttribute('rowCnt', String(keepRows.length));
  for (const z of els(tbl, 'cellzone')) {
    if (z.parentNode.parentNode !== tbl) continue;
    const s0 = +z.getAttribute('startRowAddr'), e0 = +z.getAttribute('endRowAddr');
    const inR = keepRows.filter(r => r >= s0 && r <= e0);
    if (!inR.length) { z.parentNode.removeChild(z); continue; }
    z.setAttribute('startRowAddr', String(map.get(inR[0]))); z.setAttribute('endRowAddr', String(map.get(inR[inR.length - 1])));
  }
  return R - keepRows.length;
}
async function hwpx(src, dst, recolor, hybrid) {
  const zip = await JSZip.loadAsync(fs.readFileSync(src));
  const hn = Object.keys(zip.files).find(n => /^Contents\/header\.xml$/i.test(n));
  let header = await zip.file(hn).async('string');
  const red = new Set();
  header = header.replace(/<hh:charPr\s[^>]*>/g, tag => {
    const id = (tag.match(/\sid="(\d+)"/) || [])[1];
    const col = (tag.match(/textColor="(#[0-9A-Fa-f]{6})"/) || [])[1];
    if (id === undefined || !isRedHex(col)) return tag;
    red.add(+id);
    return recolor || hybrid ? tag.replace(/textColor="#[0-9A-Fa-f]{6}"/, 'textColor="#000000"') : tag;
  });
  let total = 0, paras = 0, rows = 0;
  if (recolor || hybrid) zip.file(hn, header);
  if (!recolor) {
    for (const n of Object.keys(zip.files).filter(n => /^Contents\/section\d+\.xml$/i.test(n))) {
      const r = stripSection(await zip.file(n).async('string'), red, hybrid);
      if (r.n) { zip.file(n, r.xml); total += r.n; paras += r.p; rows += r.rows; }
    }
  }
  if (zip.file('mimetype')) zip.file('mimetype', await zip.file('mimetype').async('string'), { compression: 'STORE' }); // hwpx 규약: 첫 파일, 무압축
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(dst, buf);
  console.log(`hwpx: 적색 글자모양 ${red.size}개, ${recolor ? '검정으로 변경' : `${hybrid ? '점수표만 ' : ''}글자 ${total}곳·문단 ${paras}개·표 행 ${rows}개 삭제`} → ${dst}`);
}

module.exports = { isRedRGB, isRedHex, stripSection };

if (require.main === module) {
  const [mode, src, dst] = process.argv.slice(2);
  const recolor = process.argv.includes('--recolor');
  (async () => {
    if (mode === 'hwpx') await hwpx(src, dst, recolor, process.argv.includes('--hybrid'));
    else if (mode === 'pdf') { const dp = (process.argv.find(a => a.startsWith('--delete-pages=')) || '').split('=')[1]; const set = new Set(); for (const r of (dp || '').split(',').filter(Boolean)) { const [a, b] = r.split('-').map(Number); for (let k = a; k <= (b || a); k++) set.add(k); } await require('./strip_red_pdf.js').pdf(src, dst, recolor, set); }
    else { console.error('usage: strip_red.js hwpx|pdf <in> <out> [--recolor]'); process.exit(1); }
  })().catch(e => { console.error('ERR', e.message); process.exit(1); });
}
