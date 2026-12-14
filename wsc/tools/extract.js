#!/usr/bin/env node
// 2027 WSC — 과제 문서 텍스트/이미지 추출기
// 지원: .hwp(HWP 5.x) .hwpx .docx .pdf(pdftotext) .txt/.yaml/.md(복사)
// 사용법:
//   node tools/extract.js <파일>                → 표준출력으로 텍스트
//   node tools/extract.js --corpus <원본루트> <출력루트>  → 전체 일괄 추출
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const CFB = require('cfb');
const JSZip = require('jszip');

// ---------------- HWP 5.x ----------------
const HWPTAG_BEGIN = 0x10;
const TAG_PARA_TEXT = HWPTAG_BEGIN + 51;   // 67
const TAG_LIST_HEADER = HWPTAG_BEGIN + 56; // 72
const TAG_TABLE = HWPTAG_BEGIN + 61;       // 77

function hwpStream(cfb, name) {
  const e = CFB.find(cfb, name);
  return e && e.content ? Buffer.from(e.content) : null;
}

function inflateMaybe(buf, compressed) {
  if (!compressed) return buf;
  try { return zlib.inflateRawSync(buf); } catch (_) {
    try { return zlib.inflateSync(buf); } catch (e2) { return buf; }
  }
}

// ---- 적색(빨간 글씨) 판별 ----
// 사용자 규칙: 기출 파일의 적색 표시는 수정 메모/정답 표시이므로 무시한다 → 본문에서 제외하고 .red.txt 로 따로 기록
let KEEP_RED = false; // true면 적색도 본문에 포함(.full.txt 생성용)
function isRedRGB(r, g, b) { return !KEEP_RED && r >= 0xb0 && g <= 0x70 && b <= 0x70; }
function isRedHex(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return !!m && isRedRGB(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16));
}

// DocInfo의 CHAR_SHAPE 레코드에서 글자색(COLORREF 0x00BBGGRR)을 읽어 적색 charShape ID 집합을 만든다
const TAG_CHAR_SHAPE = HWPTAG_BEGIN + 5;      // 21
const TAG_PARA_CHAR_SHAPE = HWPTAG_BEGIN + 52; // 68
function redCharShapes(cfb, compressed) {
  const s = new Set();
  const di = hwpStream(cfb, 'DocInfo');
  if (!di) return s;
  let id = 0;
  hwpRecords(inflateMaybe(di, compressed), (tag, level, d) => {
    if (tag !== TAG_CHAR_SHAPE) return;
    if (d.length >= 56) {
      const col = d.readUInt32LE(52);
      if (isRedRGB(col & 0xff, (col >>> 8) & 0xff, (col >>> 16) & 0xff)) s.add(id);
    }
    id++;
  });
  return s;
}

// 문단 텍스트를 글자 모양 구간(runs)에 따라 일반/적색으로 분리
function paraText(buf, runs, redSet) {
  let out = '', red = '';
  let ri = 0, curRed = false;
  const add = s => { if (curRed) red += s; else out += s; };
  for (let i = 0; i + 1 < buf.length;) {
    const pos = i / 2;
    if (runs) {
      while (ri < runs.length && runs[ri][0] <= pos) { curRed = redSet.has(runs[ri][1]); ri++; }
    }
    const c = buf.readUInt16LE(i);
    if (c < 32) {
      if (c === 13) { i += 2; continue; }            // 문단 끝
      if (c === 10) { add('\n'); i += 2; continue; } // 줄바꿈
      if (c === 24 || c === 30 || c === 31) { add(c === 24 ? '-' : ' '); i += 2; continue; }
      if (c === 9) { add('\t'); i += 16; continue; }  // 탭 (inline 8 wchar)
      // 나머지 컨트롤 (확장/인라인) = 8 wchar
      if ([0, 25, 26, 27, 28, 29].includes(c)) { i += 2; continue; }
      i += 16; continue;
    }
    add(String.fromCharCode(c));
    i += 2;
  }
  return { out, red };
}

function hwpRecords(buf, onRec) {
  let p = 0;
  while (p + 4 <= buf.length) {
    const h = buf.readUInt32LE(p); p += 4;
    const tag = h & 0x3ff, level = (h >>> 10) & 0x3ff;
    let size = (h >>> 20) & 0xfff;
    if (size === 0xfff) { size = buf.readUInt32LE(p); p += 4; }
    onRec(tag, level, buf.subarray(p, p + size));
    p += size;
  }
}

