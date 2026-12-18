// 2027 WSC 생성기·실습 회귀 테스트 — node tools/test/run.js  (실패가 있으면 종료 코드 1)
//   1) VM 수 맞춤: 1~3과제 × VM 2,3,4,6,8 × seed 4개 → 지정 대수 이내, 한 요구사항 장비 합침 충돌 0, S2S VPN이면 라우터 2대 이상
//   1b) 기본 VM 수 맞춤(random_task.js·화면 기본값): defaultVmTarget = hosts.json 기출 최대(4과제 0), 1~3과제 × seed 4개를 그 대수 + sameRoleOnly로
//       → 역할이 다른 장비끼리 합침 0, 합침 충돌 0, 목표 이내거나 못 미친 이유(vmInfo.stop)가 있음
//   1c) 경계 장비 연쇄 탈락: 합침 때문에 방화벽·ISP가 구성도에서 사라지지 않고, 합치기 전 목표보다 많았으면 합친 뒤 목표 아래로 내려가지 않음
//       (1b 조합 + 수정 전에 재현되던 1과제 seed 3·5(2021-1 ISP), 2과제 seed 107·165(2024-2 ISP))
//   2) IP 대역 고정: VM 수 맞춤 없는 패키지의 구간이 고정 목록(사설 10.x·172.20+, 공인 211.100+, 연결 200.200.200.0/24) 안
//   2b) 2018·2019 기출만 골라도 과제마다 패키지가 나오고, 요구사항마다 채점 명령·솔루션 절이 있고, 원본 암호가 남지 않음(4과제는 원본 유지), 화면 기본 연도는 2020~2025 그대로
//   2c) 연결표(data/spec) 방식 1과제: 요구사항 묶음마다 본문·모범답안 고치기가 맞물림, seed 1~20의 장비 수·예상 소요·충돌 0, 채점이 쓰는 주소·FQDN이 과제지에 있음, 빼고 다시
//   3) 학습용 실습: 모든 주제가 만들어지고, 채점 번호마다 명령·# 기대:가 있고, IOS 기본값(exec-timeout 10 0)을 요구하지 않음
// 패키지는 메모리에서만 만든다(tasks/에 쓰지 않음)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const G = require(path.join(ROOT, 'tools/gen-core.js'));
const P = require(path.join(ROOT, 'tools/package-core.js'));
const X = require(path.join(ROOT, 'tools/practice-core.js'));
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
// 기출 데이터(data/)는 비공개 저장소 ITNSA-private에 있다(ITNSA README). 없으면 그것이 필요한 검사만 건너뛰고 블록·복합·실습·화면 소스 검사는 돈다
const HAS_DATA = fs.existsSync(path.join(ROOT, 'data', 'modules.json'));
if (!HAS_DATA) console.log('기출 데이터(wsc/data, ITNSA-private) 없음 → VM 수 맞춤·기본 VM·경계·IP 대역·기준선·빌드된 생성기 검사를 건너뜀');
const modsRaw = HAS_DATA ? rd('modules.json') : [], mods = Array.isArray(modsRaw) ? modsRaw : modsRaw.modules;
const data = HAS_DATA ? { grading: rd('grading.json'), hosts: rd('hosts.json'), identity: rd('identity.json'), solutions: null, topoImages: {} } : null;
const YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
const S2S = /S2S|site.?to.?site|사이트\s*간|\bGRE\b/i;

let pass = 0; const fails = [];
const ok = (cond, msg) => { if (cond) pass++; else fails.push(msg); };
const quiet = fn => { const l = console.log, w = console.warn; console.log = console.warn = () => {}; try { return fn(); } finally { console.log = l; console.warn = w; } };

