#!/usr/bin/env node
// 랜덤 과제 조합 (CLI)
// 사용법:
//   node tools/random_task.js --section 1 --years 2023,2024,2025 [--count 12] [--seed 1234] [--no-core] [--max-tasks 3] [--save]
//   --save : tasks/<N>과제/R-<seed>/레시피.md 로 저장 (없으면 화면 출력만)
//   node tools/random_task.js --build : 화면용 데이터(tools/generator/data.js) 재생성 + 랜덤과제생성기.html 단일 파일
//   node tools/random_task.js --section 1 --seed 7 --package [--vms N] [--random-ip] [--no-pdf] : tasks/<N>과제/R-<seed>/ 에 과제지·채점기준표(md+PDF)·채점스크립트.txt·출처.md·모범답안.md(초안) 생성
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('./gen-core');
const P = require('./package-core');
const ROOT = path.resolve(__dirname, '..');
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = k => process.argv.includes('--' + k);

const modules = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/modules.json'), 'utf8'));
// 출제 패키지용 데이터: 채점 항목(grading.json), 장비 구성표(hosts.json), 모범답안용 기출솔루션 절(solutions.json, tools/solutions.js), 4과제 원본 구성도(data/topo/*.jpg)
function pkgData() {
  const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
  const topoImages = {};
  const td = path.join(ROOT, 'data/topo');
  if (fs.existsSync(td)) for (const f of fs.readdirSync(td)) if (/\.jpe?g$/i.test(f)) topoImages[f.replace(/\.\w+$/, '')] = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(td, f)).toString('base64');
  return { grading: rd('grading.json'), hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: fs.existsSync(path.join(ROOT, 'data/solutions.json')) ? rd('solutions.json') : null, topoImages };
}