function extractHwp(file, imgDir) {
  const cfb = CFB.read(fs.readFileSync(file), { type: 'buffer' });
  const header = hwpStream(cfb, 'FileHeader');
  const flags = header ? header.readUInt32LE(36) : 0;
  const compressed = !!(flags & 1), encrypted = !!(flags & 2), distribution = !!(flags & 4);
  const warn = [];
  if (encrypted) warn.push('[경고] 암호가 걸린 HWP — 본문 추출 불가');
  if (distribution) warn.push('[경고] 배포용 HWP — ViewText 암호화로 본문 추출 불가할 수 있음');
  const sections = cfb.FullPaths
    .filter(p => /BodyText\/Section\d+$/i.test(p))
    .sort((a, b) => (+a.match(/(\d+)$/)[1]) - (+b.match(/(\d+)$/)[1]));
  const redSet = redCharShapes(cfb, compressed);
  const lines = [], redLines = [];
  let pending = null; // 글자 모양 레코드를 기다리는 문단 텍스트
  const flush = runs => {
    if (!pending) return;
    const r = paraText(pending, runs, redSet);
    pending = null;
    if (r.red.trim()) redLines.push(r.red.trim());
    // 문단 전체가 적색이면 줄 자체를 생략(빈 줄도 남기지 않음)
    if (r.red.trim() && !r.out.trim()) return;
    lines.push(r.out);
  };
  for (const sp of sections) {
    const buf = inflateMaybe(hwpStream(cfb, sp), compressed);
    hwpRecords(buf, (tag, level, data) => {
      if (tag === TAG_PARA_TEXT) { flush(null); pending = data; }
      else if (tag === TAG_PARA_CHAR_SHAPE) {
        const runs = [];
        for (let o = 0; o + 8 <= data.length; o += 8) runs.push([data.readUInt32LE(o), data.readUInt32LE(o + 4)]);
        flush(runs);
      }
      else if (tag === TAG_TABLE) { flush(null); lines.push('[[표]]'); }
      else if (tag === TAG_LIST_HEADER) { flush(null); lines.push('¦'); }
    });
    flush(null);
  }
  // 이미지(BinData) 추출 — 토폴로지 그림 확인용
  let nimg = 0;
  if (imgDir) {
    for (const p of cfb.FullPaths.filter(p => /BinData\/.+/i.test(p))) {
      const raw = hwpStream(cfb, p);
      if (!raw || raw.length < 64) continue;
      const data = inflateMaybe(raw, compressed);
      const name = path.basename(p);
      if (!/\.(png|jpe?g|bmp|gif|wmf|emf|tif)$/i.test(name)) continue;
      fs.mkdirSync(imgDir, { recursive: true });
      fs.writeFileSync(path.join(imgDir, name), data); nimg++;
    }
  }
  return { text: warn.concat(tidy(lines)).join('\n'), images: nimg, red: redLines };
}

// 표 셀 표시(¦)를 정리: 연속 셀은 " ¦ "로 한 줄에 묶어 가독성 확보
function tidy(lines) {
  const out = [];
  for (const l of lines) {
    const t = l.replace(/\s+$/, '');
    if (t === '¦') { out.push('¦'); continue; }
    out.push(t);
  }
  // 셀 마커 뒤 짧은 줄들을 합치기
  const merged = [];
  for (let i = 0; i < out.length; i++) {
    if (out[i] === '¦') {
      const cell = [];
      while (i + 1 < out.length && out[i + 1] !== '¦' && out[i + 1] !== '[[표]]') {
        cell.push(out[++i]);
        if (cell.length > 30) break;
      }
      const nonEmpty = cell.filter(Boolean);
      const s = nonEmpty.join(' / ');
      if (nonEmpty.length > 4 || s.length > 160) {
        // 큰 셀(과제지 전체를 감싸는 레이아웃 표 등)은 일반 문단처럼 줄 단위 출력
        merged.push(...cell);
      } else if (merged.length && merged[merged.length - 1].startsWith('│') && merged[merged.length - 1].length < 400) {
        merged[merged.length - 1] += ' │ ' + s;
      } else merged.push('│ ' + s);
    } else merged.push(out[i]);
  }
  return merged.filter((l, i, a) => !(l === '' && a[i - 1] === ''));
}

// ---------------- HWPX / DOCX ----------------
function xmlUnescape(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');
}