// 1) VM 수 맞춤
const isInfra3 = h => h.l2 || /router|firewall|isp|switch/.test(h.role);
const isRouter = h => /router|firewall|isp/.test(h.role);
let vmCases = 0;
if (HAS_DATA) for (const sec of [1, 2, 3]) for (const vm of [2, 3, 4, 6, 8]) for (const seed of [1, 7, 42, 901]) {
  const tag = `[VM] 과제${sec} VM${vm} seed${seed}`;
  let res, pk;
  try {
    res = G.generate(mods, { section: sec, years: YEARS, seed, vmCount: vm, hosts: data.hosts, hostsOf: P.moduleRefs(data, sec) });
    pk = quiet(() => P.buildPackage(res, data, { vmCount: vm, fixedIp: true }));
  } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); continue; }
  vmCases++;
  const vmHosts = pk.topo.hosts.filter(h => !h.nested && (sec !== 3 || !isInfra3(h))); // 중첩 VM(Hyper-V 안)은 VMware VM이 아님
  ok(vmHosts.length <= vm, `${tag}: VM ${vmHosts.length}대 > ${vm}대 (${vmHosts.map(h => h.name).join(', ')})`);
  ok(!(pk.vmInfo.conflicts || []).length, `${tag}: 합침 충돌 ${JSON.stringify(pk.vmInfo.conflicts)}`);
  ok(res.picks.length > 0, `${tag}: 요구사항 0개`);
  ok(pk.balance && pk.balance.estMin > 0 && pk.balance.items === pk.flat.length, `${tag}: 시간·배점 균형 추정 없음`);
  if (vm <= 3 && sec !== 3) ok(pk.balance.warn.length > 0, `${tag}: VM ${vm}대인데 시간·배점 경고가 없음`);
  if (sec !== 3 && res.picks.some(p => S2S.test(`${p.title}\n${p.text || ''}`)))
    ok(pk.topo.hosts.filter(isRouter).length >= 2, `${tag}: S2S VPN인데 라우터 ${pk.topo.hosts.filter(isRouter).length}대`);
}

// 1b) 기본 VM 수 맞춤 = defaultVmTarget + sameRoleOnly (기존 1)은 --vms N --any-role에 해당 — 코어 함수의 기본값은 그대로라 바꾸지 않음)
let defCases = 0, edgeCases = 0;
// 1c) 합치지 않은 같은 뽑기 결과와 비교해 방화벽·ISP가 줄었는지(같은 역할로 합쳐져 남은 것은 src에 남아 줄지 않음), 과합침인지
const edgeCnt = (tp, t, r) => tp.hosts.filter(h => h.role === r).reduce((a, h) => a + (h.src || []).filter(x => x === t).length, 0);
function edgeCheck(tag, res, pk, want) {
  const base = quiet(() => P.buildPackage(res, data, { vmCount: 0, fixedIp: true }));
  const lost = [...new Set(res.picks.map(p => p.task))].flatMap(t => ['firewall', 'isp'].filter(r => edgeCnt(pk.topo, t, r) < edgeCnt(base.topo, t, r)).map(r => `${t} ${r}`));
  edgeCases++;
  ok(!lost.length, `${tag}: 합침 때문에 구성도에서 사라진 경계 장비 ${lost.join(', ')} (${pk.vmInfo.before}→${pk.vmInfo.after}/${want})`);
  ok(!(pk.vmInfo.before > want && pk.vmInfo.after < want), `${tag}: 과합침 ${pk.vmInfo.before}→${pk.vmInfo.after} < 목표 ${want}`);
}
if (HAS_DATA) for (const sec of [1, 2, 3, 4]) {
  const want = P.defaultVmTarget(data.hosts, sec);
  const past = Object.keys(data.hosts).filter(t => t.endsWith('-' + sec)).map(t => data.hosts[t].filter(h => P.vmCountable(h, sec)).length);
  ok(sec === 4 ? want === 0 : want === Math.max(...past) && want > 0, `[기본VM] 과제${sec}: defaultVmTarget ${want} (기출 ${past.join(',')})`);
  if (!want) continue;
  for (const seed of [1, 7, 42, 901]) {
    const tag = `[기본VM] 과제${sec} VM${want} seed${seed}`;
    let pk, res;
    try {
      res = G.generate(mods, { section: sec, years: YEARS, seed, vmCount: want, hosts: data.hosts, hostsOf: P.moduleRefs(data, sec) });
      pk = quiet(() => P.buildPackage(res, data, { vmCount: want, fixedIp: true, sameRoleOnly: true }));
    } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); continue; }
    defCases++;
    edgeCheck(tag, res, pk, want);
    const roleOf = (t, n) => ((data.hosts[t] || []).find(h => h.name.toLowerCase() === String(n).toLowerCase()) || {}).role;
    const final = n => (pk.topo.hosts.find(h => h.name.toLowerCase() === String(n).toLowerCase()) || {}).role;
    const cross = (pk.merges || []).filter(([t, a, b]) => final(b) && roleOf(t, a) !== final(b));
    ok(!cross.length, `${tag}: 역할이 다른 합침 ${cross.map(m => m.join(' ')).join(', ')}`);
    ok(!(pk.vmInfo.conflicts || []).length, `${tag}: 합침 충돌 ${JSON.stringify(pk.vmInfo.conflicts)}`);
    ok(pk.vmInfo.after <= want || !!pk.vmInfo.stop, `${tag}: ${pk.vmInfo.after}대 > 목표 ${want}대인데 못 미친 이유(vmInfo.stop)가 없음`);
  }
}

