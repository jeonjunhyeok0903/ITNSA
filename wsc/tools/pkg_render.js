// 출제 패키지 md(과제지.md·채점기준표.md — package-core toMd 형식, 손본 것 포함) → 기출 양식 PDF
//   node tools/pkg_render.js <출제안 폴더> [과제지|채점기준표]
//   채점 상세(<!-- grade-detail --> 아래): "### 번호", "@장비", "$ 명령"(굵게), 그 밖의 줄 = 기대 출력·설명
//   render.js(일반 md→PDF)와 달리 pick_package/random_task --package가 만든 기출풍 양식(굴림체·표지 표·회색 머리 행·"- N -")을 유지
//   PowerShell에서 실행(Edge 헤드리스는 Bash 샌드박스에서 실패)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const P = require('./package-core');
const dir = path.resolve(process.argv[2] || '.');
const only = process.argv[3];
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
if (!edge) { console.error('Edge 없음'); process.exit(1); }
for (const n of ['과제지', '채점기준표']) {
  if (only && only !== n) continue;
  const md = path.join(dir, n + '.md'); if (!fs.existsSync(md)) { console.log('  없음:', n + '.md'); continue; }
  const html = P.mdToHtml(n + '_' + path.basename(dir), fs.readFileSync(md, 'utf8'));
  const tmp = path.join(os.tmpdir(), `wsc_pkgr_${process.pid}_${n}.html`); fs.writeFileSync(tmp, html, 'utf8');
  const out = path.join(dir, n + '.pdf');
  try {
    execFileSync(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(os.tmpdir(), 'wsc_render_profile'), '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=8000', `--print-to-pdf=${out}`, 'file:///' + tmp.replace(/\\/g, '/')], { stdio: 'pipe', timeout: 120000 });
  } catch (e) { console.error('  Edge 오류:', String(e.stderr || e.message).slice(0, 200)); }
  fs.unlinkSync(tmp);
  console.log(' ', n + '.pdf', fs.existsSync(out) ? '생성' : '실패');
}