// redIds: (hwpx) 적색 charPr ID 집합. redLines: 제외된 적색 텍스트를 모으는 배열
function xmlToText(xml, ns, redIds, redLines) {
  // ns: 'hp' (hwpx) or 'w' (docx)
  const P_END = ns === 'hp' ? /<\/hp:p>/ : /<\/w:p>/;
  const re = ns === 'hp'
    ? /<hp:t(?:\s[^>]*)?>([\s\S]*?)<\/hp:t>|<hp:t\/>|<hp:tab[^>]*\/>|<hp:lineBreak[^>]*\/>|<\/hp:p>|<hp:tc[\s>]|<hp:tbl[\s>]|<hp:run\s[^>]*?\/>|<hp:run\s[^>]*>|<\/hp:run>/g
    : /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br[^>]*\/>|<\/w:p>|<w:tc>|<w:tc\s|<w:tbl>|<w:r>|<w:r\s[^>]*>|<w:color\s[^>]*\/>/g;
  const lines = []; let cur = '', curRed = '';
  const runStack = []; let docxRed = false;
  const inRed = () => ns === 'hp' ? (runStack.length > 0 && runStack[runStack.length - 1]) : docxRed;
  const endPara = () => {
    if (curRed.trim()) redLines.push(curRed.trim());
    if (!(curRed.trim() && !cur.trim())) lines.push(cur);
    cur = ''; curRed = '';
  };
  const add = s => { if (inRed()) curRed += s; else cur += s; };
  let m;
  while ((m = re.exec(xml))) {
    const tok = m[0];
    if (m[1] !== undefined) add(xmlUnescape(m[1].replace(/<[^>]+>/g, '')));
    else if (ns === 'hp' && /^<hp:run\s/.test(tok)) {
      if (tok.endsWith('/>')) continue;
      const id = (tok.match(/charPrIDRef="(\d+)"/) || [])[1];
      runStack.push(id !== undefined && redIds.has(+id));
    }
    else if (tok === '</hp:run>') runStack.pop();
    else if (ns === 'w' && (tok === '<w:r>' || /^<w:r\s/.test(tok))) docxRed = false;
    else if (/^<w:color/.test(tok)) docxRed = isRedHex((tok.match(/w:val="([0-9A-Fa-f]{6})"/) || [])[1]);
    else if (/tab/.test(tok)) add('\t');
    else if (/lineBreak|<w:br/.test(tok)) add('\n');
    else if (P_END.test(tok)) endPara();
    else if (/tbl/.test(tok)) { if (cur || curRed) endPara(); lines.push('[[표]]'); }
    else if (/tc/.test(tok)) { if (cur || curRed) endPara(); lines.push('¦'); }
  }
  if (cur || curRed) endPara();
  return tidy(lines);
}

// HWPX header.xml에서 적색 글자모양(charPr) ID 수집
function hwpxRedIds(headerXml) {
  const s = new Set();
  for (const m of headerXml.matchAll(/<hh:charPr\s[^>]*>/g)) {
    const id = (m[0].match(/\sid="(\d+)"/) || [])[1];
    const col = (m[0].match(/textColor="(#[0-9A-Fa-f]{6})"/) || [])[1];
    if (id !== undefined && isRedHex(col)) s.add(+id);
  }
  return s;
}

async function extractZipDoc(file, imgDir, kind) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const names = Object.keys(zip.files);
  let parts, ns;
  if (kind === 'hwpx') {
    parts = names.filter(n => /^Contents\/section\d+\.xml$/i.test(n))
      .sort((a, b) => (+a.match(/(\d+)/)[1]) - (+b.match(/(\d+)/)[1]));
    ns = 'hp';
  } else { parts = ['word/document.xml']; ns = 'w'; }
  let redIds = new Set();
  if (kind === 'hwpx') {
    const hn = names.find(n => /^Contents\/header\.xml$/i.test(n));
    if (hn) redIds = hwpxRedIds(await zip.file(hn).async('string'));
  }
  const lines = [], redLines = [];
  for (const p of parts) lines.push(...xmlToText(await zip.file(p).async('string'), ns, redIds, redLines));
  let nimg = 0;
  if (imgDir) {
    for (const n of names.filter(n => /^(BinData|word\/media)\/.+\.(png|jpe?g|bmp|gif|emf|wmf)$/i.test(n))) {
      fs.mkdirSync(imgDir, { recursive: true });
      fs.writeFileSync(path.join(imgDir, path.basename(n)), await zip.file(n).async('nodebuffer')); nimg++;
    }
  }
  return { text: lines.join('\n'), images: nimg, red: redLines };
}

// ---------------- PDF ----------------
function extractPdf(file) {
  const exe = fs.existsSync('C:/msys64/ucrt64/bin/pdftotext.exe') ? 'C:/msys64/ucrt64/bin/pdftotext.exe' : 'pdftotext';
  const out = execFileSync(exe, ['-layout', '-enc', 'UTF-8', file, '-'], { maxBuffer: 64 * 1024 * 1024 });
  return { text: out.toString('utf8'), images: 0 };
}

