// 2027 WSC 생성기·실습 회귀 테스트 — node tools/test/run.js  (실패가 있으면 종료 코드 1)
//   1) VM 수 맞춤: 1~3과제 × VM 2,3,4,6,8 × seed 4개 → 지정 대수 이내, 한 요구사항 장비 합침 충돌 0, S2S VPN이면 라우터 2대 이상
//   1b) 기본 VM 수 맞춤(random_task.js·화면 기본값): defaultVmTarget = hosts.json 기출 최대(4과제 0), 1~3과제 × seed 4개를 그 대수 + sameRoleOnly로
//       → 역할이 다른 장비끼리 합침 0, 합침 충돌 0, 목표 이내거나 못 미친 이유(vmInfo.stop)가 있음
//   1c) 경계 장비 연쇄 탈락: 합침 때문에 방화벽·ISP가 구성도에서 사라지지 않고, 합치기 전 목표보다 많았으면 합친 뒤 목표 아래로 내려가지 않음
//       (1b 조합 + 수정 전에 재현되던 1과제 seed 3·5(2021-1 ISP), 2과제 seed 107·165(2024-2 ISP))
//   2) IP 대역 고정: VM 수 맞춤 없는 패키지의 구간이 고정 목록(사설 10.x·172.20+, 공인 211.100+, 연결 200.200.200.0/24) 안
//   2b) 2018·2019 기출만 골라도 과제마다 패키지가 나오고, 요구사항마다 채점 명령·솔루션 절이 있고, 원본 암호가 남지 않음(4과제는 원본 유지), 화면 기본 연도는 2020~2025 그대로
//   2b-1) 4과제를 한 해(2021~2025)만 골라도 패키지가 나오고, 원본 채점 번호가 모두 어느 요구사항엔가 붙어 있음(2023년만 고르면 뽑을 것이 없어 멈추던 버그 — 2026-12-25)
//   2c) 연결표(data/spec) 방식 1과제: 요구사항 묶음마다 본문·모범답안 고치기가 맞물림, seed 1~20의 장비 수·예상 소요·충돌 0, 채점이 쓰는 주소·FQDN이 과제지에 있음, 빼고 다시
//   2d) 모범답안 "작업 순서" 표(연결표의 order): 실린 절이 빠짐없이 한 번씩, 없는 절·소제목 없음 / 풀이 랩: 재시작 명령 나누기·순서 읽기·라우터 게이트웨이·자식 도메인 계정
//   3) 학습용 실습: 모든 주제가 만들어지고, 채점 번호마다 명령·# 기대:가 있고, IOS 기본값(exec-timeout 10 0)을 요구하지 않음
//   9) 직접 써 보고 고친 것(2026-12-26)이 되돌아가지 않게: 4과제는 한 해만, 한 해에서 요구사항 하나만 섞이지 않음, 과제지에 옛 주소 모양·없는 문서 안내가 없음, 가볍게(2시간),
//      seed에 글자를 넣으면 알림, 자가 채점 파일의 판정·문법, 실습·블록 답안의 명령 설명이 빠짐없음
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

// 2b-1) 4과제 한 해만 고르기
let oneCases = 0;
if (HAS_DATA) {
  const MG = rd('module_grading.json'), g4 = { ...data, grading: require(path.join(ROOT, 'tools/grading-merge.js'))(rd('grading.json')), links: MG.links, exact: MG.exact, addr: MG.addr, graders: MG.graders, ungradable: MG.ungradable, solutions: rd('solutions.json') };
  for (const y of [2021, 2022, 2023, 2024, 2025]) {
    oneCases++;
    const tag = `[4과제 ${y}년만]`;
    try {
      const res = G.generate(mods, { section: 4, years: [y], seed: 1, skip: MG.ungradable });
      const pk = quiet(() => P.buildPackage(res, g4, { fixedIp: true }));
      ok(res.picks.length >= 6, `${tag}: 요구사항이 ${res.picks.length}개뿐`);
      ok(!pk.flat.some(f => f.src.placeholder), `${tag}: 채점 항목 없는 요구사항`);
      ok(!/찾지 못했/.test(pk.solutionMd), `${tag}: 솔루션 절 없는 요구사항`);
      const used = new Set(Object.entries(MG.exact).filter(([id]) => id.startsWith(`${y}-4-`)).flatMap(([, v]) => v));
      const left = g4.grading[`${y}-4`].items.map(i => i.no).filter(n => !used.has(n));
      ok(!left.length, `${tag}: 요구사항에 안 붙은 채점 번호 ${left}`);
    } catch (e) { fails.push(`${tag}: 예외 ${e.message}`); }
  }
}