if (HAS_DATA) for (const [sec, seed] of [[1, 3], [1, 5], [2, 107], [2, 165]]) {
  const want = P.defaultVmTarget(data.hosts, sec), tag = `[경계] 과제${sec} VM${want} seed${seed}`;
  try {
    const res = G.generate(mods, { section: sec, years: YEARS, seed, vmCount: want, hosts: data.hosts, hostsOf: P.moduleRefs(data, sec) });
    edgeCheck(tag, res, quiet(() => P.buildPackage(res, data, { vmCount: want, fixedIp: true, sameRoleOnly: true })), want);
  } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); }
}

// 2) IP 대역 고정 (VM 수 맞춤 없음)
const fixedNet = net => {
  const [a, b] = net.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 20) || (a === 211 && b >= 100) || net.startsWith('200.200.200.');
};
let ipCases = 0;
if (HAS_DATA) for (const sec of [1, 2, 3]) for (const seed of [1, 7, 42]) {
  ipCases++;
  const tag = `[IP] 과제${sec} seed${seed}`;
  try {
    const res = G.generate(mods, { section: sec, years: YEARS, seed });
    const pk = quiet(() => P.buildPackage(res, data, { fixedIp: true }));
    const bad = [...new Set(pk.topo.hosts.flatMap(h => (h.ifs || []).map(f => f.net)).filter(n => n && !fixedNet(n)))];
    ok(!bad.length, `${tag}: 고정 목록 밖 구간 ${bad.join(', ')}`);
  } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); }
}

// 2b) 2018·2019 기출(화면에서 연도를 켰을 때 — 기본 선택은 2020~2025)
let oldCases = 0;
if (HAS_DATA) {
  const MG = rd('module_grading.json'), oldData = { ...data, grading: require(path.join(ROOT, 'tools/grading-merge.js'))(rd('grading.json')), links: MG.links, exact: MG.exact, addr: MG.addr, graders: MG.graders, ungradable: MG.ungradable, solutions: rd('solutions.json') };
  for (const sec of [1, 2, 3, 4]) for (const seed of [1, 7, 42]) {
    oldCases++;
    const tag = `[2018·2019] 과제${sec} seed${seed}`, vm = P.defaultVmTarget(data.hosts, sec);
    try {
      const res = G.generate(mods, { section: sec, years: [2018, 2019], seed, skip: MG.ungradable, vmCount: vm, hosts: vm ? data.hosts : null, hostsOf: vm ? P.moduleRefs(oldData, sec) : null });
      const pk = quiet(() => P.buildPackage(res, oldData, { vmCount: vm, fixedIp: true, ...(vm ? { sameRoleOnly: true } : {}) }));
      ok(res.picks.length > 0 && res.picks.every(p => p.year < 2020), `${tag}: 2018·2019 밖의 모듈이 섞임`);
      ok(!pk.flat.some(f => f.src.placeholder), `${tag}: 채점 항목 없는 요구사항`);
      ok(!/찾지 못했/.test(pk.solutionMd), `${tag}: 솔루션 절 없는 요구사항`);
      if (sec < 4) { const all = pk.taskMd + pk.gradeMd + pk.scriptTxt + pk.solutionMd, m = data.identity.passwords.filter(x => new RegExp(`(?<!_)${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!_)`).test(all)).length; ok(!m, `${tag}: 원본 암호 ${m}종이 남음`); }
    } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); }
  }
}
ok(/YEARS_DEFAULT = YEARS\.filter\(y => y >= 2020\)/.test(fs.readFileSync(path.join(ROOT, 'tools/generator/index.html'), 'utf8')), '[화면] 처음 고른 연도가 2020~2025가 아님(같은 seed의 결과가 CLI와 달라짐)');

