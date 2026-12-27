#!/usr/bin/env node
// 랜덤 과제 조합 (CLI)
// 사용법:
//   node tools/random_task.js --section 1 --years 2023,2024,2025 [--count 12] [--seed 1234] [--no-core] [--short(2시간짜리, 1~3과제)] [--max-tasks 3] [--skip 2021-1-m04,…(뺄 요구사항)] [--verified(답안을 VM에서 확인한 요구사항만 — 연결표가 있는 과제)] [--all-modules] [--save]
//   --save : tasks/<N>과제/R-<seed>/레시피.md 로 저장 (없으면 화면 출력만)
//   node tools/random_task.js --build : 화면용 데이터(tools/generator/data.js) 재생성 + 랜덤과제생성기.html 단일 파일
//   node tools/random_task.js --block dns|web|pki|mail --level 하|중|상 [--seed N] [--out 폴더] : 서비스×난이도 블록(tools/blocks.js와 같은 결과) → tasks/1과제/B-<서비스>-L<1~3>-<seed>/
//   node tools/random_task.js --compose --level 하|중|상 [--seed N] [--out 폴더] : 복합 과제(dns·pki·web을 한 네트워크로, tools/compose.js) → tasks/1과제/C-L<1~3>-<seed>/ (상 seed 1은 VM 5대 37/37, 그 밖은 Debian 13.2 단일 장비 시험만)
//   node tools/random_task.js --section 1 --seed 7 --package [--vms N] [--any-role] [--no-vm-fit] [--random-ip] [--no-pdf] [--out 폴더] : tasks/<N>과제/R-<seed>-v<VM>/ 에 과제지·채점기준표(md+PDF)·채점스크립트.txt·출처.md·모범답안.md(초안) 생성
//   VM 수 맞춤이 기본: --vms 없으면 기출 최대(package-core defaultVmTarget — 1·2과제 전체 장비, 3과제 서버·PC) + 같은 역할끼리만 합침.
//   --vms N = 그 대수로, --any-role = 라우터·방화벽·ISP를 역할 구분 없이 합침(폴더 -any), --no-vm-fit = 맞춤 끔(예전 기본 동작, 폴더 R-<seed>). 4과제는 맞춤 없음
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('./gen-core');
const P = require('./package-core');
const mergeGrading = require('./grading-merge');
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
  return { grading: mergeGrading(rd('grading.json')), links: rd('module_grading.json').links, ungradable: rd('module_grading.json').ungradable, exact: rd('module_grading.json').exact, addr: rd('module_grading.json').addr, graders: rd('module_grading.json').graders, backbone: rd('backbone.json'), hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: fs.existsSync(path.join(ROOT, 'data/solutions.json')) ? rd('solutions.json') : null, topoImages, ...require('./spec').load(ROOT, modules) };
}