function readTextFile(file) {
  const buf = fs.readFileSync(file);
  // UTF-8 / UTF-16 / CP949 판별
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le');
  const s = buf.toString('utf8');
  if (!s.includes('\ufffd')) return s.replace(/^\ufeff/, '');
  try { return new TextDecoder('euc-kr').decode(buf); } catch (_) { return s; }
}

async function extractAny(file, imgDir) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.hwp') {
    // 확장자는 .hwp인데 실제로는 HWPX(zip)인 경우가 있음 → 매직바이트로 판별
    const fd = fs.openSync(file, 'r'); const mg = Buffer.alloc(2); fs.readSync(fd, mg, 0, 2, 0); fs.closeSync(fd);
    if (mg[0] === 0x50 && mg[1] === 0x4b) return extractZipDoc(file, imgDir, 'hwpx');
    return extractHwp(file, imgDir);
  }
  if (ext === '.hwpx') return extractZipDoc(file, imgDir, 'hwpx');
  if (ext === '.docx') return extractZipDoc(file, imgDir, 'docx');
  if (ext === '.pdf') return extractPdf(file);
  if (['.txt', '.yaml', '.yml', '.md', '.sh', '.ps1', '.cfg', '.conf'].includes(ext)) return { text: readTextFile(file), images: 0 };
  return null;
}

// ---------------- 일괄 추출 ----------------
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (/^(vmrun|node_modules|out|nginx-ldap-auth-master)$/i.test(e.name)) continue;
      if (/2027.?WSC/i.test(e.name)) continue; // 우리 기록 폴더 제외
      if (/^2026/.test(e.name)) continue;   // 2026년도는 사용자 요청으로 제외
      if (e.name === '4과제' && /^2020/.test(path.basename(dir))) continue; // 2020-4는 사용자 요청으로 제외(2026-12-03)
      walk(p, acc);
    } else if (!e.name.startsWith('~$') && !e.name.startsWith('.$')) acc.push(p);
  }
  return acc;
}

async function corpus(srcRoot, outRoot) {
  const files = walk(srcRoot);
  const manifest = [];
  for (const f of files) {
    const rel = path.relative(srcRoot, f);
    const ext = path.extname(f).toLowerCase();
    const entry = { source: rel, ext, size: fs.statSync(f).size };
    if (['.hwp', '.hwpx', '.docx', '.pdf', '.txt', '.yaml', '.yml', '.md'].includes(ext)) {
      const outTxt = path.join(outRoot, rel) + '.txt';
      const imgDir = path.join(outRoot, rel) + '.images';
      try {
        const r = await extractAny(f, ['.hwp', '.hwpx', '.docx'].includes(ext) ? imgDir : null);
        fs.mkdirSync(path.dirname(outTxt), { recursive: true });
        fs.writeFileSync(outTxt, r.text, 'utf8');
        entry.extracted = path.relative(outRoot, outTxt);
        entry.chars = r.text.length; entry.images = r.images;
        // 적색 표시(무시 대상)는 본문에서 빼고 참고용으로 따로 저장
        if (r.red && r.red.length) {
          fs.writeFileSync(path.join(outRoot, rel) + '.red.txt', '# 적색 표시 텍스트 (본문에서 제외됨 — 출제/분석 시 무시)\n\n' + r.red.join('\n'), 'utf8');
          entry.redExcluded = r.red.length;
          KEEP_RED = true;
          const full = await extractAny(f, null);
          KEEP_RED = false;
          fs.writeFileSync(path.join(outRoot, rel) + '.full.txt', full.text, 'utf8');
        }
        if (/\[경고\]/.test(r.text.slice(0, 200))) entry.warning = r.text.split('\n')[0];
      } catch (e) { entry.error = String(e.message || e); }
    }
    manifest.push(entry);
    process.stderr.write(`${entry.error ? 'ERR ' : entry.extracted ? 'OK  ' : '--  '}${rel}${entry.error ? ' :: ' + entry.error : ''}\n`);
  }
  fs.writeFileSync(path.join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

(async () => {
  const a = process.argv.slice(2);
  if (a[0] === '--corpus') { await corpus(path.resolve(a[1]), path.resolve(a[2])); return; }
  if (!a[0]) { console.error('usage: extract.js <file> | --corpus <src> <out>'); process.exit(1); }
  const r = await extractAny(path.resolve(a[0]), a[1] ? path.resolve(a[1]) : null);
  if (!r) { console.error('지원하지 않는 형식'); process.exit(2); }
  process.stdout.write(r.text);
})().catch(e => { console.error(e); process.exit(1); });
