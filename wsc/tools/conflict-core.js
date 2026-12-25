// 충돌 검사·안전 생성 — 기출 조각을 섞은 과제에서 "문제·토폴로지·채점이 서로 안 맞는" 경우를 걸러낸다 (Node·브라우저 겸용)
// 검사 항목(1~3과제):
//   1. 토폴로지 안에서 같은 IP를 두 장비가 씀 / 같은 장비 이름이 두 번 나옴
//   2. 채점스크립트가 쓰는 IP가 과제지·토폴로지 어디에도 없음 (학생이 알 수 없는 주소로 채점)
//   3. 채점스크립트의 "# 장비:"가 과제지·토폴로지 어디에도 없음
//   4. 모범답안이 같은 장비의 같은 파일을 두 번 씀 (뒤 설정이 앞 설정을 덮어씀)
// 통과하지 못하면 seed를 바꿔 다시 뽑는다(같은 입력 → 같은 결과). 전부 실패하면 충돌 과제를 내보내지 않는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WSCConflict = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const IP4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
  const SKIP_LINE = /OID|oid|snmp|PTR|arpa|extendedKeyUsage/; // 주소가 아닌 점 숫자(OID, 역방향 영역 이름)
  const pre24 = ip => ip.split('.').slice(0, 3).join('.');

  function check(pk) {
    const out = [], T = pk.topo;
    if (!T || !T.hosts) return out;
    const ips = new Set(), pre = new Set(), names = new Set(), seenIp = {}, seenName = {};
    T.hosts.forEach(h => {
      const k = h.name.toLowerCase();
      if (seenName[k]) out.push({ k: '호스트 이름 중복', msg: h.name });
      seenName[k] = 1; names.add(k);
      h.ifs.forEach(i => {
        ips.add(i.ip); pre.add(pre24(i.net.split('/')[0]));
        if (i.ip !== 'DHCP') { if (seenIp[i.ip] && seenIp[i.ip] !== h.name) out.push({ k: 'IP 중복', msg: `${i.ip} (${seenIp[i.ip]} / ${h.name})` }); seenIp[i.ip] = h.name; }
      });
    });
    (pk.taskMd.match(IP4) || []).forEach(ip => { ips.add(ip); pre.add(pre24(ip)); });
    const words = new Set(pk.taskMd.toLowerCase().match(/[a-z0-9][a-z0-9._-]*/g) || []);
    const known = x => { const l = x.toLowerCase(); return names.has(l) || words.has(l) || l.split(/[.\s()]+/).some(t => t && (names.has(t) || words.has(t))); };

    // 2. 채점스크립트의 IP
    const miss = new Set();
    pk.scriptTxt.split('\n').forEach(l => {
      if (SKIP_LINE.test(l) || /^#\s*기대/.test(l)) return;
      for (const ip of l.match(IP4) || []) {
        const p = ip.split('.').map(Number);
        if (p.some(x => x > 255) || p[0] < 10 || p[0] === 127 || p[0] === 255 || ips.has(ip) || pre.has(pre24(ip))) continue;
        miss.add(ip);
      }
    });
    if (miss.size) out.push({ k: '채점이 과제지에 없는 IP를 씀', msg: [...miss].slice(0, 5).join(' ') });

    // 3. 채점 장비
    const dev = new Set();
    pk.scriptTxt.split('\n').forEach(l => { const m = l.match(/^# 장비:\s*(.+)$/); if (m) m[1].replace(/\([^)]*\)?/g, ' ').split(/[,/ ]+/).map(x => x.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')).forEach(x => x && /[A-Za-z]/.test(x) && dev.add(x)); }); // 괄호 설명·한글 설명어는 장비 이름이 아님
    const graders = new Set((pk.graders || []).map(x => x.toLowerCase())); // 채점용 장비(data/module_grading.json graders)는 과제지에 없어도 됨
    const md = [...dev].filter(x => !known(x) && !graders.has(x.toLowerCase()) && !/^(DHCP|없음|-)$/.test(x));
    if (md.length) out.push({ k: '채점 장비가 과제지에 없음', msg: md.slice(0, 5).join(', ') });

    // 4. 같은 장비·같은 파일 두 번
    let host = ''; const f = {};
    for (const ln of (pk.solutionMd || '').split('\n')) {
      const h = ln.match(/^#{3,6} (.+?)(?:\s+—|\s+\[|$)/); if (h) { host = h[1].trim(); continue; }
      const m = ln.match(/^`(\/[^`\s]+)`\s*$/);
      if (m) { const k = host + '|' + m[1]; if (f[k]) out.push({ k: '같은 파일을 두 번 작성', msg: `${host} ${m[1]}` }); f[k] = 1; }
    }
    return out;
  }

  // 충돌이 없는 과제가 나올 때까지 seed를 바꿔 다시 뽑는다. 첫 시도가 사용자가 준 seed.
  // popts = buildPackage 옵션(vmCount, fixedIp)
  // 반환 res.seed = 실제 쓴 seed (그 seed를 직접 넣으면 같은 과제가 바로 나온다), res.requestedSeed = 처음 요청한 seed
  function generateSafe(G, P, modules, opts, pkgData, maxTries, popts) {
    const base = opts.seed != null && opts.seed !== '' ? G.seedOf(opts.seed) : Math.floor(Math.random() * 1e6);
    const N = maxTries || 80;
    // 3과제: 두 기출을 섞으면 라우터·스위치가 기출 최대(hosts.json)보다 많아질 때가 있다(150개 중 46개) → 12번까지 다시 뽑아 보고, 없으면 처음 것을 쓴다(충돌은 아님). 반환 big = 장비가 많아 다시 뽑았는지
    const HD = (pkgData && pkgData.hosts) || {}, devMax = +opts.section === 3 ? Math.max(0, ...Object.keys(HD).filter(t => t.endsWith('-3')).map(t => HD[t].length)) : 0, DEV_TRIES = 12;
    let best = null, big = null;
    for (let k = 0; k < N; k++) {
      const seed = k === 0 ? base : (base + k * 104729) % 100000000;
      const res = P.pick ? P.pick(modules, Object.assign({}, opts, { seed }), pkgData) : G.generate(modules, Object.assign({}, opts, { seed }));
      res.requestedSeed = base;
      if (+res.section === 4) return { res, pk: P.buildPackage(res, pkgData, popts), tries: 1, issues: [], ok: true };
      let pk, issues;
      try { pk = P.buildPackage(res, pkgData, popts); issues = check(pk); }
      catch (e) { issues = [{ k: '생성 오류', msg: e.message }]; pk = null; }
      if (!issues.length) {
        const o = { res, pk, tries: k + 1, issues, ok: true, big: !!big };
        if (!devMax || pk.topo.hosts.length <= devMax) return o;
        if (!big) big = o;
      }
      if (big && k + 1 >= DEV_TRIES) return big;
      if (!issues.length) continue;
      if (!best || issues.length < best.issues.length) best = { res, pk, tries: k + 1, issues, ok: false };
    }
    if (big) return big;
    best.tries = N; return best;
  }
  return { check, generateSafe };
});