// 자가 채점 파일이 같이 쓰는 랩 도우미: tools/vmlab 원본 → self-core.js가 읽는 한 파일(self-help.js). 원본을 고치면 --build로 다시 만든다
function selfHelp() {
  const F = { 'wsc-ff.py': 'firefox-open.py', 'wsc-chat.py': 'xmpp-chat.py', 'wsc-web.ps1': 'web-login.ps1', 'wsc-ui.ps1': 'ui-run.ps1', 'wsc-vpn.ps1': 'vpn-eap.ps1', 'wsc-pxe.ps1': 'pxe-boot.ps1' };
  const rd = f => fs.readFileSync(path.join(__dirname, 'vmlab', f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  return `// 만든 파일 — 고치지 말 것. 자가 채점 파일(self-core.js)에 넣는 랩 도우미로, tools/vmlab 원본을 그대로 옮긴 것이다.
//   다시 만들기: node tools/random_task.js --build
(function (root, F) { if (typeof module === 'object' && module.exports) module.exports = F; else root.WSCSelfHelp = F; })(typeof self !== 'undefined' ? self : this, {
${Object.entries(F).map(([k, f]) => '  // tools/vmlab/' + f + '\n  ' + JSON.stringify(k) + ': ' + JSON.stringify(rd(f))).join(',\n')}
});
`;
}

if (has('build')) {
  const services = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/services.json'), 'utf8'));
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
  // 빌드 결과는 입력이 같으면 어느 PC·어느 날 빌드해도 바이트까지 같게(협업 충돌 줄이기, 2026-12-14):
  //   - 예전 built(빌드 날짜) 대신 ver = 데이터 내용 해시 8자리 → 데이터가 바뀔 때만 바뀜
  //   - 원본 JS·HTML은 줄 끝을 LF로 맞춰 읽음(core.autocrlf 설정에 따라 CRLF로 체크아웃된 PC에서도 같은 결과)
  const src = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const data = { modules: G.prepare(modules), services, sections: cat.sections, pkg: pkgData() };
  // 화면의 VM 수 맞춤 뽑기(hostsOf)가 CLI와 같은 기준을 쓰게: 모듈 → 장비(package-core moduleRefs)를 원본 grading.json으로 미리 계산해 넣음
  //   (화면엔 보강된 채점 데이터(pkg.grading)만 있어 직접 계산하면 CLI와 다른 모듈을 고름 — 1과제 seed 7: 화면 15→13대·항목 18, CLI 13→13대·항목 21)
  //   refs[과제][모듈 id] = [채점 항목 연결 여부 1/0, '기출|장비', …]
  const rawGrading = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/grading.json'), 'utf8'));
  data.refs = {};
  for (const sec of [1, 2, 3]) {
    const f = P.moduleRefs({ grading: rawGrading, hosts: data.pkg.hosts, exact: data.pkg.exact }, sec); data.refs[sec] = {};
    for (const m of data.modules.filter(x => x.section === sec)) { const o = f(m); data.refs[sec][m.id] = [o.graded ? 1 : 0, ...o]; }
  }
  data.ver = require('crypto').createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 8);
  fs.mkdirSync(path.join(__dirname, 'generator'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'generator/data.js'), 'window.WSC_DATA = ' + JSON.stringify(data) + ';\n', 'utf8');
  const T = f => path.join(__dirname, f), copy = (a, b) => fs.writeFileSync(T(b), src(T(a)), 'utf8');
  copy('gen-core.js', 'generator/gen-core.js');
  copy('spec-core.js', 'generator/spec-core.js');
  copy('net-core.js', 'generator/net-core.js');
  copy('package-core.js', 'generator/package-core.js');
  copy('cmd-help.js', 'generator/cmd-help.js');
  copy('practice-core.js', 'generator/practice-core.js');
  copy('conflict-core.js', 'generator/conflict-core.js');
  // 자가 채점 파일에 넣을 랩 도우미(vmlab) → self-help.js
  fs.writeFileSync(T('self-help.js'), selfHelp(), 'utf8');
  copy('self-help.js', 'generator/self-help.js');
  copy('self-core.js', 'generator/self-core.js');
  // 서비스 블록 탭: blocks-core.js + tools/blocks/*.js 묶음(blocks.js)
  copy('blocks-core.js', 'generator/blocks-core.js');
  const blockBundle = fs.readdirSync(T('blocks')).filter(f => f.endsWith('.js')).sort().map(f => `// ── tools/blocks/${f} ──\n` + src(path.join(T('blocks'), f))).join('\n');
  fs.writeFileSync(T('generator/blocks.js'), blockBundle, 'utf8');
  copy('compose.js', 'generator/compose.js'); // 복합 과제(서비스 블록 탭)
  // 더블클릭 한 번으로 열리도록 데이터·로직을 한 파일에 인라인한 배포본
  const tpl = src(T('generator/index.html'));
  // 데이터는 압축해서 넣는다(사이트 응답 한도 4.5MB) — 화면에서 tools/inflate.js가 푼다
  const raw = Buffer.from(JSON.stringify(data)), packed = require('zlib').deflateRawSync(raw, { level: 9 });
  if (!raw.equals(Buffer.from(require('./inflate').inflate(packed, raw.length)))) { console.error('데이터 압축을 풀었을 때 원본과 다릅니다 — tools/inflate.js 확인'); process.exit(1); }
  const inline = tpl
    .replace('<script src="data.js"></script>', () => '<script>' + src(T('inflate.js')) + '</script>\n<script>window.WSC_DATA = WSCInflate.json("' + packed.toString('base64') + `", ${raw.length});</script>`)
    .replace('<script src="gen-core.js"></script>', () => '<script>' + src(T('gen-core.js')) + '</script>')
    .replace('<script src="spec-core.js"></script>', () => '<script>' + src(T('spec-core.js')) + '</script>')
    .replace('<script src="net-core.js"></script>', () => '<script>' + src(T('net-core.js')) + '</script>')
    .replace('<script src="package-core.js"></script>', () => '<script>' + src(T('package-core.js')).replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('<script src="cmd-help.js"></script>', () => '<script>' + src(T('cmd-help.js')) + '</script>')
    .replace('<script src="practice-core.js"></script>', () => '<script>' + src(T('practice-core.js')).replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('<script src="conflict-core.js"></script>', () => '<script>' + src(T('conflict-core.js')) + '</script>')
    .replace('<script src="self-help.js"></script>', () => '<script>' + src(T('self-help.js')).replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('<script src="self-core.js"></script>', () => '<script>' + src(T('self-core.js')) + '</script>')
    .replace('<script src="blocks-core.js"></script>', () => '<script>' + src(T('blocks-core.js')).replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('<script src="blocks.js"></script>', () => '<script>' + blockBundle.replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('<script src="compose.js"></script>', () => '<script>' + src(T('compose.js')).replace(/<\/script/gi, '<\\/script') + '</script>');
  fs.writeFileSync(path.join(ROOT, '랜덤과제생성기.html'), inline, 'utf8');
  console.log(`화면 데이터 생성: 모듈 ${data.modules.length}개 · 데이터 버전 ${data.ver} → tools/generator/data.js, 단일 파일 → 랜덤과제생성기.html`);
  process.exit(0);
}

// 서비스×난이도 블록: tools/blocks.js와 같은 함수(blocks-core render)로 같은 폴더·파일을 만든다
if (arg('block')) {
  const B = require('./blocks'), svc = arg('block').toLowerCase(), level = arg('level') || '중', seed = +(arg('seed') || Math.floor(Math.random() * 1e6));
  if (!B.services().includes(svc)) { console.error(`블록 없는 서비스: ${svc} (있는 것: ${B.services().join(', ')})`); process.exit(1); }
  const { dir, r } = B.write(svc, level, seed, arg('out'));
  console.log(`생성: ${path.relative(ROOT, dir)} (${r.block.name} 블록, 난이도 ${level}, seed ${seed}, ${r.total}점, 예상 ${r.minutes}분)`);
  process.exit(0);
}

// 복합 과제: tools/compose.js render(화면과 같은 코드·rng) → tasks/1과제/C-L<1~3>-<seed>/
if (process.argv.includes('--compose')) {
  const C = require('./compose'), level = arg('level') || '중', seed = +(arg('seed') || Math.floor(Math.random() * 1e6));
  if (!['하', '중', '상'].includes(level)) { console.error('--level 은 하, 중, 상 중 하나'); process.exit(1); }
  if (!Number.isInteger(seed) || seed < 0) { console.error('--seed 는 0 이상의 정수'); process.exit(1); }
  const r = C.render(level, seed, undefined, G.rng);
  const dir = arg('out') || path.join(ROOT, 'tasks', '1과제', C.slug(level, seed));
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, c] of Object.entries(r.files)) fs.writeFileSync(path.join(dir, n), c, 'utf8');
  const items = r.block.sections.reduce((a, x) => a + x.checks.length, 0);
  console.log(`생성: ${path.relative(ROOT, dir)} (복합 과제 DNS → 인증기관 → 웹, 난이도 ${level}, seed ${seed}, 채점 ${items}항목, ${r.total}점, 예상 ${r.minutes}분 — ${level === '상' && seed === 1 ? 'VM 5대 실검증 37/37(팀 보고)' : '단일 장비 시험만, VM 5대 실검증은 상 seed 1만'})`);
  process.exit(0);
}

const section = +(arg('section') || 1);
const years = (arg('years') || '2020,2021,2022,2023,2024,2025').split(',').map(Number);
// VM 수 맞춤(기본 켬): --vms N = 장비(VM) 수 지정(없으면 기출 최대 = P.defaultVmTarget), 덜 쓰인 장비를 같은 역할끼리 합침(목표에 못 미치면 멈춤)
//   --any-role = 라우터·방화벽·ISP는 역할 구분 없이 합침, --no-vm-fit 또는 --vms 0 = 맞춤 끔(예전 기본). --same-role은 예전 플래그(이제 기본이라 아무 일도 안 함)
//   --vms median = 기출 중앙값(G.DEFAULT_VMS — upstream이 기본값으로 쓰던 값, 여기서는 옵션으로만). 4과제는 해당 없음
// --random-ip: 고정 대역 대신 seed 난수 대역
const hostsDb = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hosts.json'), 'utf8'));
const vmArg = arg('vms');
const vmFit = section === 4 || has('no-vm-fit') ? 0 : vmArg === 'median' ? G.vmsOf(section) : vmArg != null && vmArg !== '' ? G.vmsOf(section, vmArg) : P.defaultVmTarget(hostsDb, section);
const popts = { vmCount: vmFit, fixedIp: !has('random-ip') };
if (vmFit && !has('any-role')) popts.sameRoleOnly = true;
const CC = require('./conflict-core');
const genOpts = { section, years, count: arg('count'), seed: arg('seed'), core: !has('no-core'), verifiedOnly: has('verified'), part: has('short') ? 0.5 : arg('part'), maxTasks: arg('max-tasks'), focus: arg('focus') ? arg('focus').split(',').map(s => s.trim()).filter(Boolean) : [], skip: has('all-modules') ? [] : JSON.parse(fs.readFileSync(path.join(ROOT, 'data/module_grading.json'), 'utf8')).ungradable.concat(arg('skip') ? arg('skip').split(',') : []), vmCount: vmFit, hosts: vmFit ? hostsDb : null, hostsOf: vmFit ? P.moduleRefs({ grading: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'grading.json'), 'utf8')), hosts: hostsDb, exact: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/module_grading.json'), 'utf8')).exact }, section) : null };
// 요구사항 수(--count)를 안 주면 예상 소요가 경기시간 80~95%에 들도록 수를 맞춰 뽑는다(P.generateBalanced, 같은 seed) → 그 수·seed로 충돌 검사
const bal = P.generateBalanced(modules, genOpts, pkgData(), popts);
const gopts = Object.assign({}, genOpts, { count: bal.count, seed: bal.res.seed });
let res, safe = null;
if (has('no-gate')) res = bal.res;
else { // 충돌 검사(conflict-core.js)를 통과한 과제만 낸다. 실패하면 seed를 바꿔 다시 뽑음
  safe = CC.generateSafe(G, P, modules, gopts, pkgData(), 0, popts);
  res = safe.res;
  if (!safe.ok) { console.error(`충돌 없는 과제를 ${safe.tries}번 시도해도 못 찾았습니다. 마지막 문제:`); safe.issues.forEach(x => console.error(`  - ${x.k}: ${x.msg}`)); console.error('--no-gate 로 검사 없이 만들 수 있지만 충돌이 있는 과제입니다.'); process.exit(2); }
  if (safe.tries > 1) console.log(`충돌 검사: seed ${res.requestedSeed}은 ${safe.big ? '장비가 기출보다 많아' : '충돌이 있어'} seed ${res.seed}로 대체했습니다 (${safe.tries}번째 시도). 이 seed를 그대로 넣으면 같은 과제가 나옵니다.`);
}
const md = G.toRecipe(res);
const outDir = () => arg('out') ? path.resolve(arg('out')) : path.join(ROOT, 'tasks', `${section}과제`, `R-${res.seed}` + (popts.vmCount ? `-v${popts.vmCount}` + (popts.sameRoleOnly ? '' : '-any') : ''));
if (res.spec) console.log(`연결표(data/spec)로 뽑음: 요구사항 ${res.picks.length}개, 장비 ${vmFit ? vmFit + '대 이내' : '수 제한 없음'} — 채점 항목은 과제지에 있는 요구사항만 씀`);
else if (vmFit) console.log(`VM 수 맞춤: ${vmFit}대${vmArg ? (vmArg === 'median' ? '(기출 중앙값)' : '') : '(기본 = 기출 최대' + (section === 3 ? ', 서버·PC만' : '') + ')'}, ${popts.sameRoleOnly ? '같은 역할끼리만 합침' : '역할 구분 없이 합침(--any-role)'} — 끄려면 --no-vm-fit`);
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
  const pk = safe && safe.pk ? safe.pk : P.buildPackage(res, pkgData(), popts);
  const dir = outDir();
  fs.mkdirSync(dir, { recursive: true });
  const w = (n, c) => fs.writeFileSync(path.join(dir, n), c, 'utf8');
  w('레시피.md', md); w('과제지.md', pk.taskMd); w('채점기준표.md', pk.gradeMd); w('채점스크립트.txt', pk.scriptTxt); { const sf = require('./self-core').build(pk.scriptTxt, section, pk.title); if (sf.text) w(sf.name, sf.text); if (sf.more) w(sf.more.name, sf.more.text); } w('출처.md', pk.sourceMd);
  if (pk.solutionMd) w('모범답안.md', pk.solutionMd);
  if (pk.svg) w('토폴로지.svg', pk.svg);
  if (pk.yaml) w('토폴로지.yaml', pk.yaml);
  { const tj = topoJson(pk); if (tj) w('토폴로지.json', tj); }
  if (pk.files && pk.files.length) { const gd = path.join(dir, '지급 재료'); fs.mkdirSync(gd, { recursive: true }); for (const f of pk.files) fs.writeFileSync(path.join(gd, f.name), f.text.replace(/\r?\n/g, '\r\n'), 'utf8'); }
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
