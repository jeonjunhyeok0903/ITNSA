// 요구사항 ↔ 채점 연결표(data/spec/<기출>.js)를 읽어 과제를 뽑고 채점 항목을 만드는 부분 — Node·브라우저 겸용
// 규칙: 채점 항목은 그 항목이 쓰는 요구사항(mods)이 모두 뽑혔을 때만 낸다. 요구사항은 앞 단계(needs)와 함께 뽑는다.
//   → 과제지에 없는 값을 채점하지 않고, 과제지만 보고 끝까지 풀 수 있는 과제가 된다.
// 표 형식 설명: data/spec/README.md (비공개 자료). 표가 있는 과제(지금 1과제)만 이 길로 가고 나머지는 gen-core 그대로
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./gen-core'));
  else root.WSCSpec = factory(root.WSCGen);
})(typeof self !== 'undefined' ? self : this, function (G) {
  'use strict';
  const EXAM_MIN = 240, LOW = 0.8, HIGH = 0.95; // 경기시간(분)과 예상 소요 범위(품질 기준 3)
  const shortId = m => m.id.slice(m.task.length + 1);

  // ── 조건: "m13" · "!m13" · 쉼표 = 그리고 · 슬래시 = 또는 ──
  const cond = (c, has) => !c || String(c).split('/').some(alt => alt.split(',').every(t => { t = t.trim(); return t[0] === '!' ? !has(t.slice(1)) : has(t); }));
  // [글] · [조건, 글] · 글 → 지금 조합에 맞는 글 목록
  const texts = (list, has) => (list || []).map(x => Array.isArray(x) ? (x.length > 1 ? (cond(x[0], has) ? x[1] : null) : x[0]) : x).filter(x => x != null);

  // ── 채점 글 → 장비별 부분 [{dev, lines:[{k, t}]}] ──
  //   k: cmd 명령 / man 직접 입력하는 명령 / out 꼭 나와야 하는 줄 / ex 보기 출력 / re 판정 정규식 / note 사람이 하는 일 / auto 랩 채점 도구만 읽는 줄(로그온·끄기·망 옮기기)
  function parseCheck(text, has) {
    const parts = []; let cur = null;
    for (let l of String(text || '').replace(/\r/g, '').split('\n')) {
      const c = /^\?([^|]+)\|(.*)$/.exec(l);
      if (c) { if (!cond(c[1], has)) continue; l = c[2]; }
      if (!l.trim()) continue;
      if (l[0] === '@') { parts.push(cur = { dev: l.slice(1).trim(), lines: [] }); continue; }
      if (!cur) parts.push(cur = { dev: '', lines: [] });
      const m = /^(\$~|\$|>~|>|~|!|&)(?: (.*))?$/.exec(l);
      if (!m) throw new Error('채점 글을 읽을 수 없음: ' + l);
      cur.lines.push({ k: { $: 'cmd', '$~': 'man', '>': 'out', '>~': 'ex', '~': 're', '!': 'note', '&': 'auto' }[m[1]], t: m[2] || '' });
    }
    return parts.filter(p => p.lines.length);
  }
  const checkText = parts => parts.map(p => [p.dev, ...p.lines.filter(x => x.k !== 'auto').map(x => x.t)].join('\n')).join('\n');

  const itemOk = (it, has) => (it.mods || []).every(has) && (!it.any || it.any.some(has));
  const ownerOf = (it, has) => (it.owner || []).find(has) || (it.mods || [])[0] || (it.any || []).find(has);
  const itemMods = (it, has) => [...new Set([...(it.mods || []), ...(it.any || [])])].filter(has);

  // ── 표 하나를 조합에 맞게 풀기 ──
  // ex = { spec, mods: Map(짧은 id → 원본 모듈), grading: {total, items}, hosts: [...] }
  function exam(data, task, byId) {
    const spec = data.spec[task], mods = new Map();
    for (const id of Object.keys(spec.mods)) { const m = byId.get(`${task}-${id}`); if (m) mods.set(id, m); }
    return { task, spec, mods, grading: data.grading[task] || { total: 30, items: [] }, hosts: spec.hosts || data.hosts[task] || [] };
  }
  const ptsOf = (ex, no) => { const it = ex.spec.items[no]; if (it.pts) return it.pts; const g = ex.grading.items.find(x => x.no === +no); return (g && g.pts) || 1; };
  function closure(ex, id) {
    const s = new Set(), q = [id];
    while (q.length) { const x = q.pop(); if (s.has(x)) continue; if (!ex.spec.mods[x] || !ex.mods.has(x)) throw new Error(`${ex.task} 연결표: 없는 모듈 ${x}`); s.add(x); q.push(...(ex.spec.mods[x].needs || [])); }
    return s;
  }
  function itemsOf(ex, set) {
    const has = id => set.has(id);
    return Object.keys(ex.spec.items).map(Number).sort((a, b) => a - b).filter(no => itemOk(ex.spec.items[no], has));
  }
  const minutes = (ex, set) => itemsOf(ex, set).reduce((a, no) => a + EXAM_MIN * ptsOf(ex, no) / ex.grading.total, 0);

  // ── 필요한 장비: 요구사항·채점이 쓰는 장비 + 그 사이를 잇는 라우터·방화벽 ──
  const n4 = ip => ip.split('.').reduce((n, o) => n * 256 + +o, 0);
  const netOf = x => { const [ip, l] = x.split('/'), len = l ? +l : 24, size = 2 ** (32 - len); return Math.floor(n4(ip) / size) * size + '/' + len; };
  const INFRA = /^(router|firewall|isp)$/, NODE_MAX = 20; // NODE_MAX: 개인용 CML이 한 번에 켜는 노드 수
  // 다른 VM 안에서 도는 장비는 대수에 안 셈. 배선이 있는 과제(3과제)는 라우터·스위치가 CML 노드이므로 서버·PC만 센다
  const vms = (ex, names) => names.filter(n => { const h = ex.hosts.find(x => x.name === n) || {}; return !h.nested && (!ex.spec.net || /^(server|client)$/.test(h.role)); }).length;
  function hostSet(ex, set, gw) {
    const has = id => set.has(id), E = new Set(), known = new Map(ex.hosts.map(h => [h.name, h]));
    const add = n => { if (!known.has(n)) throw new Error(`${ex.task} 연결표: 구성표에 없는 장비 ${n}`); E.add(n); };
    for (const id of set) { const m = ex.spec.mods[id]; for (const n of [...(m.on || []), ...(m.with || [])]) add(n); }
    for (const no of itemsOf(ex, set)) { const it = ex.spec.items[no]; (it.hosts || []).forEach(add); parseCheck(it.check, has).forEach(p => p.dev && add(p.dev)); }
    const nets = h => { const d = (ex.spec.dhcp || {})[h.name]; return new Set([...(h.ip4 || []), ...(d ? [d.ip] : h.lan ? [h.lan + '/24'] : [])].map(netOf)); };
    const N = new Map(ex.hosts.map(h => [h.name, nets(h)]));
    // 배선표(net)가 있으면 선으로 이어진 장비끼리, 없으면 같은 대역의 주소를 가진 장비끼리 이웃
    const L = ex.spec.net && new Set(ex.spec.net.links.filter(l => cond(l[4], has)).flatMap(l => [l[0] + '|' + l[2], l[2] + '|' + l[0]]));
    const adj = L ? (a, b) => L.has(a + '|' + b) : (a, b) => [...N.get(a)].some(x => N.get(b).has(x));
    const pass = L ? /^(router|firewall|isp|switch)$/ : INFRA;
    const order = ex.hosts.map(h => h.name).filter(n => E.has(n));
    const done = new Set(order.slice(0, 1));
    for (const t of order.slice(1)) {
      if (done.has(t)) continue;
      // done에서 t까지 가장 짧은 길(중간은 라우터·방화벽만)
      const prev = new Map([...done].map(n => [n, null])); let q = [...done], hit = false;
      while (q.length && !hit) {
        const nq = [];
        for (const a of q) for (const h of ex.hosts) {
          if (prev.has(h.name) || !adj(a, h.name)) continue;
          if (h.name === t) { prev.set(t, a); hit = true; break; }
          if (pass.test(h.role)) { prev.set(h.name, a); nq.push(h.name); }
        }
        // 이미 고른 장비끼리 먼저 잇도록 고른 장비를 앞으로
        q = nq.sort((a, b) => E.has(b) - E.has(a));
      }
      done.add(t);
      for (let x = hit ? prev.get(t) : null; x; x = prev.get(x)) done.add(x);
    }
    // gw: 라우터 없는 한 구간뿐이면 그 구간의 게이트웨이를 넣는다(다른 기출 구역과 이어지는 장비가 된다). VM 수가 모자라면 빼도 풀이·채점에는 지장이 없다
    if (gw && ![...done].some(n => INFRA.test(known.get(n).role))) {
      const g = ex.hosts.filter(h => INFRA.test(h.role) && [...done].some(n => adj(n, h.name))).sort((a, b) => (a.role === 'isp') - (b.role === 'isp'))[0];
      if (g) done.add(g.name);
    }
    return ex.hosts.map(h => h.name).filter(n => done.has(n));
  }

  // ── 뽑기 ──
  const byIdOf = (allModules, data) => new Map([...Object.values(data.specMods || {}), ...allModules].map(m => [m.id, m]));
  // 연결표로 뽑을 수 있는가: 고른 연도의 그 과제 기출에 모두 표가 있을 때만
  function usable(allModules, opts, data) {
    if (!data || !data.spec) return false;
    const ys = (opts.years || []).map(Number), tasks = new Set(allModules.filter(m => m.section === +opts.section && ys.includes(m.year)).map(m => m.task));
    return tasks.size > 0 && [...tasks].every(t => data.spec[t]);
  }
  const shuffle = (r, arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const catOf = (ex, id) => { const m = ex.mods.get(id); return G.categorize({ title: String(m.title).replace(/\s+/g, ' '), host: m.host }); };

  // 그 요구사항의 모범답안을 실제 VM에서 그대로 적용해 채점까지 확인했는가(표의 verified: { when, how, mods })
  const verified = (ex, id) => !!ex.spec.verified && ex.spec.verified.mods.includes(id);

  // 반환은 gen-core.generate와 같은 모양 + spec: true. opts: section, years, seed, count(요구사항 수 — 없으면 시간에 맞춤), maxTasks, exclude(분류), skip(모듈), vmCount, core, verifiedOnly(답안을 VM에서 확인한 요구사항만)
  function pick(allModules, opts, data) {
    const sec = +opts.section, ys = (opts.years || []).map(Number);
    const seed = G.seedOf(opts.seed);
    const byId = byIdOf(allModules, data), inPool = t => [...byId.values()].some(m => m.task === t && m.section === sec && ys.includes(m.year));
    const exams = Object.keys(data.spec).filter(inPool).sort().map(t => exam(data, t, byId));
    const auto = new Set(data.ungradable || []), skip = new Set((opts.skip || []).filter(id => !auto.has(id))), exclude = new Set(opts.exclude || []);
    const vm = +opts.vmCount || Infinity, want = +opts.count || 0, maxTasks = Math.max(1, +opts.maxTasks || G.DEFAULT_MAX_TASKS[sec]);
    const part = +opts.part > 0 && +opts.part < 1 ? +opts.part : 1, EXAM = EXAM_MIN * part; // part = 경기시간의 몇 배짜리 과제인지(0.5 = 2시간)
    // 뽑는 단위 = 채점 항목을 가진 요구사항 하나 + 그것에 필요한 요구사항 전부
    const units = new Map(exams.map(ex => [ex.task, Object.keys(ex.spec.mods).filter(id => ex.spec.mods[id].root !== false && !ex.spec.mods[id].ctx).map(id => closure(ex, id))
      .filter(s => !(opts.verifiedOnly && [...s].some(id => !verified(ex, id)))).filter(s => ![...s].some(id => skip.has(`${ex.task}-${id}`) || (!ex.spec.mods[id].ctx && exclude.has(catOf(ex, id)))) && itemsOf(ex, s).length)]));
    const live = exams.filter(ex => units.get(ex.task).length);
    // 집중 분류(opts.focus): 그 분류가 든 묶음을 먼저 담고, 그런 기출을 기준으로 — 없으면 결과가 예전과 같다
    const focus = new Set(opts.focus || []), hasF = (ex, u) => focus.size && [...u].some(id => !ex.spec.mods[id].ctx && focus.has(catOf(ex, id))) ? 1 : 0;
    if (!live.length) throw new Error(opts.verifiedOnly ? '고른 연도에는 답안을 VM에서 확인한 요구사항이 아직 없습니다 — "답안 확인된 것만"을 끄거나 연도를 바꾸세요' : '고른 조건에 맞는 요구사항이 없습니다');
    const memo = new Map(), info = (ex, set) => { const k = ex.task + '|' + [...set].sort().join(); if (!memo.has(k)) { const hs = hostSet(ex, set); memo.set(k, { min: minutes(ex, set), hosts: vms(ex, hs), nodes: ex.spec.net ? hs.length - vms(ex, hs) : 0 }); } return memo.get(k); };
    const counted = (ex, set) => [...set].filter(id => !ex.spec.mods[id].ctx).length;
    const r0 = G.rng(seed), bases = shuffle(r0, live);
    if (focus.size) bases.sort((a, b) => units.get(b.task).filter(u => hasF(b, u)).length - units.get(a.task).filter(u => hasF(a, u)).length);
    const tries = []; let bi = 0;
    for (let t = 0; t < 60 * bases.length; t++) {
      // 기준 기출은 seed로 정하고, 그 기출로 시간·섞기를 못 맞출 때만 다음 기출로
      if (t && t % 60 === 0) { if (tries.some(x => x.good)) break; bi++; }
      const r = G.rng(seed * 131 + t * 7919 + 1), base = bases[bi];
      const S = new Map(); // 기출 → 고른 요구사항
      const tot = () => [...S].reduce((a, [ex, s]) => { const i = info(ex, s); a.min += i.min; a.hosts += i.hosts; a.nodes += i.nodes; a.n += counted(ex, s); return a; }, { min: 0, hosts: 0, nodes: 0, n: 0 });
      const grow = (ex, stop) => {
        const order = shuffle(r, units.get(ex.task)); if (focus.size) order.sort((a, b) => hasF(ex, b) - hasF(ex, a));
        for (const u of order) {
          if (stop()) return;
          const cur = S.get(ex), nx = new Set([...(cur || []), ...u]);
          if (cur && nx.size === cur.size) continue;
          S.set(ex, nx); const n = tot();
          if (n.hosts > vm || n.nodes > NODE_MAX || (want ? n.n > want : n.min > EXAM * HIGH)) { if (cur) S.set(ex, cur); else S.delete(ex); }
        }
      };
      const share = maxTasks > 1 && live.length > 1 ? 0.5 + r() * 0.25 : 1;
      grow(base, () => { const n = tot(); return want ? n.n >= want * share : n.min >= EXAM * 0.875 * share; });
      for (const ex of shuffle(r, live.filter(x => x !== base))) {
        if (S.size >= maxTasks) break;
        if (ex.spec.forest && [...S.keys()].some(x => x.spec.forest === ex.spec.forest)) continue; // 같은 이름의 AD 포리스트를 만드는 기출끼리는 섞지 않는다
        grow(ex, () => { const n = tot(); return want ? n.n >= want : n.min >= EXAM * LOW; });
      }
      if (!S.size) continue;
      grow(base, () => { const n = tot(); return want ? n.n >= want : n.min >= EXAM * LOW; });
      const n = tot(), ratio = n.min / EXAM, cats = new Set([...S].flatMap(([ex, s]) => [...s].filter(id => !ex.spec.mods[id].ctx).map(id => catOf(ex, id))));
      const coreN = opts.core === false ? 0 : G.CORE[sec].filter(c => cats.has(c)).length;
      // 시간(또는 요구한 수)에 맞는 것 > 기출을 둘 이상 섞은 것 > 핵심 분류·여러 분류
      const off = want ? Math.abs(want - n.n) / want : ratio < LOW ? LOW - ratio : ratio > HIGH ? ratio - HIGH : 0;
      const mix = S.size > 1 || maxTasks === 1 || live.length === 1;
      const fN = focus.size ? [...focus].filter(c => cats.has(c)).length : 0;
      tries.push({ good: !off && mix, score: -off * 100 + (mix ? 3 : 0) + coreN * 0.5 + cats.size * 0.25 + fN * 5, S: new Map(S), n });
    }
    // 가장 좋은 조합에 가까운 것 중에서 seed로 하나(늘 같은 조합만 나오지 않게)
    // 섞은 기출에서 요구사항이 하나만 온 조합(그 기출의 다른 서비스와 이어지지 않아 동떨어진다)이 걸리면, 그렇지 않은 조합 중에서 다시 고른다
    const top = Math.max(...tries.map(t => t.score)), near = tries.filter(t => t.score >= top - 1), choose = l => l[Math.floor(G.rng(seed + 77)() * l.length)], lone = t => t.S.size > 1 && [...t.S].some(([ex, s]) => counted(ex, s) < 2);
    let best = choose(near);
    if (best && !want && lone(best)) { const ok = tries.filter(t => t.good === best.good && !lone(t)), most = Math.max(...ok.map(t => t.score)); if (ok.length) best = choose(ok.filter(t => t.score >= most - 1)); }
    if (!best) throw new Error(`VM ${vm}대 안에서 풀 수 있는 조합이 없습니다 — VM 수를 늘리거나 제외한 분류를 줄이세요`);
    const main = [...best.S.keys()].sort((a, b) => info(b, best.S.get(b)).min - info(a, best.S.get(a)).min);
    const picks = main.flatMap(ex => [...ex.mods.keys()].filter(id => best.S.get(ex).has(id)).map(id => { const m = ex.mods.get(id); return { id: m.id, task: m.task, year: m.year, cat: catOf(ex, id), host: m.host, title: m.title, text: m.text, chars: m.chars, ...(m.tables ? { tables: m.tables } : {}) }; }));
    let room = vm - best.n.hosts; const gw = {};
    for (const ex of main) { const s = best.S.get(ex), k = vms(ex, hostSet(ex, s, true)) - vms(ex, hostSet(ex, s)); if (k <= room) { gw[ex.task] = true; room -= k; } }
    // VM 제한 때문에 분량이 모자라면 몇 대부터 80%를 채우는지 알려 준다(기출의 바탕 요구사항이 장비를 한꺼번에 써서, 대수가 모자라면 거의 빈 과제가 된다)
    let vmNeed;
    if (!opts._probe && vm < Infinity && !want && best.n.min < EXAM * LOW) {
      const most = live.reduce((a, ex) => a + ex.hosts.length, 0);
      for (let v = vm + 1; v <= most && !vmNeed; v++) {
        try { if (pick(allModules, Object.assign({}, opts, { seed, vmCount: v, _probe: true }), data).estMin >= EXAM * LOW) vmNeed = v; } catch (e) { /* 그 대수로는 조합 없음 */ }
      }
    }
    return { seed, section: sec, years: ys.slice().sort(), count: picks.length, spec: true, gw, ...(part < 1 ? { part } : {}), ...(opts._probe ? { estMin: best.n.min } : {}), ...(vmNeed ? { vmLimit: vm, vmNeed } : {}), ...(opts.verifiedOnly ? { verifiedOnly: true } : {}), ...(skip.size ? { skipped: [...skip].sort() } : {}), ...(focus.size ? { focus: [...focus] } : {}), poolSize: live.reduce((a, ex) => a + Object.keys(ex.spec.mods).length, 0),
      availableCats: [...new Set(live.flatMap(ex => [...ex.mods.keys()].map(id => catOf(ex, id))))].sort(), picks, estPointsEach: Math.round(G.totalOf(sec, part) / picks.length * 100) / 100, total: G.totalOf(sec, part) };
  }

  // ── 본문 고치기: fix(문장 바꾸기) · cells(표 칸) · renum(번호 다시 매기기) · facts(※ 문장) ──
  function editText(p, m, has, log) {
    let t = String(p.text || ''); const tables = p.tables ? JSON.parse(JSON.stringify(p.tables)) : undefined;
    for (const f of m.fix || []) {
      const [c, from, to] = f.length > 2 ? f : [null, f[0], f[1]];
      if (!cond(c, has)) continue;
      if (!t.includes(from)) throw new Error(`${p.id} 연결표 fix: 본문에 없는 글 "${from.slice(0, 40)}"`);
      t = t.replace(from, () => to); log.push([p, '문장 고침', from.trim() || from, to.trim() || '(뺌)']);
    }
    for (const [label, from, to] of m.cells || []) {
      const row = Object.values(tables || {}).flatMap(x => x.rows).find(r => r.some(c => c && c.t.includes(label)) && r.some(c => c && c.t === from));
      if (!row) throw new Error(`${p.id} 연결표 cells: 표에 없는 값 ${label} ${from}`);
      row.forEach(c => { if (c && c.t === from) c.t = to; }); log.push([p, '표 값 고침', `${label} ${from}`, to]);
    }
    if (m.renum) {
      let n = 0, a = 0;
      t = t.split('\n').map(l => l.replace(/^(\s*)(\d+|[a-z])\)/, (x, s, k) => { if (/\d/.test(k)) { a = 0; return `${s}${++n})`; } return `${s}${String.fromCharCode(97 + a++)})`; })).join('\n');
    }
    for (const f of texts(m.facts, has)) { t += '\n※ ' + f; log.push([p, '보충 문장', '', f]); }
    return { text: t, tables };
  }

  // 본문이 이번 구성표에 없는 기출 장비를 가리키면(DNS 표의 FILE1, "ISP, CLIENT 디바이스는 가입하지 않습니다") 만들지 않는 장비라고 알린다
  //   흔한 이름(DC·CLIENT·mail …)은 뒤에 "디바이스·장비"가 붙을 때만, FQDN(mail.example.org)은 이름일 뿐이라 뺀다
  const COMMON_NAME = /^(?:mail|file|public|private|client\d*|server|www|ns\d*|proxy|web\d*|db|dns|dc|ca|vpn|isp|inet|router|switch|host|monitor)$/i;
  //   DNS 표에 이름이 있으면 채점이 그 레코드를 보므로, 레코드는 만들어야 한다고 같이 적는다
  const inDnsTable = (p, n) => [...String(p.text || '').matchAll(/\[\[표:(\d+)\]\]/g)].map(m => (p.tables || {})[m[1]]).filter(Boolean).some(x => x.rows.some(r => r.some(c => c && /^(?:RR Type|Record|레코드)$/i.test(String(c.t).trim()))) && x.rows.some(r => r.some(c => c && new RegExp(`(?:^|[^A-Za-z0-9_-])${n}(?![A-Za-z0-9_-])`, 'i').test(c.t))));
  function absentHosts(p, names) {
    const body = String(p.text || ''), shown = [...body.matchAll(/\[\[표:(\d+)\]\]/g)].map(m => (p.tables || {})[m[1]]).filter(Boolean); // 본문에 실제로 들어가는 표만
    const t = [body, ...shown.flatMap(x => x.rows).flatMap(r => r.map(c => (c && c.t) || ''))].join('\n'), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return names.filter(n => !new RegExp(`${esc(n)}(?:, [A-Za-z0-9-]+)* (?:장비|디바이스)를 구성하지 않습니다`).test(t)
      && new RegExp(`(?:^|[^A-Za-z0-9_.-])${esc(n)}(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])` + (COMMON_NAME.test(n) ? '(?:\\s*,\\s*[A-Za-z0-9-]+)*\\s*(?:디바이스|장비)' : ''), 'm').test(t));
  }

  // ── 출제 패키지용: 뽑은 요구사항 → 본문·채점 항목·장비 ──
  function resolve(res, data) {
    const tasks = [...new Set(res.picks.map(p => p.task))], S = {}, log = [], out = { hosts: {}, log, notes: [], give: [], files: [], env: [], answers: [], changed: [], explicit: {}, ctx: new Set() };
    for (const t of tasks) {
      const spec = data.spec[t], set = new Set(res.picks.filter(p => p.task === t).map(p => p.id.slice(t.length + 1))), has = id => set.has(id);
      const mods = new Map(res.picks.filter(p => p.task === t).map(p => [p.id.slice(t.length + 1), p]));
      const ex = S[t] = { task: t, spec, mods, set, has, grading: data.grading[t] || { total: 30, items: [] }, hosts: spec.hosts || data.hosts[t] || [] };
      const keep = hostSet(ex, set, !res.gw || res.gw[t]), notes = {};
      for (const [c, h, x] of spec.hostNotes || []) if (cond(c, has)) (notes[h] = notes[h] || []).push(x);
      out.explicit[t] = ex.keep = keep;
      out.hosts[t] = ex.hosts.filter(h => keep.includes(h.name)).map(h => {
        const d = (spec.dhcp || {})[h.name], isDhcp = d ? has(d.by) : h.dhcp;
        // 3과제 표(net): 인터페이스 주소표에 있는 장비는 고른 요구사항의 주소만 구성표에 — 안 뽑은 구간 주소가 남지 않게
        const na = spec.net && (spec.net.addrs || []).filter(a => a[0] === h.name), nsel = na && na.length ? na.filter(a => cond(a[3], has)).flatMap(a => [].concat(a[2])).map(x => (/^([0-9a-fA-F.:]+(?:\/\d+)?)(?:\s+\(.*\))?$/.exec(String(x).trim()) || [])[1]).filter(x => x && (/^\d+\.\d+\.\d+\.\d+(\/\d+)?$/.test(x) || x.includes(':'))) : null;
        const nip = nsel ? { ip4: nsel.filter(x => !x.includes(':')), ...(h.ip6 ? { ip6: nsel.filter(x => x.includes(':')) } : {}) } : {};
        return Object.assign({}, h, nip, d && !isDhcp ? { dhcp: false, lan: '', ip4: [d.ip] } : d ? { dhcp: true, lan: d.ip.split('/')[0], ip4: [] } : {}, { oname: h.name, fqdnNote: (spec.fqdn || {})[h.name] || '', memo: notes[h.name] || [] });
      });
      for (const k of ['notes', 'give', 'env']) texts(spec[k], has).forEach(x => out[k].push({ task: t, text: x }));
      for (const [c, id, text] of spec.answers || []) if (has(id) && cond(c, has)) out.answers.push({ task: t, id: `${t}-${id}`, text });
      for (const [c, name, text] of spec.files || []) if (cond(c, has)) out.files.push({ task: t, name, text });
    }
    const picks = res.picks.map(p => {
      const ex = S[p.task], id = p.id.slice(p.task.length + 1), m = ex.spec.mods[id], e = editText(p, m, ex.has, log);
      if (m.ctx) out.ctx.add(p.id);
      return Object.assign({}, p, { text: e.text, ...(e.tables ? { tables: e.tables } : {}), title: m.title || p.title, on: m.on || [], ctx: !!m.ctx, cat: G.categorize({ title: String(p.title).replace(/\s+/g, ' '), host: p.host }) });
    });
    out.verify = picks.map(p => { const ex = S[p.task]; return { task: p.task, title: p.title, ok: verified(ex, p.id.slice(p.task.length + 1)), ...(ex.spec.verified ? { when: ex.spec.verified.when, how: ex.spec.verified.how } : {}) }; });
    const mapped = picks.map(() => []), shared = {};
    const at = (t, id) => picks.findIndex(p => p.id === `${t}-${id}`);
    for (const t of tasks) {
      const ex = S[t];
      for (const no of itemsOf(ex, ex.set)) {
        const it = ex.spec.items[no], own = ownerOf(it, ex.has), parts = parseCheck(it.check, ex.has), g = ex.grading.items.find(x => x.no === no) || {};
        mapped[at(t, own)].push({ no, group: g.group || '', title: it.title || g.title || `${no}번`, pts: ptsOf(ex, no), host: (parts.find(p => p.dev) || {}).dev || '', parts, extra: !!it.extra,
          detail: checkText(parts), cmds: parts.flatMap(p => p.lines.filter(x => x.k === 'cmd').map(x => x.t)), changed: it.changed || '', ...(it.sol ? { sol: it.sol } : {}) });
        if (it.changed) out.changed.push({ task: t, no, why: it.changed });
        for (const f of texts(it.facts, ex.has)) { const p = picks[at(t, own)]; p.text += '\n※ ' + f; log.push([p, '보충 문장', '', f]); }
      }
      for (const no of itemsOf(ex, ex.set)) for (const id of itemMods(ex.spec.items[no], ex.has)) {
        const i = at(t, id); if (mapped[i].length) continue;
        (shared[i] = shared[i] || []).push({ pick: at(t, ownerOf(ex.spec.items[no], ex.has)), no });
      }
    }
    const live = new Set(tasks.flatMap(t => S[t].keep));
    for (const p of picks) {
      const gone = absentHosts(p, S[p.task].hosts.map(h => h.name).filter(n => !live.has(n))); if (!gone.length) continue;
      const f = `이 과제에서는 ${gone.join(', ')} 장비를 구성하지 않습니다${gone.some(n => inDnsTable(p, n)) ? '(표에 적힌 DNS 레코드는 그대로 만듭니다)' : ''}.`; p.text += '\n※ ' + f; log.push([p, '보충 문장', '', f]);
    }
    return Object.assign(out, { picks, mapped, shared, S, ungraded: picks.filter((p, i) => !mapped[i].length && !shared[i] && !p.ctx) });
  }

  // ── 모범답안 절 고르기·고치기 ──
  //   mods[m].sol: ['2'] = 이 요구사항의 기출솔루션 절 번호(안 적으면 채점 번호로 찾음)
  //   spec.sol['2']: [[조건, '소제목']] = 그 소제목부터 같은 단계 다음 제목 앞까지 뺌 · [[조건, 글, 바꿀 글]] = 글 바꾸기. spec.base: ['1', [조건, '2']] = "0. 기본 구성"에 넣는 절
  //   조건의 "@장비"는 그 장비가 시스템 구성표에 있는지를 본다(예: '!@SITE1SRV')
  const solHosts = ex => new Set(ex.keep || hostSet(ex, ex.set));
  // {twin:'SITE1SRV', as:[[글, 바꿀 글]]} = "#### SITE1SRV …" 소제목의 설정(확인 앞까지)을 값만 바꿔 그 소제목 뒤에 한 벌 더 적는다(두 장비에 같은 것을 하는데 원본이 "13장에서 배포"로 넘긴 곳)
  function twin(t, rule, where) {
    const L = t.split('\n'), is = new RegExp('^#### ' + rule.twin + '(?![\\w,])');
    let fence = false, from = -1, stop = -1, end = L.length;
    for (let i = 0; i < L.length; i++) {
      if (/^\s*```/.test(L[i])) fence = !fence;
      else if (fence) continue;
      else if (from < 0) { if (is.test(L[i])) from = i; }
      else if (/^(#{2,6} |---)/.test(L[i])) { end = i; break; }
      else if (stop < 0 && L[i].startsWith('**확인**')) stop = i;
    }
    if (from < 0) throw new Error(`${where}: 없는 소제목 "${rule.twin}"`);
    const copy = L.slice(from, stop < 0 ? end : stop).map(l => rule.as.reduce((x, [a, b]) => x.split(a).join(b), l));
    while (copy.length && !copy[copy.length - 1].trim()) copy.pop();
    L.splice(end, 0, ...copy, '');
    return L.join('\n');
  }
  function solBody(ex, no, body) {
    let t = String(body), hs = null;
    const on = n => (hs = hs || solHosts(ex)).has(n), has = x => x[0] === '@' ? on(x.slice(1)) : ex.has(x);
    for (const f of (ex.spec.sol || {})[no] || []) {
      if (!cond(f[0], has)) continue;
      if (f[1].twin) { t = twin(t, f[1], `${ex.task} 연결표 sol §${no}`); continue; }
      if (f.length > 2) { if (!t.includes(f[1])) throw new Error(`${ex.task} 연결표 sol §${no}: 없는 글 "${f[1].slice(0, 50)}"`); t = t.split(f[1]).join(f[2]); continue; }
      const L = t.split('\n'), out = []; let cut = 0, fence = false, hit = false;
      for (const l of L) {
        if (/^\s*```/.test(l)) fence = !fence;
        const m = !fence && /^(#{3,6}) (.*)$/.exec(l);
        if (m && cut && m[1].length <= cut) cut = 0;
        if (m && !cut && m[2].startsWith(f[1])) { cut = m[1].length; hit = true; }
        if (!cut) out.push(l);
      }
      if (!hit) throw new Error(`${ex.task} 연결표 sol §${no}: 없는 소제목 "${f[1]}"`);
      t = out.join('\n');
    }
    return trimHosts(t, new Set(ex.hosts.map(h => h.name)), on);
  }
  //   spec.titles['0']: [[조건, 찾을 글, 바꿀 글]] = 모범답안 절 제목의 글 바꾸기(안 뽑힌 내용 이름을 제목에서 뺄 때). 찾을 글이 없으면 오류(일부러)
  function solTitle(ex, no, title) {
    const orig = String(title); let t = orig, hs = null, hit = false;
    const on = n => (hs = hs || solHosts(ex)).has(n), has = x => x[0] === '@' ? on(x.slice(1)) : ex.has(x);
    for (const f of (ex.spec.titles || {})[no] || []) {
      if (!orig.includes(f[1])) throw new Error(`${ex.task} 연결표 titles §${no}: 없는 글 "${f[1]}" (제목 "${orig}")`); // 찾는 글은 원래 제목에서 확인(앞 규칙이 이미 지운 글이어도 오류 아님)
      if (cond(f[0], has)) { t = t.split(f[1]).join(f[2]); hit = true; }
    }
    return hit ? t.replace(/\s*·(?:\s*·)+/g, ' ·').replace(/(—|:|-)\s*·\s*/, '$1 ').replace(/\s*[·—]\s*$/, '').replace(/ {2,}/g, ' ').trim() : orig;
  }
  // "#### A, B, C — 설명"과 표 첫 칸 "| A, B |"에서 구성표에 없는 장비 이름을 뺀다(모두 없으면 그 절·줄째로)
  function trimHosts(t, all, on) {
    const out = []; let fence = false, cut = 0;
    for (const l of t.split('\n')) {
      if (/^\s*```/.test(l)) fence = !fence;
      const m = !fence && (/^(#{3,6} )(.+?)((?: — | \(|  \[).*)?$/.exec(l) || /^(\| )([^|]+?)( \|.*)$/.exec(l));
      if (m && m[1][0] === '#' && cut && m[1].length <= cut) cut = 0;
      if (cut) continue;
      const names = m ? m[2].split(/, | · /) : [];
      if (!m || !names.every(n => all.has(n))) { out.push(l); continue; }
      const keep = names.filter(on);
      if (keep.length) out.push(m[1] + keep.join(', ') + (m[3] || '')); else if (m[1][0] === '#') cut = m[1].length;
    }
    return out.join('\n');
  }
  const solBase = (ex, no) => (ex.spec.base || []).some(b => Array.isArray(b) ? b[1] === no && cond(b[0], ex.has) : b === no);

  // ── 채점 줄의 판정식 ──
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\\/]/g, m => m === '/' ? '/' : '\\' + m);
  // "> 글" → 그 줄이 그대로 나와야 함. 짧거나 숫자뿐인 값은 줄 전체가 같아야 하고(1.1.1.1 ↔ 1.1.1.10), 긴 줄은 앞뒤에 다른 글자가 붙지 않으면 됨
  function expectRe(t) {
    const s = t.trim().split(/\s+/).map(reEsc).join('\\s+');
    return t.trim().length <= 24 || !/\s/.test(t.trim()) ? `^\\s*${s}\\s*$` : `(?<!\\S)${s}(?!\\S)`;
  }
  // 부분 하나의 채점스크립트 줄. dev·tx = 새 이름·주소로 바꾸는 함수
  function scriptLines(part, dev, tx) {
    const L = [];
    if (dev) L.push(`# 장비: ${dev}`);
    const sl = part.lines.filter(x => x.k === 'cmd').reduce((a, x) => a + [...x.t.matchAll(/\bsleep (\d+)/g)].reduce((b, m) => b + +m[1], 0), 0);
    const slow = part.lines.some(x => x.k === 'cmd' && /\bansible-playbook\b/.test(x.t)); // 플레이북은 몇 분 걸린다(기본 20초면 중간에 끊김)
    if (sl >= 5 || slow) L.push(`# 시간: ${Math.max(sl + 40, slow ? 600 : 0)}`);
    const byHand = part.lines.some(x => x.k === 'man' || x.k === 'note'); // 사람이 보는 부분에는 보기 출력도 적는다
    for (const x of part.lines) {
      const t = tx(x.t);
      if (x.k === 'ex') { if (byHand) L.push(`#   ${t}`); }
      else if (x.k === 'cmd') L.push(t); else if (x.k === 'man') L.push(`# 직접 입력: ${t}`); else if (x.k === 'note') L.push(`# 확인 방법: ${t}`);
      else if (x.k === 'out') L.push(`# 기대: ${expectRe(t)}`); else if (x.k === 're') L.push(`# 기대: ${t}`); else if (x.k === 'auto') L.push(`# 자동: ${t}`);
    }
    if (dev && !part.lines.some(x => x.k === 'cmd')) L.push('# (사람이 확인)');
    return L;
  }
  // 채점기준표 줄: 판정식은 빼고 사람이 보는 명령·출력·설명만
  function gradeBody(parts, devName, tx) {
    const b = [];
    parts.forEach(p => {
      if (p.dev) b.push({ dev: devName(p.dev) });
      for (const x of p.lines) { if (x.k === 're' || x.k === 'auto') continue; const t = tx(x.t); b.push(x.k === 'cmd' || x.k === 'man' ? { t, cmd: true } : { t: x.k === 'note' ? `(${t.replace(/^\((.*)\)$/, '$1')})` : t }); }
    });
    return b;
  }
  return { usable, verified, pick, resolve, solBody, solTitle, solBase, parseCheck, cond, closure, exam, itemsOf, hostSet, minutes, byIdOf, expectRe, scriptLines, gradeBody, shortId };
});