// 2c) 연결표(data/spec) 방식 1과제 — 과제지만으로 풀 수 있고, 과제지에 없는 값은 채점하지 않고, 모범답안이 그 조합에 맞는지
let specCases = 0;
if (HAS_DATA && fs.existsSync(path.join(ROOT, 'data', 'spec'))) {
  const SP = require(path.join(ROOT, 'tools/spec-core.js')), C = require(path.join(ROOT, 'tools/conflict-core.js'));
  const MG = rd('module_grading.json'), { spec } = require(path.join(ROOT, 'tools/spec.js')).load(ROOT, mods);
  const sd = { ...data, grading: require(path.join(ROOT, 'tools/grading-merge.js'))(rd('grading.json')), links: MG.links, exact: MG.exact, addr: MG.addr, graders: MG.graders, ungradable: MG.ungradable, solutions: rd('solutions.json'), spec };
  const byId = SP.byIdOf(mods, sd), rng = G.mulberry32 ? G.mulberry32(20261215) : (() => { let x = 20261215; return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; })();
  for (const t of Object.keys(spec)) {
    const ex = SP.exam(sd, t, byId), ids = Object.keys(ex.spec.mods), secs = sd.solutions[t].secs, bad = new Set();
    for (const id of ids) if (!ex.mods.get(id)) bad.add(`${id} 모듈 본문 없음`);
    for (const [id, m] of Object.entries(ex.spec.mods)) for (const n of m.sol || []) if (!secs.some(s => String(s.no) === n)) bad.add(`${id} 모범답안 ${n}절 없음`);
    for (const no of Object.keys(ex.spec.sol || {})) if (!secs.some(s => String(s.no) === no)) bad.add(`모범답안 ${no}절 없음`);
    // 요구사항 묶음 하나씩 + 전체 + 섞은 조합 60개: 본문 고치기·모범답안 고치기가 모두 맞물리는지
    const sets = [new Set(ids), ...ids.map(i => SP.closure(ex, i))];
    for (let k = 0; k < 60; k++) { const s = new Set(); for (const i of ids) if (rng() < 0.35) for (const x of SP.closure(ex, i)) s.add(x); if (s.size) sets.push(s); }
    for (const s of sets) {
      specCases++;
      try { SP.resolve({ section: +t.slice(5), picks: [...s].map(i => Object.assign({}, ex.mods.get(i))) }, sd); } catch (e) { bad.add(e.message); }
      const e2 = { ...ex, has: x => s.has(x), set: s };
      for (const x of secs) try { SP.solBody(e2, String(x.no), x.body); } catch (e) { bad.add(e.message); }
    }
    ok(!bad.size, `[연결표] ${t}: ${[...bad].slice(0, 5).join(' / ')}`);
  }
  const plain = h => h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\\(.)/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').toLowerCase();
  const opt = { section: 1, years: YEARS, vmCount: P.defaultVmTarget(data.hosts, 1) };
  for (let seed = 1; seed <= 20; seed++) {
    const tag = `[연결표] 과제1 seed${seed}`;
    specCases++;
    try {
      const res = P.pick(mods, { ...opt, seed }, sd), pk = quiet(() => P.buildPackage(res, sd, { vmCount: opt.vmCount, fixedIp: true, sameRoleOnly: true }));
      ok(res.spec && pk.spec, `${tag}: 연결표 방식으로 만들지 않음`);
      ok(pk.topo.hosts.length <= opt.vmCount, `${tag}: 장비 ${pk.topo.hosts.length}대 > ${opt.vmCount}대`);
      ok(pk.balance.ratio >= 0.8 && pk.balance.ratio <= 0.95 || pk.balance.ratio >= 80 && pk.balance.ratio <= 95, `${tag}: 예상 소요 비율 ${pk.balance.ratio}`);
      const iss = C.check(pk); ok(!iss.length, `${tag}: 충돌 ${iss.slice(0, 3).map(x => `${x.k}: ${x.msg}`).join(' / ')}`);
      ok(!/\u0001|undefined|\[object/.test(pk.taskMd + pk.gradeMd + pk.scriptTxt + pk.solutionMd), `${tag}: 치환이 덜 된 글자`);
      ok(!/찾지 못했/.test(pk.solutionMd), `${tag}: 모범답안 절 없는 요구사항`);
      // 채점이 쓰는 주소·FQDN은 과제지에 있어야 한다
      // (네트워크 주소 x.x.x.0·루프백은 장비 주소에서 정해지고, 이름은 레코드 표에 호스트·도메인이 따로 적혀도 됨)
      const T = plain(pk.taskMd), miss = new Set(), known = w => T.includes(w) || (/[a-z]/.test(w) && T.includes(w.replace(/^[^.]+\./, '')) && new RegExp(`(?<![a-z0-9-])${w.split('.')[0]}(?![a-z0-9-])`).test(T));
      let no = 0;
      for (const l of pk.scriptTxt.split('\n')) { const h = /^# (\d+)번/.exec(l); if (h) { no = +h[1]; continue; } const c = /^# 기대:/.test(l) ? l.slice(5).replace(/\\(.)/g, '$1') : /^#/.test(l) ? '' : l; for (const w of c.toLowerCase().match(/\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|local|kr)\b/g) || []) if (!/^(127\.|0\.|255\.)/.test(w) && !/^[\d.]+\.(0|4|8)$/.test(w) && !known(w)) miss.add(`${no} ${w}`); }
      ok(!miss.size, `${tag}: 과제지에 없는 값을 채점 ${[...miss].slice(0, 5).join(', ')}`);
      const m = data.identity.passwords.filter(x => new RegExp(`(?<!_)${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!_)`).test(pk.taskMd + pk.gradeMd + pk.scriptTxt + pk.solutionMd)).length; ok(!m, `${tag}: 원본 암호 ${m}종이 남음`);
    } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); }
  }
  // 빼고 다시(--skip): 뺀 요구사항과 그것을 필요로 하는 요구사항이 다시 나오지 않음
  try {
    const a = P.pick(mods, { ...opt, seed: 12 }, sd), id = a.picks[a.picks.length - 1].id, b = P.pick(mods, { ...opt, seed: 12, skipIds: [id], skip: [id] }, sd);
    ok(!b.picks.some(p => p.id === id), `[연결표] 뺀 요구사항 ${id}이 다시 나옴`);
    ok((b.skipped || []).length === 1, '[연결표] 뺀 요구사항이 결과(skipped)에 남지 않음');
  } catch (e) { fails.push(`[연결표] 빼고 다시: 예외 ${e.message}`); }
}