if (has('build')) {
  const services = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/services.json'), 'utf8'));
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
  const data = { modules: G.prepare(modules), services, sections: cat.sections, pkg: pkgData(), built: new Date().toISOString().slice(0, 10) };
  fs.mkdirSync(path.join(__dirname, 'generator'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'generator/data.js'), 'window.WSC_DATA = ' + JSON.stringify(data) + ';\n', 'utf8');
  fs.copyFileSync(path.join(__dirname, 'gen-core.js'), path.join(__dirname, 'generator/gen-core.js'));
  fs.copyFileSync(path.join(__dirname, 'package-core.js'), path.join(__dirname, 'generator/package-core.js'));
  fs.copyFileSync(path.join(__dirname, 'practice-core.js'), path.join(__dirname, 'generator/practice-core.js'));
  // 더블클릭 한 번으로 열리도록 데이터·로직을 한 파일에 인라인한 배포본
  const tpl = fs.readFileSync(path.join(__dirname, 'generator/index.html'), 'utf8');
  const inline = tpl
    .replace('<script src="data.js"></script>', () => '<script>window.WSC_DATA = ' + JSON.stringify(data).replace(/<\/script/gi, '<\\/script') + ';</script>')
    .replace('<script src="gen-core.js"></script>', () => '<script>' + fs.readFileSync(path.join(__dirname, 'gen-core.js'), 'utf8') + '</script>')
    .replace('<script src="package-core.js"></script>', () => '<script>' + fs.readFileSync(path.join(__dirname, 'package-core.js'), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('<script src="practice-core.js"></script>', () => '<script>' + fs.readFileSync(path.join(__dirname, 'practice-core.js'), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>');
  fs.writeFileSync(path.join(ROOT, '랜덤과제생성기.html'), inline, 'utf8');
  console.log(`화면 데이터 생성: 모듈 ${data.modules.length}개 → tools/generator/data.js, 단일 파일 → 랜덤과제생성기.html`);
  process.exit(0);
}

const section = +(arg('section') || 1);
const years = (arg('years') || '2020,2021,2022,2023,2024,2025').split(',').map(Number);
// --vms N: VM(장비) 수. 안 주면 기출 중앙값(G.DEFAULT_VMS), --vms 0 = 맞추지 않음. 4과제는 해당 없음
const vms = section === 4 ? 0 : G.vmsOf(section, arg('vms'));
const gopts = { section, years, count: arg('count'), seed: arg('seed'), core: !has('no-core'), maxTasks: arg('max-tasks'), vmCount: vms, hosts: vms ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hosts.json'), 'utf8')) : null, hostsOf: vms ? P.moduleRefs({ grading: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'grading.json'), 'utf8')), hosts: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hosts.json'), 'utf8')) }, section) : null };
// 요구사항 수(--count)를 안 주면 예상 소요가 경기시간 80~95%에 들도록 수를 맞춰 뽑는다(P.generateBalanced, 같은 seed)
const res = P.generateBalanced(modules, gopts, pkgData(), { vmCount: vms, fixedIp: !has('random-ip') }).res;
const md = G.toRecipe(res);
// --vms N: 장비(VM) 수 지정(덜 쓰인 서버·클라이언트를 합침), --random-ip: 고정 대역 대신 seed 난수 대역
const popts = { vmCount: vms, fixedIp: !has('random-ip') };
const outDir = () => path.join(ROOT, 'tasks', `${section}과제`, `R-${res.seed}` + (arg('vms') && popts.vmCount ? `-v${popts.vmCount}` : ''));
function topoJson(pk) { // vmlab(tools/vmlab/plan.js)가 읽는 장비·구간 정보
  const t = pk.topo; if (!t) return null;
  return JSON.stringify({ hosts: t.hosts.map(h => ({ name: h.name, role: h.role, dhcp: !!h.dhcp, via: h.via || '', l2: !!h.l2, ifs: (h.ifs || []).map(f => ({ ip: f.ip, len: f.len, net: f.net })) })), segs: t.segs.map(x => ({ net: x.net, members: x.members, backbone: !!x.backbone })), backbone: t.backbone || null }, null, 1);
}
if (has('topo-json')) { // 기존 출제안 폴더에 토폴로지.json만 쓴다 (다른 파일은 건드리지 않음)
  const pk = P.buildPackage(res, pkgData(), popts); const tj = topoJson(pk);
  const dir = outDir();
  if (tj) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, '토폴로지.json'), tj, 'utf8'); console.log('토폴로지.json:', path.relative(ROOT, dir)); } else console.log('토폴로지 없음');
  process.exit(0);
}
if (has('package')) {
  const pk = P.buildPackage(res, pkgData(), popts);
  const dir = outDir();
  fs.mkdirSync(dir, { recursive: true });
  const w = (n, c) => fs.writeFileSync(path.join(dir, n), c, 'utf8');
  w('레시피.md', md); w('과제지.md', pk.taskMd); w('채점기준표.md', pk.gradeMd); w('채점스크립트.txt', pk.scriptTxt); w('출처.md', pk.sourceMd);
  if (pk.solutionMd) w('모범답안.md', pk.solutionMd);
  if (pk.svg) w('토폴로지.svg', pk.svg);
  { const tj = topoJson(pk); if (tj) w('토폴로지.json', tj); }
  if (pk.topoImg) fs.writeFileSync(path.join(dir, '토폴로지.jpg'), Buffer.from(pk.topoImg.split(',')[1], 'base64'));
  console.log(`패키지: ${path.relative(ROOT, dir)} (기준 기출 ${pk.baseTask}, 채점 항목 ${pk.flat.length}개)`);
  if (!has('no-pdf')) {
    // 생성기와 같은 HTML을 Edge 헤드리스로 바로 PDF 인쇄
    const { execFileSync } = require('child_process');
    const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
    const os = require('os');
    for (const [n, html, k] of [['과제지', pk.taskHtml, 'task'], ['채점기준표', pk.gradeHtml, 'grade']]) {
      const tmp = path.join(os.tmpdir(), `wsc_pkg_${process.pid}_${k}.html`); fs.writeFileSync(tmp, html, 'utf8'); // 파일 URL에 한글이 들어가면 Edge가 못 연다
      try { execFileSync(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(os.tmpdir(), 'wsc_render_profile'), '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=8000', `--print-to-pdf=${path.join(dir, n + '.pdf')}`, 'file:///' + tmp.replace(/\\/g, '/')], { stdio: 'pipe', timeout: 120000 }); } catch (e) { console.error('  Edge 오류:', String(e.stderr || e.message).slice(0, 200)); }
      fs.unlinkSync(tmp);
      console.log(' ', n + '.pdf', fs.existsSync(path.join(dir, n + '.pdf')) ? '생성' : '실패 — 과제지.md를 node tools/render.js 로 변환하세요');
    }
  }
  process.exit(0);
}
if (has('save')) {
  const dir = outDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '레시피.md'), md, 'utf8');
  console.log('저장:', path.relative(ROOT, path.join(dir, '레시피.md')));
}
console.log(md.split('## 모듈 원문')[0]);