// 2c) 연결표(data/spec) 방식 1과제 — 과제지만으로 풀 수 있고, 과제지에 없는 값은 채점하지 않고, 모범답안이 그 조합에 맞는지
let specCases = 0, dhcpCases = 0;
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
      try {
        const rs = SP.resolve({ section: +t.slice(5), picks: [...s].map(i => Object.assign({}, ex.mods.get(i))) }, sd), live = rs.explicit[t];
        // 만들지 않는 장비라고 알린 것이 실제로는 구성표에 있으면 안 된다
        for (const p of rs.picks) for (const m of p.text.matchAll(/^※ 이 과제에서는 ([A-Za-z0-9., -]+) 장비를 구성하지 않습니다/gm)) for (const n of m[1].split(', ')) if (live.includes(n)) bad.add(`${p.id} 있는 장비 ${n}을 없다고 적음`);
      } catch (e) { bad.add(e.message); }
      // 자동 채점 줄(&)만 남은 장비 칸은 볼 것이 없는 장비를 과제에 끌고 온다(2025-3 20번의 BR2-CLI)
      const has = x => s.has(x), its = SP.itemsOf(ex, s);
      for (const n of its) for (const p of SP.parseCheck(ex.spec.items[n].check, has)) if (p.dev && p.lines.every(x => x.k === 'auto')) bad.add(`채점 ${n}번 @${p.dev}: 자동 채점 줄만 있음`);
      // 주소표가 DHCP뿐인 장비가 나오면 DHCP를 주는 요구사항도 있어야 한다
      if (ex.spec.net && ![...s].some(i => /DHCP/i.test(ex.mods.get(i).text))) for (const n of SP.hostSet(ex, s, true)) { const a = (ex.spec.net.addrs || []).filter(x => x[0] === n && SP.cond(x[3], has)); if (a.length && a.every(x => [].concat(x[2]).every(v => /DHCP/.test(v)))) bad.add(`${n}: 주소를 주는 요구사항 없음(${[...s].join('+')})`); }
      const e2 = { ...ex, has: x => s.has(x), set: s };
      for (const x of secs) try { SP.solBody(e2, String(x.no), x.body); } catch (e) { bad.add(e.message); }
    }
    ok(!bad.size, `[연결표] ${t}: ${[...bad].slice(0, 5).join(' / ')}`);
    // 2d) 작업 순서 표 — 연결표에 order가 있을 때
    const own = ex.spec.order, no = s => String(s.no);
    if (own) {
      const all = { ...ex, has: x => ids.includes(x), set: new Set(ids) }, bodyOf = s => { try { return s.body + '\n' + SP.solBody(all, no(s), s.body); } catch (e) { return s.body; } };   // 소제목은 연결표가 고친 뒤의 글에만 있을 수도 있다(2021-3 10-3)
      const wrong = own.filter(e => { const s = secs.find(x => no(x) === (Array.isArray(e) ? e[0] : e)); return !s || (Array.isArray(e) && !bodyOf(s).split('\n').some(l => /^#{3,6} /.test(l) && l.replace(/^#+ /, '').startsWith(e[1]))); });
      // 소제목마다 따로 적은 절은 그 절의 가장 큰 소제목(###)이 모두 표에 있으면 빠진 것이 아니다
      const apart = s => { const h = bodyOf(s).split('\n').filter(l => /^### /.test(l)).map(l => l.slice(4)), subs = own.filter(e => Array.isArray(e) && e[0] === no(s)); return h.length > 0 && subs.length > 0 && h.every(x => subs.some(e => x.startsWith(e[1]))); };
      const left = secs.filter(s => !own.includes(no(s)) && !apart(s) && Object.values(ex.spec.mods).some(m => (m.sol || []).includes(no(s))));
      ok(!wrong.length && !left.length && new Set(own.map(String)).size === own.length, `[작업 순서] ${t}: 없는 절·소제목 ${JSON.stringify(wrong)}, 빠진 절 ${left.map(no).join(',')}`);
    }
    const sec = +t.slice(5, 6), o2 = { section: sec, years: [+t.slice(0, 4)], vmCount: P.defaultVmTarget(data.hosts, sec) };
    for (const seed of [1, 2, 3]) {
      specCases++;
      const pk = quiet(() => P.buildPackage(P.pick(mods, { ...o2, seed }, sd), sd, { vmCount: o2.vmCount, fixedIp: true, sameRoleOnly: true })), md = pk.solutionMd;
      const head = md.split(/^## /m)[0], rows = [...head.matchAll(/^\| \d+ \|.*\| (\S+ §\S+)(?: "([^"|]+)")? \|$/gm)].map(m => [m[1], m[2]]), secsIn = [...md.matchAll(/^### .*\(출처 (\S+ §[^\s)]+)\)$/gm)].map(m => m[1]);
      // 소제목 줄만 있는 절은 그 절의 가장 큰 소제목이 모두 표에 있어야 한다
      const whole = s => { const subs = rows.filter(r => r[0] === s && r[1]).map(r => r[1]), b = (md.split(`(출처 ${s})\n`)[1] || '').split(/^#{2,3} /m)[0], h = b.split('\n').filter(l => /^#{4,6} /.test(l)), lv = Math.min(...h.map(l => l.indexOf(' '))); return subs.length > 0 && h.filter(l => l.indexOf(' ') === lv).every(l => subs.some(x => l.slice(lv + 1).startsWith(x))); };
      const lost = secsIn.filter(s => !rows.some(r => r[0] === s && !r[1]) && !whole(s)), extra = rows.filter(r => !secsIn.includes(r[0])), dup = rows.length - new Set(rows.map(String)).size;
      ok(rows.length > 1 && !lost.length && !extra.length && !dup && !/undefined/.test(head), `[작업 순서] ${t} seed${seed}: 빠진 절 ${lost}, 없는 절 ${extra}, 겹침 ${dup}`);
      const st = require(path.join(ROOT, 'tools/vmlab/answer.js')).parse(md, pk.topo.hosts.map(h => h.name)).flatMap(s => s.steps);
      ok(st.every(s => s.rank >= -1 && s.rank < rows.length + 1), `[작업 순서] ${t} seed${seed}: 풀이 랩이 순서를 못 읽음`);
      // 답안 주소 표의 장비·주소가 이 과제의 구성표와 같은지
      const nt = sec === 2 ? Object.entries(require(path.join(ROOT, 'tools/vmlab/answer.js')).nicTable(md)).filter(([ip, x]) => x.host && !pk.topo.hosts.some(h => h.name === x.host && h.ifs.some(f => f.ip === ip)) && pk.topo.hosts.some(h => h.name === x.host && !h.dhcp)) : [];
      ok(!nt.length, `[주소 표] ${t} seed${seed}: 구성표에 없는 ${nt.map(([ip, x]) => x.host + ' ' + ip).join(', ')}`);
      // DHCP 서버를 만드는 절 안에서 클라이언트가 주소를 다시 받는다 — 맨 끝에서만 받으면 그 사이의 클라이언트 단계가 주소 없이 실패한다(2024-1 PUBCLIENT)
      const dc = sec === 1 ? pk.topo.hosts.filter(h => !h.l2 && h.ifs.some(f => f.ip === 'DHCP')).map(h => h.name) : [], ds = dc.length ? md.split(/^(?=#{2,3} )/m).filter(b => /^### /.test(b) && /kea-dhcp4-server|isc-dhcp-server/.test(b)) : [];
      ok(ds.every(b => b.lastIndexOf('nmcli -w 20 device connect') > b.search(/kea-dhcp4-server|isc-dhcp-server/)), `[주소 다시 받기] ${t} seed${seed}: DHCP 서버 절 뒤에 없음(${dc.join(', ')})`);
      if (ds.length) dhcpCases++;
      // 이름에 점이 있는 클라이언트(2022-1 ADM.KVM)는 짧은 이름도 /etc/hosts에 — 없으면 Firefox가 DNS 답을 40초 기다린다. 서버는 다른 장비와 겹칠 수 있어 넣지 않는다
      const nm = [...md.matchAll(/127\.0\.1\.1 ([\w.-]+)( [\w-]+)?\/" \/etc\/hosts/g)].map(m => [m[1], (m[2] || '').trim()]), noShort = nm.filter(([n, x]) => x !== (n.includes('.') ? n.split('.')[0] : ''));
      ok(!noShort.length && (t !== '2022-1' || nm.some(([n]) => n.includes('.'))), `[장비 이름] ${t} seed${seed}: 짧은 이름 ${JSON.stringify(noShort.length ? noShort : nm)}`);
    }
  }
  // 기본 조합에 DHCP가 안 뽑히는 2024년은 전체를 만들어 본다(랩에서 문제가 났던 조합)
  try {
    const md = quiet(() => P.buildPackage(P.pick(mods, { section: 1, years: [2024], seed: 1, count: 40 }, sd), sd, { fixedIp: true, sameRoleOnly: true })).solutionMd, b = md.split(/^(?=#{2,3} )/m).filter(x => /^### /.test(x) && /kea-dhcp4-server|isc-dhcp-server/.test(x));
    ok(b.length && b.every(x => /#### [^\n]*PUBCLIENT[^\n]*\n\n\*\*주소 다시 받기/.test(x)), `[주소 다시 받기] 2024-1 전체: DHCP 서버 절 ${b.length}개 뒤에 없음`);
  } catch (e) { fails.push(`[주소 다시 받기] 2024-1 전체: 예외 ${e.message}`); }
  ok(dhcpCases >= 6, `[주소 다시 받기] 본 답안이 ${dhcpCases}개뿐`);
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
  // VM이 모자라 분량이 빌 때: 몇 대부터 채워지는지 알려 주고, 그 대수면 정말 80%를 넘는다
  try {
    const o = { section: 1, years: [2024], seed: 1 }, small = P.pick(mods, { ...o, vmCount: 7 }, sd);
    ok(small.vmNeed > 7, `[연결표] 2024 VM7: 필요한 대수 안내 없음(${small.vmNeed})`);
    const big = P.pick(mods, { ...o, vmCount: small.vmNeed }, sd), r = quiet(() => P.buildPackage(big, sd, { vmCount: small.vmNeed, fixedIp: true })).balance.ratio;
    ok(!big.vmNeed && r >= 0.8, `[연결표] 2024 VM${small.vmNeed}: 비율 ${r}`);
  } catch (e) { fails.push(`[연결표] VM 안내: 예외 ${e.message}`); }
  // 섞은 과제: 다른 해의 DNS 요구사항이 있는데 "DNS 서버 구성이 없습니다"라고 적으면 안 된다(702 = 2024-1 + 2020-1, 703 = 2021-1 + 2025-1)
  for (const seed of [702, 703]) try {
    const vm = P.defaultVmTarget(data.hosts, 1), res = P.pick(mods, { section: 1, years: [2020, 2021, 2022, 2023, 2024, 2025], seed, vmCount: vm }, sd);
    const pk = quiet(() => P.buildPackage(res, sd, { vmCount: vm, fixedIp: true, sameRoleOnly: true })), dns = res.picks.some(p => p.cat === 'DNS');
    ok(!dns || !/DNS 서버 구성이 없습니다/.test(pk.taskMd), `[연결표] 섞은 1과제 seed${seed}: DNS 요구사항이 있는데 없다고 적음`);
    // 과제지가 /etc/hosts에 등록하라고 한 이름은 모범답안에도 적는 줄이 있어야 한다(703의 mail.alpha.com이 빠져 19번이 틀렸다)
    const left = [...pk.taskMd.matchAll(/DNS 표에 없는 이름\(([^)]+)\)/g)].flatMap(m => m[1].split(', ')).filter(n => !pk.solutionMd.split('\n').some(l => /\d+\.\d+\.\d+\.\d+\s/.test(l) && !/127\.0\.1\.1/.test(l) && l.split(/[\s"']+/).includes(n)));
    ok(!left.length, `[연결표] 섞은 1과제 seed${seed}: 답안에 /etc/hosts 줄이 없는 이름 ${left.join(', ')}`);
  } catch (e) { fails.push(`[연결표] 섞은 1과제 seed${seed}: 예외 ${e.message}`); }
  // 섞은 2과제: 같은 이름이라 DC가 DC2가 되면 전체 이름·iSCSI 초기자 이름도 DC2여야 한다(710 = 2023-2 + 2022-2, 18·21번이 틀렸다). 도메인 ISP.NET은 그대로
  try {
    const vm = P.defaultVmTarget(data.hosts, 2), res = P.pick(mods, { section: 2, years: [2020, 2021, 2022, 2023, 2024, 2025], seed: 710, vmCount: vm }, sd);
    const pk = quiet(() => P.buildPackage(res, sd, { vmCount: vm, fixedIp: true, sameRoleOnly: true })), all = [pk.taskMd, pk.gradeMd, pk.scriptTxt, pk.solutionMd].join('\n');
    ok(/\| 2022-2 \| DC \| DC2 \|/.test(Object.values(pk).filter(x => typeof x === 'string').join('\n')), '[연결표] 섞은 2과제 seed710: DC가 DC2로 바뀌는 조합이 아님(검사할 seed를 다시 고를 것)');
    ok(!/(?<![\w.-])DC\.VDI\.LOCAL|microsoft:dc(?![\w-])/i.test(all) && /DC2\.VDI\.LOCAL/.test(pk.scriptTxt) && /microsoft:dc2/.test(pk.solutionMd) && !/ISP2\.NET/i.test(all), '[연결표] 섞은 2과제 seed710: 이름이 바뀐 DC2의 전체 이름이 옛 이름으로 남음');
  } catch (e) { fails.push(`[연결표] 섞은 2과제 seed710: 예외 ${e.message}`); }
  // 섞은 2과제 98 = 2025-2 + 2020-2(DC1 → DC1-2, DC2 → DC2-2), 41은 INET → INET2: 2020-2 절에 옛 이름이 남으면 안 된다(역방향 레코드의 'dc1', 요구사항 제목, 인증 기관 파일 이름)
  for (const seed of [98, 41]) try {
    const vm = P.defaultVmTarget(data.hosts, 2), res = P.pick(mods, { section: 2, years: [2020, 2021, 2022, 2023, 2024, 2025], seed, vmCount: vm }, sd);
    const pk = quiet(() => P.buildPackage(res, sd, { vmCount: vm, fixedIp: true, sameRoleOnly: true })), src = Object.values(pk).filter(x => typeof x === 'string').join('\n');
    const ren = [...src.matchAll(/^\| (\d{4}-\d) \| (\S+) \| (\S+) \|$/gm)].filter(m => /^(DC\d|INET)$/.test(m[2]) && m[3].startsWith(m[2])); ok(ren.length > 0, `[연결표] 섞은 2과제 seed${seed}: 이름이 바뀌는 조합이 아님(검사할 seed를 다시 고를 것)`);
    const left = ren.flatMap(([, t, o]) => pk.solutionMd.split(/^(?=#{2,3} )/m).filter(b => b.includes(`(출처 ${t}`)).flatMap(b => b.split('\n')).filter(l => new RegExp(`(?<![A-Za-z0-9-])${o}(?!-?\\d|[A-Za-z])`, 'i').test(l) && !/DC1-DC2/.test(l)));
    ok(!left.length, `[연결표] 섞은 2과제 seed${seed}: 옛 장비 이름이 남음 — ${left.slice(0, 3).join(' / ')}`);
    ok(!(ren.some(m => m[2] === 'DC2') && /^#+ .*(?<![\w-])DC2 - 두 번째/m.test(pk.taskMd)) && !/DC\d-2[은을과이](?![가-힣])/.test(pk.taskMd), `[연결표] 섞은 2과제 seed${seed}: 과제지 제목이나 조사가 옛 이름에 맞춰져 있음`);
  } catch (e) { fails.push(`[연결표] 섞은 2과제 seed${seed}: 예외 ${e.message}`); }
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
// 7-1b) 연결표의 & 줄(풀이 랩만 읽는 자동 확인): 채점스크립트에만 "# 자동:"으로 나가고, 사람이 보는 채점기준표에는 안 나온다
{
  const SC = require(path.join(ROOT, 'tools/spec-core.js')), ps = SC.parseCheck('@A\n! 로그온\n$~ whoami\n& 로그온 A d\\u1\n& $ whoami\n?m9|& ~ ^없음', () => false), id = x => x;
  ok(SC.scriptLines(ps[0], 'A', id).filter(l => /^# 자동:/.test(l)).join('|') === '# 자동: 로그온 A d\\u1|# 자동: $ whoami', '[spec-core] & 줄 → "# 자동:"');
  ok(!/d\\u1/.test(JSON.stringify(SC.gradeBody(ps, id, id))), '[spec-core] & 줄은 채점기준표에 안 나감');
}
// 7-2) 풀이 랩: 작업 순서 읽기, 스스로 재시작하거나 암호를 묻는 명령 나누기, 계획의 라우터 게이트웨이·장비별 도메인 (기출 데이터 없이도 돎)
{
  const A = require(path.join(ROOT, 'tools/vmlab/answer.js')), F = '\x60\x60\x60';
  const md = ['# 답안', '### 작업 순서', '| 순서 | 할 일 | 이 문서에서 | 출처 |', '|---|---|---|---|', '| 1 | 나 | 2번 | 9999-2 §2 |', '| 2 | 가 — **"먼저" 부분만** | 1번 | 9999-2 §1 "먼저" |', '| 3 | 가 | 1번 | 9999-2 §1 |', '',
    '## 0. 기본 구성', '#### A', F + 'powershell', 'base', F, '## 가. 하나  [1]', '### 하나  (출처 9999-2 §1)', '#### 뒤에', '##### A', F + 'powershell', 'late', F, '#### 먼저', '##### A', F + 'powershell', 'early', F, '## 나. 둘  [2]', '### 둘  (출처 9999-2 §2)', '#### A', F + 'powershell', 'two', F].join('\n');
  const st = A.parse(md, ['A']).flatMap(s => s.steps);
  ok(st.map(s => `${s.text}${s.rank}`).join() === 'base-1,late2,early1,two0', `[answer.js] 작업 순서: ${st.map(s => `${s.text}${s.rank}`).join()}`);
  ok(A.parse(md.replace(/^\| \d.*\n/gm, ''), ['A']).flatMap(s => s.steps).every(s => s.rank === undefined), '[answer.js] 순서 표가 없으면 문서 순서 그대로');
  // 장비를 제목이 아닌 곳에 적은 블록: "모든 Windows 호스트" 제목(Linux 장비는 뺌), 명령 바로 위 `CLI` — 장비
  const aw = A.parse(['## 0. 기본', '### 공통 — 모든 Windows 호스트', F + 'powershell', 'all', F, '#### L', F + 'bash', 'sh', F, '## 1. x', '### 규칙', '\x60CLI\x60 — B 먼저', F + 'powershell', 'b', F, F + 'powershell', 'none', F].join('\n'), ['A', 'B', 'L']).flatMap(s => s.steps);
  ok(aw.map(s => `${s.host}:${s.type === 'manual' ? '수동' : s.text}`).join() === 'A:all,B:all,L:sh,B:b,null:수동', `[answer.js] 모든 Windows·CLI 장비: ${JSON.stringify(aw)}`);
  const lab = (...t) => A.forLab([{ host: 'A', type: 'ps', text: t.join('\n') }], 'Pw1**').map(s => s.type === 'reboot' ? '@' : s.text).join('\n');
  const eq = (got, want, what) => ok(got === want, `[answer.js] ${what}: ${JSON.stringify(got)}`);
  eq(lab('a', 'Restart-Computer', 'b'), 'a\n@\nb', '가운데 Restart-Computer');
  eq(lab('Rename-Computer X -Restart'), 'Rename-Computer X\n@', 'Rename-Computer -Restart');
  eq(lab('Install-ADDSForest -DomainName x.local \x60', '  -InstallDns -Force', 'b'), 'Install-ADDSForest -NoRebootOnCompletion -DomainName x.local \x60\n  -InstallDns -Force\n@\nb', '이어진 줄의 Install-ADDSForest');
  eq(lab('Install-WindowsFeature AD-Domain-Services', 'Install-ADDSForest -DomainName x'), 'Install-WindowsFeature AD-Domain-Services\n@\nInstall-ADDSForest -NoRebootOnCompletion -DomainName x\n@', '역할 설치와 승격 사이 재시작');
  eq(lab('Install-ADDSDomainController -DomainName x -NoRebootOnCompletion', 'Restart-Computer'), 'Install-ADDSDomainController -DomainName x -NoRebootOnCompletion\n@', '이미 막아 둔 자동 재시작');
  eq(lab('Restart-Computer -ComputerName B -Force', '# Restart-Computer', 'b'), 'Restart-Computer -ComputerName B -Force\n# Restart-Computer\nb', '다른 장비 재시작·주석은 그대로');
  eq(lab('if ($x) {', '  Restart-Computer', '}', 'b'), 'if ($x) {\n}\nb\n@', '{ } 안의 재시작은 블록 끝에서');
  ok(/-Credential \(New-Object PSCredential\('X\\Administrator', \(ConvertTo-SecureString 'Pw1\*\*'.*\n@$/.test(lab('Add-Computer -DomainName x.local -Credential X\\Administrator -Restart')), '[answer.js] -Credential 암호 창');
  eq(A.forLab([{ host: 'A', type: 'ps', text: 'Restart-Computer' }, { host: 'A', type: 'reboot' }, { host: 'B', type: 'reboot' }], 'x').map(s => s.host + s.type).join(), 'Areboot,Breboot', '겹친 재시작은 한 번');

  const os = require('os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wsc-plan-')), T = r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`;
  const plan = (rows, req, ans) => {
    fs.writeFileSync(path.join(tmp, '과제지.md'), `# 제2과제\n${req}\n<table><tr><th>Device</th><th>IP Address</th><th>Services</th><th>Note</th></tr>${rows.map(T).join('')}</table>\n`);
    fs.writeFileSync(path.join(tmp, '모범답안.md'), ans || '');
    require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/vmlab/plan.js'), tmp, '--id', 'x', '--section', '2', '--out', path.join(tmp, 'p.json')], { stdio: 'ignore' });
    return JSON.parse(fs.readFileSync(path.join(tmp, 'p.json'), 'utf8'));
  };
  const R = [['ISP', '211.1.0.1/24<br>211.2.0.1/24', '', 'Server GUI'], ['HQ-Router', '10.1.0.1/24<br>211.1.0.2/24', '네트워킹', 'Server GUI'], ['BR-Router', '10.2.0.1/24<br>211.2.0.2/24', '네트워킹', 'Server GUI'], ['DC1', '10.1.0.10/24', '', 'Server GUI'], ['DC2', '10.2.0.10/24', '', 'Server GUI'], ['CLI2', 'DHCP', '', 'Windows 11']];
  try {
    const p = plan(R, '루트 포레스트 "a.local"을 생성한다.\n"b.a.local" 자식 도메인을 생성하고 DC2 디바이스를 도메인 컨트롤러로 구성한다.\nCLI2 디바이스는 "b.a.local" 도메인에 가입한다.', '## 1. x\n#### BR-Router\n' + F + 'powershell\nAdd-Computer -DomainName b.a.local -Restart\n' + F), h = n => p.hosts.find(x => x.name === n);
    ok(h('HQ-Router').nics.some(n => n.gw4 === '211.1.0.1') && h('BR-Router').nics.some(n => n.gw4 === '211.2.0.1'), '[plan.js] Windows 라우터의 기본 게이트웨이 = ISP');
    ok(p.adDomain === 'a.local' && ['DC2', 'CLI2', 'BR-Router'].every(n => h(n).adDomain === 'b.a.local') && !h('DC1').adDomain, `[plan.js] 장비별 도메인: ${p.adDomain} ${p.hosts.map(x => x.name + '=' + (x.adDomain || '')).join(' ')}`);
    const two = plan([['ISP', '211.1.0.1/30<br>211.1.0.5/30', '', 'Server GUI'], ['HQ-Router', '10.1.0.1/24<br>211.1.0.2/30<br>211.1.0.6/30', '네트워킹', 'Server GUI']], '');
    ok(!two.hosts[1].nics.some(n => n.gw4) && two.warnings.some(w => /게이트웨이 후보가 2개/.test(w)), '[plan.js] 게이트웨이 후보가 둘이면 넣지 않고 경고');
    // 답안 주소 표 → 랜카드 이름·게이트웨이(plan.js), DNS 명령·이름/주소 명령 빼기(info.js)
    const ans = ['## 0. 기본 구성', '| 장비 | 어댑터 | IP | 게이트웨이 | DNS |', '|---|---|---|---|---|', '| HQ-Router | Ethernet0 | 10.1.0.1/24 | 없음 | 10.1.0.10 |', '| 〃 | Ethernet2 | 211.1.0.2/30 | 211.1.0.1 | 없음 |', '| ISP | Ethernet0 | 211.1.0.1/30 | 없음 | **127.0.0.1** (나중에 8.8.8.8) |', '', '#### HQ-Router, ISP', F + 'powershell', 'Rename-Computer -NewName "장비 이름" -Restart', F, '#### ISP', F + 'powershell', 'New-NetIPAddress -InterfaceAlias Ethernet0 -IPAddress 1.1.1.1 -PrefixLength 24', 'keep', F].join('\n').replace('| 〃 | Ethernet2', '| HQ-Router | Ethernet2');
    const n = plan([['ISP', '211.1.0.1/30<br>211.1.0.5/30', '', 'Server GUI'], ['HQ-Router', '211.1.0.2/30<br>211.1.0.6/30<br>10.1.0.1/24', '네트워킹', 'Server GUI']], '', ans), q = n.hosts[1].nics;
    ok(q.map(x => x.name + (x.gw4 ? '>' + x.gw4 : '')).join() === 'Ethernet2>211.1.0.1,Ethernet1,Ethernet0' && !n.warnings.some(w => /게이트웨이 후보/.test(w)), `[plan.js] 답안 주소 표의 랜카드 이름: ${JSON.stringify(q)}`);
    const i = JSON.parse(require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/vmlab/info.js'), tmp, '--hosts', 'ISP,HQ-Router'], { encoding: 'utf8' }));
    eq(i.base.steps.map(s => s.host + ':' + (s.text || s.type).trim()).join('|'), 'HQ-Router:Set-DnsClientServerAddress -InterfaceAlias Ethernet0 -ServerAddresses 10.1.0.10|ISP:Set-DnsClientServerAddress -InterfaceAlias Ethernet0 -ServerAddresses 127.0.0.1|ISP:keep', '기본 구성의 이름·주소 명령 빼고 DNS 넣기');
    fs.writeFileSync(path.join(tmp, '모범답안.md'), ['## 0. 기본 구성', '#### ISP', F + 'powershell', 'Install-WindowsFeature DNS', F, F + 'powershell', '$p = 1', 'Install-ADDSForest -DomainName x', F].join('\n'));
    const j = JSON.parse(require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/vmlab/info.js'), tmp, '--hosts', 'ISP'], { encoding: 'utf8' }));
    eq(j.base.steps.map(s => s.type).join(), 'ps,reboot,ps,reboot', '다른 단계의 역할 설치와 승격 사이 재시작');
    fs.writeFileSync(path.join(tmp, '모범답안.md'), ['### 작업 순서', '| 1 | a | b | 2025-2 §1 |', '## 0. 기본 구성', '| ISP | 10.0.0.5/24 | - |', '## 1. WEB', '> **이 조합에서 달라지는 점**: 먼저 가입', '`CLI` — ISP', F + 'powershell', 'New-NetIPAddress -InterfaceAlias Ethernet0 -IPAddress 10.0.0.5 -PrefixLength 24', 'New-NetIPAddress -InterfaceAlias "vEthernet (E)" -IPAddress 10.0.0.5', 'Add-Computer -DomainName x -NewName ISP -Restart', F, '### 절 (출처 2025-2 §1)', '#### ISP', F + 'powershell', 'Install-WindowsFeature Web-Server', F].join('\n'));
    const nt = JSON.parse(require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/vmlab/info.js'), tmp, '--hosts', 'ISP'], { encoding: 'utf8' }));
    eq(nt.items.flatMap(x => x.steps).sort((a, b) => a.ord - b.ord).map(s => s.type + (s.text ? ':' + s.text : '')).join('|'), 'ps:New-NetIPAddress -InterfaceAlias "vEthernet (E)" -IPAddress 10.0.0.5\nAdd-Computer -DomainName x|reboot|ps:Install-WindowsFeature Web-Server', '보충 명령(도메인 가입)을 그 장비 첫 작업 앞으로');
    fs.writeFileSync(path.join(tmp, '모범답안.md'), ['### 작업 순서', '| 1 | a | b | 2025-2 §1 |', '| 2 | c | d | 2025-2 §2 |', '## 0. 기본 구성', '| ISP | 10.0.0.5/24 | - |', '## 1. WEB', '### 절 (출처 2025-2 §1)', '#### ISP', F + 'powershell', 'Get-Certificate -Template W -CertStoreLocation Cert:\\LocalMachine\\My', F, '### 절 (출처 2025-2 §2)', '#### ISP', F + 'powershell', 'Add-Computer -DomainName x -Restart', F, F + 'powershell', 'Install-WindowsFeature Web-Server', F].join('\n'));
    const gc = JSON.parse(require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/vmlab/info.js'), tmp, '--hosts', 'ISP'], { encoding: 'utf8' }));
    eq(gc.items.flatMap(x => x.steps).sort((a, b) => a.ord - b.ord).map(s => s.type + (s.text ? ':' + s.text.split(' ')[0] : '')).join('|'), 'ps:Add-Computer|reboot|ps:Get-Certificate|ps:Install-WindowsFeature', '도메인 인증서 요청은 그 장비의 가입·재시작 뒤로');
    // 구성표에 "허브(설정 없음)"로 적힌 비관리 스위치는 장비가 아니다(2020-3 HUB-PC가 Windows VM으로 하나 더 생기던 것, 2026-12-31)
    const nd = (i, l, d) => `  - id: n${i}\n    label: ${l}\n    node_definition: ${d}\n    configuration: ''\n    x: 0\n    y: 0\n    interfaces:\n      - id: i0\n        label: port0\n        slot: 0\n        type: physical\n      - id: i1\n        label: port1\n        slot: 1\n        type: physical\n`;
    fs.writeFileSync(path.join(tmp, '토폴로지.yaml'), `annotations: []\nnodes:\n${nd(0, 'R1', 'csr1000v')}${nd(1, 'HUB-PC', 'unmanaged_switch')}${nd(2, 'PC1', 'external_connector')}links:\n  - id: l0\n    n1: n0\n    n2: n1\n    i1: i0\n    i2: i0\n  - id: l1\n    n1: n1\n    n2: n2\n    i1: i1\n    i2: i0\nlab:\n  title: x\n`);
    fs.writeFileSync(path.join(tmp, '모범답안.md'), ''); fs.writeFileSync(path.join(tmp, '과제지.md'), `# 제3과제\n<table><tr><th>Device</th><th>IP Address</th><th>Services</th><th>Note</th></tr>${[['R1', '10.1.0.1/24', '네트워킹', ''], ['HUB-PC', '-', '', 'PC1을 묶는 허브(설정 없음)'], ['PC1', 'DHCP', '', 'Windows 11']].map(T).join('')}</table>\n`);
    require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools/vmlab/plan.js'), tmp, '--id', 'x', '--section', '3', '--out', path.join(tmp, 'p3.json')], { stdio: 'ignore' });
    eq(JSON.parse(fs.readFileSync(path.join(tmp, 'p3.json'), 'utf8')).hosts.map(x => x.name).join(), 'R1,PC1', '3과제 허브는 장비로 세지 않음');
    for (const t of ['2020-2', '2021-2', '2022-2', '2023-2', '2024-2', '2025-2']) { const f = path.join(ROOT, 'data/spec', t + '.js'); if (fs.existsSync(f)) eq((require(f).answers || []).filter(a => /```/.test(a[2]) && !/`CLI` — [\w-]+\n```/.test(a[2])).length, 0, t + ' 보충 명령마다 장비 이름'); }
  } catch (e) { fails.push(`[plan.js] ${e.message.split('\n')[0]}`); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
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
// 9) 직접 써 보고 고친 것(2026-12-26)
{
  const SELF = require(path.join(ROOT, 'tools/self-core.js')), CH = require(path.join(ROOT, 'tools/cmd-help.js')), os = require('os'), { spawnSync } = require('child_process');
  let bad = ''; try { G.seedOf('abc'); } catch (e) { bad = e.message; }
  ok(/0 이상의 정수/.test(bad) && G.seedOf('7') === 7 && Number.isInteger(G.seedOf('')), '[써 보기] seed에 글자를 넣어도 알리지 않음');
  // 자가 채점: 파일 읽기 → 판정 → 붙여 넣은 결과 모으기
  const scr = ["# 1번 맞음", "# 배점: 1", "# 장비: A", "echo 'x 10.1.1.1'", "# 기대: ^x\\s+10\\.1", "", "# 2번 두 번 나와야 함", "# 배점: 2", "# 장비: A", "echo same", "# 기대: same", "# 기대: same", "# 장비: B", "echo 1", "# 기대: 1", "", "# 3번 장비를 오감", "# 장비: A", "echo 1", "# 기대: 1", "# 장비: B", "echo 1", "# 기대: 1", "# 장비: A", "echo 1", "# 기대: 1", "", "# 4번 도구가 하는 일", "# 자동: 로그온 kim", "# 장비: A", "whoami", "# 기대: kim", "", "# 5번 사람이 침", "# 장비: A", "# 직접 입력: vi /x", "echo 1", "# 기대: 1"].join('\n');
  const s1 = SELF.build(scr, 1, '시험'), s2 = SELF.build(scr, 2, '시험');
  const shape = s => s.items.map(x => x.devs.length + '/' + x.steps.map(q => q.k + q.dev).join('') + (x.hand ? '직접' : '')).join();
  ok(shape(s1) === '1/,2/,0/1A2B3A,0/직접,0/직접' && s2.items.length === 5 && !SELF.build(scr, 3, '시험').text, `[자가 채점] 번호를 한 번에·단계로·직접으로 잘못 나눔: ${shape(s1)}`);
  const m = SELF.merge(s1.items, SELF.parse('=== 결과 ===\n1 A O\n2 A O\n3 A △\n[4번] 도구 : O\n5 X'));
  ok(m[1] === true && m[2] === null && m[3] === null && m[5] === false && SELF.left(s1.items, SELF.parse('2 A O\n3-1 A O\n3-2 B △')).join() === '2 B,3-2 B,3-3 A', `[자가 채점] 붙여 넣은 결과를 잘못 모음 ${JSON.stringify(m)}`);
  const KM = require('../vmlab/kvm.js').materials([{ host: 'C', text: 'docker load -i /root/nginx.docker\napt install -y /root/zabbix-{get,server-mysql}_*.deb' }, { host: 'H', text: '--location /var/lib/libvirt/images/debian.iso,kernel=x' }, { host: 'X', text: 'cat /root/ap.sh; ls /root/a.deb' }, { host: 'C', text: 'ls' }, { host: 'D', text: 'docker load -i /root/gitea.docker ; docker load -i /root/golang.docker' }]);
  ok(JSON.stringify(KM) === JSON.stringify({ C: { files: ['nginx.docker', 'zabbix-{get,server-mysql}_*.deb'], dvd: false }, H: { files: [], dvd: true }, D: { files: ['gitea.docker', 'golang.docker'], dvd: false } }), '[학교 서버 랩] 지급 재료를 잘못 찾음 ' + JSON.stringify(KM));
  {
    const K = require('../vmlab/kvm.js');
    const need = K.memNeeds([{ name: 'DC', mem: 1024 }, { name: 'CLI', mem: 1024 }, { name: 'HV', mem: 2048, vhv: true }, { name: 'FIX', mem: 1536, fixed: 1536 }], [{ host: 'DC', text: 'samba-tool domain provision --realm=x' }, { host: 'CLI', text: 'apt install -y curl' }]);
    ok(need.map(n => n.floor).join() === '832,256,1536,1536', '[학교 서버 랩] 장비별 최소 메모리 ' + JSON.stringify(need));
    ok(K.fitMem(need, 9000).join() === '1024,1024,2048,1536', '[학교 서버 랩] 다 들어가는데 메모리를 줄임');
    const fit = K.fitMem(need, 4800), sum = fit.reduce((a, b) => a + b, 0);
    ok(sum <= 4800 && sum > 4700 && fit[3] === 1536 && need.every((n, i) => fit[i] >= n.floor && fit[i] <= n.want && fit[i] % 16 === 0), '[학교 서버 랩] 여유에 맞춰 나눈 메모리 ' + fit);
    ok(K.fitMem(need, 4000) === null, '[학교 서버 랩] 최소로도 안 들어가는데 나눔');
    ok(K.fitMem(need, 3000, 4200).join() === '832,256,1536,1536' && K.fitMem(need, 3000, 4000) === null, '[학교 서버 랩] 여유를 못 두면 최소치로');
  }
  {
    const SC = require('../spec-core.js'), ex = { task: 't', has: () => false, keep: ['SITE1SRV', 'SITE2SRV'], hosts: [{ name: 'SITE1SRV' }, { name: 'SITE2SRV' }], spec: { sol: { 1: [['!m11', { twin: 'SITE1SRV', as: [['site1', 'site2'], ['SITE1', 'SITE2']] }]] } } };
    const tw = SC.solBody(ex, '1', ['#### SITE1SRV — 웹', '```bash', 'echo site1', '```', '**확인** — PUBCLIENT', 'curl site1', '## 다음'].join('\n'));
    ok(tw.indexOf('#### SITE2SRV — 웹\n```bash\necho site2') > tw.indexOf('curl site1') && tw.indexOf('## 다음') > tw.indexOf('echo site2') && !tw.includes('curl site2'), '[모범답안] 두 번째 장비의 절을 잘못 만듦\n' + tw);
  }
  const again = SELF.merge(s1.items, SELF.parse('1 A X\n1 A O\n3 X\n3 O\n2 A O\n2 B X\n2 B O'));
  ok(again[1] === true && again[3] === true && again[2] === true, `[자가 채점] 다시 돌려 이어 붙인 결과가 앞의 X에 묻힘 ${JSON.stringify(again)}`);
  ok(/^[a-z]+\.sh$/.test(s1.name) && /^[a-z]+\.ps1$/.test(s2.name), '[자가 채점] 파일 이름은 콘솔에서 칠 수 있게 영어로');
  { // 2과제에 리눅스 장비가 끼면(2025-2 Ansible-SRV) 그 장비는 check.ps1을 못 돌린다 → check.sh를 따로 만들고, 단계 안내에도 장비마다 맞는 명령을 적는다
    const x = SELF.build(['# 1번 자동화', '# 장비: ANS', 'cd /opt/ansible && ansible-playbook a.yaml', '# 기대: ok', '# 장비: DC1', 'Get-ADGroup x', '# 기대: x', '# 2번 창', '# 장비: DC1', 'hostname', '# 기대: DC1'].join('\n'), 2, '시험'), sh = (x.more || {}).text || '';
    ok(x.name === 'check.ps1' && (x.more || {}).name === 'check.sh' && /^DEVS="ANS"$/m.test(sh) && !/Get-ADGroup/.test(sh) && /\$devs = 'DC1'\r/.test(x.text) && !/ansible/.test(x.text)
      && [sh, x.text].every(t => t.includes('ANS에서 bash check.sh 1-1') && t.includes('DC1에서 check.ps1 1-2')) && !s2.more && !SELF.build(scr, 1, '시험').more, '[자가 채점] 2과제에 낀 리눅스 장비의 check.sh가 없거나 섞임');
  }
  ok(SELF.build(scr.replace('1번 맞음', '1번 ‘WSC’ 공유'), 2, '시험').text.includes("'‘‘WSC’’ 공유'"), '[자가 채점] PowerShell이 둥근 따옴표를 따옴표로 읽음(두 번 적어야 함)');
  for (const [r, w] of [['(?<!\\S)dn:\\s+ou=a,dc=b(?!\\S)', 'dn: ou=a,dc=b'], ['^S=(?!.*ldap:/).*ldaps:///', 'S=…ldaps:/// (no: ldap:/)'], ['^\\s*10\\.1\\.0\\.\\d+\\s*$', '10.1.0.N']]) ok(CH.human(r) === w, `[자가 채점] 정규식을 읽기 쉬운 글로 잘못 바꿈: ${r} → ${CH.human(r)}`);
  // 앞 장비에서 상태를 바꾼 직후 다른 장비를 봐야 하는 번호는 장비마다 돌리면 틀린다(2026-12-26 VM: 웹 서버 지우기 → 다음 번호가 다시 설치) → 단계로
  const kind = c => { const x = SELF.build(['# 1번 순서', '# 장비: A', c, '# 기대: x', '# 장비: B', 'ls /var/www', '# 기대: y'].join('\n'), 1, '시험').items[0]; return x.devs.join('') + '/' + x.steps.map(q => q.k + q.dev).join(''); };
  for (const c of ['touch /etc/ssl/sync_test; sleep 3', 'date > /var/www/html/sync.txt', 'ansible-playbook /opt/rollback.yml', 'systemctl stop nginx', "printf 'To: a\\r\\nSubject: b' | curl -T - smtp://x"]) ok(kind(c) === '/1A2B', `[자가 채점] 순서가 중요한 번호를 단계로 나누지 않음: ${c} → ${kind(c)}`);
  ok(kind("Set-ADAccountPassword 'u1' -OldPassword $a -NewPassword $b; $?") === 'B/1A', '[자가 채점] 암호를 바꾸는 번호(두 번째부터 틀림)는 한 번만 돌리게 단계로 빼야 함');
  ok(/\nsleep 3\r?\nfi/.test(SELF.build('# 1번 VPN\n# 장비: A\nnmcli con down v\n# 기대: x\n', 1, '시험').text) && !/\nsleep 3\r?\n/.test(SELF.build('# 1번 보기\n# 장비: A\nhost a\n# 기대: x\n', 1, '시험').text), '[자가 채점] VPN을 끊은 뒤 기다리지 않음(다음 번호가 VPN의 DNS를 씀)');
  { // 자동으로 판정하는 번호의 "확인 방법" 줄은 틀렸다고 나올 때만 같이 보인다(2021-2 15번: 채점이 CA를 옮겨 놓아 두 번째 채점은 X가 나온다)
    const n = "# 1번 가\n# 장비: A\n# 확인 방법: '가'로 옮긴 뒤 채점\necho hi\n# 기대: nope\n# 2번 나\n# 장비: A\necho hi\n# 기대: hi\n", b = SELF.build(n, 1, '시험').text, p = SELF.build(n, 2, '시험').text;
    ok(b.includes("g 1 30 '가' '' ''\\''가'\\''로 옮긴 뒤 채점'") && /^g 2 30 '나'$/m.test(b), '[자가 채점] 리눅스: 채점할 때 주의가 빠지거나 엉뚱한 번호에 붙음');
    ok(p.includes(" '' '''가''로 옮긴 뒤 채점' }") && /Test-WscItem '2' [^\n]*@\('hi'\) \}/.test(p), '[자가 채점] 윈도우: 채점할 때 주의가 빠지거나 엉뚱한 번호에 붙음');
  }
  { // 앞 장비가 방금 남긴 기록을 뒤 장비에서 보는 번호(2024-1 17·21번): 장비마다 따로 돌리면 보는 시간(--since -2min)을 벗어난다 → 단계로. 첫 장비에서만 보면 그대로
    const two = (a, b) => { const x = SELF.build(['# 1번 기록', '# 장비: A', a, '# 기대: x', '# 장비: B', b, '# 기대: y'].join('\n'), 1, '시험').items[0]; return x.devs.join('') + '/' + x.steps.map(q => q.k + q.dev).join(''); };
    ok(two('host a', 'journalctl --since -2min | grep a') === '/1A2B' && two('journalctl --since -2min', 'host a') === 'AB/' && two('host a', 'journalctl -u named') === 'AB/', '[자가 채점] 앞 장비의 최근 기록을 보는 번호를 단계로 나누지 않음');
  }
  ok(kind('showmount -e | grep /data') === 'AB/', '[자가 채점] 보기만 하는 번호까지 단계로 나눔');
  { // 랩 도구가 하던 일(# 자동: 줄)을 사람이 순서대로 돌리는 단계로: 로그온·끄기·망은 안내하고, 판정은 파일이
    const A = SELF.read(['# 1번 끄고 보기', '# 장비: DC', "'x'", '# 기대: x', '# 자동: 끄기 S1', '# 자동: 장비 S2', '# 자동: 다시 300', "# 자동: $ 'N=' + 1", '# 자동: ~ ^N=1', '# 자동: !~ ^N=2', '# 자동: 로그온 C1 CORP\\User{난수 101-200}', '# 자동: $ whoami', '# 자동: ~ ^corp\\\\User{난수 101-200}', '# 자동: 뒤', '# 자동: 장비 S2', "# 자동: $ 'R=1'", '# 자동: ~ ^R=1', '# 2번 한 장비에서 명령만', '# 장비: C1', '# 자동: 장비 C1', "# 자동: $ C:\\Windows\\Temp\\wsc-vpn.ps1 vpn.a.net A\\u1 {암호}", '# 자동: ~ ^VPN=Ikev2 Connected', '# 자동: 뒤', '# 자동: 장비 C1', '# 자동: $ rasdial /disconnect', '# 3번 못 하는 줄', '# 장비: C1', '# 자동: 입력 5', '# 4번 PowerShell이 막힌 사용자', '# 장비: C1', '# 직접 입력: cmd 실행', '# 자동: 로그온 C1 A\\hr1', '# 자동: $ & C:\\ProgramData\\wsc-ui.ps1 -Run cmd.exe,powershell.exe', '# 자동: ~ 막힘'].join('\n'));
    ok(A[0].steps.map(s => [s.id, s.dev, s.how, s.who, s.pre.map(p => p[0]).join(), s.judged ? 'O' : '-'].join('|')).join(' ') === '1-1|S2|run||S1 끄기|O 1-2|C1|logon|CORP\\User{난수 101-200}||O 1-3|S2|run||S1 다시 켜기|-', '[자가 채점] 자동 줄을 단계로 잘못 옮김 ' + JSON.stringify(A[0].steps.map(s => [s.id, s.dev, s.pre])));
    ok(A[1].steps.length === 0 && A[1].parts.length === 1 && A[1].parts[0].cmds[0].endsWith("A\\u1 Skill39**") && A[1].parts[0].after[0] === 'rasdial /disconnect', '[자가 채점] 한 장비에서 되는 자동 줄이 한 번에 돌릴 때 빠짐 ' + JSON.stringify(A[1]));
    ok(A[2].steps.length === 0 && A[2].parts.every(p => !p.cmds.length && p.man[0]), '[자가 채점] 파일이 못 하는 번호를 단계로 만듦');
    ok(A[3].steps.map(s => s.id + s.how + s.judged).join() === '4-1runfalse,4-2runtrue' && /-UserId 'A\\hr1'/.test(A[3].steps[0].groups[0].cmds.join()) && A[3].steps[1].groups[0].after.length === 2, '[자가 채점] PowerShell이 막힌 사용자 번호를 예약 작업으로 돌리지 않음 ' + JSON.stringify(A[3].steps));
    ok(/catch \{ "\$_"; \$_\.Exception\.GetType\(\)\.Name \}/.test(SELF.build('# 1번 가\n# 장비: A\nhostname\n# 기대: x\n', 2, '시험').text), '[자가 채점] 윈도우: 명령이 멈추는 오류일 때 오류 이름이 안 남음(2025-2 4번이 맞아도 X)');
    { // 2025-2(2026-12-27 VM): 7번의 예약 작업이 로그온할 때마다 다시 돌면서, 그 순간 우연히 뜬 터미널 창을 "실행" 창으로 보고 X를 내고 닫아 버렸다
      const q = u => SELF.build(['# 1번 가', '# 장비: C1', '# 자동: 로그온 C1 A\\hr1', '# 자동: $ C:\\ProgramData\\wsc-ui.ps1 -Run ' + u + ' -WinR', '# 자동: ~ ^WINR=막힘', '# 2번 나', '# 장비: C1', '# 자동: 로그온 C1 A\\hr1', '# 자동: $ whoami', '# 자동: ~ hr1'].join('\n'), 2, '시험').text, b = q('cmd.exe,powershell.exe'), ui = fs.readFileSync(path.join(ROOT, 'tools/vmlab/ui-run.ps1'), 'utf8');
      ok(/if \(Test-Path C:\\ProgramData\\wsc-self\\1\.txt\) \{ exit \}/.test(b), '[자가 채점] 예약 작업이 로그온할 때마다 다시 돎');
      ok((b.match(/터미널을 엽니다/g) || []).length === 1 && !/터미널을 엽니다/.test(q('regedit.exe')), '[자가 채점] PowerShell이 막힌 과제에만 터미널로 열라는 안내가 있어야 함');
      ok(/Look 'WINR' \$had '' \{[^}]*#32770[^}]*explorer[^}]*\}/.test(ui) && !/foreach \(\$w in @\(Wins/.test(ui), '[랩 도구] Win + R 확인이 다른 창을 세거나 닫음');
    }
    const p = SELF.build(['# 1번 가', '# 장비: C1', '# 자동: 로그온 C1 CORP\\User{난수 101-200}', "# 자동: $ C:\\ProgramData\\wsc-web.ps1 https://a.net", '# 자동: ~ ^WEB=200 User{난수 101-200}'].join('\n'), 2, '시험').text, HELP = require(path.join(ROOT, 'tools/self-help.js'));
    ok(p.includes("Confirm-WscStep '1-1' 'C1' '^CORP\\\\User(?<n>\\d{3})$' '{N101-200}'") && p.includes("'^WEB=200 User{N101-200}'") && p.includes("Put-wsc_web_ps1; Test-WscItem '1-1'") && !p.includes('Put-wsc_ui_ps1') && !/난수/.test(p), '[자가 채점] 윈도우 단계: 사용자 확인·번호·도우미가 빠짐');
    ok(p.split('\r\n').filter(l => /^'@/.test(l)).length === 1, "[자가 채점] 도우미 안의 '@ 줄이 여기 문자열을 끝냄");
    for (const [k, v] of Object.entries({ 'wsc-ff.py': 'firefox-open.py', 'wsc-chat.py': 'xmpp-chat.py', 'wsc-web.ps1': 'web-login.ps1', 'wsc-ui.ps1': 'ui-run.ps1', 'wsc-vpn.ps1': 'vpn-eap.ps1', 'wsc-pxe.ps1': 'pxe-boot.ps1' })) ok(HELP[k] === fs.readFileSync(path.join(ROOT, 'tools/vmlab', v), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), `[자가 채점] self-help.js가 vmlab/${v}와 다름 — node tools/random_task.js --build`);
  }
  const bash = spawnSync('bash', ['--version']).status === 0, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wsc-self-'));
  try {
    if (bash) {
      fs.writeFileSync(path.join(tmp, 'a.sh'), s1.text.replace(/^\[ "\$\(id.*$/m, '').replace(/cd \/root 2>\/dev\/null/, ':'));
      const o = String(spawnSync('bash', ['a.sh', 'A'], { cwd: tmp, encoding: 'utf8' }).stdout), tail = o.split('===').pop().trim().replace(/\r/g, '').split('\n').join('|');
      ok(tail === '1 A O|2 A X|3-1 A △|3-3 A △|4 A △|5 A △|--- O 1 / X 1 / ? 4', `[자가 채점] 장비에서 돌린 결과가 다름: ${tail}`);
      // 단계: 맞는 장비에서만 돌고, 다음 할 일을 알려 주고, 모두 O일 때만 그 번호가 O
      const st = a => String(spawnSync('bash', ['a.sh', ...a], { cwd: tmp, encoding: 'utf8', env: { ...process.env, TERM: 'xterm' } }).stdout).replace(/\r/g, ''), r1 = st(['3-1', 'A']), r2 = st(['B', '3-2']), r3 = st(['3-3', 'A']);
      ok(/^다음: B에서 bash check\.sh 3-2$/m.test(r1) && /^3-1 A O$/m.test(r1) && !/^\d+ A/m.test(r1) && /3-1 단계는 A에서/.test(st(['3-1', 'B'])), '[자가 채점] 단계 하나만 돌리지 못함\n' + r1);
      ok(SELF.merge(s1.items, SELF.parse(r1 + r2))[3] === null && SELF.merge(s1.items, SELF.parse(r1 + r2 + r3 + o))[3] === true, '[자가 채점] 단계 결과를 잘못 모음\n' + r2 + r3);
      // 리눅스 글자 콘솔은 한글을 못 그린다 → 거기서는 영어만, 결과 줄은 그대로 읽혀야 함
      const c = String(spawnSync('bash', ['a.sh', 'A'], { cwd: tmp, encoding: 'utf8', env: { ...process.env, TERM: 'linux' } }).stdout);
      ok(!/[^\x00-\x7f]/.test(c), `[자가 채점] 콘솔에서 영어가 아닌 글: ${(/[^\x00-\x7f].*/.exec(c) || [''])[0]}`);
      ok(JSON.stringify(SELF.merge(s1.items, SELF.parse(c))) === JSON.stringify(SELF.merge(s1.items, SELF.parse(o))), '[자가 채점] 콘솔 결과와 한글 결과가 다르게 읽힘');
      // 장비 이름 고르기: 점이 든 이름, 짧은 이름이 겹치는 장비(2020년 방화벽 두 대가 모두 "fw")
      fs.writeFileSync(path.join(tmp, 'n.sh'), SELF.build(['fw.a.net', 'fw.b.org', 'SERVER.KVM', 'SERVER', 'file'].map((d, i) => `# ${i + 1}번 이름\n# 장비: ${d}\necho x\n# 기대: x\n`).join('\n'), 1, '시험').text.replace(/^\[ "\$\(id.*$/m, '').replace(/cd \/root 2>\/dev\/null/, ':'));
      const nm = String(spawnSync('bash', ['-c', 'for n in fw.b.org server.kvm server file.a.net fw web; do bash n.sh $n | grep -oE "^(자가 채점: 시험 / .*|.*여럿|.*없습니다)"; done'], { cwd: tmp, encoding: 'utf8', env: { ...process.env, TERM: 'xterm' } }).stdout).replace(/자가 채점: 시험 \/ /g, '').trim().split(/\r?\n/).join('|');
      ok(/^fw\.b\.org\|SERVER\.KVM\|SERVER\|file\|fw: .*여럿\|web.*없습니다$/.test(nm), '[자가 채점] 장비 이름을 잘못 고름: ' + nm);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  // 실습·블록·복합 답안: 쓴 명령이 모두 사전에 있고, 확인·명령 설명이 절마다 있음
  const BC = require(path.join(ROOT, 'tools/blocks-core.js')), CMP = require(path.join(ROOT, 'tools/compose.js')), A = [];
  for (const sec of [1, 2, 3]) for (const t of X.list(sec)) A.push([t.id, X.build({ section: sec, topics: [t.id] }).answerMd]);
  for (const b of ['dns', 'mail', 'pki', 'web']) for (const seed of [1, 2, 3]) A.push([b + seed, BC.render(require(path.join(ROOT, 'tools/blocks', b + '.js')), '상', seed, undefined, G.rng).files['모범답안.md']]);
  A.push(['복합', CMP.render('상', 1, undefined, G.rng).files['모범답안.md']]);
  for (const [n, md] of A) { const ms = CH.miss(md); ok(!ms.length, `[명령 설명] ${n}: 사전(cmd-help.js)에 없는 명령 ${ms[0]}`); ok(/\*\*확인\*\*/.test(md) && /\*\*이 절에서 쓴 명령\*\*/.test(md), `[명령 설명] ${n}: 확인·명령 설명 없음`); }
  if (HAS_DATA && fs.existsSync(path.join(ROOT, 'data', 'spec'))) {
    const C = require(path.join(ROOT, 'tools/conflict-core.js')), MG = rd('module_grading.json'), { spec } = require(path.join(ROOT, 'tools/spec.js')).load(ROOT, mods);
    const sd = { ...data, grading: require(path.join(ROOT, 'tools/grading-merge.js'))(rd('grading.json')), links: MG.links, exact: MG.exact, addr: MG.addr, graders: MG.graders, ungradable: MG.ungradable, solutions: rd('solutions.json'), spec };
    for (const sec of [1, 2, 3]) for (let seed = 1; seed <= 6; seed++) {
      const part = seed > 4 ? 0.5 : 0, vm = part && sec < 3 ? 5 : P.defaultVmTarget(data.hosts, sec), po = { vmCount: vm, fixedIp: true, sameRoleOnly: true }, tag = '[써 보기] ' + sec + '과제 seed ' + seed + (part ? ' 가볍게' : '');
      const go = { section: sec, years: YEARS, seed, part, skip: MG.ungradable, vmCount: vm, hosts: data.hosts, hostsOf: P.moduleRefs(sd, sec) }, x = C.generateSafe(G, P, mods, go, sd, 0, po), pk = x.pk || P.buildPackage(x.res, sd, po), n = {};
      x.res.picks.filter(p => !p.ctx).forEach(p => { n[p.task] = (n[p.task] || 0) + 1; });
      ok(Object.keys(n).length < 2 || Math.min(...Object.values(n)) > 1, tag + ': 한 해에서 요구사항 하나만 섞임 ' + JSON.stringify(n));
      ok(!/\b(?:\d{1,3}\.){3}x\b/.test(pk.taskMd), tag + ': 과제지에 a.b.c.x 꼴 주소');
      ok(!/KEv2(?<!IKEv2)/.test(pk.taskMd + pk.gradeMd), tag + ': KEv2 오타');
      if (part) ok(pk.balance.ratio >= 0.8 && pk.balance.ratio <= 0.95 && /2시간/.test(pk.taskMd) && x.res.total === G.totalOf(sec, part), tag + ': 2시간짜리가 아님 ' + pk.balance.ratio);
    }
    for (let seed = 1; seed <= 12; seed++) { const r = G.generate(mods, { section: 4, years: YEARS, seed, skip: MG.ungradable }); ok(new Set(r.picks.map(p => p.task)).size === 1, `[4과제] seed ${seed}: 여러 해의 .pka가 섞임`); }
  }
}
console.log(`VM 수 맞춤 ${vmCases}조합 · 기본 VM 수 맞춤 ${defCases}조합 · 경계 장비 ${edgeCases}조합 · IP 대역 ${ipCases}개 · 2018·2019 ${oldCases}조합 · 4과제 한 해 ${oneCases}조합 · 실습 주제 ${topics}개 · 답안 검사 ${answerPk}개 · 기준선 — 확인 ${pass}건 통과, 실패 ${fails.length}건`);
if (fails.length) { fails.forEach(f => console.log('  ✗ ' + f)); process.exit(1); }
console.log('모두 통과');