// 2d) 모범답안이 그 과제지로 풀 수 있는 답인지: 주소·이름·장비가 과제지에 있고, 채점 번호마다 푸는 절이 있고, bash 문법이 맞음
let answerPk = 0;
if (HAS_DATA && fs.existsSync(path.join(ROOT, 'data', 'spec'))) {
  const AC = require(path.join(ROOT, 'tools/answer_check.js')), a = AC.run({ seeds: 20 }), m = AC.selftest();
  answerPk = a.packages;
  ok(a.packages > 100, `[모범답안] 검사한 답안이 ${a.packages}개뿐`);
  ok(!a.issues.length, `[모범답안] ${a.issues.slice(0, 6).map(x => `${x.k} ${x.v} (${x.head} — ${x.where[0]})`).join(' / ')}`);
  ok(!m.length, `[모범답안] 검사기가 못 잡음: ${m.join(', ')}`);
}

// 3) 학습용 실습 주제
let topics = 0;
for (const sec of [1, 2, 3]) for (const t of X.list(sec)) {
  const tag = `[실습] 과제${sec} ${t.id}`;
  try {
    const pk = quiet(() => X.build({ section: sec, topics: [...(t.deps || []), t.id] }));
    topics++;
    const blocks = pk.scriptTxt.split(/^# (\d+)번\s*$/m).slice(1);
    ok(blocks.length > 0, `${tag}: 채점 번호 없음`);
    for (let i = 0; i < blocks.length; i += 2) {
      const body = blocks[i + 1];
      const cmds = body.split('\n').filter(l => l.trim() && !l.startsWith('#'));
      ok(cmds.length > 0, `${tag} ${blocks[i]}번: 명령 없음`);
      ok(/^# 기대:/m.test(body), `${tag} ${blocks[i]}번: # 기대: 없음`);
    }
    ok(!/exec-timeout 10 0/.test(pk.scriptTxt), `${tag}: IOS 기본값 exec-timeout 10 0을 채점(running-config에 안 나옴)`);
    ok(pk.taskMd && pk.gradeMd && pk.answerMd, `${tag}: 과제지·채점기준표·모범답안 중 빈 것`);
  } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); }
}

