#!/usr/bin/env node
// 2027 WSC — 과제지/채점기준표 Markdown → PDF 변환기 (무료: marked + mermaid + Edge 헤드리스 인쇄)
// 사용법:
//   node tools/render.js <파일.md> [출력.pdf]        → PDF 생성 (기본: 같은 폴더에 같은 이름 .pdf)
//   node tools/render.js <폴더>                     → 폴더 안의 과제지.md, 채점기준표.md 를 PDF로
// 규칙: 과제지·채점기준표는 PDF로 출력, 채점스크립트는 .txt 그대로 둔다.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { marked } = require('marked');

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const browser = BROWSERS.find(p => fs.existsSync(p));
const MERMAID = path.join(__dirname, 'node_modules/mermaid/dist/mermaid.min.js');

const CSS = `
@page { size: A4; margin: 18mm 16mm 18mm 16mm;
  @bottom-center { content: counter(page) " / " counter(pages); font-family: 'Malgun Gothic'; font-size: 9pt; color: #555; } }
* { box-sizing: border-box; }
body { font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; font-size: 10.5pt; line-height: 1.6; color: #000; }
h1 { font-size: 17pt; text-align: center; margin: 0 0 10pt; letter-spacing: 1pt; }
h2 { font-size: 13pt; margin: 18pt 0 6pt; padding-bottom: 2pt; border-bottom: 1.5px solid #000; }
h3 { font-size: 11.5pt; margin: 12pt 0 4pt; }
h4 { font-size: 10.5pt; margin: 10pt 0 3pt; }
p { margin: 3pt 0 5pt; }
ul, ol { margin: 2pt 0 6pt; padding-left: 18pt; }
li { margin: 1pt 0; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.5pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 1px solid #000; padding: 3pt 5pt; vertical-align: middle; }
th { background: #e8e8e8; font-weight: bold; text-align: center; }
table.doc-header td, table.doc-header th { text-align: center; padding: 5pt; font-size: 10pt; }
table.doc-header th, table.doc-header td:nth-child(odd) { background: #e8e8e8; font-weight: bold; }
code { font-family: Consolas, 'D2Coding', monospace; font-size: 9pt; background: #f3f3f3; padding: 0 2pt; }
pre { font-family: Consolas, 'D2Coding', monospace; font-size: 8.8pt; line-height: 1.35; background: #f7f7f7;
  border: 1px solid #999; padding: 6pt 8pt; white-space: pre-wrap; word-break: break-all; page-break-inside: avoid; }
pre code { background: none; padding: 0; }
pre.mermaid { background: #fff; border: none; text-align: center; }
blockquote { margin: 6pt 0; padding: 4pt 8pt; border-left: 3px solid #888; background: #fafafa; color: #333; }
hr { border: none; border-top: 1px dashed #999; margin: 12pt 0; }
.page-break { page-break-after: always; }
ol > li::marker { content: counter(list-item) ") "; }  /* 기출 번호 표기 "1)" */
a { color: inherit; text-decoration: none; }           /* 기출처럼 메일 주소·URL을 일반 글자로 */
.r { color: ${process.env.WSC_NO_RED ? '#000' : '#e00000'}; font-weight: bold; }              /* 채점지 적색 표시 = 채점 대상 출력 (WSC_NO_RED=1이면 검정 굵게: 기출PDF 모음용) */
table.score td, table.score th { text-align: center; font-size: 9.5pt; }
table.score td.l { text-align: left; }
table.grade { font-size: 9pt; }
table.grade > tbody > tr > td:first-child, table.grade > tr > td:first-child { width: 34pt; text-align: center; font-weight: bold; }
table.grade td { vertical-align: top; }
table.grade pre { border: none; background: none; padding: 0 0 2pt 8pt; margin: 0; font-size: 8.4pt; }
table.grade .dev { font-weight: bold; margin-top: 4pt; }
table.grade .note { color: #333; margin: 2pt 0 2pt 8pt; }
table.grade tr { page-break-inside: auto; }
`;

