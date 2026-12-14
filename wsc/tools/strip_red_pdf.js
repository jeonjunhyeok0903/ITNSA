// PDF 내용 스트림에서 적색으로 칠해지는 텍스트 그리기 명령(Tj/TJ/'/")을 지운다 (pdf-lib, 무료)
// 색 추적: rg / g / k / sc / scn (+ q/Q 저장·복원). 적색 판정은 strip_red.js의 isRedRGB와 같다.
// --recolor: 지우지 않고 적색 → 검정으로만 바꾼다.
'use strict';
const fs = require('fs');
const { PDFDocument, PDFName, PDFArray, PDFRawStream, PDFDict, decodePDFRawStream } = require('pdf-lib');

const isRed = rgb => rgb && rgb[0] >= 0xb0 && rgb[1] <= 0x70 && rgb[2] <= 0x70;
function toRGB(nums) {
  if (nums.length === 1) return [nums[0] * 255, nums[0] * 255, nums[0] * 255];
  if (nums.length === 3) return nums.map(v => v * 255);
  if (nums.length === 4) { const [c, m, y, k] = nums; return [255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k)]; }
  return null;
}

// 토큰: {t:'num'|'str'|'name'|'op'|'open'|'close'|'other', s, e, v}
function* tokens(src) {
  const n = src.length; let i = 0;
  const ws = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const delim = c => '()<>[]{}/%'.includes(String.fromCharCode(c));
  while (i < n) {
    const c = src.charCodeAt(i);
    if (ws(c)) { i++; continue; }
    const s = i;
    if (c === 37) { while (i < n && src[i] !== '\n' && src[i] !== '\r') i++; continue; } // %
    if (c === 40) { // ( string )
      let d = 0;
      for (; i < n; i++) { const ch = src[i]; if (ch === '\\') { i++; continue; } if (ch === '(') d++; else if (ch === ')') { d--; if (!d) { i++; break; } } }
      yield { t: 'str', s, e: i }; continue;
    }
    if (c === 60 && src[i + 1] === '<') { i += 2; yield { t: 'open', s, e: i }; continue; }
    if (c === 62 && src[i + 1] === '>') { i += 2; yield { t: 'close', s, e: i }; continue; }
    if (c === 60) { i = src.indexOf('>', i) + 1 || n; yield { t: 'str', s, e: i }; continue; }
    if (c === 91) { i++; yield { t: 'open', s, e: i }; continue; }
    if (c === 93) { i++; yield { t: 'close', s, e: i }; continue; }
    if (c === 47) { i++; while (i < n && !ws(src.charCodeAt(i)) && !delim(src.charCodeAt(i))) i++; yield { t: 'name', s, e: i }; continue; }
    if (c === 123 || c === 125) { i++; continue; }
    while (i < n && !ws(src.charCodeAt(i)) && !delim(src.charCodeAt(i))) i++;
    if (i === s) { i++; continue; }
    const w = src.slice(s, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) { yield { t: 'num', s, e: i, v: parseFloat(w) }; continue; }
    if (w === 'BI') { // 인라인 이미지: ID ... EI 를 통째로 건너뛴다
      const id = src.indexOf('ID', i); let j = id + 3;
      const m = /\sEI(?=[\s]|$)/g; m.lastIndex = j; const r = m.exec(src);
      i = r ? r.index + 3 : n; yield { t: 'other', s, e: i }; continue;
    }
    yield { t: 'op', s, e: i, v: w };
  }
}

function filter(src, recolor) {
  let fill = null; const stack = [];
  let ops = [], depth = 0, first = -1;
  const cuts = []; // [s, e, replacement]
  for (const tk of tokens(src)) {
    if (tk.t === 'open') { if (first < 0) first = tk.s; depth++; ops.push(tk); continue; }
    if (tk.t === 'close') { depth--; ops.push(tk); continue; }
    if (tk.t !== 'op' || depth > 0) { if (first < 0) first = tk.s; ops.push(tk); continue; }
    const op = tk.v, s = first < 0 ? tk.s : first;
    const nums = ops.filter(o => o.t === 'num').map(o => o.v);
    if (op === 'q') stack.push(fill);
    else if (op === 'Q') fill = stack.length ? stack.pop() : null;
    else if (op === 'rg' || op === 'g' || op === 'k' || op === 'sc' || op === 'scn') {
      fill = toRGB(nums.slice(-({ rg: 3, g: 1, k: 4 }[op] || nums.length)));
      if (recolor && isRed(fill)) cuts.push([s, tk.e, op === 'k' ? '0 0 0 1 k' : op === 'g' ? '0 g' : '0 0 0 rg']);
    } else if (!recolor && isRed(fill) && (op === 'Tj' || op === 'TJ' || op === "'" || op === '"')) {
      cuts.push([s, tk.e, op === 'Tj' || op === 'TJ' ? '' : op === "'" ? 'T*' : `${nums[0] || 0} Tw ${nums[1] || 0} Tc T*`]);
    }
    ops = []; first = -1;
  }
  if (!cuts.length) return { out: src, n: 0 };
  let out = '', p = 0;
  for (const [s, e, r] of cuts) { out += src.slice(p, s) + r; p = e; }
  return { out: out + src.slice(p), n: cuts.length };
}

async function pdf(src, dst, recolor, delPages) { // delPages: 이 쪽 번호(1부터)들은 recolor여도 적색을 삭제(점수표의 추가 항목)
  const doc = await PDFDocument.load(fs.readFileSync(src), { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const decode = st => st instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(st).decode()).toString('latin1') : Buffer.from(st.getContents()).toString('latin1');
  let total = 0;
  const done = new Set();
  const doForms = res => {
    const xo = res && ctx.lookup(res.get(PDFName.of('XObject')));
    if (!(xo instanceof PDFDict)) return;
    for (const [, ref] of xo.entries()) {
      if (done.has(ref)) continue; done.add(ref);
      const st = ctx.lookup(ref);
      if (!(st instanceof PDFRawStream) || st.dict.get(PDFName.of('Subtype')) !== PDFName.of('Form')) continue;
      const r = filter(decode(st), recolor);
      if (r.n) {
        const ns = ctx.flateStream(Buffer.from(r.out, 'latin1'));
        for (const [k, v] of st.dict.entries()) if (!['/Length', '/Filter', '/DecodeParms'].includes(k.toString())) ns.dict.set(k, v);
        ctx.assign(ref, ns); total += r.n;
      }
      doForms(ctx.lookup(st.dict.get(PDFName.of('Resources'))));
    }
  };
  doc.getPages().forEach((page, pi) => {
    const rc = recolor && !(delPages && delPages.has(pi + 1));
    const node = page.node;
    const c = node.get(PDFName.of('Contents'));
    const obj = ctx.lookup(c);
    const parts = obj instanceof PDFArray ? obj.asArray().map(x => ctx.lookup(x)) : [obj];
    const text = parts.filter(Boolean).map(decode).join('\n');
    const r = filter(text, rc);
    if (r.n) { node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(Buffer.from(r.out, 'latin1')))); total += r.n; }
    doForms(node.Resources());
  });
  fs.writeFileSync(dst, await doc.save({ useObjectStreams: false }));
  console.log(`pdf: 적색 텍스트 명령 ${total}개 ${recolor ? '검정으로 변경' : '삭제'} → ${dst}`);
  return total;
}

module.exports = { pdf, filter };