// 4) 기본 설정 패키지 기준선(tools/test/baseline.js, seed 30개): 장비 수가 기출 최대 이내, 요구사항이 가리키는 장비가 구성표(hosts.json)에 있음
if (HAS_DATA) {
  try { const o = require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'baseline.js'), '--seeds', '30'], { encoding: 'utf8' }); pass++; console.log(o.trim()); }
  catch (e) { fails.push(`[기준선] ${(e.stdout || e.message).trim()}`); }
}

// 5) 서비스×난이도 블록 자체 점검(tools/blocks_check.js): 모든 블록 × 하·중·상 × seed 1~100에서 (a)~(h) 실패 0건, --selftest로 검사마다 틀린 출력을 잡는지
for (const args of [['--json'], ['--selftest']]) {
  try { require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/blocks_check.js'), ...args], { encoding: 'utf8' }); pass++; }
  catch (e) { const o = e.stdout || e.message; let list = o; try { list = JSON.parse(o).fails.slice(0, 20).map(x => `${x.service} ${x.level} seed ${x.seed} (${x.check}) ${x.detail}`).join('; '); } catch (_) {} fails.push(`[블록 점검 ${args[0]}] ${list.trim()}`); }
}
// 6) 복합 과제(tools/compose.js): 항목 수 = 세 단일 블록 합(하 12·중 24·상 37), 의존 항목이 있고 앞 번호만 가리킴, 같은 seed 같은 출력,
//    단일 웹 블록은 복합 분기(p.compose)와 무관(같은 seed 단일 출력에 "update-ca-certificates" 없음)
{
  const C = require(path.join(ROOT, 'tools/compose')), B = require(path.join(ROOT, 'tools/blocks')), { rng } = require(path.join(ROOT, 'tools/gen-core'));
  for (const l of ['하', '중', '상']) for (const seed of [1, 7, 42]) {
    const r = C.render(l, seed, undefined, rng), items = r.block.sections.reduce((a, x) => a + x.checks.length, 0);
    const want = ['dns', 'pki', 'web'].reduce((a, sv) => a + B(sv, l, seed).block.sections.reduce((p, x) => p + x.checks.length, 0), 0);
    const depOk = Object.keys(r.deps).length > 0 && Object.entries(r.deps).every(([n, ds]) => ds.length && ds.every(d => d < +n));
    const same = JSON.stringify(C.render(l, seed, undefined, rng).files) === JSON.stringify(r.files);
    const webSingle = B('web', l, seed).files['모범답안.md'];
    if (items === want && depOk && same && !/update-ca-certificates/.test(webSingle)) pass++;
    else fails.push(`[복합 과제] ${l} seed ${seed}: 항목 ${items}/${want} 의존 ${depOk} 결정성 ${same}`);
  }
}
// 7) 풀이 랩 answer.js가 복합 과제 모범답안("## 가-1." 헤딩)을 빠짐없이 읽는지: 절 수 = 모범답안 "## " 절 수, 절 key가 모두 과제지 요구사항(가·나·다) 중 하나
//    (2026-12-13 버그: "## 가-1."을 못 읽어 1~3번째 절이 자리 순서로 가·나·다에, 나머지는 빠졌는데 랩 메뉴에 "적용됨"으로 표시)
{
  const C = require(path.join(ROOT, 'tools/compose')), A = require(path.join(ROOT, 'tools/vmlab/answer.js')), { rng } = require(path.join(ROOT, 'tools/gen-core'));
  for (const l of ['하', '중', '상']) for (const seed of [1, 7, 42]) {
    const r = C.render(l, seed, undefined, rng), md = r.files['모범답안.md'];
    const S = A.parse(md), want = (md.match(/^## /gm) || []).length, keys = new Set(A.reqs(r.files['과제지.md']).map(x => x.key));
    const bad = S.filter(x => !keys.has(x.key)).map(x => x.title);
    if (S.length === want && want > 0 && !bad.length && S.every(x => x.steps.length)) pass++;
    else fails.push(`[answer.js 복합] ${l} seed ${seed}: 읽은 절 ${S.length}/${want}, 과제지와 짝 없는 절 ${bad.length}(${bad.slice(0, 3).join(' / ')})`);
  }
}
// 7-1) 학교 서버 랩 kvm.js: 채점스크립트를 빠짐없이 읽음(번호·배점 합·명령·기대), 적용 단계에 장비 없는 것·못 하는 것 없음, 판정 규칙
{
  const C = require(path.join(ROOT, 'tools/compose')), K = require(path.join(ROOT, 'tools/vmlab/kvm.js')), { rng } = require(path.join(ROOT, 'tools/gen-core'));
  for (const l of ['하', '중', '상']) for (const seed of [1, 7, 42]) {
    const r = C.render(l, seed, undefined, rng), sc = r.files['채점스크립트.txt'], hosts = r.block.devices.map(d => d.name);
    const B = K.parseGrade(sc), items = r.block.sections.reduce((a, x) => a + x.checks.length, 0), pts = r.block.sections.flatMap(x => x.checks).reduce((a, c) => a + c.pts, 0);
    const S = K.steps(r.files['모범답안.md'], hosts);
    ok(B.length === items && B.every(b => b.parts.every(p => hosts.includes(p.dev) && p.cmds.length && p.expect.length)), `[kvm.js] ${l} seed ${seed}: 채점 번호 ${B.length}/${items} 또는 장비·명령·기대가 빈 부분`);
    ok(Math.abs(B.reduce((a, b) => a + b.score, 0) - pts) < 1e-9, `[kvm.js] ${l} seed ${seed}: 배점 합이 다름`);
    ok(S.length && S.every(s => s.type !== 'manual' && hosts.includes(s.host)), `[kvm.js] ${l} seed ${seed}: 자동으로 못 하는 적용 단계`);
  }
  const two = K.parseGrade('# 1번\n# 배점: 2\n## A\n# 기대: ^x$\necho x |\n  cat\n## B\n# 시간: 5\nid\n')[0];
  ok(two.score === 2 && two.parts.length === 2 && two.parts[0].cmds.length === 1 && two.parts[1].tmo === 5, '[kvm.js] 장비 두 대·이어진 줄·시간 읽기');
  ok(K.judge(two.parts[0], '$ echo x\nx\r\n').r === 'O' && K.judge(two.parts[0], '$ x\n').r === 'X' && K.judge(two.parts[0], null).r === '수동' && K.judge(two.parts[1], 'a').r === '-', '[kvm.js] 판정 O·X·수동·-');
  const hs = [{ name: 'fw.skill39.net' }, { name: 'file' }];
  ok(K.findHost(hs, 'fw') === hs[0] && K.findHost(hs, 'file.skill39.net') === hs[1] && !K.findHost(hs, 'x') && !K.findHost(hs, null), '[kvm.js] 장비 이름 짧은 이름·FQDN');
  const h2 = [{ name: 'fw.skill39.net' }, { name: 'fw.worldskills.org' }, { name: 'SERVER' }, { name: 'SERVER.KVM' }];
  ok(K.findHost(h2, 'fw.worldskills.org') === h2[1] && !K.findHost(h2, 'fw') && K.findHost(h2, 'SERVER') === h2[2] && K.findHost(h2, 'SERVER.KVM') === h2[3] && K.parseGrade('# 1번\n# 장비: fw.worldskills.org\nid\n')[0].parts[0].dev === 'fw.worldskills.org', '[kvm.js] 첫 마디가 같은 장비 구분');
  ok(K.total([{ r: 'O' }, { r: 'X' }]) === 'X' && K.total([{ r: 'O' }, { r: '수동' }]) === '수동' && K.total([{ r: 'O' }, { r: '-' }]) === 'O', '[kvm.js] 번호 판정 합치기');
}
// 8) 생성기 화면: 모듈 수 칸에 값을 미리 넣지 않음(넣으면 요구사항 수 자동 조절이 꺼짐 — 2026-12-14 버그), .hidden이 다른 display 지정에 지지 않음, 빌드된 HTML이 최신
for (const f of ['tools/generator/index.html', '랜덤과제생성기.html'].filter(f => fs.existsSync(path.join(ROOT, f)))) { // 빌드된 HTML은 ITNSA-private
  const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const sets = [...h.matchAll(/\$\('count'\)\.value\s*=(?!=)\s*([^;]+);/g)].map(m => m[1].trim()).filter(v => v !== "''");
  ok(!sets.length && !/<input[^>]*id="count"[^>]*\svalue=/.test(h), `[화면] ${f}: 모듈 수 칸에 기본값을 넣음(${sets.join(', ')}) → 요구사항 수 자동 조절이 꺼짐`);
  // 화면 색은 :root 변수(MySW 토큰)만 — #값을 바로 쓰면 어두운 화면에서 안 보임. 예외: 변수 정의 줄, 과제 구분선(.sec1~4), 문서 미리보기 흰 종이
  const css = (h.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
  const raw = css.split('\n').filter(l => /#[0-9a-f]{3,6}\b/i.test(l) && !/--[a-z-]+:#/.test(l) && !/^\s*\.sec1 |^\s*\.pkg iframe /.test(l));
  ok(!raw.length && /prefers-color-scheme:\s*dark/.test(css), `[화면] ${f}: 변수 아닌 색 ${raw.length}줄(${raw.map(x => x.trim().slice(0, 40)).join(' / ')}) 또는 어두운 화면 없음`);
  ok(/\.hidden\s*\{\s*display:\s*none\s*!important/.test(h), `[화면] ${f}: .hidden에 !important 없음 → 미리보기 닫기 버튼 줄이 남음`);
}
console.log(`VM 수 맞춤 ${vmCases}조합 · 기본 VM 수 맞춤 ${defCases}조합 · 경계 장비 ${edgeCases}조합 · IP 대역 ${ipCases}개 · 2018·2019 ${oldCases}조합 · 실습 주제 ${topics}개 · 답안 검사 ${answerPk}개 · 기준선 — 확인 ${pass}건 통과, 실패 ${fails.length}건`);
if (fails.length) { fails.forEach(f => console.log('  ✗ ' + f)); process.exit(1); }
console.log('모두 통과');