function toHtml(md, title) {
  marked.setOptions({ gfm: true, breaks: false });
  const renderer = new marked.Renderer();
  const origCode = renderer.code.bind(renderer);
  renderer.code = (tok) => {
    if (tok && tok.lang === 'mermaid') return `<pre class="mermaid">${tok.text}</pre>`;
    // 코드블록 안의 «...» 는 적색(채점 대상) 표시로 변환
    return origCode(tok).replace(/«([\s\S]*?)»/g, '<span class="r">$1</span>');
  };
  // <!-- pagebreak --> 주석으로 페이지 나누기
  md = md.replace(/<!--\s*pagebreak\s*-->/g, '<div class="page-break"></div>');
  // <!-- grade-detail --> 이후는 채점 상세 DSL → 기출 채점지와 같은 2열 표(채점 번호 | 채점 내용)
  let gradeHtml = '';
  const gi = md.indexOf('<!-- grade-detail -->');
  if (gi >= 0) { gradeHtml = gradeDetail(md.slice(gi + '<!-- grade-detail -->'.length)); md = md.slice(0, gi); }
  let body = marked.parse(md, { renderer }) + gradeHtml;
  // 첫 번째 표(직종명/과제명 헤더)를 문서 헤더 스타일로
  body = body.replace('<table>', '<table class="doc-header">');
  const hasMermaid = body.includes('class="mermaid"');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title><style>${CSS}</style></head>
<body>${body}
${hasMermaid ? `<script>${fs.readFileSync(MERMAID, 'utf8')}</script><script>mermaid.initialize({startOnLoad:true, theme:'neutral', fontFamily:'Malgun Gothic'});</script>` : ''}
</body></html>`;
}

// 채점 상세 DSL
//   ### 주의사항            → 첫 행(주의 사항) — 아래 줄들은 목록
//   ### 3                   → 채점 번호 3 시작
//   @int-srv                → 장비명(굵게)
//   ```                      → 명령어/기대출력 («...» = 적색 채점 대상)
//   그 외 텍스트 줄          → 안내 문구
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function gradeDetail(src) {
  const blocks = [];
  let cur = null;
  const lines = src.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h = /^###\s+(.+)$/.exec(l);
    if (h) { cur = { no: h[1].trim(), html: '' }; blocks.push(cur); continue; }
    if (!cur) continue;
    if (/^```/.test(l)) {
      const buf = [];
      while (++i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i]);
      cur.html += '<pre>' + esc(buf.join('\n')).replace(/«([\s\S]*?)»/g, '<span class="r">$1</span>') + '</pre>';
    } else if (/^@/.test(l)) cur.html += `<div class="dev">${esc(l.slice(1).trim())}</div>`;
    else if (l.trim()) cur.html += `<div class="note">${esc(l.trim()).replace(/«([\s\S]*?)»/g, '<span class="r">$1</span>')}</div>`;
  }
  const rows = blocks.map(b => b.no === '주의사항'
    ? `<tr><td>주의<br>사항</td><td>${b.html}</td></tr>`
    : `<tr><td>${esc(b.no)}</td><td>${b.html}</td></tr>`).join('\n');
  return `<table class="grade"><thead><tr><th>채점<br>번호</th><th>채점 내용</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function render(mdPath, pdfPath) {
  if (!browser) throw new Error('Edge/Chrome을 찾을 수 없습니다.');
  mdPath = path.resolve(mdPath);
  pdfPath = path.resolve(pdfPath || mdPath.replace(/\.md$/i, '.pdf'));
  const md = fs.readFileSync(mdPath, 'utf8');
  const html = toHtml(md, path.basename(mdPath, '.md'));
  const tmp = path.join(os.tmpdir(), `wsc_render_${process.pid}_${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const profile = path.join(os.tmpdir(), 'wsc_render_profile');
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=8000', `--print-to-pdf=${pdfPath}`, 'file:///' + tmp.replace(/\\/g, '/'),
  ], { stdio: 'pipe', timeout: 120000 });
  if (process.env.WSC_KEEP_HTML) fs.copyFileSync(tmp, pdfPath.replace(/\.pdf$/i, '.html')); // 디버그용
  fs.unlinkSync(tmp);
  if (!fs.existsSync(pdfPath)) throw new Error('PDF 생성 실패: ' + pdfPath);
  return pdfPath;
}

const arg = process.argv[2];
if (!arg) { console.error('usage: render.js <file.md|folder> [out.pdf]'); process.exit(1); }
const st = fs.statSync(arg);
const targets = st.isDirectory()
  ? ['과제지.md', '채점기준표.md'].map(f => path.join(arg, f)).filter(f => fs.existsSync(f))
  : [arg];
for (const t of targets) {
  const out = render(t, st.isDirectory() ? null : process.argv[3]);
  console.log('PDF:', out, `(${Math.round(fs.statSync(out).size / 1024)} KB)`);
}
