// 2027 WSC 랜덤 조합 → 출제 패키지(과제지·채점기준표·채점스크립트·토폴로지) 생성 — Node·브라우저 겸용
// 입력: gen-core.generate() 결과 + data/grading.json + data/hosts.json + 4과제 원본 토폴로지 그림(data URI)
// 규칙(CLAUDE.md "출제 변경 범위"): 요구사항 문구·채점 명령은 원문 그대로, 바꾸는 것은 IP 대역(+그에 따른 주소 값)과 토폴로지 배치.
//  - 1~3과제: 기존 토폴로지를 따르지 않고 새 주소 계획 + 여러 기출 호스트를 합친 구성도(SVG)를 새로 그린다.
//  - 4과제: 기준 기출(모듈을 가장 많이 가져온 과제)의 원본 토폴로지 그림을 쓴다(주소는 원본 그대로).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./gen-core'), require('./spec-core'), require('./net-core'));
  else root.WSCPkg = factory(root.WSCGen, root.WSCSpec, root.WSCNet);
})(typeof self !== 'undefined' ? self : this, function (G, SPEC, NET) {
  'use strict';
  const TIME = { 1: '4시간', 2: '4시간', 3: '4시간', 4: '2시간' };
  const STEP = { 1: 0.5, 2: 0.5, 3: 0.5, 4: 0.1 };
  const KOR = '가나다라마바사아자차카타파하'.split('');
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fix2 = n => (Math.round(n * 100) / 100).toFixed(2);

  // ───────────── 1. 채점 항목 ↔ 모듈 연결 ─────────────
  const HINTS = [
    ['DNS', /DNS|도메인 ?(구성|쿼리|레코드|조회)|DNSSEC|RNDC|TSIG|Split|Chain of Trust|이름 해석|역방향|전달자|\bzone\b|존 /i], // \b: "Timezone"에 걸리지 않게
    ['디렉터리·인증', /Active Directory|AD DS|AD ?FS|ADFS|Federation|페더레이션|LDAP|Samba4? ?AD|도메인 ?(컨트롤러|개체|서비스|가입|사용자|로그온)|GSSAPI|Kerberos|RADIUS|AAA|사용자 인증|ldaps/i],
    ['인증기관(PKI)', /인증 ?기관|인증서|\bCA\b|PKI|OCSP|CES|CEP/i],
    ['VPN', /VPN|IPsec|IKE|OpenVPN|WireGuard|GRE|Tunnel|터널|DMVPN|FlexVPN|AnyConnect/i],
    ['메일', /메일|Mail|SMTP|IMAP/i],
    ['이중화·HA', /이중화|HSRP|VRRP|GLBP|고가용성|Redundancy|Failover/i], // "L3 이중화"가 L3 때문에 라우팅으로 가지 않게
  ];
  // 모듈 표 칸 글자(장비 이름·주소가 표 안에만 있는 경우가 많다)
  const tableText = p => Object.values(p.tables || {}).flatMap(t => (t.rows || []).flat().filter(Boolean).map(c => c.t)).join('\n');
  function itemCat(it) {
    const s = `${it.group || ''} ${it.title || ''}`;
    for (const [n, re] of HINTS) if (re.test(it.title || '')) return n;
    for (const [n, re] of G.CATS) if (re.test(it.title || '')) return n;
    for (const [n, re] of HINTS) if (re.test(s)) return n;
    for (const [n, re] of G.CATS) if (re.test(s)) return n;
    return '기타';
  }
  // 분류별 채점 명령 키워드(채점 항목 제목만으로 연결이 안 될 때)
  const CMD_HINT = {
    DHCP: /ipconfig \/(release|renew)|ip dhcp|dhcpv6|kea-|dhclient/,
    NTP: /\bntp\b|timedatectl|chronyc|w32tm/,
    '원격관리': /show ip ssh|\bssh (-|\w+@)|sshd/,
    '파일·스토리지': /\bftp\b|smbclient|showmount|Get-SmbShare/,
    DNS: /nslookup|\bdig\b|Resolve-DnsName|rndc/,
    '디렉터리·인증': /Get-AD\w+|ldapsearch|dcdiag|realm list|klist/,
    '인증기관(PKI)': /certutil|openssl x509|crypto pki/,
    '웹': /curl|wget|Invoke-WebRequest/,
    '메일': /swaks|telnet \S+ 25|mail -s|doveadm/,
    'NAT': /ip nat translations|show nat|xlate/,
    '이중화·HA': /show standby|show vrrp|show glbp|redundancy/,
    '모니터링·로깅': /snmpwalk|snmpget|logger|syslog|flow/,
    '방화벽·보안': /access-list|show ip access|show run | (i|s|include|section) access|nft list|iptables -[LS]|Get-NetFirewallRule/,
  };
  const STOPW = new Set('서비스 구성 확인 테스트 설정 검증 동작 항목 채점 기본 and the 및 구축 관리 인증 네트워크 내부 외부'.split(' '));
  const toks = s => ((s || '').toLowerCase().match(/[a-z][a-z0-9.+-]{1,}|[가-힣]{2,}/g) || []).filter(w => !STOPW.has(w));

  function mapGrading(picks, grading, hostsDB, links, shared, exact) {
    const res = picks.map(() => []);
    const byTask = {};
    picks.forEach((p, i) => (byTask[p.task] = byTask[p.task] || []).push(i));
    for (const [task, all] of Object.entries(byTask)) {
      const g0 = grading[task]; if (!g0) continue;
      // 수동 고정(data/module_grading.json exact): 그 모듈은 적힌 번호만 갖고, 적힌 번호는 같은 기출의 다른 모듈에 자동 연결하지 않는다
      const fixed = new Set(Object.entries(exact || {}).filter(([id]) => id.startsWith(task + '-')).flatMap(([, ns]) => ns));
      const idxs = all.filter(i => !(exact || {})[picks[i].id]);
      for (const i of all) if ((exact || {})[picks[i].id]) res[i].push(...exact[picks[i].id].map(n => g0.items.find(x => x.no === n)).filter(Boolean));
      const g = Object.assign({}, g0, { items: g0.items.filter(it => !fixed.has(it.no)) });
      const gItems = (g.items || []).filter(it => !it.extra); // 추가 작성 항목(grading_fill.js)은 수동 연결로만
      // 연결 조건: 분류가 같거나, 채점 항목 제목 단어가 모듈 제목에 있음. 본문 언급(영문 기술명)은 동점 깨기용
      for (const it of gItems) {
        const ic = itemCat(it), it_t = toks(`${it.group} ${it.title}`), it_title = toks(it.title);
        let best = -1, bs = 0;
        for (const i of idxs) {
          const p = picks[i];
          const pt = new Set(toks(`${p.title} ${p.host || ''}`)); const body = `${p.text || ''}\n${tableText(p)}`.toLowerCase();
          const catOk = p.cat === ic, over = it_title.filter(w => pt.has(w)).length;
          if (!catOk && !over) continue;
          let s = (catOk ? 2 : 0) + over * 2, ment = 0;
          for (const w of it_t) if (!pt.has(w) && body.includes(w) && (/^[a-z]/.test(w) ? w.length >= 3 : w.length >= 2)) { s += 0.5; ment++; }
          if (!over && !ment && it_t.some(w => /^[a-z]/.test(w) && w.length >= 3)) continue; // 분류만 같고 기술명이 본문에 없으면 다른 모듈 몫
          if (it.host && p.host && it.host.toLowerCase().includes(p.host.toLowerCase().split('.')[0])) s += 1;
          if (s > bs) { bs = s; best = i; }
        }
        if (best >= 0 && bs >= 2) res[best].push(it);
      }
      // 아직 채점 항목이 없는 모듈: 제목이 포괄적인 항목("네트워크 서비스", "보안 서비스")을 채점 명령의 기술 키워드로 찾는다(항목 하나는 한 모듈에만)
      const taken = new Set(idxs.flatMap(i => res[i]));
      const want = new Map(); // 포괄 항목 → 그 항목을 원하는 모듈들
      for (const i of idxs) {
        if (res[i].length) continue;
        const re = CMD_HINT[picks[i].cat]; if (!re) continue;
        let best = null, bs = 0;
        for (const it of gItems) {
          if (taken.has(it)) continue;
          const tt = toks(it.title); if (tt.length > 1 || tt.some(w => /^[a-z]/.test(w))) continue; // 포괄 제목만("ASA NAT overload" 같은 구체 항목은 제외)
          const n = (`${(it.cmds || []).join('\n')}\n${it.detail || ''}`.match(new RegExp(re.source, 'gi')) || []).length;
          if (n > bs) { bs = n; best = it; }
        }
        if (best && bs >= 2) { if (!want.has(best)) want.set(best, []); want.get(best).push(i); }
      }
      // 한 항목을 여러 모듈이 원하면(예: "네트워크 서비스" = NTP + DHCP) 장비 블록 단위로 나눠 각자 맞는 블록만 갖는다
      const devSet = new Set(((hostsDB || {})[task] || []).map(h => h.name.toLowerCase()));
      for (const [it, list] of want) {
        if (list.length === 1) { res[list[0]].push(it); continue; }
        const lines = String(it.detail || '').split('\n'), blocks = [[]];
        for (const l of lines) { if (devSet.has(l.trim().toLowerCase()) && blocks[blocks.length - 1].length) blocks.push([]); blocks[blocks.length - 1].push(l); }
        list.forEach((i, k) => {
          const re = new RegExp(CMD_HINT[picks[i].cat].source, 'i');
          const own = blocks.filter(b => re.test(b.join('\n')) || !list.some(j => new RegExp(CMD_HINT[picks[j].cat].source, 'i').test(b.join('\n'))));
          res[i].push(Object.assign({}, it, { detail: own.map(b => b.join('\n')).join('\n'), cmds: (it.cmds || []).filter(c => re.test(c)), pts: (it.pts || 1) / list.length, part: `${k + 1}/${list.length}`, title: `${it.title} — ${picks[i].cat}`,
            host: (own.map(b => b[0].trim()).find(n => devSet.has(n.toLowerCase())) || '') }));
        });
      }
      // 그래도 채점 항목이 없는 모듈: 원본 채점지가 여러 요구사항을 한 항목으로 묶은 경우(예: "보안 서비스" = SSH + ACL,
      //   "내부 네트워크 앱 서비스" = RemoteApps) → 모듈 본문의 기술 키워드·장비 이름이 채점 명령/내용에 가장 많이 나오는 항목을 붙인다.
      //   그 항목이 이 패키지에서 아직 안 쓰였으면 통째로, 다른 모듈이 가졌으면 키워드가 맞는 명령 줄만 떼어 "원본 N번 일부"로 붙인다
      const usedNow = new Set(idxs.flatMap(i => res[i]).map(it => it.no));
      // 수동 연결표(data/grading_links.json → grading.json links): 원본 채점지가 여러 요구사항을 한 항목으로 묶은 경우·추가 작성 항목.
      //   그 항목이 이 패키지에서 아직 안 쓰였으면 통째로, 다른 요구사항이 가졌으면 이 요구사항 분류의 명령 줄(없으면 전체)을 떼어 "원본 N번 일부"로
      for (const i of idxs) {
        const nos = res[i].length ? null : (g.links || {})[String(picks[i].title).trim()];
        if (!nos) continue;
        const p = picks[i], hint = CMD_HINT[p.cat];
        for (const n of nos) {
          const it = (g.items || []).find(x => x.no === n); if (!it) continue;
          if (!usedNow.has(n)) { res[i].push(it); usedNow.add(n); continue; }
          const part = hint ? (it.cmds || []).filter(c => !/^##/.test(c) && hint.test(c)) : [];
          res[i].push(Object.assign({}, it, { cmds: part.length ? part : (it.cmds || []), pts: (it.pts || 1) / 2, title: `${p.title} (원본 ${n}번 '${it.title}' 일부)`, part: 'shared' }));
        }
      }
      for (const i of idxs) {
        if (res[i].length) continue;
        const p = picks[i];
        if (p.cat === '기타') continue; // 주의 사항·표 같은 비요구사항 블록
        const kwOf = s => [...new Set(toks(s).filter(w => /^[a-z]/.test(w) ? w.length >= 3 : w.length >= 2))];
        const kw = kwOf(`${p.title} ${p.text || ''} ${tableText(p)}`), kwT = kwOf(`${p.title} ${p.host || ''}`);
        const hostsIn = ((hostsDB || {})[task] || []).map(h => h.name).filter(n => nameRe(n).test(`${p.title}\n${p.host || ''}`));
        let best = null, bs = 0;
        for (const it of gItems) {
          const hay = `${it.group} ${it.title}\n${it.detail || ''}\n${(it.cmds || []).join('\n')}`.toLowerCase();
          const tOver = toks(p.title).filter(w => toks(it.title).includes(w)).length; // 그룹 이름("Part 2. Public Internet")은 빼고 제목만
          const kwN = kw.filter(w => hay.includes(w)).length, catOk = itemCat(it) === p.cat;
          const hostOk = hostsIn.some(n => (it.host || '').toLowerCase().includes(n.toLowerCase()) || nameRe(n).test(it.detail || ''));
          // 분류가 같거나, 제목 단어가 겹치거나, 모듈 장비가 그 항목 장비일 때만(예: "Public Internet용 DNS"가 "'Public' 공유" 항목에 붙지 않게 — 제목 겹침도 분류가 다르면 키워드 4개 이상)
          if (!catOk && !hostOk && !(tOver && kwN >= 3) && !(itemCat(it) === '기타' && kwN >= 2)) continue; // 포괄 제목 항목("내부 네트워크 앱 서비스")은 키워드 2개 이상이면
          let s = kwN + tOver * 2 + (catOk ? 2 : 0) + (hostOk ? 3 : 0);
          if (usedNow.has(it.no)) s -= 1; // 안 쓰인 항목을 먼저
          if (s > bs) { bs = s; best = it; }
        }
        if (!best || bs < 3) continue;
        if (!usedNow.has(best.no)) { res[i].push(best); usedNow.add(best.no); continue; }
        // 이미 다른 모듈이 가진 항목: 모듈 제목·장비 키워드가 들어간 명령 줄이 있을 때만 그 줄을 떼어 "일부"로
        const hint = CMD_HINT[p.cat], lineHit = c => (hint && hint.test(c)) || kwT.some(w => c.toLowerCase().includes(w)) || hostsIn.some(n => nameRe(n).test(c));
        const cmds = (best.cmds || []).filter(c => !/^##/.test(c) && lineHit(c));
        if (!cmds.length) continue;
        res[i].push(Object.assign({}, best, { cmds, pts: (best.pts || 1) / 2, title: `${p.title} (원본 ${best.no}번 '${best.title}' 일부)`, part: 'shared' }));
      }
    }
    // 그래도 비어 있으면 수동 연결표(data/module_grading.json). 이미 다른 모듈이 가진 항목이면 '함께 채점'으로 표시
    picks.forEach((p, i) => {
      if (res[i].length || !(links || {})[p.id]) return;
      const items = links[p.id].map(n => ((grading[p.task] || {}).items || []).find(x => x.no === n)).filter(Boolean);
      const owner = it => picks.findIndex((q, j) => q.task === p.task && res[j].some(x => x.no === it.no));
      const free = items.filter(it => owner(it) < 0);
      if (free.length) res[i].push(...free);
      else if (items.length && shared) shared[i] = items.map(it => ({ pick: owner(it), no: it.no }));
    });
    return res.map(list => list.sort((a, b) => a.no - b.no));
  }

  // 배점: 원본 배점 비율을 유지하며 섹션 합계에 맞춤(STEP 단위)
  function allocate(raws, total, step) {
    const sum = raws.reduce((a, b) => a + b, 0) || 1;
    const scaled = raws.map(r => r * total / sum);
    const out = scaled.map(v => Math.max(step, Math.round(v / step) * step));
    let diff = Math.round((total - out.reduce((a, b) => a + b, 0)) / step);
    let guard = 1000;
    while (diff !== 0 && guard--) {
      let bi = -1, be = -Infinity;
      out.forEach((v, i) => { const e = diff > 0 ? scaled[i] - v : v - scaled[i]; if ((diff > 0 || v - step >= step - 1e-9) && e > be) { be = e; bi = i; } });
      if (bi < 0) break;
      out[bi] += diff > 0 ? step : -step; diff += diff > 0 ? -1 : 1;
    }
    return out.map(v => Math.round(v * 100) / 100);
  }

  // ───────────── 2. IP 대역 변형 ─────────────
  const IPV4 = /(?<![\d.])(?!2\.5\.29\.)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d]|\.\d|\.in-addr)/g; // 뒤에 .숫자가 더 붙으면 OID(1.3.6.1...)라 제외. 2.5.29.x = 인증서 확장 OID, .in-addr.arpa = 역방향 이름(아래 ARPA·remapSpec이 바꿈)
  const ARPA = /(?<![\d.])(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?\.in-addr\.arpa/gi;
  const IPV6 = /(?<![0-9a-f:])(2001|fd[0-9a-f]{2}|fc[0-9a-f]{2}):([0-9a-f]{1,4}):([0-9a-f]{1,4})(?=:)/gi;
  const special = a => a === 0 || a === 127 || a === 255 || a >= 224 || a === 169;
  const isPriv = (a, b) => a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  const PUB_A = [11, 14, 21, 27, 31, 39, 45, 58, 61, 77, 81, 91, 101, 112, 121, 133, 151, 163, 175, 181, 193, 201, 211, 221];

  // 고정 대역(생성기 "IP 대역 고정", 기본): 기출 대역을 나온 순서대로 아래 목록에 붙인다 → seed가 달라도 같은 주소 체계
  const FIX_PRIV = ['10.10', '10.20', '10.30', '10.40', '10.50', '10.60', '10.70', '10.80', '10.90', '172.20', '172.21', '172.22', '172.23', '172.24', '172.25'];
  const FIX_PUB = ['211.100', '211.110', '211.120', '211.130', '211.140', '211.150', '211.160', '211.170', '211.180', '211.190'];
  const FIX_BACKBONE = [200, 200, 200]; // 여러 기출 구역을 잇는 INTERNET 구간 200.200.200.0/24
  function fixedNext(R, priv) {
    const used = new Set(Object.values(R.map)), L = priv ? FIX_PRIV : FIX_PUB;
    let c = L.find(x => !used.has(x)); for (let k = 0; !c; k++) { const x = priv ? `10.${100 + k}` : `212.${10 + k}`; if (!used.has(x)) c = x; }
    return c;
  }
  function fixedRemap(groupsByTask, v6ByTask) {
    const R = { map: {}, v6: {}, exact: {}, fixed: true };
    for (const [task, groups] of Object.entries(groupsByTask)) for (const g of groups) { const [a, b] = g.split('.').map(Number); R.map[`${task}|${g}`] = fixedNext(R, isPriv(a, b)); }
    for (const [task, list] of Object.entries(v6ByTask)) for (const x of list) fixedV6(R, task, x);
    return R;
  }
  function fixedV6(R, task, x) { const k = Object.keys(R.v6).length + 1; R.v6[`${task}|${x.toLowerCase()}`] = /^(fd|fc)/i.test(x) ? `fd00:${k * 10}:0` : `2001:db8:${k * 10}`; }
  function makeRemap(r, groupsByTask, v6ByTask, fixed) {
    if (fixed) return fixedRemap(groupsByTask, v6ByTask);
    const map = {}, used = new Set(), v6 = {}, v6used = new Set();
    let usedLan192 = false;
    for (const [task, groups] of Object.entries(groupsByTask)) {
      for (const g of groups) {
        const [a, b] = g.split('.').map(Number);
        let ng = null;
        for (let t = 0; t < 200 && !ng; t++) {
          let cand;
          if (isPriv(a, b)) {
            const k = r();
            if (k < 0.15 && !usedLan192) { cand = '192.168'; }
            else if (k < 0.45) cand = `172.${16 + Math.floor(r() * 16)}`;
            else cand = `10.${2 + Math.floor(r() * 248)}`;
          } else cand = `${PUB_A[Math.floor(r() * PUB_A.length)]}.${1 + Math.floor(r() * 250)}`;
          if (cand !== g && !used.has(cand)) { ng = cand; if (cand === '192.168') usedLan192 = true; }
        }
        used.add(ng); map[`${task}|${g}`] = ng;
      }
    }
    for (const [task, list] of Object.entries(v6ByTask)) for (const k of list) {
      let n;
      do {
        const h = () => Math.floor(r() * 0xffff).toString(16).padStart(4, '0');
        n = /^2001:db8$/i.test(k.split(':').slice(0, 2).join(':')) ? `2001:db8:${h()}` : /^(fd|fc)/i.test(k) ? `fd${h().slice(2)}:${h()}:${h()}` : `2001:db8:${h()}`;
      } while (v6used.has(n));
      v6used.add(n); v6[`${task}|${k.toLowerCase()}`] = n;
    }
    return { map, v6, exact: {} };
  }
  function scanGroups(text, set, v6set) {
    String(text || '').replace(IPV4, (m, a, b) => { if (!special(+a) && +a <= 255 && +b <= 255) set.add(`${+a}.${+b}`); return m; });
    String(text || '').replace(ARPA, (m, x, y, z) => { const o = z != null ? [z, y, x] : [y, x]; if (!special(+o[0])) set.add(`${+o[0]}.${+o[1]}`); return m; });
    String(text || '').replace(IPV6, (m, a, b, c) => { v6set.add(`${a}:${b}:${c}`.toLowerCase()); return m; });
  }
  // 연결표 과제의 채점 글에만 나오는 주소 모양: IPv6 역방향 이름(니블), 네 자리 역방향 이름, 정규식 안의 "10.0.0.(" 와 "10\.0\.0\.1" — 나머지는 remapText가 바꾼다
  function remapSpec(R, task, text) {
    return text
      // 세 자리까지만 적은 정규식(10\.2\.4\.(…) 등)도 바꿈 — 안 바꾸면 주소를 바꿔 뽑은 과제에서 맞게 풀어도 X
      .replace(/(?<![\d.])(\d{1,3})\\\.(\d{1,3})\\\.(\d{1,3})(?!\d|\\?\.\d)/g, (m, a, b, c) => { const ng = R.map[`${task}|${+a}.${+b}`]; return ng ? `${ng}.${c}`.replace(/\./g, '\\.') : m; })
      .replace(/(?<![\d.])\d{1,3}(?:\\\.\d{1,3}){3}(?!\d)/g, m => remapText(R, task, m.replace(/\\/g, '')).replace(/\./g, '\\.'))
      .replace(/(?<![0-9a-f.])((?:[0-9a-f]\.){12,32})ip6\.arpa/gi, (m, n) => {
        const hex = n.split('.').filter(Boolean).reverse(), key = [0, 4, 8].map(i => parseInt(hex.slice(i, i + 4).join(''), 16).toString(16)).join(':');
        const v = R.v6[`${task}|${key}`]; if (!v) return m;
        return v.split(':').map(x => x.padStart(4, '0')).join('').split('').concat(hex.slice(12)).reverse().join('.') + '.ip6.arpa';
      })
      .replace(/(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.in-addr\.arpa/gi, (m, d, c, b, a) => { const ng = R.map[`${task}|${+a}.${+b}`]; if (!ng) return m; const [na, nb] = ng.split('.'); return `${d}.${c}.${nb}.${na}.in-addr.arpa`; })
      .replace(/(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(?=[\\[(*?])/g, (m, a, b, c) => { const ng = R.map[`${task}|${+a}.${+b}`]; return ng ? `${ng}.${c}.` : m; });
  }
  function remapText(R, task, text) {
    if (!R || text == null) return text;
    if (R.spec) text = remapSpec(R, task, String(text));
    return String(text)
      // 끝자리를 글자로 적은 주소(10.0.255.x · 172.16.x)와 주소로 지은 파일 이름(10.1.10.zone)
      .replace(/(?<![\d.])(\d{1,3})\.(\d{1,3})\.(?=(?:\d{1,3}\.)?(?:[xX]\b|zone\b))/g, (m, a, b) => { const ng = R.map[`${task}|${+a}.${+b}`]; return ng ? `${ng}.` : m; })
      .replace(ARPA, (m, x, y, z) => {
        if (z != null) { const ng = R.map[`${task}|${+z}.${+y}`]; if (!ng) return m; const [na, nb] = ng.split('.'); return `${x}.${nb}.${na}.in-addr.arpa`; }
        const ng = R.map[`${task}|${+y}.${+x}`]; if (!ng) return m; const [na, nb] = ng.split('.'); return `${nb}.${na}.in-addr.arpa`;
      })
      .replace(IPV4, (m, a, b, c, d) => {
        if (R.spec && +a === 192 && +b === 168 && +c === 122) return m; // libvirt 기본 망(virbr0)은 과제 주소가 아니다
        const ex = R.exact[`${task}|${+a}.${+b}.${+c}.${+d}`]; if (ex) return ex;
        const ng = R.map[`${task}|${+a}.${+b}`]; return ng ? `${ng}.${c}.${d}` : m;
      })
      // 채점 명령의 앞부분 주소("| i 10.10.", Select-String "10.10.101")도 이미 아는 대역이면 바꾼다
      .replace(/(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3}(?![\d.])|(?![\d]))/g, (m, a, b, c) => { const ng = R.map[`${task}|${+a}.${+b}`]; return ng ? `${ng}.${c}` : m; })
      .replace(IPV6, (m, a, b, c) => R.v6[`${task}|${`${a}:${b}:${c}`.toLowerCase()}`] || m);
  }

  // ───────────── 3. 토폴로지 ─────────────
  const ip2n = ip => ip.split('.').reduce((n, o) => n * 256 + +o, 0);
  const n2ip = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');
  function netOf(ipLen) {
    const [ip, l] = ipLen.split('/'); const len = l ? +l : 24;
    const n = ip2n(ip), size = 2 ** (32 - len);
    return { ip, len, net: n2ip(Math.floor(n / size) * size) + '/' + len };
  }
  const nameRe = n => new RegExp(`(^|[^A-Za-z0-9-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'i');

  // 경계 후보 동률(라우터·방화벽이 원래 구성에서 같은 바깥 경계)일 때 라우터를 고를지
  const FLIP_TIE = true;
  // 원래 구성에서 라우터가 방화벽보다 인터넷 쪽에 있으면(router-outer, 예: 2022-3 PUBLIC-R·2024-3 PUB-R1) 그 라우터에 백본을 붙인다
  //  — 방화벽(안쪽 장비)에 붙이면 기출 구조와 달라짐
  const OUTER_ROUTER = true;
  function buildTopology(picks, mapped, hostsDB, tx, r, only, fixed, exact, allHosts) { // exact: 장비 목록이 이미 정해진 과제(연결표) — 그 장비를 모두, 인터페이스도 모두 그린다
    const tasks = [...new Set(picks.map(p => p.task))];
    const all = [];
    for (const task of tasks) {
      const H = hostsDB[task] || [];
      const texts = tx(task, picks.map((p, i) => p.task === task ? [p.title, p.host, p.text, tableText(p), ...mapped[i].map(it => `${it.host} ${it.detail}`)].join('\n') : '').join('\n'));
      for (const h of H) {
        const ref = exact || nameRe(h.name).test(texts) || (h.fqdn && texts.toLowerCase().includes(h.fqdn.toLowerCase()));
        const infra = /router|firewall|isp/.test(h.role);
        const l2 = !!(h.uplink && h.uplink.length); // IP 구간 없이 다른 장비에 매달린 L2 스위치(hosts.manual uplink)
        if (!ref && !infra && !l2) continue;
        all.push({ task, ref, name: h.name, role: h.role, note: h.note || '', os: h.os || '',
          ip4: l2 ? [] : (h.ip4 || []).map(x => tx(task, x)), ip6: (h.ip6 || []).map(x => tx(task, x)),
          mgmt: (h.mgmt || []).map(x => tx(task, x)), uplink: h.uplink || [], via: h.via || '', l2,
          dhcp: !!h.dhcp, lan: h.lan ? tx(task, h.lan) : '', merged: !!h.merged, nested: h.nested || '', ...(exact ? { oname: h.oname, notes: h.notes } : {}) });
      }
    }
    // L2 스위치는 참조됐거나, 남은 끝 장비가 그 스위치에 붙어(via) 있을 때만 남긴다(아래에서 다시 확인)
    const l2keep = (list) => {
      const names = new Set(list.filter(h => !h.l2).map(h => h.name.toLowerCase()));
      let cur = list.filter(h => h.l2), ok = new Set();
      for (let k = 0; k < 4; k++) { // 스위치끼리 이어진 경우(uplink가 다른 L2 스위치)를 위해 몇 번 반복
        for (const h of cur) if (h.uplink.some(u => names.has(u.toLowerCase()) || ok.has(u.toLowerCase()))) ok.add(h.name.toLowerCase());
      }
      const viaUsed = new Set(list.filter(h => !h.l2 && h.via).map(h => h.via.toLowerCase()));
      return list.filter(h => !h.l2 || (ok.has(h.name.toLowerCase()) && (h.ref || viaUsed.has(h.name.toLowerCase()))));
    };
    // 연결 안 된 기반 장비(참조 호스트와 같은 구간이 없는 라우터)는 빼되, 섬끼리 잇는 ISP/방화벽은 남긴다
    const refNets = new Set(all.filter(h => h.ref).flatMap(h => h.ip4.map(x => netOf(x).net)));
    let hosts = all.filter(h => h.l2 || h.ref || h.role === 'isp' || h.ip4.some(x => refNets.has(netOf(x).net)));
    // 같은 이름 = 같은 장비로 합침
    const merged = [];
    hosts = hosts.filter(h => !h.merged).concat(hosts.filter(h => h.merged)); // VM 수 지정으로 합친 장비는 원래 장비 속성(역할·이름)을 따른다
    const ipOnly = x => x.split('/')[0];
    for (const h of hosts) {
      const m = merged.find(x => x.name.toLowerCase() === h.name.toLowerCase());
      if (m) { m.ip4.push(...h.ip4.filter((x, k) => !m.ip4.some(y => ipOnly(y) === ipOnly(x)) && h.ip4.findIndex(y => ipOnly(y) === ipOnly(x)) === k)); m.ip6.push(...h.ip6); m.src.push(h.task); m.dhcp = m.dhcp || h.dhcp; m.lan = m.lan || h.lan; }
      else merged.push(Object.assign({}, h, { src: [h.task], ip4: h.ip4.filter((x, k) => h.ip4.findIndex(y => ipOnly(y) === ipOnly(x)) === k), ip6: h.ip6.slice() }));
    }
    hosts = merged;
    // 장비를 직접 고른 경우(pick_package.js --hosts): 그 장비만 남긴다
    if (only && only.length) { const keepN = new Set(only.map(s => s.toLowerCase())); hosts = hosts.filter(h => keepN.has(h.name.toLowerCase())); }
    // 구성원이 1개뿐인 구간(다른 장비와 안 이어지는 인터페이스)은 그림에서 뺀다
    const cnt = {};
    for (const h of hosts) for (const x of h.ip4) { const n = netOf(x).net; cnt[n] = (cnt[n] || 0) + 1; }
    if (!exact) for (const h of hosts) if (h.ip4.length > 1) { const keep = h.ip4.filter(x => cnt[netOf(x).net] > 1 || hosts.some(o => o !== h && o.lan && netOf(o.lan + '/' + netOf(x).len).net === netOf(x).net)); h.ip4 = keep.length ? keep : h.ip4.slice(0, 1); }
    hosts = l2keep(hosts.filter(h => h.l2 || h.ref || h.ip4.some(x => cnt[netOf(x).net] > 1)));
    const present = new Set(hosts.map(h => h.name.toLowerCase()));
    for (const h of hosts) {
      if (h.l2) h.uplink = h.uplink.filter(u => present.has(u.toLowerCase())).map(u => hosts.find(o => o.name.toLowerCase() === u.toLowerCase()).name);
      if (h.via && !present.has(h.via.toLowerCase())) h.via = '';
      else if (h.via) h.via = hosts.find(o => o.name.toLowerCase() === h.via.toLowerCase()).name;
      h.mgmtIfs = (h.mgmt || []).map(x => { const o = netOf(x); return { ip: o.ip, len: o.len, net: o.net }; });
    }
    const links = hosts.filter(h => h.l2).flatMap(h => h.uplink.map(u => [h.name, u]));
    // 구간
    const segs = new Map();
    const seg = (net) => { if (!segs.has(net)) { const [a, b] = net.split('.').map(Number); segs.set(net, { net, pub: !isPriv(a, b), members: [] }); } return segs.get(net); };
    for (const h of hosts) {
      h.ifs = h.ip4.map(x => { const o = netOf(x); seg(o.net).members.push(h.name); return { ip: o.ip, len: o.len, net: o.net }; });
      if (!h.ifs.length && h.dhcp && h.lan) {
        const pre = h.lan.split('.').slice(0, 3).join('.') + '.';
        // lan 주소를 실제로 포함하는 구간(예: 192.168.0.32 → 192.168.0.32/27). 앞 세 자리만 보면 같은 /24의 /30 링크에 잘못 붙는다
        let s = [...segs.values()].find(x => !x.backbone && netOf(h.lan + '/' + x.net.split('/')[1]).net === x.net && +x.net.split('/')[1] <= 29);
        if (!s) s = seg(pre + '0/24');
        s.members.push(h.name); h.ifs = [{ ip: 'DHCP', len: +s.net.split('/')[1], net: s.net }];
      }
    }
    // 섬 연결 (union-find)
    const parent = {};
    const find = x => parent[x] === x ? x : (parent[x] = find(parent[x]));
    const uni = (a, b) => { parent[find(a)] = find(b); };
    for (const h of hosts) parent['h:' + h.name] = 'h:' + h.name;
    for (const s of segs.values()) parent['s:' + s.net] = 's:' + s.net;
    for (const h of hosts) for (const f of h.ifs) uni('h:' + h.name, 's:' + f.net);
    for (const [a, b] of links) uni('h:' + a, 'h:' + b);
    for (const h of hosts) if (h.via) uni('h:' + h.name, 'h:' + h.via);
    const comps = {};
    for (const h of hosts) if (h.ifs.length) (comps[find('h:' + h.name)] = comps[find('h:' + h.name)] || []).push(h);
    const groups = Object.values(comps);
    let backbone = null; const gwInfo = []; // gwInfo: 방화벽이 경계로 뽑힌 구역의 분류(측정·출처용)
    // 연결표 과제: 이을 경계 장비(라우터·방화벽·ISP)가 있는 구역이 둘 이상일 때만 INTERNET 구간을 만든다 — 나머지 구역은 따로 그린다
    //   배선이 정해진 과제(표의 net, 3과제)는 포트가 남지 않으므로 기출마다 따로 둔다
    if (exact === 'net' ? false : exact ? groups.filter(g => g.some(h => /^(isp|firewall|router)$/.test(h.role))).length > 1 : groups.length > 1) {
      const [a, b, c] = fixed ? FIX_BACKBONE : [PUB_A[Math.floor(r() * PUB_A.length)], 1 + Math.floor(r() * 250), Math.floor(r() * 250)];
      backbone = `${a}.${b}.${c}.0/24`;
      const bs = seg(backbone); bs.backbone = true;
      let k = 1;
      // 기출 원래 구성에서 인터넷 쪽 기준점(ISP 역할 장비, 없으면 공인 주소 장비)까지 장비 hop 수 — 경계 후보 비교용
      const distMemo = {};
      const isPriv = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
      const edgeDist = (task) => {
        if (distMemo[task]) return distMemo[task];
        const H = (hostsDB[task] || []).filter(h => (h.ip4 || []).length), netsOf = h => h.ip4.map(x => netOf(x).net);
        // 기준점: ISP 역할 → 없으면 사설 주소(IPv4 사설·IPv6 ULA)가 전혀 없는 공인 장비(인터넷 쪽 라우터) → 그래도 없으면 공인 주소가 있는 장비
        const pureOuter = h => h.ip4.every(x => !isPriv(x)) && !(h.ip6 || []).some(x => /^f[cd]/i.test(x));
        let cur = H.filter(h => h.role === 'isp'); if (!cur.length) cur = H.filter(pureOuter); if (!cur.length) cur = H.filter(h => h.ip4.some(x => !isPriv(x)));
        const d = {}; cur.forEach(h => d[h.name] = 0);
        for (let lv = 0; cur.length; lv++) {
          const nets = new Set(cur.flatMap(netsOf));
          cur = H.filter(h => d[h.name] == null && netsOf(h).some(n => nets.has(n))); cur.forEach(h => d[h.name] = lv + 1);
        }
        return (distMemo[task] = d);
      };
      const distOf = h => { const v = edgeDist(h.task)[h.name]; return v == null ? Infinity : v; };
      for (const gr of groups) {
        const pr = { isp: 0, firewall: 1, router: 2 };
        // 투명(L2) 방화벽은 경로를 못 가지므로 경계 장비로 고르지 않는다
        const prOf = h => /투명|transparent/i.test(h.note || '') ? 5 : (pr[h.role] ?? 5);
        let gw = gr.slice().sort((x, y) => prOf(x) - prOf(y) || y.ifs.length - x.ifs.length)[0];
        // 방화벽이 뽑혔고 구역에 ISP가 없을 때: 원래 구성에서 라우터와 방화벽이 인터넷 쪽 기준점에서 같은 거리(둘 다 바깥 경계)면
        //  어느 쪽에 백본을 붙여도 기출 구조가 같으므로 라우터(일반 템플릿)로. 그 밖(방화벽만 경계·한쪽이 안쪽)은 그대로
        if (gw.role === 'firewall') {
          const rts = gr.filter(h => h.role === 'router'), fws = gr.filter(h => h.role === 'firewall' && prOf(h) !== 5);
          const dF = Math.min(...fws.map(distOf)), dR = rts.length ? Math.min(...rts.map(distOf)) : Infinity;
          const cls = !rts.length ? 'firewall-only' : !isFinite(dF) || !isFinite(dR) ? 'unknown' : dR === dF ? 'tie' : dR < dF ? 'router-outer' : 'firewall-outer';
          let pick = null;
          if ((cls === 'tie' && FLIP_TIE) || (cls === 'router-outer' && OUTER_ROUTER)) { pick = rts.filter(h => distOf(h) === dR).sort((x, y) => y.ifs.length - x.ifs.length)[0]; gw = pick; }
          gwInfo.push({ cls, firewall: fws.find(h => distOf(h) === dF) && fws.find(h => distOf(h) === dF).name, router: rts.length ? rts.sort((x, y) => distOf(x) - distOf(y))[0].name : '', dF, dR, picked: gw.name });
        }
        // 라우터·방화벽이 없는 섬(서버·PC만)은 주소를 새로 만들지 않고 그 구간을 INTERNET 구름 아래에 붙인다
        if (!(gw.role in pr)) { if (!exact) for (const h of gr) for (const f of h.ifs) { const s = segs.get(f.net); if (s) s.uplink = backbone; } continue; }
        const ip = `${a}.${b}.${c}.${k++}`;
        // zone = 이 경계 장비 뒤의 구역 대역(모범답안 구역 연결 절에서 다른 구역 장비가 이 대역으로 가는 경로를 만든다)
        gw.ifs.push({ ip, len: 24, net: backbone, extra: true, zone: [...new Set(gr.flatMap(h => h.ifs.map(f => f.net)))].filter(n => n && n !== backbone) }); bs.members.push(gw.name);
      }
    }
    // 라우터·방화벽이 없는 섬(서버·PC만)은 다른 장비와 통신할 길이 없어 '모든 장비' 요구(CA 배포 등)가 풀리지 않는다
    //   → 다른 묶음의 라우터(없으면 방화벽·ISP)가 그 대역에 인터페이스를 하나 더 갖는다. 주소는 원래 그 기출의 라우터 주소
    //   (답안에 이미 적힌 gateway 줄과 맞게), 없으면 끝에서부터 빈 주소. 1과제(리눅스)만 — 랩에서 확인한 범위
    const bridges = [];
    if (exact !== 'net' && groups.length > 1 && tasks.every(t => /-1$/.test(t))) {
      const rank = h => /투명|transparent/i.test(h.note || '') ? 9 : ({ router: 0, firewall: 1, isp: 2 }[h.role] ?? 9);
      const border = g => g.some(h => rank(h) < 9);
      const gws = groups.filter(border).flat().filter(h => rank(h) < 9).sort((x, y) => rank(x) - rank(y) || y.ifs.length - x.ifs.length);
      const num = ip => ip.split('.').reduce((a, b) => a * 256 + +b, 0), str = n => [24, 16, 8, 0].map(k => (n >>> k) & 255).join('.');
      for (const g of gws.length ? groups.filter(g => !border(g)) : []) {
        const first = g.find(h => h.ifs.some(f => f.ip !== 'DHCP'));
        if (!first) continue;
        const f = first.ifs.find(x => x.ip !== 'DHCP'), used = new Set(hosts.flatMap(h => h.ifs.map(x => x.ip)));
        const orig = ((allHosts && allHosts(first.task)) || hostsDB[first.task] || []).filter(h => /router|firewall|isp/.test(h.role)).flatMap(h => (h.ip4 || []).map(x => netOf(tx(first.task, x)))).find(o => o.net === f.net && !used.has(o.ip));
        let n = num(f.net.split('/')[0]) + 2 ** (32 - f.len) - 2; while (used.has(str(n))) n--;
        const gw = gws[0], ip = orig ? orig.ip : str(n);
        gw.ifs.push({ ip, len: f.len, net: f.net, extra: true });
        const sg = segs.get(f.net); sg.members.push(gw.name); delete sg.uplink;
        bridges.push({ gw: gw.name, ip, len: f.len, net: f.net, k: gw.ifs.length - 1, hosts: g.filter(h => h.ifs.some(x => x.net === f.net && x.ip !== 'DHCP')).map(h => h.name) });
      }
    }
    return { hosts, segs: [...segs.values()].filter(s => s.members.length), backbone, links, gwInfo, bridges, zones: groups.length };
  }

  // 기출 구역 연결: 경계 장비(INTERNET 구간 ★ 주소가 있는 장비)마다 자기 구역 내부망과 다른 구역으로 가는 경로
  function backboneZones(topo) {
    const bb = topo.backbone, byName = new Map(topo.hosts.map(h => [h.name, h]));
    const gws = topo.hosts.filter(h => (h.ifs || []).some(f => f.extra && f.net === bb));
    const zoneOf = gw => { // INTERNET 구간을 빼고 구간·L2 연결·via로 닿는 장비들의 IPv4 구간
      const seen = new Set([gw.name]), nets = new Set(), q = [gw];
      while (q.length) {
        const h = q.shift();
        for (const f of h.ifs || []) if (f.net !== bb && f.ip !== 'DHCP') { nets.add(f.net); for (const s of topo.segs) if (s.net === f.net) for (const m of s.members) if (!seen.has(m) && byName.has(m)) { seen.add(m); q.push(byName.get(m)); } }
        const nb = [...(topo.links || []).filter(([a, b]) => a === h.name || b === h.name).map(([a, b]) => a === h.name ? b : a), h.via, ...topo.hosts.filter(o => o.via === h.name).map(o => o.name)].filter(Boolean);
        for (const m of nb) if (!seen.has(m) && byName.has(m)) { seen.add(m); q.push(byName.get(m)); }
      }
      return [...nets].filter(n => n !== bb);
    };
    const zones = gws.map(gw => ({ gw, ip: gw.ifs.find(f => f.extra && f.net === bb).ip, nets: zoneOf(gw), k: gw.ifs.filter(f => !f.extra).length }));
    // 상대 구역 대역이 a.b.0.0/16 하나에 모여 있고 그 /16에 다른 구역 대역이 없으면 /16 하나로 묶는다
    const b16 = n => n.split('.').slice(0, 2).join('.') + '.0.0/16';
    zones.forEach(z => {
      z.routes = [];
      for (const o of zones) {
        if (o === z) continue;
        const own = o.nets.filter(n => !z.nets.includes(n)), others = zones.filter(x => x !== o).flatMap(x => x.nets);
        const done = new Set();
        for (const n of own) {
          const sup = b16(n), net = others.some(x => b16(x) === sup) ? n : sup;
          if (!done.has(net)) { done.add(net); z.routes.push({ net, via: o.ip, to: o.gw.name }); }
        }
      }
    });
    return zones;
  }
  const maskOf = len => [0, 1, 2, 3].map(i => { const b = Math.max(0, Math.min(8, len - i * 8)); return 256 - (1 << (8 - b)); }).join('.');
  // 인터페이스 이름: 기출솔루션 관례(Linux VMware ens33·ens37·ens38…, Windows Ethernet0·1…, IOS Gi0/N) — 기존 인터페이스 다음 번호
  function backboneConfig(z, sec) {
    const { gw, ip, routes, k } = z, ios = sec === 3 && !/^(server|client)$/.test(gw.role);
    const what = `INTERNET 구간 ${ip}/24${routes.length ? ', 경로 ' + routes.length + '개' : ''}`;
    const L = [`#### ${gw.name}`, '', `**${what}**`, ...(sec === 1 ? [] : [''])]; // 장비 제목이어야 랩 도구가 그 장비에서 실행한다(굵은 글씨면 '장비가 지정되지 않은 블록'으로 건너뜀 — 랩 2026-12-25)
    if (ios && gw.role === 'firewall') { // ASA
      const ifn = `GigabitEthernet0/${k}`;
      L.push('```', `interface ${ifn}`, ' nameif internet', ' security-level 0', ` ip address ${ip} 255.255.255.0`, ' no shutdown', ...routes.map(r => `route internet ${r.net.split('/')[0]} ${maskOf(+r.net.split('/')[1])} ${r.via}`), '```');
    } else if (ios) {
      const ifn = `GigabitEthernet0/${k}`;
      L.push('```', `interface ${ifn}`, ` ip address ${ip} 255.255.255.0`, ' no shutdown', ...routes.map(r => `ip route ${r.net.split('/')[0]} ${maskOf(+r.net.split('/')[1])} ${r.via}`), '```');
    } else if (sec === 2) { // Windows
      const ifn = `Ethernet${k}`;
      L.push('```powershell', `New-NetIPAddress -InterfaceAlias ${ifn} -IPAddress ${ip} -PrefixLength 24`, ...routes.map(r => `New-NetRoute -DestinationPrefix ${r.net} -InterfaceAlias ${ifn} -NextHop ${r.via}`), '```');
    } else { // Linux(Debian, ifupdown)
      const ifn = ['ens33', 'ens37', 'ens38', 'ens39', 'ens40', 'ens41'][k] || `ens${33 + k}`;
      const conf = ['', `auto ${ifn}`, `iface ${ifn} inet static`, `    address ${ip}/24`, ...routes.map(r => `    up ip route replace ${r.net} via ${r.via}`), ''].join('\\n');
      L.push('```bash', `printf '${conf}' >> /etc/network/interfaces`, `ifup ${ifn}`, '```');
    }
    if (routes.length) L.push('', `- 경로: ${routes.map(r => `${r.net} → ${r.via}(${r.to})`).join(', ')}`);
    return L;
  }

  // ── 구성도(기출 스타일): 구간별 색 둥근 상자(이름 - 네트워크 주소) 안에 서버·PC 아이콘, 라우터·방화벽은 아이콘,
  //    라우터 인터페이스에는 노란 번호 원(= 시스템 구성표의 주소 순서). 여러 기출을 잇는 구간은 INTERNET 구름.
  const INFRA = { isp: 1, firewall: 1, router: 1, switch: 1 };
  const ZONE_COL = ['#f4a7b9', '#f6b26b', '#93c47d', '#9fc5e8', '#b4a7d6', '#ffd966', '#a2c4c9', '#d5a6bd', '#b7b7b7'];
  const ICON = {
    router(x, y) {
      const a = (r, dx, dy) => { const ang = Math.atan2(dy, dx); const p = (d, o) => [x + Math.cos(ang) * d - Math.sin(ang) * o, y + Math.sin(ang) * d + Math.cos(ang) * o]; const pt = (...q) => q.map(v => v.toFixed(1)).join(','); const [t, b1, b2, s1, s2] = [p(r ? 17 : 4, 0), p(r ? 9 : 12, -5), p(r ? 9 : 12, 5), p(r ? 4 : 17, -1.8), p(r ? 4 : 17, 1.8)]; return `<polygon points="${pt(...t)} ${pt(...b1)} ${pt(...p(r ? 9 : 12, -1.8))} ${pt(...s1)} ${pt(...s2)} ${pt(...p(r ? 9 : 12, 1.8))} ${pt(...b2)}" fill="#1b6a8a"/>`; };
      return `<circle cx="${x}" cy="${y}" r="24" fill="#fff" stroke="#9db7c4" stroke-width="1.6"/>` + a(1, -1, -1) + a(1, 1, 1) + a(0, 1, -1) + a(0, -1, 1);
    },
    firewall(x, y) {
      let s = `<rect x="${x - 22}" y="${y - 18}" width="44" height="36" fill="#a8432f" stroke="#7a2e20" stroke-width="1.2"/>`;
      for (let r = 1; r < 4; r++) s += `<line x1="${x - 22}" y1="${y - 18 + r * 9}" x2="${x + 22}" y2="${y - 18 + r * 9}" stroke="#fff" stroke-width="1.4"/>`;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) { const xx = x - 22 + (r % 2 ? 7 : 14) + k * 15; s += `<line x1="${xx}" y1="${y - 18 + r * 9}" x2="${xx}" y2="${y - 9 + r * 9}" stroke="#fff" stroke-width="1.4"/>`; }
      return s;
    },
    switch(x, y) {
      return `<rect x="${x - 26}" y="${y - 13}" width="52" height="26" rx="4" fill="#1b6a8a"/><path d="M${x - 16} ${y - 4} h26 m-6 -4 l6 4 l-6 4 M${x + 16} ${y + 5} h-26 m6 -4 l-6 4 l6 4" fill="none" stroke="#fff" stroke-width="2"/>`;
    },
    server(x, y) {
      return `<rect x="${x - 15}" y="${y - 24}" width="30" height="48" rx="3" fill="#fff" stroke="#1b6a8a" stroke-width="2.2"/><line x1="${x - 15}" y1="${y - 13}" x2="${x + 15}" y2="${y - 13}" stroke="#1b6a8a" stroke-width="2"/><circle cx="${x}" cy="${y - 2}" r="3.2" fill="none" stroke="#1b6a8a" stroke-width="1.6"/><line x1="${x - 15}" y1="${y + 9}" x2="${x + 15}" y2="${y + 9}" stroke="#1b6a8a" stroke-width="2"/><line x1="${x - 15}" y1="${y + 16}" x2="${x + 15}" y2="${y + 16}" stroke="#1b6a8a" stroke-width="2"/>`;
    },
    client(x, y) {
      return `<rect x="${x - 24}" y="${y - 22}" width="48" height="32" rx="3" fill="#fff" stroke="#1b6a8a" stroke-width="2.2"/><rect x="${x - 20}" y="${y - 18}" width="40" height="24" fill="#1b6a8a"/><path d="M${x - 30} ${y + 18} L${x - 24} ${y + 11} H${x + 24} L${x + 30} ${y + 18} Z" fill="#fff" stroke="#1b6a8a" stroke-width="2"/><rect x="${x - 5}" y="${y + 13}" width="10" height="2.5" fill="#1b6a8a"/>`;
    },
    cloud(x, y) {
      return `<path d="M${x - 46} ${y + 18} C${x - 70} ${y + 18} ${x - 68} ${y - 12} ${x - 44} ${y - 10} C${x - 42} ${y - 34} ${x - 8} ${y - 36} ${x} ${y - 18} C${x + 12} ${y - 34} ${x + 44} ${y - 28} ${x + 42} ${y - 6} C${x + 68} ${y - 6} ${x + 66} ${y + 18} ${x + 44} ${y + 18} Z" fill="#fff" stroke="#8c8c8c" stroke-width="2"/>`;
    },
  };
  ICON.isp = ICON.router;
  const shortNet = n => n;
  function topoSvg(T) {
    const devs = T.hosts.filter(h => h.ifs.length || h.l2);
    const byName = Object.fromEntries(devs.map(h => [h.name, h]));
    const isInfra = h => !!INFRA[h.role];
    const bb = T.backbone;
    // 노드: 장비(기반), 구간 상자(끝 장비가 있는 구간), 교차점(기반 장비 3대 이상이 붙은 경유 구간), 구름(백본)
    const N = new Map(); const E = [];
    const node = (id, o) => { if (!N.has(id)) N.set(id, Object.assign({ id, adj: [] }, o)); return N.get(id); };
    for (const h of devs) if (isInfra(h)) node('d:' + h.name, { kind: 'dev', h });
    const zoneName = {}; const usedZ = {};
    // 서버·PC는 첫 인터페이스 구간의 상자에만 그린다(여러 구간에 붙은 장비를 두 번 그리지 않음)
    const homeNet = h => (h.ifs.find(f => f.net !== bb) || h.ifs[0]).net;
    const cloud = () => node('c:' + (bb || 'inet'), { kind: 'cloud', s: { net: bb || '' } });
    const later = [];
    for (const s of T.segs) {
      const mem = s.members.map(n => byName[n]).filter(Boolean);
      const inf = mem.filter(isInfra), ends = mem.filter(h => !isInfra(h) && homeNet(h) === s.net);
      for (const h of mem.filter(h => !isInfra(h) && homeNet(h) !== s.net)) later.push([h, s, inf]);
      if (s.net === bb) { const c = cloud(); inf.forEach(h => E.push([c, N.get('d:' + h.name), s.net])); continue; }
      if (ends.length) {
        const vias0 = [...new Set(ends.map(h => h.via).filter(v => v && N.has('d:' + v)))];
        const gw = inf[0] || (vias0.length ? byName[vias0[0]] : null);
        // "HQ-R" → HQ, "BR1"·"HUB1"은 그대로(구분자 없이 R로 끝나는 이름을 자르지 않음), L2 스위치 아래 구간은 그 스위치 이름
        let base = s.pub ? 'PUBLIC' : gw ? (gw.name.replace(/[-_](R|RT|RTR|ROUTER|FW|GW)\d*$/i, '') || gw.name).toUpperCase() : 'LAN';
        if (!s.pub && gw && gw.role === 'firewall') base = 'INTERNAL';
        if (!s.pub && inf[0] && inf[0].role === 'firewall' && vias0.length) base = 'INTERNAL';
        usedZ[base] = (usedZ[base] || 0) + 1;
        const z = node('z:' + s.net, { kind: 'zone', s, ends, label: base, k: usedZ[base] });
        zoneName[s.net] = z;
        // 끝 장비가 L2 스위치에 붙어 있으면(via) 구간 상자는 그 스위치 아래에 — 게이트웨이 장비는 스위치 uplink로 이어진다
        const vias = [...new Set(ends.map(h => h.via).filter(v => v && N.has('d:' + v)))];
        vias.forEach(v => E.push([N.get('d:' + v), z, '']));
        // 게이트웨이 장비가 그 스위치의 uplink(줄줄이 포함)이면 스위치를 거쳐 이어지므로 직접 선은 생략
        const upOf = new Set(); const up = n => (T.links || []).filter(([a]) => a === n).forEach(([, b]) => { if (!upOf.has(b)) { upOf.add(b); up(b); } });
        vias.forEach(up);
        const allVia = ends.every(h => h.via && N.has('d:' + h.via));
        inf.forEach(h => { if (!(allVia && upOf.has(h.name))) E.push([N.get('d:' + h.name), z, s.net]); });
        if (s.uplink && !inf.length) E.push([cloud(), z, '']);
      } else if (inf.length >= 3) { const j = node('j:' + s.net, { kind: 'junc', s }); inf.forEach(h => E.push([j, N.get('d:' + h.name), s.net])); }
      else if (inf.length === 2) E.push([N.get('d:' + inf[0].name), N.get('d:' + inf[1].name), s.net]);
    }
    // 두 번째 이후 인터페이스: 그 장비가 있는 상자 ↔ 해당 구간의 라우터(또는 구간 상자/구름)
    for (const [h, s, inf] of later) {
      const z = zoneName[homeNet(h)]; if (!z) continue;
      if (s.net === bb) E.push([cloud(), z, s.net]);
      else if (zoneName[s.net]) E.push([zoneName[s.net], z, s.net]);
      else inf.forEach(g => E.push([N.get('d:' + g.name), z, s.net]));
    }
    for (const [a, b] of T.links || []) if (N.has('d:' + a) && N.has('d:' + b)) E.push([N.get('d:' + b), N.get('d:' + a), '']);
    for (const z of N.values()) if (z.kind === 'zone' && usedZ[z.label] > 1) z.label += (/\d$/.test(z.label) ? '-' : '') + z.k;
    for (const e of E) { e[0].adj.push([e[1], e[2]]); e[1].adj.push([e[0], e[2]]); }
    // 트리(BFS) — 뿌리: 구름 > ISP > 연결 많은 기반 장비 > 아무 구간
    const all = [...N.values()];
    const pick = () => all.find(n => n.kind === 'cloud') || all.find(n => n.kind === 'dev' && n.h.role === 'isp') || all.filter(n => n.kind === 'dev').sort((a, b) => b.adj.length - a.adj.length)[0] || all[0];
    const seen = new Set(); const roots = []; const treeE = new Set();
    const bfs = r => { seen.add(r); r.kids = []; const q = [r]; while (q.length) { const n = q.shift(); for (const [m, net] of n.adj.slice().sort((a, b) => (a[0].kind === 'zone') - (b[0].kind === 'zone'))) if (!seen.has(m)) { seen.add(m); m.kids = []; m.pnet = net; n.kids.push(m); treeE.add(n.id + '|' + m.id + '|' + net); q.push(m); } } roots.push(r); };
    if (all.length) bfs(pick());
    for (const n of all) if (!seen.has(n)) bfs(n);
    // 글자 폭 어림(한글 1em, 영문 대문자·숫자 0.68em, 나머지 0.56em — 굵은 글씨 기준)
    const textW = (t, fs) => [...String(t)].reduce((a, ch) => a + (/[ㄱ-힣]/.test(ch) ? 1 : /[A-Z0-9_]/.test(ch) ? 0.68 : 0.56), 0) * fs;
    // 크기
    const size = n => {
      if (n.kind === 'zone') { const c = Math.min(4, n.ends.length), r = Math.ceil(n.ends.length / 4); return [Math.max(170, c * 92 + 26, textW(`${n.label} - ${shortNet(n.s.net)}`, 14) + 24), r * 98 + 40]; }
      if (n.kind === 'cloud') return [150, 70];
      if (n.kind === 'junc') return [70, 40];
      return [96, 78];
    };
    const GX = 26, GY = 70; let MAXW = 1500;
    const measure = n => {
      [n.w0, n.h0] = size(n);
      n.kids.forEach(measure);
      // 자식이 너무 넓으면 여러 줄
      n.rows = [[]]; let cw = 0;
      for (const c of n.kids) { if (cw && cw + c.W > MAXW) { n.rows.push([]); cw = 0; } n.rows[n.rows.length - 1].push(c); cw += c.W + GX; }
      const rw = n.rows.map(r => r.reduce((a, c) => a + c.W + GX, -GX));
      n.W = Math.max(n.w0, ...rw, 0);
      n.H = n.h0 + n.rows.reduce((a, r) => a + (r.length ? GY + Math.max(...r.map(c => c.H)) : 0), 0);
    };
    const place = (n, x, y) => {
      n.x = x + n.W / 2; n.y = y + n.h0 / 2;
      let ry = y + n.h0;
      for (const r of n.rows) {
        if (!r.length) continue;
        const rw = r.reduce((a, c) => a + c.W + GX, -GX);
        let cx = x + (n.W - rw) / 2;
        for (const c of r) { place(c, cx, ry + GY); cx += c.W + GX; }
        ry += GY + Math.max(...r.map(c => c.H));
      }
    };
    // 여러 최대 폭으로 배치해 보고 A4 본문(세로형, 약 640×850)에 가장 크게 들어가는 폭을 고른다
    let W = 0, H = 0;
    const layout = mw => {
      MAXW = mw; roots.forEach(measure);
      W = 0; let rowX = 20, rowY = 20, rowH = 0;
      for (const r of roots) { if (rowX > 20 && rowX + r.W > MAXW) { rowY += rowH + 50; rowX = 20; rowH = 0; } place(r, rowX, rowY); rowX += r.W + 50; rowH = Math.max(rowH, r.H); W = Math.max(W, rowX); }
      H = rowY + rowH + 20; W = Math.max(W, 400);
      return Math.min(640 / W, 850 / H);
    };
    let bestW = 1500, bestF = 0;
    for (const mw of [500, 650, 800, 950, 1100, 1300, 1500, 1800]) { const f = layout(mw); if (f > bestF + 0.005) { bestF = f; bestW = mw; } }
    layout(bestW);
    const out = [];
    // 연결선 + 노란 번호
    const edgePt = (n, tx, ty) => { // 노드 경계에서 시작
      if (n.kind === 'zone') { const hw = n.w0 / 2, hh = n.h0 / 2; const dx = tx - n.x, dy = ty - n.y; const s = Math.min(hw / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6)); return [n.x + dx * s, n.y + dy * s]; }
      return [n.x, n.y];
    };
    const ifNo = (h, net) => h.ifs.findIndex(f => f.net === net) + 1;
    const badges = [], labels = [];
    // 곧은 선이 다른 상자·장비 뒤로 지나가면(그 구역에 이어진 것처럼 보임) 빈 자리로 꺾어 잇는다
    const boxOf = n => { const w = n.kind === 'dev' ? 60 : n.w0, h = n.kind === 'dev' ? 56 : n.h0; return [n.x - w / 2 - 6, n.y - h / 2 - 6, n.x + w / 2 + 6, n.y + h / 2 + 6]; };
    const hits = (p, q, [l, t, r, d]) => { let a = 0, b = 1; for (const [s, e, lo, hi] of [[p[0], q[0], l, r], [p[1], q[1], t, d]]) { const v = e - s; if (Math.abs(v) < 1e-9) { if (s < lo || s > hi) return false; continue; } const u1 = (lo - s) / v, u2 = (hi - s) / v; a = Math.max(a, Math.min(u1, u2)); b = Math.min(b, Math.max(u1, u2)); } return a < b; };
    // 꺾은 선끼리는 겹치지 않게(한 선처럼 보임) 이미 그은 선과 6px 안에서 나란히 겹치면 멀리하고, 같은 장비에서 나오는 자리도 옆으로 비킨다
    const drawn = [], outs = new Map();
    const overlap = (p, q) => drawn.some(([r, s]) => { for (const [i, j] of [[0, 1], [1, 0]]) if (Math.abs(p[i] - q[i]) < 1 && Math.abs(r[i] - s[i]) < 1 && Math.abs(p[i] - r[i]) < 6 && Math.min(Math.max(p[j], q[j]), Math.max(r[j], s[j])) - Math.max(Math.min(p[j], q[j]), Math.min(r[j], s[j])) > 2) return true; return false; });
    const detour = (a, b, p, q) => {
      const boxes = [...N.values()].filter(n => n !== a && n !== b).map(boxOf), clear = pts => pts.every((x, i) => !i || !boxes.some(bx => hits(pts[i - 1], x, bx)));
      if (clear([p, q])) return null;
      const off = n => { const k = outs.get(n) || 0; return n.kind === 'dev' ? [12, -12, 18, -18][k % 4] : [24, -24, 40, -40][k % 4]; };
      const lanes = [...new Set(boxes.flatMap(x => [x[0] - 1, x[0] - 8, x[2] + 1, x[2] + 8]).concat(a.x, b.x))].filter(x => x > 4 && x < W - 4);
      let best = null, bl = Infinity;
      for (const sa of [1, -1]) for (const sb of [1, -1]) for (const x of lanes) for (const xa of [a.x, a.x + off(a), a.x - off(a)]) for (const xb of [b.x, b.x + off(b), b.x - off(b)]) for (const g of [12, 20, 28]) {
        const ya = a.y + sa * (a.h0 / 2), yb = b.y + sb * (b.h0 / 2), ga = ya + sa * g, gb = yb + sb * g;
        const pts = [[xa, a.kind === 'zone' ? ya : a.y], [xa, ga], [x, ga], [x, gb], [xb, gb], [xb, b.kind === 'zone' ? yb : b.y]].filter((z, i, A) => !i || z[0] !== A[i - 1][0] || z[1] !== A[i - 1][1]);
        const own = [boxOf(a), boxOf(b)].map(([l, t, r, d]) => [l + 7, t + 7, r - 7, d - 7]);
        if (!clear(pts) || pts.slice(2, -1).some((z, i) => own.some(o => hits(pts[i + 1], z, o)))) continue;
        const len = pts.reduce((s, z, i) => s + (i ? Math.abs(z[0] - pts[i - 1][0]) + Math.abs(z[1] - pts[i - 1][1]) : 0), 0);
        const cost = len + (pts.filter((z, i) => i && overlap(pts[i - 1], z)).length) * 1000 + Math.abs(xa - a.x) + Math.abs(xb - b.x) + g / 10;
        if (cost < bl) { bl = cost; best = pts; }
      }
      if (best) { best.forEach((z, i) => i && drawn.push([best[i - 1], z])); for (const n of [a, b]) outs.set(n, (outs.get(n) || 0) + 1); }
      return best;
    };
    // 곧은 선을 먼저 정해 두고(꺾은 선이 그 위에 겹치지 않게) 나머지를 꺾는다
    for (const [a, b] of E) { const p = edgePt(a, b.x, b.y), q = edgePt(b, a.x, a.y), bx = [...N.values()].filter(n => n !== a && n !== b).map(boxOf); if (!bx.some(x => hits(p, q, x))) drawn.push([p, q]); }
    for (const [a, b, net] of E) {
      const [x1, y1] = edgePt(a, b.x, b.y), [x2, y2] = edgePt(b, a.x, a.y);
      const D = detour(a, b, [x1, y1], [x2, y2]);
      if (D) {
        out.push(`<polyline points="${D.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#8c8c8c" stroke-width="2"/>`);
        for (const [n, p, q] of [[a, D[0], D[1]], [b, D[D.length - 1], D[D.length - 2]]]) { const k = n.kind === 'dev' && ifNo(n.h, net); if (k) badges.push({ x: p[0], y: p[1], ux: 0, uy: Math.sign(q[1] - p[1]) || 1, d: 34, max: Math.max(34, Math.abs(q[1] - p[1]) - 4), k }); }
        if (a.kind === 'dev' && b.kind === 'dev' && net) { const i = D.length >> 1, p = D[i - 1], q = D[i]; labels.push({ p, q, net }); }
        continue;
      }
      out.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#8c8c8c" stroke-width="2"/>`);
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      for (const [n, sx, sy, dir] of [[a, x1, y1, 1], [b, x2, y2, -1]]) {
        if (n.kind !== 'dev') continue;
        const k = ifNo(n.h, net); if (!k) continue;
        const d = Math.min(34, len / 2.4);
        badges.push({ x: sx, y: sy, ux: (x2 - x1) / len * dir, uy: (y2 - y1) / len * dir, d, max: len * (a.kind === 'dev' && b.kind === 'dev' ? 0.46 : 0.85), k });
      }
      if (a.kind === 'dev' && b.kind === 'dev' && net) labels.push({ p: [x1, y1], q: [x2, y2], net });
    }
    // 글자·번호가 겹치지 않는 자리 고르기: 이미 놓인 것(taken)과 상자를 피한다
    const taken = [...N.values()].map(n => n.kind === 'zone' ? [n.x - n.w0 / 2 - 2, n.y - n.h0 / 2 - 2, n.x + n.w0 / 2 + 2, n.y + n.h0 / 2 + 2] : n.kind === 'cloud' ? [n.x - 66, n.y - 34, n.x + 66, n.y + 20] : [n.x - 27, n.y - 25, n.x + 27, n.y + 25]);
    const area = b => taken.reduce((a, t) => a + Math.max(0, Math.min(b[2], t[2]) - Math.max(b[0], t[0])) * Math.max(0, Math.min(b[3], t[3]) - Math.max(b[1], t[1])), 0) + (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2 ? 4000 : 0);
    const onLine = b => drawn.reduce((a, [p, q]) => a + (hits(p, q, b) ? 1 : 0), 0);
    const put = list => { let best = null, bs = Infinity; for (const [v, b, cost] of list) { const s = area(b) * 10 + cost; if (s < bs) { bs = s; best = [v, b]; } if (s <= cost && !cost) break; } taken.push(best[1]); return best[0]; };
    const names = new Map();
    for (const n of [...N.values()].filter(x => x.kind === 'dev')) {
      const w = textW(n.h.name, 13.5) + 4, side = (sx, dy) => [[n.x + sx * 31, n.y + dy, sx > 0 ? 'start' : 'end'], sx > 0 ? [n.x + 29, n.y + dy - 12, n.x + 29 + w, n.y + dy + 4] : [n.x - 29 - w, n.y + dy - 12, n.x - 29, n.y + dy + 4]];
      const mid = dy => [[n.x, n.y + dy, 'middle'], [n.x - w / 2, n.y + dy - 12, n.x + w / 2, n.y + dy + 4]];
      names.set(n, put([side(1, 5), side(-1, 5), side(1, 22), side(-1, 22), side(1, -14), side(-1, -14), mid(42), mid(-32)].map(([v, b], i) => [v, b, onLine(b) * 60 + i])));
    }
    for (const b of badges.slice().sort((x, y) => x.max - y.max)) { /* 옮길 자리가 적은 것부터 */ const cand = []; [b.d, b.d + 10, b.d + 20, b.d + 32, b.d + 44, b.d + 58, b.d + 74, b.d + 92, b.d - 6].forEach((d, i) => { if (!i || d <= b.max) for (const o of [0, 10, -10, 19, -19]) { const x = b.x + b.ux * d - b.uy * o, y = b.y + b.uy * d + b.ux * o; cand.push([[x, y], [x - 9.5, y - 9.5, x + 9.5, y + 9.5], i * 3 + Math.abs(o) * 2]); } }); const [x, y] = put(cand); b.cx = x; b.cy = y; }
    for (const l of labels) {
      const w = textW(l.net, 10.5) + 4, dx = l.q[0] - l.p[0], dy = l.q[1] - l.p[1], L = [];
      [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].forEach((t, i) => { const x = l.p[0] + dx * t, y = l.p[1] + dy * t; for (const [ax, ay, an] of Math.abs(dx) > Math.abs(dy) ? [[0, -7, 'middle'], [0, 15, 'middle'], [6, 4, 'start'], [-6, 4, 'end']] : [[7, 4, 'start'], [-7, 4, 'end'], [7, 16, 'start'], [-7, 16, 'end']]) { const X = x + ax, Y = y + ay, x0 = an === 'middle' ? X - w / 2 : an === 'start' ? X : X - w; const bx = [x0, Y - 10, x0 + w, Y + 3]; L.push([[X, Y, an], bx, i * 4 + Math.max(0, onLine(bx) - (an === 'middle' ? 0 : 1)) * 25]); } });
      l.at = put(L);
    }
    for (const n of N.values()) {
      if (n.kind === 'zone') {
        const col = ZONE_COL[[...N.values()].filter(z => z.kind === 'zone').indexOf(n) % ZONE_COL.length];
        const x0 = n.x - n.w0 / 2, y0 = n.y - n.h0 / 2;
        out.push(`<rect x="${x0}" y="${y0}" width="${n.w0}" height="${n.h0}" rx="16" fill="#fff" stroke="${col}" stroke-width="4.5"/>`);
        out.push(`<text x="${n.x}" y="${y0 + 22}" font-size="14" font-weight="700" text-anchor="middle" fill="#333">${esc(n.label)} - ${esc(shortNet(n.s.net))}</text>`);
        const c = Math.min(4, n.ends.length);
        n.ends.forEach((h, i) => {
          const r = Math.floor(i / 4), k = i % 4, cnt = Math.min(4, n.ends.length - r * 4);
          const hx = n.x - (cnt * 92) / 2 + 46 + k * 92, hy = y0 + 40 + r * 98 + 36;
          out.push((h.role === 'client' ? ICON.client : ICON.server)(hx, hy));
          out.push(`<text x="${hx}" y="${hy + 46}" font-size="13" font-weight="700" text-anchor="middle" fill="#333">${esc(h.name)}</text>`);
        });
        void c;
      } else if (n.kind === 'cloud') {
        out.push(ICON.cloud(n.x, n.y));
        out.push(`<text x="${n.x}" y="${n.y + 1}" font-size="14" font-weight="700" text-anchor="middle" fill="#333">INTERNET</text><text x="${n.x}" y="${n.y + 15}" font-size="11" text-anchor="middle" fill="#555">${esc(n.s.net)}</text>`);
      } else if (n.kind === 'junc') {
        out.push(ICON.switch(n.x, n.y));
        out.push(`<text x="${n.x}" y="${n.y + 28}" font-size="11" text-anchor="middle" fill="#555">${esc(n.s.net)}</text>`);
      } else {
        out.push((ICON[n.h.role] || ICON.router)(n.x, n.y));
        const [tx, ty, an] = names.get(n); // 연결선·번호·다른 상자를 피한 자리
        out.push(`<text x="${tx}" y="${ty}" font-size="13.5" font-weight="700" text-anchor="${an}" fill="#333" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(n.h.name)}</text>`);
      }
    }
    for (const { net, at: [x, y, an] } of labels) out.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="10.5" text-anchor="${an}" fill="#555" paint-order="stroke" stroke="#fff" stroke-width="2.5">${esc(net)}</text>`);
    for (const { cx: x, cy: y, k } of badges) out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="#ffeb3b" stroke="#333" stroke-width="1.2"/><text x="${x.toFixed(1)}" y="${(y + 4.2).toFixed(1)}" font-size="11.5" font-weight="700" text-anchor="middle" fill="#222">${k}</text>`);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(W)} ${Math.ceil(H)}" width="100%" style="max-height:205mm;font-family:'HCR Dotum','함초롬돋움','Malgun Gothic',sans-serif">${out.join('')}</svg>`;
  }
  // 시스템 구성표(기출 2024형: Device | IP Address | Services | Note, 장비 칸은 세로 병합, 주소는 오른쪽 정렬)
  function systemTable(T, services) {
    const order = ['isp', 'firewall', 'router', 'switch', 'server', 'client'];
    const rows = T.hosts.filter(h => h.ifs.length || h.l2 || (h.ip6 || []).length || h.role === 'switch').slice().sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
    const v6 = rows.some(h => (h.ip6 || []).length);
    const head = ['Device', 'IP Address', ...(v6 ? ['IPv6 Address'] : []), 'Services', 'Note'];
    const out = [head.map(t => ({ t, rs: 1, cs: 1, al: 'C' }))];
    for (const h of rows) {
      let ips = h.l2 ? (h.mgmtIfs.length ? h.mgmtIfs.map(f => `${f.ip}/${f.len}`) : ['-']) : h.ifs.map(f => f.ip === 'DHCP' ? 'DHCP' : `${f.ip}/${f.len}`);
      if (!ips.length) ips = ['-']; // IPv6만 쓰는 장비도 구성표에 나옴(IPv4 칸은 '-')
      const n = ips.length;
      const svc = (services[h.name] || []).join(', ') || (h.role === 'router' ? 'Routing' : h.role === 'firewall' ? 'Firewall' : h.l2 ? 'Switching' : '');
      const note = h.notes ? h.notes.join('\n') : h.role === 'client' ? 'GUI' : h.l2 ? `L2 (${h.uplink.join(', ')})` : '';
      ips.forEach((ip, i) => {
        const r = [];
        if (i === 0) r.push({ t: h.name, rs: n, cs: 1, al: 'C' }); else r.push(null);
        r.push({ t: ip, rs: 1, cs: 1, al: 'R' });
        if (v6) r.push(i === 0 ? { t: (h.ip6 || []).join('\n'), rs: n, cs: 1, al: 'R' } : null);
        if (i === 0) r.push({ t: svc, rs: n, cs: 1, al: 'L' }, { t: note, rs: n, cs: 1, al: 'C' }); else r.push(null, null);
        out.push(r);
      });
    }
    return { rows: out };
  }

  // ───────────── 4. 문서 모델 → md / html (기출 한글 문서 모양) ─────────────
  // 블록: {title} | {cover:sec} | {h2} | {h3,lv} | {p,lv,mk} | {tbl,lv} | {raw} | {pb} | {score} | {grade}
  //  lv = 들여쓰기 단계(0 = "1)" 줄 위치), mk = 줄머리 기호("1)", "a)", "-" …) — 둘째 줄부터는 기호 폭만큼 내어 쓴다
  const MARK = /^(\d+\)|\(\d+\)|[a-z]\)|[①-⑳]|[가-하]\)|[-•▶◦○●□■※*])\s*/;
  function logicalLines(text) {
    // PDF 원본은 줄이 화면 폭에서 끊겨 있으므로 문장 중간 줄은 앞 줄에 붙인다
    const out = [];
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
      const l = raw.replace(/\s+$/, ''); const t = l.trim();
      if (!t || /^\[\[그림\]\]$/.test(t) || /^-\s*\d+\s*-$/.test(t)) continue;
      const isNew = !out.length || /^\[\[표/.test(t) || /^\[\[표/.test(out[out.length - 1]) || MARK.test(t) || /^[가-하]\.\s/.test(t) || /[.:)]$|니다\.?$|요\.?$/.test(out[out.length - 1]) || /^[A-Za-z0-9_/.-]+[:=]/.test(t) || out[out.length - 1].length < 30;
      if (isNew) out.push(t); else out[out.length - 1] += (/[A-Za-z0-9,]$/.test(out[out.length - 1]) || /^[A-Za-z0-9(]/.test(t) || /[가-힣]$/.test(out[out.length - 1]) ? ' ' : '') + t;
    }
    return out;
  }
  // 모듈 본문 → 블록. tx: 문자열 변환(주소·이름 바꾸기). tables: 모듈의 구조 표 {k: {rows}}
  function moduleBlocks(text, tables, tx, base) {
    const B = []; let lastLv = base, lastMk = '';
    for (const l of logicalLines(text)) {
      const tm = /^\[\[표:(\d+)\]\]$/.exec(l);
      if (tm) {
        const t = tables && tables[tm[1]]; if (!t) continue;
        B.push({ tbl: { rows: t.rows.map(r => r.map(c => c && Object.assign({}, c, { t: tx(c.t) }))) }, lv: lastLv, mk: lastMk });
        continue;
      }
      if (/^\[\[표\]\]$/.test(l)) continue;
      const s = tx(l);
      const m = MARK.exec(s);
      if (m) {
        const k = m[1];
        const lv = /^\d+\)$/.test(k) ? base : /^[-•▶◦○●□■*]$/.test(k) ? (lastMk && !/^[-•▶◦○●□■*]$/.test(lastMk) ? lastLv + 1 : lastLv) : k === '※' ? base : base + 1;
        B.push({ p: s, lv, mk: k }); lastLv = lv; lastMk = k;
      } else B.push({ p: s, lv: lastLv, mk: lastMk, cont: true });
    }
    return B;
  }
  const mdEsc = s => String(s).replace(/([\\`*_{}\[\]<>|])/g, '\\$1');
  // 전각(한글 등) 1em, 반각 0.5em — 굴림체는 고정폭이라 기호 폭을 정확히 계산할 수 있다
  const emOf = s => [...s].reduce((a, ch) => a + (/[ᄀ-ᇿ　-鿿가-힯＀-￯①-⑳※]/.test(ch) ? 1 : 0.5), 0);
  // 머리 행(첫 행 + 그 행의 rowspan 범위)은 <thead>로 — 쪽이 넘어가면 머리 행이 반복된다. 14행 이하 표는 쪽 나눔 없이 통째로
  const tableHtml = (t, cls) => {
    const isCover = cls === 'cover';
    const cell = (c, i, hd) => c ? `<${hd ? 'th' : 'td'}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${i && c.al && c.al !== 'L' ? ` class="${c.al === 'R' ? 'r' : 'c'}"` : ''}>${esc(c.t).replace(/\n/g, '<br>')}</${hd ? 'th' : 'td'}>` : '';
    const nh = isCover ? 0 : Math.max(1, ...t.rows[0].map(c => (c && c.rs) || 1));
    const row = (r, i) => '<tr>' + r.map(c => cell(c, i, !isCover && i < nh)).join('') + '</tr>';
    const head = t.rows.slice(0, nh).map((r, i) => row(r, i)).join('');
    const body = t.rows.slice(nh).map((r, i) => row(r, i + nh)).join('');
    const small = t.rows.length <= 14 ? ' keep' : '';
    return `<table class="${cls || 'q'}${small}">${nh ? `<thead>${head}</thead>` : ''}<tbody>${body}</tbody></table>`;
  };
  const coverTable = (sec, time) => ({ rows: [
    ['직 종 명', 'IT네트워크시스템', '과 제 명', G.SECTION_NAME[sec], '과제번호', `제${sec}과제`].map(t => ({ t, rs: 1, cs: 1, al: 'C' })),
    ['경기시간', time || TIME[sec], '비 번 호', '', '심사위원\n확　　인', '(인)'].map(t => ({ t, rs: 1, cs: 1, al: 'C' })),
  ] });
  const IND0 = 8, STEPMM = 6.35; // "1)" 줄 위치(mm), 단계 간격 = "1) " 폭(1.5em, 12pt)
  const indentStyle = b => {
    const hang = b.mk ? emOf(b.mk + ' ') : 0;
    const left = IND0 + STEPMM * b.lv;
    if (b.cont || b.tbl) return `margin-left:calc(${left}mm + ${hang}em)`;
    return `margin-left:calc(${left}mm + ${hang}em);text-indent:-${hang}em`;
  };
  function toMd(blocks) {
    const o = [];
    for (const b of blocks) {
      if (b.title) o.push('# ' + b.title, '');
      else if (b.cover) o.push(tableHtml(coverTable(b.cover, b.time), 'cover'), '');
      else if (b.h2) o.push('## ' + b.h2, '');
      else if (b.h3) o.push('#'.repeat(3 + (b.lv || 0)) + ' ' + b.h3, '');
      else if (b.p != null) o.push('    '.repeat(Math.max(0, b.lv)) + (b.cont ? '  ' : '') + mdEsc(b.p), '');
      else if (b.tbl) o.push(tableHtml(b.tbl), '');
      else if (b.raw) o.push(b.raw, '');
      else if (b.pb) o.push('<!-- pagebreak -->', '');
      else if (b.score) o.push(b.score, '');
      else if (b.grade) {
        o.push('<!-- grade-detail -->', '');
        for (const g of b.grade) { o.push(`### ${g.no}`); for (const x of g.body) o.push(x.dev ? '@' + x.dev : x.cmd ? '$ ' + x.t : x.t); o.push(''); }
      }
    }
    return o.join('\n');
  }
  // toMd 형식 md → 블록 (pkg_render.js: 손본 과제지·채점기준표 md를 기출 양식 PDF로 다시 그림)
  //   채점 상세: "### 번호" 아래 "@장비" = 장비 줄, "$ 명령" = 명령(굵게), 나머지 = 출력/설명
  function fromMd(md) {
    const B = []; const L = md.replace(/\r/g, '').split('\n'); let i = 0, lastLv = 0, lastMk = '';
    const unEsc = t => t.replace(/\\([\\`*_{}\[\]<>|])/g, '$1');
    while (i < L.length) {
      const l = L[i];
      if (/^<!-- grade-detail -->/.test(l)) {
        const G = []; i++;
        while (i < L.length) {
          const h = /^###\s+(.+)$/.exec(L[i]);
          if (h) { G.push({ no: h[1].trim(), body: [] }); i++; continue; }
          if (G.length) {
            const t = L[i];
            if (/^@\S/.test(t)) G[G.length - 1].body.push({ dev: t.slice(1).trim() });
            else if (/^\$ /.test(t)) G[G.length - 1].body.push({ t: t.slice(2), cmd: true });
            else G[G.length - 1].body.push({ t });
          }
          i++;
        }
        for (const g of G) { while (g.body.length && !g.body[g.body.length - 1].dev && !(g.body[g.body.length - 1].t || '').trim()) g.body.pop(); }
        B.push({ grade: G }); break;
      }
      i++;
      if (!l.trim()) continue;
      if (/^<!-- pagebreak -->/.test(l)) { B.push({ pb: 1 }); continue; }
      let m;
      if ((m = /^# (.+)$/.exec(l))) { B.push({ title: m[1] }); continue; }
      if ((m = /^## (.+)$/.exec(l))) { B.push({ h2: m[1] }); continue; }
      if ((m = /^(#{3,6}) (.+)$/.exec(l))) { B.push({ h3: m[2], lv: m[1].length - 3 }); continue; }
      if (/^<table class="(q )?score/.test(l)) { B.push({ score: l }); continue; }
      if (/^<table class="cover/.test(l)) { B.push({ raw: l }); continue; }
      if (/^<table/.test(l)) { B.push({ rawTbl: l, lv: lastLv, mk: lastMk }); continue; }
      if (/^</.test(l)) { let r = l; while (i < L.length && L[i].trim() && !/^</.test(L[i])) r += '\n' + L[i++]; B.push({ raw: r }); continue; }
      const sp = (/^( *)/.exec(l))[1].length; const lv = Math.floor(sp / 4), cont = sp % 4 >= 2;
      const p = unEsc(l.trim()); const mk = (MARK.exec(p) || [])[1];
      if (mk && !cont) { B.push({ p, lv, mk }); lastLv = lv; lastMk = mk; }
      else B.push({ p, lv: cont ? lastLv : lv, mk: cont ? lastMk : '', cont: true });
    }
    return B;
  }
  function toHtml(blocks) {
    const o = [];
    for (const b of blocks) {
      if (b.title) o.push(`<h1>${esc(b.title)}</h1>`);
      else if (b.cover) o.push(tableHtml(coverTable(b.cover, b.time), 'cover'));
      else if (b.h2) o.push(`<h2>${esc(b.h2)}</h2>`);
      else if (b.h3) o.push(`<h3 style="margin-left:${(b.lv || 0) * 4 + 4}mm">${esc(b.h3)}</h3>`);
      else if (b.p != null) o.push(`<p style="${indentStyle(b)}">${esc(b.p)}</p>`);
      else if (b.tbl) o.push(`<div class="tw" style="${indentStyle(b)}">${tableHtml(b.tbl)}</div>`);
      else if (b.rawTbl) o.push(`<div class="tw" style="${indentStyle(Object.assign({}, b, { tbl: 1 }))}">${b.rawTbl}</div>`);
      else if (b.raw) o.push(b.raw);
      else if (b.pb) o.push('<div class="page-break"></div>');
      else if (b.score) o.push(b.score);
      else if (b.grade) {
        const rows = b.grade.map(g => {
          const h = g.body.map(x => x.dev ? `<div class="dev">${esc(x.dev)}</div>` : x.cmd ? `<div class="cmd">${esc(x.t) || '&nbsp;'}</div>` : `<div class="out">${esc(x.t) || '&nbsp;'}</div>`).join('');
          return `<tr><td class="no">${g.no === '주의사항' ? '주의<br>사항' : esc(g.no)}</td><td class="gd">${h}</td></tr>`;
        }).join('');
        o.push(`<table class="grade"><thead><tr><th class="no">채점<br>번호</th><th>채점 내용</th></tr></thead><tbody>${rows}</tbody></table>`);
      }
    }
    return o.join('\n');
  }

  const SW = {
    1: ['VMWare Workstation 최신버전', 'Debian Linux 13.2'],
    2: ['VMWare Workstation 최신버전', 'Windows Server 2025', 'Windows 11'],
    3: ['VMWare Workstation 최신버전', 'Cisco Modeling Labs 최신버전', 'Debian Linux 13.2', 'Windows 11'],
    4: ['Cisco Packet Tracer 8.2.2'],
  };
  const NOTICE = {
    1: ['리눅스 관리자 계정은 "root"이며 기본 사용자 계정은 "sysop"입니다.'],
    2: ['윈도우 관리자 계정은 "Administrator"이며 기본 사용자 계정은 "sysop"입니다.'],
    3: [],
    4: ['토폴로지에 주어지지 않은 사항은 유효한 값을 선수가 임의로 지정합니다.'],
  };
  const NOTICE_TAIL = ['정해진 USB장치 이외의 저장장치의 반입을 금지합니다.', '휴대폰 등과 같은 스마트기기는 경기시작 전 심사위원(또는 관리 위원)에게 보관하도록 합니다.'];
  const GRADE_NOTICE = [
    '별도 명시가 없을 경우 root 또는 기본 사용자 계정으로 로그인하여 채점을 수행합니다.\n별도 명시 또는 표시가 없는 경우에는 출력 값과 채점 내용이 일치하는지 확인합니다.',
    '선수 요구 사항에 따라 캐시 값을 적절히 삭제 후 채점을 다시 진행할 수 있습니다.',
    '채점 명령 수행 후 ICMP, DNS 등 일부 테스트에서 timeout이 발생할 수 있습니다.\n채점 시 명령어 수행을 위한 패키지 설치가 필요할 경우 설치를 진행합니다.',
    '출력 값의 순서는 다를 수 있으며 함께 출력되는 난수 값은 무시합니다.',
  ];

  // ───────────── 이름·암호 통일 (data/identity.json) ─────────────
  // 같은 역할(main/internal/isp/other)의 도메인은 기준 기출 쪽 하나로, 시험용 사용자·장비 관리 계정·암호도 하나로.
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const caseLike = (w, to) => w === w.toUpperCase() && /[A-Z]/.test(w) ? to.toUpperCase() : to;
  // own: { 기출: { 역할: 도메인 } } = 기준 쪽으로 합치지 않고 이 도메인을 쓰는 기출(연결표 과제에서 같은 이름이 두 번 생길 때)
  function makeUnify(ID, order, own) {
    ID = ID || {}; const T = ID.tasks || {};
    const ROLES = ['main', 'internal', 'isp', 'other'];
    const canon = {};
    const base = (T[order[0]] || {}).domains || {};
    for (const role of ROLES) if (base[role]) canon[role] = base[role];
    // 기준 기출에 대표/내부 중 하나만 있으면 같은 이름으로 짝을 만든다(corporate.com ↔ corporate.local)
    const lbl = d => d.split('.').slice(-2)[0];
    if (canon.main && !canon.internal) canon.internal = /\.local$/.test(canon.main) ? canon.main : lbl(canon.main) + '.local';
    if (canon.internal && !canon.main) canon.main = /\.local$/.test(canon.internal) ? lbl(canon.internal) + '.com' : canon.internal;
    // 다른 역할의 정규 도메인으로 이미 쓰인 값은 건너뛴다(2025-1 기준 + 2020-1: other=worldskills.org를 쓰면 skill39.net→worldskills.org와 겹쳐 fw 2대가 한 이름이 됨)
    const usedDom = d => Object.values(canon).some(v => v.toLowerCase() === d.toLowerCase());
    //  섞은 기출에서 못 채우면 identity.json의 나머지 기출(이름 순)에서 채운다 — 비워 두면 원래 도메인이 그대로 남아 같은 충돌이 생김
    const rest = Object.keys(T).filter(t => !order.includes(t) && t >= '2020').sort(); // 2018·2019는 그 기출을 섞었을 때만(order) — 넣으면 2020~2025만 고른 결과가 바뀜
    for (const role of ROLES) if (!canon[role]) for (const t of [...order, ...rest]) { const d = ((T[t] || {}).domains || {})[role]; if (d && !usedDom(d)) { canon[role] = d; break; } }
    const keep = new Set((ID.keep || []).map(s => s.toLowerCase()));
    const per = {}, log = [];
    for (const t of order) {
      const doms = (T[t] || {}).domains || {}; const pairs = []; const seen = new Set();
      for (const role of ROLES) {
        const src = doms[role], dst = own && own[t] ? own[t][role] : canon[role];
        if (!src || !dst || seen.has(src) || keep.has(src) || src.toLowerCase() === dst.toLowerCase()) { if (src) seen.add(src); continue; }
        seen.add(src); pairs.push([src, dst]); log.push([t, role, src, dst, x => x.toLowerCase().includes(src.toLowerCase())]);
      }
      pairs.sort((a, b) => b[0].length - a[0].length);
      const dotRe = pairs.length ? new RegExp(`(^|[^A-Za-z0-9-])(${pairs.map(p => reEsc(p[0])).join('|')})(?![A-Za-z0-9-])`, 'gi') : null;
      const dnOf = d => d.split('.').map(x => `dc=${reEsc(x)}`).join(',\\s*');
      const dnRe = pairs.length ? new RegExp(`(${pairs.map(p => dnOf(p[0])).join('|')})(?![A-Za-z0-9-])`, 'gi') : null;
      const look = s => pairs.find(p => p[0].toLowerCase() === s.toLowerCase().replace(/dc=/g, '').replace(/,\s*/g, '.'))[1];
      const users = ((T[t] || {}).users || []).map(([a, b]) => [new RegExp(a, 'g'), b]);
      per[t] = s => {
        for (const [re, b] of users) s = s.replace(re, b);
        if (dnRe) s = s.replace(dnRe, m => { const dst = look(m); const DC = /^DC=/.test(m) ? 'DC' : 'dc'; return dst.split('.').map(x => `${DC}=${caseLike(m.replace(/dc=/gi, ''), x)}`).join(','); });
        if (dotRe) s = s.replace(dotRe, (m, p, w) => p + caseLike(w, pairs.find(q => q[0].toLowerCase() === w.toLowerCase())[1]));
        return s;
      };
      for (const [a, b, label] of (T[t] || {}).users || []) log.push([t, 'user', label || a.replace(/\\b/g, '').replace('(\\d{2})', 'NN'), b.replace('$1', 'NN'), x => new RegExp(a).test(x)]);
    }
    const pws = (ID.passwords || []).slice().sort((a, b) => b.length - a.length);
    const pwRe = pws.length ? new RegExp(`(?<!_)(?:${pws.map(reEsc).join('|')})(?!_)`, 'g') : null; // 밑줄로 이어진 이름(2018-2 인증서 템플릿 _Skills39_RUClients)은 암호가 아니다
    const PW = ID.password || 'Skill39**';
    const fn = (task, s) => { if (s == null) return s; s = String(s); if (per[task]) s = per[task](s); return pwRe ? s.replace(pwRe, PW) : s; };
    return { fn, canon, log, pws, PW };
  }

  // ───────────── 모범답안 초안 (data/solutions.json = 기출솔루션 절 + 원본 채점 번호, tools/solutions.js) ─────────────
  const solTags = s => { const o = new Set(); const t = String(s).replace(/\\~/g, '~'); for (const m of t.matchAll(/\[(\d+)\]\s*~\s*\[(\d+)\]/g)) for (let i = +m[1]; i <= +m[2] && i - m[1] < 60; i++) o.add(i); for (const m of t.matchAll(/\[(\d+)\]/g)) o.add(+m[1]); return [...o]; };
  const TAIL_TAGS = /\s*((\[[^\]\n]{1,12}\]\s*)(~\s*\[[^\]\n]{1,12}\]\s*)?)+\s*$/;
  // 솔루션에만 나오는 주소 대역도 같은 규칙으로 새 대역에 붙인다(기존 패키지 값은 그대로 두도록 별도 난수)
  function extendRemap(R, r, task, text) {
    if (!R) return;
    const set = new Set(), v6 = new Set(); scanGroups(text, set, v6);
    const used = new Set(Object.values(R.map)), v6used = new Set(Object.values(R.v6));
    for (const g of set) {
      if (R.map[`${task}|${g}`]) continue;
      const [a, b] = g.split('.').map(Number); let ng = null;
      if (R.fixed) { R.map[`${task}|${g}`] = fixedNext(R, isPriv(a, b)); continue; }
      for (let t = 0; t < 300 && !ng; t++) { const cand = isPriv(a, b) ? (r() < 0.4 ? `172.${16 + Math.floor(r() * 16)}` : `10.${2 + Math.floor(r() * 248)}`) : `${PUB_A[Math.floor(r() * PUB_A.length)]}.${1 + Math.floor(r() * 250)}`; if (cand !== g && !used.has(cand)) ng = cand; }
      if (ng) { used.add(ng); R.map[`${task}|${g}`] = ng; }
    }
    for (const k of v6) {
      if (R.v6[`${task}|${k}`]) continue;
      if (R.fixed) { fixedV6(R, task, k); continue; }
      let n; do { const h = () => Math.floor(r() * 0xffff).toString(16).padStart(4, '0'); n = /^(fd|fc)/i.test(k) ? `fd${h().slice(2)}:${h()}:${h()}` : `2001:db8:${h()}`; } while (v6used.has(n));
      v6used.add(n); R.v6[`${task}|${k}`] = n;
    }
  }
  // 제목 단계 내리기 + 제목 끝 채점 번호를 새 번호로(패키지에 없는 번호는 지움). 코드 블록 안은 건드리지 않음
  function shiftHeads(body, by, head) {
    let f = false;
    return body.split('\n').map(l => {
      if (/^\s*(```|~~~)/.test(l)) { f = !f; return l; }
      const m = !f && /^(#{1,5}) (.*)$/.exec(l);
      return m ? '#'.repeat(Math.min(6, m[1].length + by)) + ' ' + head(m[2]) : l;
    }).join('\n');
  }
  // "### 작업 순서" 표 — 요구사항 번호 순서로 하면 막힌다(예: DNS가 도메인보다 먼저 나옴). 순서는 연결표의 order = 기출솔루션 절 번호를 할 순서대로
  //   order: ['1', '4', ['14', '클라이언트 가입'], …, '14'] — [절, 소제목 앞부분] = 그 절에서 그 소제목만 먼저. 없으면 절 번호 순서
  //   마지막 칸(출처 §절)은 풀이 랩 도구가 읽는다(tools/vmlab/answer.js)
  function workOrder(c, tasks, SOL, shown, placed, backbone) {
    const sec = c.sec;
    const base = [], rest = [], cap = x => x.replace(/[\s—]+$/, ''), first = t => t.split('\n').filter(l => /^#{3,6} /.test(l)).map(l => l.replace(/^#+ /, ''));
    // 그 절의 가장 큰 소제목이 모두 names 가운데 하나로 시작하고, 소제목 앞에 명령이 없는가
    const split = (t, names) => { if (!names.length) return false; const L = t.split('\n').filter(l => /^#{3,6} /.test(l)), lv = Math.min(...L.map(l => l.indexOf(' '))); return !/^```/m.test(t.split(/^#{3,6} /m)[0]) && L.filter(l => l.indexOf(' ') === lv).every(l => names.some(n => l.slice(lv + 1).startsWith(n))); };
    for (const t of tasks) {
      const S = (SOL[t] || {}).secs || [], own = c.spec.S[t].spec.order || [], nos = S.map(s => String(s.no));
      const has = (no, sub) => first(shown[`${t}|${no}`] || '').some(h => h.startsWith(c.rm(t, sub))), subs = no => own.filter(e => Array.isArray(e) && e[0] === no && has(no, e[1])).map(e => c.rm(t, e[1]));
      for (const e of [...own, ...nos.filter(n => !own.includes(n))]) {
        const [no, sub0] = Array.isArray(e) ? e : [e], key = `${t}|${no}`, s = S[nos.indexOf(no)], sub = sub0 && c.rm(t, sub0);
        if (!s || shown[key] === undefined || (sub && !has(no, sub0))) continue;
        if (!sub && split(shown[key], subs(no))) continue;   // 소제목마다 따로 적은 절 — 남은 것이 없는데 "… 빼고" 줄을 또 적지 않는다
        const ti = c.rm(t, s.title).replace(/\|/g, '/');
        (s.basic ? base : rest).push([ti + (sub ? ` — **"${cap(sub)}" 부분만**` : subs(no).length ? ` (${subs(no).map(x => `"${cap(x)}"`).join(', ')} 빼고)` : ''), placed[key], `${t} §${no}${sub ? ` "${sub}"` : ''}`]);
      }
    }
    const rows = [...base, ...(backbone ? [['기출 구역 연결', sec === 1 ? '0. 기본 구성' : '0. 기본 구성(0-1-1)', '-']] : []), ...rest];
    if (rows.length < 2) return [];
    return ['### 작업 순서', '', '> 아래 절은 과제지 요구사항 번호대로 적혀 있습니다. 할 때는 이 표의 순서로 하세요. 앞 단계가 끝나야 뒤 단계가 됩니다.', ...(tasks.length > 1 ? ['> 기출마다 서버와 도메인이 따로라서 기본 구성만 모두 먼저 하고, 그다음은 기출 하나씩 끝내면 됩니다.'] : []), '', '| 순서 | 할 일 | 이 문서에서 | 출처 |', '|---|---|---|---|', ...rows.map((r, i) => `| ${i + 1} | ${r.join(' | ')} |`), ''];
  }
  function buildSolution(c) {
    // 연결표 과제는 기출솔루션 절에서 이 조합에 없는 서비스 부분을 먼저 뺀다(data/spec의 sol·base)
    const SOL = !c.spec ? c.SOL : Object.fromEntries(Object.entries(c.SOL).map(([t, x]) => { const ex = c.spec.S[t]; return [t, !ex ? x : Object.assign({}, x, { secs: x.secs.map(s => Object.assign({}, s, { basic: ex.spec.base ? SPEC.solBase(ex, String(s.no)) : s.basic, title: SPEC.solTitle(ex, String(s.no), s.title), body: SPEC.solBody(ex, String(s.no), s.body) })) })]; }));
    const { sec, res, picks, mapped, flat, rm, topo, hostsTx, extend, baseTask, backbone: BB, shared } = c; // shared: 연결표 과제에서 다른 요구사항 항목으로 함께 채점하는 요구사항 → 그 항목 번호
    const newNo = {}; flat.forEach(f => { if (!f.src.placeholder) for (const n of f.src.sol || [f.src.no]) (newNo[`${f.task}|${n}`] = newNo[`${f.task}|${n}`] || []).push(f.no); }); // 나눈 항목은 새 번호가 여럿, sol = 추가 작성 항목이 기대는 기출솔루션 절의 번호
    const nosOf = i => flat.filter(f => f.pick === i).map(f => f.no);
    const head = task => s => {
      let tags = []; const t = s.replace(/\\~/g, '~').replace(TAIL_TAGS, m => { tags = solTags(m); return ''; }).trim();
      const nn = [...new Set(tags.flatMap(n => newNo[`${task}|${n}`] || []))].sort((a, b) => a - b);
      return zoneHosts(task, rm(task, t)) + (nn.length ? '  [' + nn.join('] [') + ']' : '');
    };
    // 섞은 1과제의 "(SERVER를 뺀) 모든 장비" 제목은 그 기출 구역의 장비만 — 과제지 주의 사항과 같다. 그대로 두면 다른 구역 장비까지
    // 명령이 돌고(방화벽에 막혀 실패) 풀이 랩도 모든 장비에 적용한다
    const zones = sec === 1 && c.spec && topo && new Set(topo.hosts.flatMap(h => h.src || [])).size > 1;
    const zoneHosts = (task, title) => {
      const m = zones && /(?:(\S+(?:\s*[,·]\s*\S+)*?)\s*(?:을|를)\s*(?:뺀|제외한)\s*)?모든\s*(?:Linux\s*|리눅스\s*)?(?:호스트|장비)/i.exec(title);
      if (!m) return title;
      const out = new Set(String(m[1] || '').split(/[,·\/\s]+/).map(x => x.toLowerCase()));
      const hs = topo.hosts.filter(h => !h.l2 && (h.src || []).includes(task) && !out.has(h.name.toLowerCase())).map(h => h.name).join(' · ') || '해당 장비 없음';
      // 풀이 랩은 제목에서 "—" 앞의 장비 이름만 읽으므로 목록을 맨 앞에 둔다
      const rest = (title.slice(0, m.index) + title.slice(m.index + m[0].length)).replace(/[—–]\s*(?=\(|$)/, '').replace(/^[\s—–:·]+|[\s—–:·]+$/g, '').replace(/\s{2,}/g, ' ');
      return rest ? `${hs} — ${rest}` : hs;
    };
    // 1) 요구사항(모듈)마다 솔루션 절 고르기: 원본 채점 번호가 겹치는 절 → 없으면 분류·제목 단어로 추정
    const plan = picks.map((p, i) => {
      const S = (SOL[p.task] || {}).secs || [];
      const own = c.spec && ((c.spec.S[p.task].spec.mods[p.id.slice(p.task.length + 1)] || {}).sol);
      if (own) return { hits: own.map(no => S.findIndex(s => String(s.no) === no)).filter(k => k >= 0), how: 'tag' };
      const nos = new Set(mapped[i].flatMap(it => it.sol || [it.no]));
      // 함께 채점하는 요구사항: 그 항목이 붙은 절 가운데 제목·분류가 이 요구사항과 맞는 것(없으면 전부)
      if (!nos.size && shared && shared[i]) {
        const ns = new Set(shared[i].map(x => x.no)), H = S.map((s, k) => k).filter(k => S[k].tags.some(n => ns.has(n))), cre = (G.CATS.find(([n]) => n === p.cat) || [])[1], pt = new Set(toks(`${p.title} ${p.host || ''}`));
        const f = H.filter(k => (cre && cre.test(S[k].title)) || toks(S[k].title).some(w => pt.has(w)));
        if (f.length || H.length) return { hits: f.length ? f : H, how: 'tag' };
      }
      let hits = S.map((s, k) => [k, s.tags.filter(n => nos.has(n)).length]).filter(x => x[1] > 0).sort((a, b) => a[0] - b[0]).map(x => x[0]);
      // 나눈 항목(한 채점 항목을 여러 모듈이 나눠 가짐)으로 잡힌 절은 그 모듈 분류에 맞는 제목만
      if (mapped[i].some(it => it.part)) { const cre = (G.CATS.find(([n]) => n === p.cat) || [])[1]; const f = cre ? hits.filter(k => cre.test(S[k].title)) : hits; if (f.length) hits = f; }
      let how = 'tag';
      if (!hits.length) {
        const pt = new Set(toks(`${p.title} ${p.host || ''}`));
        // 요구사항 본문에 나오는 기술 분류(예: "도메인 서비스" 본문의 DNS·Active Directory) — 절 제목·소제목(###)과 맞춰 본다
        // (표 안의 호스트 이름 "VPN.HUB.COM" 같은 것에 끌려가지 않게 본문 문장만, 2번 이상 나온 분류만)
        const body = String(p.text || '');
        const textCats = [...HINTS, ...G.CATS].filter(([, re]) => (body.match(new RegExp(re.source, 'gi')) || []).length >= 2).map(([, re]) => re);
        const subs = s => s.body.split('\n').filter(l => /^#{3,5} /.test(l)).join(' ');
        const sc = S.map((s, k) => {
          if (s.basic) return [k, 0];
          const where = `${s.title} ${subs(s)}`;
          return [k, (G.CATS.some(([n, re]) => n === p.cat && re.test(s.title)) ? 2 : 0) + toks(s.title).filter(w => pt.has(w)).length * 1.5 + (textCats.some(re => re.test(where)) ? 1.5 : 0)];
        }).filter(x => x[1] >= 1.5).sort((a, b) => b[1] - a[1]);
        if (sc.length) { hits = sc.filter(x => x[1] >= sc[0][1] - 0.5).slice(0, 2).map(x => x[0]).sort((a, b) => a - b); how = 'guess'; }
      }
      return { hits, how };
    });
    const tasks = [...new Set(picks.map(p => p.task))];
    // 4과제는 기준 기출 원본 토폴로지를 쓰므로 기본 구성도 기준 기출 것만
    const basics = tasks.filter(t => sec !== 4 || t === baseTask).map(t => [t, ((SOL[t] || {}).secs || []).map((s, k) => [s, k]).filter(([s, k]) => s.basic && (c.spec || !plan.some((pl, i) => picks[i].task === t && pl.hits.includes(k))))]);
    // 솔루션에만 있는 주소 대역 등록(rm 전에)
    if (extend) {
      plan.forEach((pl, i) => pl.hits.forEach(k => extend(picks[i].task, SOL[picks[i].task].secs[k].body)));
      basics.forEach(([t, list]) => list.forEach(([s]) => extend(t, s.body)));
    }
    const devNames = topo ? new Set(topo.hosts.map(h => h.name.toLowerCase())) : null;
    const inText = (n, text) => c.spec ? text.split('\n').some(l => hostWord(n).test(l) && !/^\s*(mail|client|public): /.test(l)) : nameRe(n).test(text); // 연결표 과제는 단어가 장비 이름일 때만(remote_addrs·smtpd_client·mail: 제외)
    // 다른 VM 안에 만드는 중첩 VM(nested)은 구성표에 안 나와도, 그것을 담는 VM이 있으면 답안이 만드는 장비다(2020-2 클러스터의 WEB)
    const missingHosts = (task, text) => !devNames ? [] : [...new Set((hostsTx[task] || []).filter(h => !(h.nested && devNames.has(String(h.nested).toLowerCase()))).map(h => h.name).filter(n => !devNames.has(n.toLowerCase()) && inText(n, text)))];
    // 연결표 과제: 없는 장비가 나오는 줄을 그대로 적어 어느 줄을 건너뛸지 알 수 있게
    // 과제지가 주소를 준 DNS 레코드는 장비가 없어도 만든다("이 과제에서는 mail 디바이스를 구성하지 않습니다")
    const given = l => { const m = /\s(?:A|AAAA)\s+([\da-f.:]{7,})\s*(?:[;#].*)?$/i.exec(l); return !!m && String(c.taskText || '').includes(m[1]); };
    // 이름이 주석에만 있는 명령(그 줄은 쳐야 한다)과 '확인 — 장비' 같은 제목은 적지 않는다
    const missNote = (mh, txt) => {
      let fence = false;
      const ls = txt.split('\n').filter(l => { if (/^\s*```/.test(l)) { fence = !fence; return false; } return l.trim() && !/^(#{3,6} |\*\*확인\*\*)/.test(l) && !given(l) && mh.some(n => inText(n, fence ? l.replace(/(^|\s)[#!](\s.*)?$/, '') : l)); }).map(l => l.trim().replace(/`/g, '').slice(0, 70));
      return `> 이 과제에는 ${mh.join(', ')} 장비가 없습니다 → ${ls.length ? `아래 줄에서 그 장비 몫만 건너뜁니다: ${ls.slice(0, 4).map(l => '`' + l + '`').join(' · ')}${ls.length > 4 ? ` 외 ${ls.length - 4}줄` : ''}` : '이름이 나와도 그 장비 몫만 빼고 읽습니다(명령은 그대로 칩니다).'}`;
    };
    // 절 안의 소제목 블록(### …) 중 이 패키지에 없는 장비만 다루거나, 이 패키지에 없는 원본 채점 번호만 붙은 블록은 뺀다(코드 블록 안 # 줄은 소제목 아님)
    const devOk = n => devNames && devNames.has(n.toLowerCase());
    const prune = (task, text, keepNo) => {
      const chunks = [[]]; let fence = false;
      for (const l of text.split('\n')) { if (/^\s*```/.test(l)) fence = !fence; if (!fence && /^#{3,6} /.test(l)) chunks.push([]); chunks[chunks.length - 1].push(l); }
      const all = (hostsTx[task] || []).map(h => h.name);
      let cut = 0;
      const out = chunks.filter((c, k) => {
        if (!k || !c.length || !/^#{3,6} /.test(c[0])) return true;
        const h = c[0], named = all.filter(n => nameRe(n).test(h));
        if (devNames && named.length && named.every(n => !devOk(n))) { cut++; return false; }
        const tags = [...h.matchAll(/\[(\d+)\]/g)].map(m => +m[1]);
        if (keepNo && tags.length && tags.every(n => !keepNo(n))) { cut++; return false; }
        return true;
      });
      // 코드 블록 밖의 목록·표 줄도, 이름이 나오는 장비가 전부 이 패키지에 없으면 뺀다(예: "- HYPERV1·2: 두 번째 NIC …")
      if (devNames) for (const c of out) {
        let fz = false; const keep = [];
        for (const l of c) {
          if (/^\s*```/.test(l)) fz = !fz;
          const named = !fz && /^\s*([-*|]|\d+[.)])\s/.test(l) ? all.filter(n => nameRe(n).test(l) || (/\d$/.test(n) && nameRe(n.replace(/\d+$/, '')).test(l) && new RegExp(`${n.replace(/\d+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\d?[·,/]\\s*${n.match(/\d+$/)[0]}`, 'i').test(l))) : [];
          if (named.length && named.every(n => !devOk(n))) { cut++; continue; }
          keep.push(l);
        }
        c.splice(0, c.length, ...keep);
      }
      return { text: out.map(c => c.join('\n')).join('\n'), cut };
    };
    // 공통 블록("모든 장비")의 hostname·Rename-Computer는 한 장비 이름으로 적혀 있다 — 그 장비가 이 조합에 없으면 제목에 있는 첫 장비 이름으로(2022-3 PUBLIC-R, 2023-3 HUBWIN)
    const ownHost = (task, text) => {
      const all = (hostsTx[task] || []).map(h => h.name); let cur = '', fence = false;
      return text.split('\n').map(l => {
        if (/^\s*```/.test(l)) fence = !fence;
        if (!fence && /^#{3,6} /.test(l)) cur = all.filter(n => devOk(n) && nameRe(n).test(l)).sort((a, b) => l.indexOf(a) - l.indexOf(b))[0] || '';
        return fence && cur ? l.replace(/^(hostname |Rename-Computer (?:-NewName )?)(\S+)(\s*| -Restart\s*)$/, (m, a, n, z) => all.includes(n) && !devOk(n) ? a + cur + z : m) : l;
      }).join('\n');
    };
    const TODO = '(연결 구간 — 작성 필요)';
    // 연결표 과제: 본문의 "6장"(기출솔루션 절 번호)은 이 모범답안의 요구사항 번호로, 다른 기출솔루션 링크는 글로 바꾼다
    const placed = {}, chap = (task, t) => !c.spec ? t : t.replace(/\[([^\]]*)\]\(\.\.\/(\d{4}-\d)\/[^)]*\)/g, (_, a, d) => `기출솔루션 ${a.includes(d) ? a : d + ' ' + a}`).replace(/(?<![\d-] ?)(?<!\d{4}-\d )\b(\d{1,2})장(?=[\s)(,·의에을를이은는과와부보까로도대]|$)/g, (_, n) => `\u0001${task}|${n}\u0001`);
    // 받는 사람에게는 기출솔루션 문서가 없다 → 이 답안에 안 실린 절은 번호가 아니라 제목으로 가리킨다
    const goneSec = (t, n) => { if (+n === 0) return '시스템 구성표'; const s = ((SOL[t] || {}).secs || []).find(x => String(x.no) === String(n)); return s ? `"${rm(t, String(s.title).replace(/\s*[(\[].*$/, '').trim())}"(이 과제에는 없음)` : '이 과제에 없는 절'; };
    let todo = 0;
    const L = [];
    const vn = c.spec ? c.spec.verify.filter(v => !v.ok) : null, checked = vn && !vn.length;
    L.push(`# 모범답안${checked ? '' : ' (초안)'} — 2027 WSC 랜덤 조합 제${sec}과제 (seed ${res.seed})`, '');
    L.push(`> 자동으로 만든 답안입니다. 요구사항마다 기출솔루션의 해당 절을 가져와${sec === 4 ? ' 그대로 실었습니다(4과제는 .pka 자동채점 때문에 원본 값 유지).' : ' 장비 이름·도메인·계정·암호·IP 대역을 이 패키지 값으로 바꿨습니다.'}`);
    const headAt = L.push('') - 1; L.push('');
    L.push('| # | 요구사항 | 출처 | 솔루션 절 | 채점 번호 |', '|---|---|---|---|---|');
    picks.forEach((p, i) => L.push(`| ${i + 1} | ${p.label || p.title} | ${p.task} | ${plan[i].hits.map(k => '§' + SOL[p.task].secs[k].no).join(' ') || '없음'}${plan[i].how === 'guess' ? ' (추정)' : ''} | ${nosOf(i).join(', ')} |`));
    L.push('');
    // 작업 순서 표는 아래 절을 다 쓴 뒤 여기에 끼운다(실제로 실린 절만)
    const orderAt = L.length, shown = {};
    const zoneLinks = () => {
      if (sec === 1) L.push(`### 0-${++bn}. 기출 구역 연결 (${topo.backbone} INTERNET 구간) (기본 구성 뒤)`, '', `섞은 기출 구역마다 경계 장비 하나에 INTERNET 구간 주소(★)를 주고, 다른 구역 내부망으로 가는 정적 경로를 넣습니다.`, '');
      else L.push(`### 0-1-1. 기출 구역 연결 (${topo.backbone} INTERNET 구간)`, '', `섞은 기출 구역마다 경계 장비 하나에 INTERNET 구간 주소(★)를 주고, 다른 구역 내부망으로 가는 정적 경로를 넣습니다.`, '');
        for (const z of backboneZones(topo)) L.push(...backboneConfig(z, sec), '');
        L.push(`- 이 장비의 경로 표(\`ip route\` · \`show ip route\`)에는 ${topo.backbone}과 위 경로가 더 나옵니다. 아래 절에 "다른 경로가 없어야 정답"이라고 적혀 있어도 이 줄은 맞는 것입니다.`);
        L.push('- 구역 안의 다른 라우터·서버가 상대 구역에 가야 하면 경계 장비를 기본 게이트웨이로 쓰거나, 그 구역 라우팅 프로토콜에 정적 경로를 재분배(`redistribute static`)합니다.', '- 방화벽 정책·NAT를 쓰는 구역은 상대 구역 대역을 허용하고 NAT 예외로 둡니다. 구역끼리 DNS를 조회해야 하면 조건부 전달자/forwarders를 추가합니다.', '');
    };
    // 0. 기본 구성
    L.push('## 0. 기본 구성', '');
    if (topo) {
      L.push('### 0-1. 주소 설정 (시스템 구성표와 같음)', '', '| 장비 | 주소 | 비고 |', '|---|---|---|');
      for (const h of topo.hosts) L.push(`| ${h.name} | ${h.l2 ? (h.mgmtIfs.map(f => `${f.ip}/${f.len} (관리)`).join('<br>') || '-') + ` · L2, ${h.uplink.join('·')}에 연결` : h.ifs.map(f => f.ip === 'DHCP' ? 'DHCP' : `${f.ip}/${f.len}${f.extra ? ' ★' : ''}`).concat(c.spec ? h.ip6 || [] : []).join('<br>') || '-'} | ${(h.src || []).join(', ')}${h.ifs.some(f => f.extra) ? ' · ★ 기출 구역 연결용 새 주소' : ''} |`);
      L.push('');
      if (topo.backbone && sec !== 1) zoneLinks();
    } else if (sec === 4) L.push('- 주소는 기준 기출 원본 토폴로지 그대로입니다(과제지 부록 구성도 참고).', '');
    let bn = topo ? 1 : 0;
    // 장비 이름: 기출 답지는 표·설명으로만 적은 곳이 많아 장비마다 칠 명령을 먼저 둔다(뒤 절이 다른 이름을 정하면 그 값이 덮어씀)
    const named = sec === 1 && topo ? topo.hosts.filter(h => !h.l2).map(h => h.name) : [];
    // 클라이언트는 /etc/hosts의 설치 때 이름도 바꾼다 — 안 그러면 자기 이름 조회가 10초씩 걸려 sudo·sssd가 늦어진다(랩 2026-12-24). 서버는 뒤 절이 긴 이름(FQDN)을 덧붙이므로 마무리에서 한다
    const clients = new Set(named.length ? topo.hosts.filter(h => h.role === 'client').map(h => h.name) : []);
    // 이름에 점이 있으면(2022-1 ADM.KVM) 짧은 이름도 적는다 — Firefox는 켜질 때 점 앞의 이름을 찾는데, 인터넷이 없는 망에서는 DNS 답을 40초 기다린다(랩 2026-12-24: 40.6초 → 0.5초)
    const short = n => n.includes('.') ? ' ' + n.split('.')[0] : '';
    if (named.length) L.push(`### 0-${++bn}. 장비 이름`, '', ...named.flatMap(n => [`#### ${n}`, '', '```bash', `hostnamectl set-hostname ${n}`, ...(clients.has(n) ? [`sed -i "s/^127\\.0\\.1\\.1.*/127.0.1.1 ${n}${short(n)}/" /etc/hosts`] : []), '```', '']));
    // 리눅스 과제의 라우터·방화벽은 패킷 전달을 켜야 다른 대역에 닿는다. 기출 답지는 이 줄을 라우팅·방화벽 절에 두는 일이 많아
    // 그 요구사항이 안 뽑히면 답안에서 통째로 빠진다(답안대로 해도 scp 등이 안 됨) → 기본 구성에 늘 넣는다
    const fwd = sec === 1 && topo ? topo.hosts.filter(h => !h.l2 && /^(router|firewall|isp)$/.test(h.role) && new Set(h.ifs.map(f => f.net).filter(Boolean)).size > 1).map(h => h.name) : [];
    if (fwd.length) L.push(`### 0-${++bn}. 패킷 전달(라우터·방화벽)`, '', `#### ${fwd.join(', ')}`, '', '**IP forwarding 켜기** — 대역 사이를 잇는 장비는 이 설정이 없으면 다른 대역으로 아무것도 넘어가지 않습니다', '```bash', 'echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/90-forward.conf', 'echo "net.ipv6.conf.all.forwarding=1" >> /etc/sysctl.d/90-forward.conf', 'sysctl --system', '```', '');
    // DHCP 요구사항이 안 뽑힌 조합의 클라이언트는 고정 주소가 된다 — 답안에 주소·DNS를 넣는 단계(연결표 dhcp의 static)
    const fixed = c.spec ? Object.entries(c.spec.S).flatMap(([t, ex]) => Object.entries(ex.spec.dhcp || {}).filter(([h, d]) => d.static && !ex.has(d.by) && ex.keep.includes(h)).map(([h, d]) => [t, h, d, ex])) : [];
    if (fixed.length) L.push(`### 0-${++bn}. 고정 주소 클라이언트`, '', sec === 1 ? '이 과제에는 이 장비에 주소를 줄 DHCP 서버가 없어 주소와 DNS 서버를 직접 넣습니다(NetworkManager).' : '이 과제에는 이 장비에 주소를 줄 DHCP 요구사항이 없어 직접 넣습니다. 아래 절에 "DHCP로 받는다"고 적혀 있어도 이 과제에서는 이 값을 씁니다. (`GUI` `ncpa.cpl` → Ethernet0 우클릭 → 속성 → 인터넷 프로토콜 버전 4 → 속성)', '', ...fixed.flatMap(([t, h, d, ex]) => {
      const ds = d.static.dns && SPEC.cond(d.static.dns[0], ex.has) && d.static.dns[1], [ip, len] = d.ip.split('/');
      if (sec !== 1) return [`#### ${rm(t, h)}`, '', '```powershell', rm(t, `New-NetIPAddress -InterfaceAlias Ethernet0 -IPAddress ${ip} -PrefixLength ${len} -DefaultGateway ${d.static.gw}`), ...(ds ? [rm(t, `Set-DnsClientServerAddress -InterfaceAlias Ethernet0 -ServerAddresses ${ds}`)] : []), '```', ''];
      const dns = d.static.dns && SPEC.cond(d.static.dns[0], ex.has) ? ` ipv4.dns ${d.static.dns[1]}` : '';
      return [`#### ${rm(t, h)}`, '', '```bash', "C=$(nmcli -g NAME,TYPE con show --active | awk -F: '/ethernet/{print $1; exit}')", rm(t, `nmcli con mod "$C" ipv4.method manual ipv4.addresses ${d.ip} ipv4.gateway ${d.static.gw}${dns}`), 'nmcli con up "$C"', 'sleep 3', '```', ''];
    }));
    // 고정 주소로 바뀐 PC가 기출 표에는 "DHCP"로 적혀 있다 — 그 칸을 이 과제 값으로(주소·이름은 rm이 바꾼다)
    const fixDhcp = (t, body) => { const F = fixed.filter(f => f[0] === t); return !F.length ? body : body.split('\n').map(l => {
      if (!/^\|.*\|\s*DHCP\s*\|/.test(l)) return l;
      const cells = l.split('|'), names = cells[1].split(/\s*[,/·]\s*/).map(x => x.replace(/[*`]|\(.*?\)/g, '').trim()).filter(Boolean), hit = names.map(n => F.find(f => f[1].toLowerCase() === n.toLowerCase()));
      if (!hit.some(Boolean)) return l;
      const val = g => hit.map((f, i) => (names.length > 1 ? names[i] + ' ' : '') + (f ? g(f[2]) : 'DHCP')).join(' · '); let k = 0;
      return cells.map(x => x.trim() !== 'DHCP' ? x : ` ${val(k++ ? d => d.static.gw : d => d.ip)} `).join('|');
    }).join('\n'); };
    basics.forEach(([t, list]) => list.forEach(([s]) => {
      const txt = ownHost(t, prune(t, chap(t, rm(t, fixDhcp(t, s.body)))).text);
      placed[`${t}|${s.no}`] = '0. 기본 구성'; shown[`${t}|${s.no}`] = txt;
      L.push(`### 0-${++bn}. ${rm(t, s.title)} (출처 ${t} §${s.no})`, '', shiftHeads(txt, 2, head(t)), '');
      const mh = missingHosts(t, txt); if (mh.length) L.push(c.spec ? missNote(mh, txt) : `> ⚠ 이 패키지 구성에 없는 장비가 나옵니다: ${mh.join(', ')} → 해당 줄은 빼세요.`, '');
    }));
    // 떨어져 있던 장비 연결 — 기본 구성 절이 interfaces 파일을 새로 쓰므로 그 뒤에 덧붙인다
    if (topo && topo.backbone && sec === 1) zoneLinks();
    const br = (topo && topo.bridges) || [];
    if (br.length) {
      const nic = k => ['ens33', 'ens37', 'ens38', 'ens39', 'ens40', 'ens41'][k] || `ens${33 + k}`;
      L.push(`### 0-${++bn}. 떨어져 있던 구간 연결 (기본 구성 뒤)`, '', '서버만 있는 구간은 아래 장비가 인터페이스를 하나 더 가지고 잇습니다. 그 구간 장비의 기본 게이트웨이는 그 주소입니다.', '');
      for (const b of br) {
        L.push(`#### ${b.gw}`, '', `**${b.net} 구간 인터페이스**`, '```bash', `printf '\\nauto ${nic(b.k)}\\niface ${nic(b.k)} inet static\\n    address ${b.ip}/${b.len}\\n' >> /etc/network/interfaces`, `ifup ${nic(b.k)}`, '```', '');
        for (const h of b.hosts) L.push(`#### ${h}`, '', `**기본 게이트웨이 ${b.ip}**`, '```bash', `printf '#!/bin/sh\\nip route replace default via ${b.ip} 2>/dev/null || true\\n' > /etc/network/if-up.d/zz-gateway`, 'chmod +x /etc/network/if-up.d/zz-gateway', `ip route replace default via ${b.ip}`, '```', '');
      }
    }
    // DHCP 클라이언트는 서버를 만들기 전에 켜져 주소 요청에 실패한 뒤 한동안 다시 묻지 않는다 → 서버를 만든 바로 뒤에, 그리고 맨 끝(중계·VPN까지 된 뒤)에 다시 받는다
    // 바로 뒤에 안 하면 그 사이의 클라이언트 단계(인증서 받기 등)가 주소 없이 실패한다(2024-1 PUBCLIENT, 랩 2026-12-26)
    const leases = sec === 1 && topo ? topo.hosts.filter(h => !h.l2 && h.ifs.some(f => f.ip === 'DHCP')).map(h => h.name) : [];
    const isDhcp = t => /kea-dhcp4-server|isc-dhcp-server/.test(t);
    // 1~N. 요구사항별
    const owner = new Map();
    picks.forEach((p, i) => {
      const nn = nosOf(i);
      L.push(`## ${i + 1}. ${p.label || p.title}${nn.length || !c.spec ? `  [${nn.join('] [')}]` : ''}`, '', `- 출처: ${p.task}${p.host ? ' / ' + rm(p.task, p.host) : ''} · 분류: ${p.cat}`, '');
      for (const a of c.answers || []) if (a.id === p.id) L.push(`> **이 조합에서 달라지는 점**: ${rm(p.task, a.text)}`, '');
      const pl = plan[i];
      if (!pl.hits.length && mapped[i] && mapped[i].length && mapped[i].every(it => it.extra)) {
        // 원본 채점지·기출솔루션에 없는 요구사항(추가 작성 채점 항목): 채점 항목의 기대값을 설정 목표로 적는다
        L.push('> 원본 기출솔루션에 이 요구사항 절이 없습니다. 아래 추가 작성 채점 항목의 기대값을 만족하도록 설정하세요(과제지 요구사항 문구 기준).', '');
        for (const it of mapped[i]) L.push(`- **${rm(p.task, it.title)}** — ${rm(p.task, String(it.detail || '').split('\n').filter(Boolean).join(' / '))}`);
        L.push(''); return;
      }
      if (!pl.hits.length) { todo++; L.push(`**${TODO}** 기출솔루션 ${p.task}에서 이 요구사항에 맞는 절을 찾지 못했습니다. 과제지 요구사항과 채점기준표 ${nn.join(', ')}번을 보고 직접 작성하세요.`, ''); return; }
      if (pl.how === 'guess') L.push('> ⚠ 원본 채점 번호로 연결되지 않아 제목·분류로 고른 절입니다 — 맞는 내용인지 확인하세요.', '');
      for (const k of pl.hits) {
        const key = p.task + '|' + k, s = SOL[p.task].secs[k];
        if (owner.has(key)) { const j = owner.get(key); L.push(`- → ${j + 1}번(${picks[j].label || picks[j].title})에서 함께 설정합니다 (${p.task} §${s.no}).`, ''); continue; }
        owner.set(key, i); if (!s.basic || !c.spec) placed[`${p.task}|${s.no}`] = `${i + 1}번(${p.label || p.title})`;
        if (c.spec && s.basic) { L.push(`- → 0. 기본 구성(${p.task} §${s.no} ${rm(p.task, s.title)})에서 설정합니다.`, ''); continue; }
        // 연결표 과제는 어떤 소제목을 뺄지 표(sol)에 적혀 있다 — 채점 번호만 보고 빼면 다른 항목에 필요한 설정까지 빠짐
        const pr = prune(p.task, chap(p.task, rm(p.task, s.body)), c.spec ? null : n => !!newNo[`${p.task}|${n}`]), txt = pr.text;
        if (c.spec && !txt.replace(/^#.*$/gm, '').trim()) continue; // 이 조합에서는 내용이 모두 빠진 절(위 안내로 대신함)
        shown[`${p.task}|${s.no}`] = txt;
        L.push(`### ${head(p.task)(s.title + ' ' + s.tags.map(n => `[${n}]`).join(' '))}  (출처 ${p.task} §${s.no})`, '', shiftHeads(txt, 1, head(p.task)), '');
        if (leases.length && isDhcp(txt)) L.push(`#### ${leases.join(', ')}`, '', '**주소 다시 받기** — 클라이언트는 DHCP 서버가 생기기 전에 켜져 주소가 없습니다. 지금 다시 받아야 뒤의 클라이언트 단계가 됩니다(중계·VPN 뒤에 있는 클라이언트는 맨 끝에서 받습니다)', '```bash', 'if command -v nmcli >/dev/null; then nmcli -w 20 device connect ens33; else ifdown ens33; ifup ens33; fi || echo "아직 주소를 못 받음 — DHCP 서버가 VPN 너머에 있으면 VPN을 만든 뒤에 받습니다"', '```', '');
        const extra = s.tags.filter(n => !newNo[`${p.task}|${n}`] && new RegExp(`\\[${n}\\]`).test(txt));
        if (pr.cut && !c.spec) L.push(`> 이 패키지에 없는 장비·채점 항목만 다루는 소제목 ${pr.cut}개는 뺐습니다.`, '');
        if (extra.length && !c.spec) L.push(`> ⚠ 이 절에는 이 패키지에 없는 원본 채점 항목(${p.task} ${extra.map(n => `[${n}]`).join(' ')})의 설정도 들어 있습니다 → 해당 부분은 빼도 됩니다.`, '');
        const mh = missingHosts(p.task, txt); if (mh.length) L.push(c.spec ? missNote(mh, txt) : `> ⚠ 이 패키지 구성에 없는 장비가 나옵니다: ${mh.join(', ')} → 해당 부분은 빼거나 패키지의 다른 장비로 옮기세요.`, '');
      }
    });
    L[headAt] = `> 제목 끝 [n]은 이 패키지 채점기준표 번호입니다.${todo ? ` "${TODO}" 표시 ${todo}곳과 ⚠ 메모는 직접 손봐야 합니다.` : ''} ` + (checked ? '요구사항마다의 답안은 실제 장비(VM · CML)에 넣어 채점해 봤고, 주소와 섞은 조합은 이 과제에 맞게 자동으로 바꾼 것이라 따로 돌려 보지는 않았습니다.'
      : vn ? `실제 장비에서 아직 채점해 보지 못한 답안: ${vn.map(v => `${v.task} ${v.title}`).join(', ')}` : `실제 장비(${sec === 3 ? 'CML' : sec === 4 ? 'Packet Tracer' : 'VMware'})에서 채점해 보기 전입니다.`);
    if (c.spec) L.splice(orderAt, 0, ...workOrder(c, tasks, SOL, shown, placed, !!(topo && topo.backbone)));
    // 확인 필요
    if (leases.length && isDhcp(L.join('\n'))) L.push('## 마무리 — DHCP 클라이언트 주소 다시 받기', '', `#### ${leases.join(', ')}`, '', '**연결 다시 하기** — 뒤에서 DHCP 설정을 바꿨으면 새로 받아야 반영됩니다', '```bash', 'if command -v nmcli >/dev/null; then nmcli device connect ens33; else ifdown ens33; ifup ens33; fi', '```', '');
    // 서버도 자기 이름이 /etc/hosts에 끝내 없으면 첫 조회가 10초 걸린다(웹 로그인 요청이 끊김, 랩 2026-12-24). 앞 절이 이름을 넣었으면 건드리지 않는다
    const servers = named.filter(n => !clients.has(n));
    if (servers.length) L.push('## 마무리 — 서버 이름 등록', '', `#### ${servers.join(', ')}`, '', '**자기 이름 등록** — 설치할 때 이름(`127.0.1.1`)이 남아 있으면 자기 이름을 DNS에 묻다가 로그인·LDAP이 10초씩 늦어집니다', '```bash', 'grep -qiw "$(hostname)" /etc/hosts || sed -i "s/^127\\.0\\.1\\.1.*/127.0.1.1 $(hostname)/" /etc/hosts', '```', '');
    L.push('## 확인 필요', '');
    const multi = cat => new Set(picks.filter(p => p.cat === cat).map(p => p.task)).size > 1;
    if (tasks.length > 1 && sec !== 4) L.push('- 여러 기출을 섞었으므로 기출마다 따로 있던 서비스(DNS 영역, CA, 디렉터리, 라우팅 도메인)를 하나로 쓸지 각각 둘지 정하고, 서로 참조하는 설정(전달자·신뢰 CA·LDAP 주소 등)을 맞추세요.');
    for (const cat of ['DNS', '인증기관(PKI)', '디렉터리·인증', '라우팅']) if (multi(cat)) L.push(`- ${cat}: 서로 다른 기출 ${[...new Set(picks.filter(p => p.cat === cat).map(p => p.task))].join(', ')}의 설정이 함께 들어 있습니다 → 충돌 여부 확인.`);
    L.push(...(todo ? [`- "${TODO}" ${todo}곳 작성`] : []), `- 이 조합 그대로 확인하려면: ${sec === 3 ? 'CML 토폴로지(.yaml)에 설정을 넣고 채점스크립트.txt 명령으로 확인' : sec === 4 ? 'Packet Tracer에서 .pka 진행률(Assessment)과 채점기준표 확인' : 'VMware + vmrun watcher로 채점스크립트.txt 명령 실행'}`);
    if (sec !== 4) L.push('- 도메인에서 파생된 이름(NetBIOS 이름, 인증서 O=/OU=, VPN 프로파일 이름 등)은 자동으로 바꾸지 않았습니다.');
    // 이 조합에 없는 장비의 주소로 복사하는 scp 줄은 주석으로 바꾼다(그대로 치면 접속이 안 돼 거기서 멈춘다)
    const gone = new Set();
    if (topo) {
      const own = new Set(topo.hosts.flatMap(h => [...h.ifs, ...(h.mgmtIfs || [])].map(f => f.ip)));
      for (const t of tasks) for (const h of hostsTx[t] || []) if (!devNames.has(h.name.toLowerCase())) for (const x of h.ip4 || []) { const ip = rm(t, String(x).split('/')[0]); if (!own.has(ip)) gone.add(ip); }
    }
    const skipGone = md => md.replace(/^([ \t]*)(scp\b[^\n]*@(\d+\.\d+\.\d+\.\d+):[^\r\n]*)/gm, (m, sp, cmd, ip) => gone.has(ip) ? `${sp}# 이 과제에 없는 장비라 건너뜀: ${cmd}` : m);
    // 구역에 대상 장비가 없는 블록("SERVER를 뺀 모든 장비"인데 SERVER뿐)은 다음 제목 전까지 뺀다
    const dropEmpty = text => { let fence = false, skip = 0; return text.split('\n').filter(l => {
      const h = !fence && /^(#{1,6}) /.exec(l);
      if (h) { if (skip && h[1].length <= skip) skip = 0; if (!skip && l.includes('해당 장비 없음')) skip = h[1].length; }
      if (/^\s*```/.test(l)) fence = !fence;
      return !skip;
    }).join('\n'); };
    return { md: dropEmpty(skipGone(L.join('\n'))).replace(/\u0001(\d{4}-\d)\|(\d+)\u0001/g, (_, t, n) => placed[`${t}|${n}`] || goneSec(t, n)), todo, linked: plan.filter(p => p.hits.length).length };
  }

  // ───────────── 연결표 과제: 장비 이름·도메인 겹침 ─────────────
  // 장비 이름만 바꾸고 파일 경로·도메인·인증서 주체(CN=…)·하이픈으로 이어진 이름은 건드리지 않는다
  const hostWord = n => new RegExp(`(?<![A-Za-z0-9_/.=-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_/-]|\\.[A-Za-z]${/^(DC|OU|CN)$/i.test(n) ? '|\\s?=' : ''})`, 'g'); // 장비 이름이 DC면 LDAP 경로의 DC=는 그대로
  // 2과제(Windows)는 전체 이름의 첫 칸이 장비 이름이라, 이름이 바뀌면 전체 이름(DC.VDI.LOCAL)·공유 경로(\\dc\)·iSCSI 초기자(…microsoft:dc)·인증 기관이 만드는 파일(INET_ISP-CA.crt)도 같이 바뀐다. 두 칸짜리(ISP.NET)는 도메인이라 두고, 채점 정규식의 \.과 \b도 본다. 번호가 든 이름(dc1)은 보통 낱말이 아니라서 소문자로 홀로 쓴 것(역방향 레코드의 'dc1')도 바꾼다
  const winName = n => { const e = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp(`(?:(?<![A-Za-z0-9_.-])|(?<=\\\\[bs]))${e}(?=(?:\\\\?\\.[A-Za-z0-9-]+)+\\\\?\\.(?:local|com|net|org|ru|kr|aero)(?![A-Za-z0-9-]))|(?<=\\\\\\\\)${e}(?=\\\\)|(?<=microsoft:)${e}(?![A-Za-z0-9-])|(?<![A-Za-z0-9_-])${e}(?=_[A-Za-z0-9 ._-]+\\.(?:crt|cer)(?![A-Za-z0-9]))|(?<=\\\\[bs])${e}(?![A-Za-z0-9_/.-])${/\d/.test(n) ? `|(?<![A-Za-z0-9_/.=-])${e}(?![A-Za-z0-9_/-]|\\.[A-Za-z])` : ''}`, 'gi'); };
  // 이름 끝이 바뀌면 조사도 맞춘다: DC1은 → DC1-2는, DC2를 → DC2-3을
  const josa = (s, b) => s.replace(new RegExp(`(?<![A-Za-z0-9-])(${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(은|는|을|를|과|와|이|가|으로|로)(?![가-힣])`, 'gi'), (m, w, j) => { const d = b.slice(-1); if (!/\d/.test(d)) return m; const i = ['은는', '을를', '과와', '이가'].find(x => x.includes(j)); return w + (i ? i[/[013678]/.test(d) ? 0 : 1] : /[036]/.test(d) ? '으로' : '로'); });
  const sameCase = (w, b) => w === w.toUpperCase() ? b.toUpperCase() : w === w.toLowerCase() ? b.toLowerCase() : b;
  // 서로 다른 기출의 장비는 합치지 않는다. 이름이 같으면(대소문자만 다른 것 포함) 뒤의 것에 번호를 붙인다. 흔한 소문자 이름(client·mail)은 되도록 그대로
  function specRename(SP, U, RENAME) {
    const all = Object.entries(SP.hosts).flatMap(([t, l]) => l.map(h => ({ t, n: h.name, full: U.fn(t, h.name), k: h.fqdn || /\.[a-z]+$/.test(h.name) ? 0 : h.name === h.name.toLowerCase() ? 1 : 2 })));
    const used = new Set(), label = new Set(), taken = x => used.has(x.toLowerCase());
    for (const h of all.slice().sort((a, b) => a.k - b.k)) {
      let nn = h.full;
      if (taken(nn) || (h.k && label.has(nn.toLowerCase()))) { let n = 2; do { nn = h.full + (/\d$/.test(h.full) ? '-' : '') + n++; } while (taken(nn) || label.has(nn.toLowerCase()) || all.some(x => x.full.toLowerCase() === nn.toLowerCase())); (RENAME[h.t] = RENAME[h.t] || []).push([h.n, nn]); }
      used.add(nn.toLowerCase()); if (!h.k) label.add(nn.split('.')[0].toLowerCase());
    }
  }
  // 도메인 통일: 기준 기출 쪽으로 합쳐 보고, 같은 이름(FQDN)이 두 번 생기거나 같은 영역의 DNS 서버가 두 기출에 있으면 그 기출은 자기 도메인을 쓴다
  function specUnify(ID, SP) {
    const order = Object.keys(SP.hosts), T = (ID || {}).tasks || {}, own = {};
    const raw = t => [...SP.picks.map((p, i) => p.task === t ? [p.title, p.text, tableText(p), ...SP.mapped[i].map(it => it.detail)].join('\n') : ''), ...SP.hosts[t].map(h => `${h.name} ${h.fqdnNote}`), ...SP.notes.filter(n => n.task === t).map(n => n.text)].join('\n');
    const raws = Object.fromEntries(order.map(t => [t, raw(t)])), hasDns = t => SP.picks.some(p => p.task === t && p.cat === 'DNS');
    const names = (U, t) => new Set(U.fn(t, raws[t]).toLowerCase().match(/(?<![\w.@-])(?:[a-z0-9_-]+\.)+(?:com|net|org|local|kr|cloud|aero)(?![\w-])/g) || []);
    const bare = U => new Set([...Object.values(U.canon), ...Object.values(T).flatMap(x => Object.values(x.domains || {}))].map(x => x.toLowerCase()));
    const clash = (U, t, prev) => { const A = names(U, t), B = bare(U); return prev.some(q => { const Q = names(U, q); return [...A].some(x => Q.has(x) && (!B.has(x) || (hasDns(t) && hasDns(q)))); }); };
    // AD 포리스트(표의 forest)를 만드는 기출은 자기 도메인을 쓴다 — 합치면 같은 이름의 포리스트가 둘 생긴다(같은 이름끼리는 spec-core가 섞지 않음)
    for (const t of order.slice(1)) if (SP.S[t].spec.forest) own[t] = Object.assign({}, (T[t] || {}).domains);
    let U = makeUnify(ID, order, own);
    order.slice(1).forEach((t, i) => {
      const prev = order.slice(0, i + 1); if (own[t] || !clash(U, t, prev)) return;
      const d = (T[t] || {}).domains || {}, tryOwn = m => { own[t] = m; const V = makeUnify(ID, order, own); if (clash(V, t, prev)) { delete own[t]; return false; } U = V; return true; };
      if (tryOwn(Object.assign({}, d))) return;
      // 자기 도메인도 겹치면(2020-1·2025-1의 worldskills.org) 안 쓰는 기출 도메인으로
      const used = new Set(prev.flatMap(q => [...names(U, q)]).map(x => x.split('.').slice(-2).join('.'))), free = [...new Set([...Object.keys(T).filter(q => q >= '2020').sort(), ...Object.keys(T).filter(q => q < '2020').sort()].flatMap(q => Object.values(T[q].domains || {})))].filter(x => x.split('.').length === 2 && !/\.local$/.test(x) && !used.has(x) && !Object.values(d).includes(x));
      const m = {}; for (const role of Object.keys(d).sort((a, b) => d[a].length - d[b].length)) { const up = Object.keys(m).find(r => d[role].endsWith('.' + d[r])); m[role] = up ? d[role].slice(0, -d[up].length) + m[up] : used.has(d[role].split('.').slice(-2).join('.')) ? free.shift() : d[role]; }
      tryOwn(m);
    });
    U.own = own; return U;
  }

  // ───────────── 5. 패키지 ─────────────
  // data: { grading, hosts, topoImages:{ '2024-4': 'data:image/jpeg;base64,...' } }
  // opts: { fixedIp: true(기본)|false, vmCount: 0(자동)|N }
  function buildPackage(res, data, opts) {
    opts = opts || {};
    const sec = +res.section, fixedIp = opts.fixedIp !== false, vmWant = Math.max(0, parseInt(opts.vmCount, 10) || 0);
    const seedNum = parseInt(String(res.seed).replace(/\D/g, ''), 10) || 1;
    const r = G.rng(seedNum * 7919 + 13);
    // 분류는 제목 공백을 정리해 다시 매긴다("L1  및 L2 네트워킹"처럼 공백이 겹치면 L2 스위칭 대신 라우팅이 됐음). 뽑기 결과는 그대로
    // 연결표(data/spec)로 뽑은 과제: 본문·채점 항목·장비를 표대로 정한다(spec-core.js)
    const SP = res.spec && data.spec ? SPEC.resolve(res, data) : null, HDB = SP ? SP.hosts : data.hosts;
    const picks = SP ? SP.picks : res.picks.map(p => Object.assign({}, p, { cat: G.categorize({ title: String(p.title).replace(/\s+/g, ' '), host: p.host }) }));
    const shared = SP ? SP.shared : {};
    const mapped = SP ? SP.mapped : mapGrading(picks, data.grading, data.hosts, data.links, shared, data.exact);
    // 과제지에 없는데 원본 채점이 쓰는 주소(data/module_grading.json addr): 모듈 본문 끝에 원본 주소로 붙인다 → 아래 IP 대역 변환이 과제지·채점에 똑같이 적용
    //  채점 연결(mapGrading)이 끝난 뒤에 붙여서 연결 결과에는 영향이 없다
    //  unless = 그 값을 정의하는 모듈 id(tools/module_defs.js 자동 항목) — 정의 모듈이 같이 뽑혔으면 본문에 이미 있으므로 붙이지 않음
    const addrNotes = [], pickedIds = new Set(picks.map(p => p.id));
    if (!SP) picks.forEach((p, i) => { for (const a of (data.addr || {})[p.id] || []) { if ((a.unless || []).some(id => pickedIds.has(id))) continue; p.text = `${p.text || ''}
${a.text}`; addrNotes.push({ i, a }); } });
    const counts = {}; picks.forEach(p => counts[p.task] = (counts[p.task] || 0) + 1);
    const baseTask = SP ? picks[0].task : Object.entries(counts).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0][0];

    // IP 대역 변형 (1~3과제)
    let R = null;
    if (sec !== 4) {
      const groupsByTask = {}, v6ByTask = {};
      const tasks = SP ? Object.keys(counts) : Object.keys(counts).sort((a, b) => (counts[b] - counts[a]) || a.localeCompare(b));
      for (const t of tasks) {
        const set = new Set(), v6 = new Set();
        picks.forEach((p, i) => { if (p.task !== t) return; scanGroups(p.text, set, v6); scanGroups(tableText(p), set, v6); mapped[i].forEach(it => { scanGroups(it.detail, set, v6); scanGroups((it.cmds || []).join('\n'), set, v6); }); });
        for (const h of HDB[t] || []) { scanGroups([...(h.ip4 || []), ...(h.mgmt || []), ...(h.ip6 || []), h.lan || ''].join(' '), set, v6); }
        groupsByTask[t] = [...set].sort(); v6ByTask[t] = [...v6].sort();
      }
      R = makeRemap(r, groupsByTask, v6ByTask, fixedIp); if (SP) R.spec = true;
      // 같은 이름 ISP가 여러 기출에 있으면 하나의 ISP로 합치고, 뒤 기출의 ISP 주소는 기준 기출 쪽 대역에 붙인다
    }
    // 서로 다른 기출에 같은 이름 장비가 있으면 뒤 기출 쪽 이름을 바꾼다(흔한 단어 이름은 같은 장비로 합침)
    const RENAME = {};
    // 이름·암호 통일(data/identity.json): 도메인(역할별 기준 기출 쪽), 시험용 사용자 userNN, 장비 관리 계정 admin, 암호 Skill39**
    // 4과제는 .pka 자동채점과 맞물려 그대로 둔다
    const U = sec === 4 ? null : SP ? specUnify(data.identity, SP) : makeUnify(data.identity, Object.keys(counts).sort((a, b) => (counts[b] - counts[a]) || (a === baseTask ? -1 : b === baseTask ? 1 : a.localeCompare(b))));
    if (SP) specRename(SP, U, RENAME);
    else if (sec !== 4) {
      const COMMON = /^(mail|file|public|private|client\d*|server|www|ns\d*|proxy|web\d*|db|dns|dc|ca|vpn|isp|inet|router|switch|host|monitor)$/i;
      const order = Object.keys(counts).sort((a, b) => (counts[b] - counts[a]) || a.localeCompare(b));
      const allNames = new Set(order.flatMap(t => (data.hosts[t] || []).map(h => h.name.toLowerCase())));
      const claimed = new Map();
      for (const t of order) for (const h of data.hosts[t] || []) {
        if (/\./.test(h.name)) { // FQDN 이름(2019-1·2020-1의 fw 두 대씩)은 도메인을 통일한 뒤의 이름으로 겹침을 본다
          const same = x => claimed.has(x) && claimed.get(x) !== t, uni = x => U.fn(t, x).toLowerCase();
          let nn = h.name; for (let n = 2; same(uni(nn)); n++) nn = h.name.replace(/^[^.]+/, w => w + n);
          if (nn !== h.name) (RENAME[t] = RENAME[t] || []).push([h.name, nn, false]);
          claimed.set(uni(nn), t); continue;
        }
        const k = h.name.toLowerCase();
        if (claimed.has(k) && claimed.get(k) !== t && h.role !== 'isp' && !(COMMON.test(h.name) && h.name === h.name.toLowerCase())) {
          let n = 2, nn; do { nn = h.name + (/\d$/.test(h.name) ? "-" : "") + n++; } while (allNames.has(nn.toLowerCase()) || claimed.has(nn.toLowerCase()));
          (RENAME[t] = RENAME[t] || []).push([h.name, nn, COMMON.test(h.name)]); claimed.set(nn.toLowerCase(), t);
        } else if (!claimed.has(k)) claimed.set(k, t);
      }
    }
    const renameText = (task, s) => {
      if (s == null || !RENAME[task]) return s;
      let o = String(s);
      if (SP) { for (const [a, b] of RENAME[task]) { if (sec === 2) o = o.replace(winName(a), w => sameCase(w, b)); o = josa(o.replace(hostWord(a), b), b); } return o; }
      for (const [a, b, cs, ex] of RENAME[task]) o = o.replace(new RegExp(`(^|[^A-Za-z0-9-])(${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![A-Za-z0-9-])`, cs ? 'g' : 'gi'), (m, p, w) => p + (ex ? b : w === w.toLowerCase() ? b.toLowerCase() : w === w.toUpperCase() ? b.toUpperCase() : b));
      return o;
    };
    const rm = (task, s) => sec === 4 || s == null ? s : remapText(R, task, U.fn(task, renameText(task, String(s))));
    const titleOf = p => SP ? rm(p.task, p.title) : p.title; // 제목에 적힌 장비 이름도 바꾼다(2020-2 "DC2 - 두 번째 도메인 컨트롤러")
    const hostsTx = {};
    // 구성도의 장비 이름(FQDN 이름은 도메인 통일까지 — 2020-1 fw.skill39.net 등). 합침 계획에서 원본 장비를 찾을 때도 이 이름으로 맞춘다
    const hostName = (t, n) => SP ? ((RENAME[t] || []).find(x => x[0] === n) || [0, U.fn(t, n)])[1] : /\./.test(n) && U ? U.fn(t, renameText(t, n)) : renameText(t, n);
    const fillHostsTx = () => { for (const [t, list] of Object.entries(HDB)) hostsTx[t] = list.map(h => Object.assign({}, h, SP ? { notes: [h.role === 'client' ? 'GUI' : '', h.fqdnNote ? rm(t, h.fqdnNote) : '', ...h.memo].filter(Boolean) } : {}, { name: hostName(t, h.name), fqdn: /* 이름이 FQDN이면(2020-1 fw 2대) 본문과 같게 도메인 통일 */ h.fqdn && U ? U.fn(t, renameText(t, h.fqdn)) : h.fqdn,
      ...(h.uplink ? { uplink: h.uplink.map(n => renameText(t, n)) } : {}), ...(h.via ? { via: renameText(t, h.via) } : {}),
      ...((RENAME[t] || []).some(x => x[3] && x[0].toLowerCase() === h.name.toLowerCase()) ? { merged: true } : {}) })); };
    fillHostsTx();

    // 채점 항목 목록(최종 번호·배점)
    const flat = [];
    picks.forEach((p, i) => {
      if (shared[i] || (SP && !mapped[i].length)) return; // 다른 모듈의 채점 항목에서 함께 확인
      const its = mapped[i].length ? mapped[i] : [{ no: 0, title: `${p.title} 확인`, pts: 1, host: p.host || '', detail: '', cmds: [], placeholder: true }];
      its.forEach(it => flat.push({ pick: i, src: it, task: p.task }));
    });
    const TOT = G.totalOf(sec, res.part), pts = allocate(flat.map(f => f.src.pts || 1), TOT, STEP[sec]);
    flat.forEach((f, k) => { f.no = k + 1; f.pts = pts[k]; });
    // 시간·배점 균형(추정): 원본 채점 항목 하나의 몫 = 그 기출 경기시간 240분 × (원본 배점 ÷ 그 기출 총점)
    //   품질 기준: 예상 소요 = 경기시간의 80~95%, 항목당 배점은 기출 평균과 비슷하게(VM 수를 줄이면 항목이 적어져 커짐)
    const balance = (() => {
      const gOf = t => data.grading && data.grading[t];
      const est = flat.reduce((a, f) => { const g = gOf(f.task); return a + (g && g.total ? 240 * (f.src.pts || 1) / g.total : 10); }, 0);
      const same = Object.values(data.grading || {}).filter(g => +g.section === sec && g.items && g.items.length && g.total && (g.year >= 2020 || counts[g.id])); // 2018·2019는 섞었을 때만 평균에
      const avgPer = same.length ? same.reduce((a, g) => a + g.total / (g.items.filter(i => !i.extra).length || 1), 0) / same.length : 0;
      const per = flat.length ? TOT / flat.length : 0;
      const len = 240 * (res.part || 1), hrs = `${Math.round(len / 6) / 10}시간`;
      const b = { estMin: Math.round(est), ratio: Math.round(est / len * 100) / 100, items: flat.length, perItem: Math.round(per * 100) / 100, avgPerItem: Math.round(avgPer * 100) / 100, warn: [] };
      if (sec === 4) return b; // 4과제는 경기시간이 과제마다 달라(1~4시간) 판정하지 않음
      if (b.ratio < 0.8 && res.vmNeed) b.warn.push(`VM ${res.vmLimit}대 제한 때문에 예상 소요 ${b.estMin}분(경기시간의 ${Math.round(b.ratio * 100)}%)만 채움 — VM ${res.vmNeed}대 이상이면 80%를 넘음. VM 수를 늘리거나 다른 연도를 고를 것`);
      else if (b.ratio < 0.8) b.warn.push(`예상 소요 ${b.estMin}분 = 경기시간 ${hrs}의 ${Math.round(b.ratio * 100)}% (기준 80~95%) — 요구사항이 적어 시간이 남음: 요구사항을 더 뽑거나 경기시간을 줄일 것`);
      if (b.ratio > 0.95) b.warn.push(`예상 소요 ${b.estMin}분 = 경기시간 ${hrs}의 ${Math.round(b.ratio * 100)}% (기준 80~95%) — 요구사항을 줄일 것`);
      if (avgPer && per > avgPer * 2) b.warn.push(`채점 ${b.items}개에 총점 ${TOT}점을 나눠 항목당 ${b.perItem}점 — 기출 평균 ${b.avgPerItem}점의 2배 이상: 총점을 줄이거나 요구사항을 늘릴 것`);
      return b;
    })();

    // 연결표 과제의 주의 사항: 기출마다 다른 공통 조건 + 여러 기출을 이은 구간·라우팅 설명
    // DHCP 요구사항이 안 뽑혀 고정 주소가 된 PC(연결표 dhcp의 static) — 2·3과제는 과제지에 게이트웨이·DNS도 적어야 풀 수 있다(1과제는 연결표 notes에 있음)
    const fixedPc = () => +res.section === 1 ? [] : Object.entries(SP.S).flatMap(([t, ex]) => Object.entries(ex.spec.dhcp || {}).filter(([h, d]) => d.static && !ex.has(d.by) && ex.keep.includes(h)).map(([h, d]) => {
      const ds = d.static.dns && SPEC.cond(d.static.dns[0], ex.has) && d.static.dns[1];
      return rm(t, `${h}의 주소는 시스템 구성표의 고정 주소이고, 기본 게이트웨이는 ${d.static.gw}${ds ? `, DNS 서버는 ${ds}` : ''}입니다.`);
    }));
    // "DNS 서버 구성이 없습니다"는 그 기출만 보고 적은 말 — 같이 섞인 다른 기출에 DNS가 있으면 틀린 말이 되므로 DNS 표에 없는 이름만 짚어 준다
    const dnsNote = n => { const m = /^이 과제에는 (?:(\S+?)[을를] 조회할 )?DNS 서버 구성이 없습니다\./.exec(n.text);
      if (!m || !SP.picks.some(p => p.cat === 'DNS' && p.task !== n.task)) return n.text;
      const names = m[1] ? [m[1]] : [...new Set(SP.hosts[n.task].map(h => h.fqdnNote).filter(Boolean))];
      return names.length ? `이 과제의 DNS 표에 없는 이름(${names.join(', ')})은 필요한 장비의 /etc/hosts에 등록하여 사용합니다.` : ''; };
    const specNotices = () => [...SP.notes.map(n => rm(n.task, dnsNote(n))).filter(Boolean), ...fixedPc(), '라우팅 방법이 따로 지정되지 않은 장비에는 요구사항을 수행하는 데 필요한 경로(기본 게이트웨이 등)를 정적으로 설정합니다.',
      ...(SP && topo && topo.zones > 1 && !topo.backbone ? ['구성도에서 이어지지 않은 구역은 서로 독립된 구역으로, 구역 사이의 통신은 요구하지 않습니다.'] : []),
      ...(topo && topo.backbone ? [`구성도의 INTERNET 구간(${topo.backbone})은 서로 독립된 구역을 잇는 구간으로 주소만 설정하며, 구역 사이의 통신은 채점하지 않습니다.`] : []),
      ...(SP && topo && topo.zones > 1 ? ['요구사항의 "모든 디바이스"·"각 디바이스"는 그 요구사항을 설정하는 장비와 같은 구역의 장비를 뜻합니다.'] : []),
      ...(topo && topo.hosts.some(h => h.role !== 'router' && h.role !== 'firewall' && h.role !== 'isp' && !picks.some(p => p.task === h.task && !p.ctx && p.on.includes(h.oname))) ? ['시스템 구성표의 Services가 비어 있는 장비는 주소와 "모든 디바이스" 요구사항만 설정하며 채점에 사용합니다.'] : [])];

    // VM 수 맞추기용
    const vmInfo = { want: 0, before: 0, after: 0, min: 0 }, merges = [];
    // 같은 종류끼리만 합친다: 라우터·방화벽·ISP / 서버 / 클라이언트. L2 스위치는 그대로
    // 3과제는 라우터·스위치(CML 노드)가 과제 자체라 합치지 않고, VM 수 = 서버·PC(Linux/Windows VM)만 센다
    const KIND = h => h.nested ? 'nested' : h.l2 || h.role === 'switch' ? 'infra' : /^(router|firewall|isp)$/.test(h.role) ? (sec === 3 ? 'infra' : 'router') : h.role === 'client' ? 'client' : 'server';
    // 중첩 VM(hosts.manual nested = 다른 VM 안의 Hyper-V VM)은 VMware VM이 아니라 세지 않고 합치지도 않는다
    const vmCountOf = tp => tp.hosts.filter(h => KIND(h) !== 'nested' && (sec !== 3 || KIND(h) !== 'infra')).length;
    // opts.sameRoleOnly: 라우터·방화벽·ISP도 같은 역할끼리만 합친다(방화벽을 ISP에 합치는 일 없음). 목표에 못 미치면 거기서 멈춤
    const sameRole = !!opts.sameRoleOnly;
    function planMerge(tp, want) {
      const hs = tp.hosts, score = {};
      // 뽑기 단계(VM 수 맞춤)가 요구사항용으로 잡아 둔 장비(예: S2S VPN의 라우터 2대)는 합치지 않는다
      const keep = new Set(((res.vmFit || {}).hosts || []).map(k => { const [t, n] = k.split('|'); return hostName(t, n).toLowerCase(); }));
      for (const h of hs) {
        score[h.name] = keep.has(h.name.toLowerCase()) ? 1000 : 0;
        picks.forEach(p => {
          const host = rm(p.task, p.host || ''), body = rm(p.task, `${p.title}\n${p.text || ''}\n${tableText(p)}`);
          if (host && (nameRe(h.name).test(host) || host.toLowerCase().split('.')[0] === h.name.toLowerCase())) score[h.name] += 3;
          else if (nameRe(h.name).test(body)) score[h.name] += 1;
        });
      }
      const by = k => hs.filter(h => KIND(h) === k).sort((a, b) => score[b.name] - score[a.name] || a.name.localeCompare(b.name));
      const infra = by('infra'), rt = by('router'), srv = by('server'), cli = by('client');
      // sameRole이면 라우터 묶음을 역할(router·firewall·isp)별로 나눠 역할마다 1대씩 남긴다. 아니면 한 묶음
      const rtGroups = sameRole ? [...new Set(rt.map(h => h.role))].map(role => rt.filter(h => h.role === role)) : [rt];
      const min = (sec === 3 ? 0 : infra.length) + rtGroups.filter(g => g.length).length + (srv.length ? 1 : 0) + (cli.length ? 1 : 0);
      let n = vmCountOf(tp) - Math.max(want, min);
      // 맨 앞(가장 많이 쓰인 것) 하나씩은 남기고, 점수 낮은 것부터 뺀다
      const cand = [...rtGroups.flatMap(g => g.slice(1)), ...srv.slice(1), ...cli.slice(1)].sort((a, b) => score[a.name] - score[b.name] || b.name.localeCompare(a.name));
      const nets = h => new Set((h.ifs || []).map(f => f.net));
      // 합쳐지는 라우터의 주소를 합친 대상이 이어받는 구간 = 남는 서버·클라이언트, 또는 남는 방화벽·ISP가 있는 구간(경계 장비가 이웃 라우터를 잃지 않게)
      const keeps = h => KIND(h) !== 'router' || /^(firewall|isp)$/.test(h.role);
      const drop = new Set();
      const target = d => {
        const pool = ({ client: cli, router: sameRole ? rt.filter(h => h.role === d.role) : rt, server: srv })[KIND(d)].filter(h => !drop.has(h.name));
        const dn = nets(d);
        return pool.slice().sort((a, b) => ([...nets(b)].some(x => dn.has(x)) - [...nets(a)].some(x => dn.has(x))) || score[b.name] - score[a.name])[0];
      };
      // 경계 장비 연쇄 탈락 막기: 합친 장비는 주소가 합친 대상 것으로 바뀌어 원래 구간에서 빠진다. 그 구간의 유일한 이웃을 잃은 방화벽·ISP는
      // buildTopology 규칙(참조 장비와 같은 구간 / 구성원 2개 이상인 구간)에 걸려 구성도에서 사라지고 VM 수도 목표 아래로 내려간다(1과제 seed 106: 11 → 9).
      // 합치기 전에 그 규칙을 미리 따져 보고, 경계 장비를 떨어뜨리는 후보는 건너뛰고 다음 후보를 합친다
      const ipNets = h => (h.ifs || []).filter(f => f.ip !== 'DHCP' && !f.extra).map(f => f.net); // DHCP 클라이언트·기출 구역 잇는 INTERNET(extra)은 구간 구성원으로 안 침(buildTopology 규칙은 그 둘을 보기 전에 정해짐)
      // 참조 안 된 라우터·방화벽·ISP(경계 장비) — 라우터가 빠지면 그 뒤의 방화벽·ISP도 같이 빠지므로 셋 다 지킨다
      const edge = hs.filter(h => !h.ref && /^(router|firewall|isp)$/.test(h.role));
      // 합친 뒤 상태로 buildTopology의 두 규칙을 그대로 따져 빠지는 경계 장비 이름
      //   ① 참조 장비이거나 ISP이거나 참조 장비와 같은 구간이 있음  ② (①을 통과한 장비끼리) 구성원 2개 이상인 구간이 있음
      const stranded = () => {
        const live = hs.filter(h => !drop.has(h.name));
        const kept = new Set(live.filter(keeps).flatMap(h => [...nets(h)]));
        const ifn = new Map(live.map(h => [h, new Set(ipNets(h))])), refd = new Set(live.filter(h => h.ref));
        for (const h of hs) if (drop.has(h.name)) {
          const to = target(h); if (!to) continue;
          if (h.ref) refd.add(to); // 합친 장비 이름으로 바뀐 요구사항이 합친 대상을 가리킴
          // 합쳐지는 라우터의 주소는 남는 장비가 있는 구간이면 합친 대상의 게이트웨이로 남는다(applyMerge의 keptNets)
          if (KIND(h) === 'router') ipNets(h).filter(x => kept.has(x)).forEach(x => ifn.get(to).add(x));
        }
        const refNets = new Set(live.filter(h => refd.has(h)).flatMap(h => [...ifn.get(h)]));
        const f1 = live.filter(h => refd.has(h) || h.role === 'isp' || h.l2 || [...ifn.get(h)].some(x => refNets.has(x)));
        const c = {}; f1.forEach(h => ifn.get(h).forEach(x => { c[x] = (c[x] || 0) + 1; }));
        const fin = new Set(f1.filter(h => refd.has(h) || h.l2 || [...ifn.get(h)].some(x => c[x] > 1)));
        return edge.filter(e => !drop.has(e.name) && !fin.has(e)).map(e => e.name);
      };
      // 한 요구사항이 함께 가리키는 두 장비를 하나로 합치는 후보도 건너뛴다(합친 뒤 vmInfo.conflicts로 경고하던 경우 — 건너뛴 자리를 다른 후보가 채울 때 생김)
      const bodies = picks.map(p => rm(p.task, `${p.host || ''}\n${p.title}\n${p.text || ''}\n${tableText(p)}`));
      const clash = (a, b) => bodies.some(t => nameRe(a.name).test(t) && nameRe(b.name).test(t));
      const was = new Set(stranded()), skipped = [];
      for (const d of cand) {
        if (drop.size >= n) break;
        drop.add(d.name);
        const lost = stranded().filter(x => !was.has(x));
        if (lost.length) { drop.delete(d.name); skipped.push({ d, why: lost.join('·') }); continue; }
        const to = target(d);
        if (to && clash(d, to)) { drop.delete(d.name); skipped.push({ d, why: `${to.name}와 한 요구사항`, clash: true }); }
      }
      // 그래도 목표보다 많으면: 요구사항 충돌은 끝까지 피하고, 경계 장비가 빠지는 후보는 원래 순서대로 합친다(VM 수를 기출 범위 안으로 — 예전 동작)
      for (const x of skipped) {
        if (drop.size >= n) break;
        if (x.clash) continue;
        drop.add(x.d.name);
        const to = target(x.d);
        if (to && clash(x.d, to)) drop.delete(x.d.name); else x.used = true;
      }
      // 목표에 못 미쳤을 때만 남긴 이유를 알림(괄호 = 합쳤으면 빠졌을 경계 장비, 또는 같은 요구사항에 함께 나오는 장비)
      const spared = drop.size < n ? skipped.filter(x => !x.used).map(x => `${x.d.name}(${x.why})`) : [];
      const keptNets = new Set(hs.filter(h => !drop.has(h.name) && keeps(h)).flatMap(h => [...nets(h)]));
      const list = [];
      for (const d of hs.filter(h => drop.has(h.name))) {
        const to = target(d);
        if (to) list.push({ from: d, to, keptNets });
      }
      return { list, min, spared };
    }
    function applyMerge({ from, to, keptNets }) {
      for (const t of from.src || []) {
        const orig = (data.hosts[t] || []).find(h => hostName(t, h.name).toLowerCase() === from.name.toLowerCase());
        if (!orig) continue;
        RENAME[t] = (RENAME[t] || []).filter(x => x[0].toLowerCase() !== orig.name.toLowerCase());
        RENAME[t].push([orig.name, to.name, false, true]); // 4번째 = 대소문자 그대로 합친 장비 이름
        if (R) for (const x of orig.ip4 || []) {
          const nn = netOf(remapText(R, t, x)).net;
          // 남는 장비가 있는 구간: 합쳐지는 라우터의 주소를 그 구간 게이트웨이로 남긴다(같은 구간을 두 라우터가 가져오면 먼저 것 하나만)
          const claim = to._claim || (to._claim = {});
          if (KIND(from) === 'router' && keptNets.has(nn) && !(to.ifs || []).some(q => q.net === nn)) { if (claim[nn]) R.exact[`${t}|${x.split('/')[0]}`] = claim[nn]; else claim[nn] = remapText(R, t, x).split('/')[0]; continue; }
          const tf = (to.ifs || []).find(q => q.net === nn && q.ip !== 'DHCP') || (to.ifs || []).find(q => q.ip !== 'DHCP' && !q.extra);
          if (tf) R.exact[`${t}|${x.split('/')[0]}`] = tf.ip;
        }
        merges.push([t, orig.name, to.name]);
      }
    }

    // 토폴로지
    const NETS = SP ? Object.values(SP.S).filter(ex => ex.spec.net) : []; // 배선이 정해진 기출(3과제)
    let topo = null, svg = '', topoImg = '', sysTbl = null;
    if (sec === 4) {
      topoImg = (data.topoImages || {})[baseTask] || '';
    }
    // 요구사항 제목 → 짧은 서비스 이름("DNS 서비스" → "DNS")
    const svcName = t => String(t || '').replace(/\s*(서비스|구성|설정|구축)\s*$/g, '').replace(/\s*(서비스|구성)\s*$/g, '').trim();
    if (sec !== 4 || !topoImg) {
      const topoOf = () => buildTopology(picks, mapped, sec === 4 ? data.hosts : hostsTx, (t, x) => sec === 4 ? x : rm(t, x), r, res.only, fixedIp && sec !== 4, SP && NETS.length ? 'net' : !!SP, t => [...((SP && SP.S[t] && SP.S[t].spec.hosts) || []), ...((data.hosts || {})[t] || [])]);
      topo = topoOf();
      // VM(장비) 수 지정: 라우터·방화벽·ISP·스위치는 그대로, 덜 쓰인 서버·클라이언트를 같은 종류의 다른 장비로 합친다
      //   (이름은 RENAME, 주소는 R.exact 로 바꿔 과제지·채점지·스크립트·모범답안 전체에 같이 반영)
      if (SP) { vmInfo.want = vmWant; vmInfo.before = vmInfo.after = vmCountOf(topo); if (vmWant && vmInfo.after > vmWant) vmInfo.stop = '연결표 과제는 장비를 합치지 않음'; }
      else if (vmWant && sec !== 4) {
        vmInfo.want = vmWant; vmInfo.before = vmCountOf(topo);
        for (let round = 0; round < 4 && vmCountOf(topo) > vmWant; round++) {
          const plan = planMerge(topo, vmWant);
          if (!plan.list.length) { if (sameRole) vmInfo.min = plan.min; if (plan.spared.length) vmInfo.spared = [...new Set([...(vmInfo.spared || []), ...plan.spared])]; break; }
          vmInfo.min = plan.min;
          if (plan.spared.length) vmInfo.spared = [...new Set([...(vmInfo.spared || []), ...plan.spared])]; // 경계 장비(괄호)가 빠지지 않게 남긴 장비
          for (const m of plan.list) applyMerge(m);
          fillHostsTx(); topo = topoOf();
        }
        vmInfo.after = vmCountOf(topo);
        if (sameRole) { // 목표에 못 미친 이유를 남긴다(옵션을 안 쓰면 vmInfo 모양 그대로)
          vmInfo.sameRole = true;
          if (vmInfo.after > vmWant) vmInfo.stop = vmInfo.min > vmWant
            ? `같은 역할끼리만 합침(--same-role): 라우터·방화벽·ISP는 역할별로, 서버·클라이언트는 종류별로 1대씩 남기면 최소 ${vmInfo.min}대`
            : `같은 역할끼리만 합침(--same-role): 더 합칠 같은 역할 장비가 없어 ${vmInfo.after}대에서 멈춤` + (vmInfo.spared ? ` — 합치지 않고 남긴 장비(괄호 = 합쳤으면 구성도에서 빠졌을 경계 장비, 또는 같은 요구사항에 함께 나오는 장비): ${vmInfo.spared.join(', ')}` : '');
        }
        // 안전장치: 한 요구사항이 가리키던 서로 다른 장비가 같은 장비로 합쳐졌으면(예: 두 라우터 간 VPN → 자기 자신) 경고
        const to = {}; merges.forEach(([t, a, b]) => to[t + '|' + a.toLowerCase()] = b);
        vmInfo.conflicts = [];
        picks.forEach(p => {
          const body = `${p.host || ''}\n${p.title}\n${p.text || ''}\n${tableText(p)}`;
          const named = (data.hosts[p.task] || []).filter(h => nameRe(h.name).test(body));
          const fin = {}; named.forEach(h => { const f = to[p.task + '|' + h.name.toLowerCase()] || renameText(p.task, h.name); (fin[f.toLowerCase()] = fin[f.toLowerCase()] || []).push(h.name); });
          for (const [f, list] of Object.entries(fin)) if (list.length > 1) vmInfo.conflicts.push({ task: p.task, title: p.title, names: list, to: f });
        });
      }
      svg = topoSvg(topo);
      const services = {};
      for (const h of topo.hosts) {
        const list = [];
        if (SP) picks.forEach(p => { const s = svcName(titleOf(p)); if (!p.ctx && p.task === h.task && p.on.includes(h.oname) && !list.includes(s)) list.push(s); });
        else picks.forEach(p => {
          const host = rm(p.task, p.host || ''), body = rm(p.task, `${p.text || ''}\n${tableText(p)}`);
          const hit = host ? nameRe(h.name).test(host) || host.toLowerCase().split('.')[0] === h.name.toLowerCase() : nameRe(h.name).test(body);
          const s = svcName(titleOf(p));
          if (hit && s && !list.includes(s) && s.length <= 24) list.push(s);
        });
        services[h.name] = SP ? list : list.slice(0, 5);
      }
      sysTbl = systemTable(topo, services);
    }

    // ── 과제지 ──
    const techs = [...new Set(picks.map(p => svcName(titleOf(p))).filter(s => s && s.length <= 24))];
    const T = [];
    const time = res.part ? `${Math.round(res.part * 40) / 10}시간` : undefined; // 짧은 과제는 경기시간도 그만큼
    T.push({ title: '2027년 전국기능경기대회 경기 과제' }, { cover: sec, time });
    T.push({ h2: '1. 과제 소개' }, { h3: '가. 과제 개요' });
    T.push({ p: `과제에 취급되는 주요 기술로는 ${techs.slice(0, 9).join(', ')} 등이 요구됩니다. 지급 재료를 적절히 활용하여 과제 내 요구사항을 만족하는 시스템을 구축하도록 합니다.`, lv: 0, mk: '', cont: true });
    T.push({ h3: '나. 소프트웨어 요구사항' }, ...SW[sec].map((s, i) => ({ p: `${i + 1}) ${s}`, lv: 0, mk: `${i + 1})` })));
    const give = SP ? ['운영체제 설치 이미지(ISO)', ...(NETS.length ? ['CML 토폴로지 파일(토폴로지.yaml)'] : []), ...SP.give.map(g => rm(g.task, g.text))] : sec === 4 ? [`토폴로지 파일(.pka) — ${baseTask.slice(0, 4)}년 제4과제 원본`] : sec === 3 ? ['CML 토폴로지 파일(.yaml)', 'sample configuration files'] : ['운영체제 설치 이미지(ISO)', 'sample configuration files'];
    T.push({ h3: '다. 지급 재료' }, ...give.map((s, i) => ({ p: `${i + 1}) ${s}`, lv: 0, mk: `${i + 1})` })));
    T.push({ h3: '라. 주의 사항' });
    [...NOTICE[sec], '시스템 구축 진행 시 암호가 필요할 경우 "Skill39**"을 기본값으로 사용합니다.', '특별하게 지정되지 않은 옵션 또는 설정은 시스템이 추천하는 기본값을 사용합니다.', ...(SP ? specNotices() : []), ...NOTICE_TAIL]
      .forEach((s, i) => T.push({ p: `${i + 1}) ${s}`, lv: 0, mk: `${i + 1})` }));
    T.push({ h2: '2. 과제 요구사항' }); // 쪽을 나누지 않는다 — 주의 사항이 1쪽을 넘치면 2쪽에 두세 줄만 남았다
    const hostOf = p => SP ? p.on.map(n => hostName(p.task, n)).join(', ') : rm(p.task, p.host || '');
    const twice = {}; picks.forEach(p => twice[p.title] = (twice[p.title] || 0) + 1);
    picks.forEach(p => { const hs = twice[p.title] > 1 ? hostOf(p).split(', ').filter(Boolean) : []; const ti = titleOf(p); if (!hs.length && ti !== p.title) p.label = ti; if (hs.length) p.label = `${ti} — ${hs.length > 3 ? `${hs.slice(0, 2).join(', ')} 외 ${hs.length - 2}대` : hs.join(', ')}`; });
    const byHost = SP ? picks.filter(p => p.on.length === 1).length >= Math.ceil(picks.length / 2) : picks.filter(p => p.host).length >= Math.ceil(picks.length / 2);
    const modBlocks = (p, base) => moduleBlocks(p.text, p.tables, s => rm(p.task, s), base);
    if (byHost) {
      const order = []; const grp = {};
      picks.forEach((p, i) => { const k = hostOf(p) || '공통'; if (!grp[k]) { grp[k] = []; order.push(k); } grp[k].push(i); });
      order.forEach((k, gi) => {
        T.push({ h3: `${ALPHA[gi] || gi + 1}. ${k}`, lv: 0 });
        grp[k].forEach((i, j) => { T.push({ h3: `${KOR[j] || j + 1}. ${titleOf(picks[i])}`, lv: 1 }, ...modBlocks(picks[i], 1)); });
      });
    } else {
      // 장비별로 묶지 못해도 담당 장비(host)가 있는 모듈은 제목 옆에 장비 이름(장비별 묶음 제목과 같은 값) — 요구사항이 어느 장비 것인지 보이게 (2026-12-11)
      picks.forEach((p, i) => { const h = hostOf(p); T.push({ h3: `${KOR[i] || i + 1}. ${titleOf(p)}${h ? ` (${h})` : ''}` }, ...modBlocks(p, 0)); });
    }
    T.push({ pb: 1 }, { h2: '3. 부록' }, { h3: '가. 네트워크 구성도' });
    if (topoImg) T.push({ raw: `<div class="topo"><img src="${topoImg}"></div>` });
    else T.push({ raw: `<div class="topo">${svg}<div class="cap">노란 원의 숫자는 그 장비의 인터페이스 순서입니다(시스템 구성표에 적힌 IP Address 순서와 같음).</div></div>` });
    if (sysTbl) {
      T.push({ pb: 1 }, { h3: '나. 시스템 구성표' }, { tbl: sysTbl, lv: 0, mk: '' });
    }
    // 배선·인터페이스 주소(3과제): CML 파일과 같은 자료에서 만든다
    const netParts = NETS.map(ex => ({ net: ex.spec.net, sel: NET.select(ex.spec.net, ex.keep, c => SPEC.cond(c, ex.has)), name: n => hostName(ex.task, n), role: n => (ex.hosts.find(h => h.name === n) || {}).role, tx: x => rm(ex.task, x) }));
    const netTbl = (head, rows) => ({ tbl: { rows: [head, ...rows].map(r => r.map((t, i) => ({ t, rs: 1, cs: 1, al: 'C' }))) }, lv: 0, mk: '' });
    if (netParts.length) T.push({ pb: 1 }, { h3: '다. 장비 연결표' }, netTbl(['Device', 'Interface', 'Device', 'Interface'], netParts.flatMap(p => NET.linkRows(p.sel, p.name))),
      { h3: '라. 인터페이스 주소표' }, netTbl(['Device', 'Interface', 'IP Address'], netParts.flatMap(p => NET.addrRows(p.sel, p.name, p.tx)).map(([d, i, ip]) => [d, i, ip.join('\n')])),
      ...(netParts.some(p => p.sel.routing.length) ? [{ h3: '마. 라우팅 구성표' }, netTbl(['Device', 'Protocol', 'Description'], netParts.flatMap(p => p.sel.routing.map(r => [p.name(r[0]), r[1], p.tx(r[2])])))] : []));
    if (SP) SP.files.forEach((f, i) => T.push({ h3: `${KOR[i + (!netParts.length ? 2 : netParts.some(p => p.sel.routing.length) ? 5 : 4)]}. ${f.name}` }, { raw: `<pre class="file">${esc(rm(f.task, f.text))}</pre>` }));

    // ── 채점기준표 ──
    const S = [];
    S.push({ title: '2027년 전국기능경기대회 경기 과제 채점기준표' }, { cover: sec, time }, { h2: '1. 배점 항목' });
    // 큰 번호 = 모듈 단위, 작은 번호 = 채점 항목
    let rowsHtml = ''; let big = 0;
    const groups = []; flat.forEach(f => { const g = groups[groups.length - 1]; if (g && g.pick === f.pick) g.items.push(f); else groups.push({ pick: f.pick, items: [f] }); });
    groups.forEach(g => {
      big++;
      g.items.forEach((f, j) => {
        rowsHtml += '<tr>' + (j === 0 ? `<td rowspan="${g.items.length}" class="c">${big}</td><td rowspan="${g.items.length}" class="c">${esc(picks[g.pick].label || picks[g.pick].title)}</td>` : '')
          + `<td class="c">${f.no}</td><td>${esc(rm(f.task, f.src.title))}</td><td class="c">${fix2(f.pts)}</td></tr>`;
      });
    });
    rowsHtml += `<tr><td colspan="4" class="c">합계</td><td class="c">${fix2(TOT)}</td></tr>`;
    S.push({ score: `<table class="q score"><tr><th>번호</th><th>제목</th><th>채점<br>번호</th><th>내용</th><th>배점</th></tr>${rowsHtml}</table>` });
    S.push({ pb: 1 });
    const grade = [{ no: '주의사항', body: GRADE_NOTICE.flatMap((n, i) => [...(i ? [{ t: '' }] : []), ...n.split('\n').map(t => ({ t }))]) }];
    // 기출 구역을 잇는 주소(★)가 붙은 장비는 경로 표에 그 구간과 상대 구역 경로가 더 나온다 — "다른 값이 나오면 오답"에 걸리지 않게 적는다
    const zoneBy = Object.fromEntries((topo && topo.backbone ? backboneZones(topo) : []).map(z => [z.gw.name, z]));
    const zoneNote = f => [...new Set(f.src.parts.filter(p => p.dev && p.lines.some(x => x.k === 'cmd' && /\bip (-\S+ )?r(o(u(te?)?)?)?\b|show ip route|route print|Get-NetRoute/i.test(x.t))).map(p => hostName(f.task, p.dev)))].filter(n => zoneBy[n])
      .map(n => ({ t: `(${n}에는 기출 구역 연결용 경로 ${[topo.backbone, ...zoneBy[n].routes.map(r => r.net)].join(', ')}가 더 나오며, 이 줄은 정답으로 봅니다.)` }));
    for (const f of flat) {
      if (SP) { grade.push({ no: String(f.no), body: SPEC.gradeBody(f.src.parts, n => hostName(f.task, n), x => rm(f.task, x)).concat(zoneNote(f)) }); continue; }
      const it = f.src, body = [];
      let code = rm(f.task, it.detail || '');
      const dev = rm(f.task, it.host || '');
      if (dev && code.split('\n')[0].trim() === it.host) code = code.split('\n').slice(1).join('\n');
      if (it.placeholder) body.push({ t: sec === 4 ? '(원본 채점지에 따로 없는 항목 — .pka 자동채점: Activity Wizard의 Assessment Items/진행률로 확인)' : '(원본 채점지에 이 요구사항의 항목이 없음 — 채점 명령·기대 출력 작성 필요)' });
      else if (/^\(역설계\)/.test(code)) { body.push({ t: code.replace(/^\(역설계\)\s*/, '') }); code = ''; }
      if (!code.trim() && (it.cmds || []).length) code = rm(f.task, it.cmds.join('\n'));
      if (!code.trim() && !it.placeholder && !body.length) body.push({ t: `(원본 채점지의 명령·출력이 그림 — 기출솔루션/${f.task} [${it.no}] 검증 명령 참고)` });
      const cmds = new Set((it.cmds || []).map(c => rm(f.task, c).trim()));
      if ((it.deb13 || []).length) body.push({ t: `(Debian 13.2 대체 명령 — 원본은 옛 데비안 환경을 가정함. ${it.deb13Status || '실검증 전'}. 원본: ${it.deb13.map(r => rm(f.task, r.from)).join(' / ')} → 출처.md)` });
      if (dev) body.push({ dev });
      for (const l of code.replace(/\s+$/, '').split('\n')) {
        const t = l.replace(/\s+$/, '');
        const isDev = /^[A-Za-z][\w.-]{1,30}$/.test(t.trim()) && topo && topo.hosts.some(h => h.name.toLowerCase() === t.trim().toLowerCase());
        if (isDev) body.push({ dev: t.trim() });
        else body.push({ t, cmd: cmds.has(t.trim()) });
      }
      grade.push({ no: String(f.no), body });
    }
    S.push({ grade });

    // ── 채점스크립트 ──
    const deb13 = flat.filter(f => (f.src.deb13 || []).length); // data/grading_deb13.js로 Debian 13 명령으로 바꾼 항목
    const L = [`# 2027 WSC 랜덤 조합 제${sec}과제 채점 스크립트 (seed ${res.seed})`, `# 원본 기출 채점 명령을 그대로 옮기고 주소만 새 대역으로 바꿈. 장비는 각 번호의 "# 장비:" 줄 참고`,
      ...(SP ? ['# "# 기대:" = 그 장비 출력에 나와야 하는 값(정규식), "# 직접 입력:" = 로그 보기처럼 사람이 실행하는 명령, "# 확인 방법:" = 사람이 할 일·판정 기준', ...(flat.some(f => (f.src.parts || []).some(p => p.lines.some(x => x.k === 'auto'))) ? ['# "# 자동:" = 풀이 랩 채점 도구(tools/vmlab/grade.ps1)가 대신 하는 일(로그온·서버 끄기·망 옮기기). 사람은 안 봐도 됨'] : [])] : []),
      ...(deb13.length ? [`# 단, ${deb13.map(f => f.no + '번').join('·')}은 옛 데비안 환경(rsyslog 로그 파일·isc-dhcp 리스·procfs 항목)을 가정한 줄을 Debian 13.2 명령으로 바꿈 — "# Debian 13 대체" 줄 아래(${deb13[0].src.deb13Status || '실검증 전'}, data/grading_deb13.js)`] : []), ''];
    for (const f of flat) {
      const it = f.src;
      if (SP) { L.push(`# ${f.no}번 ${rm(f.task, it.title)}`, `# 배점: ${f.pts}`); it.parts.forEach(p => L.push(...SPEC.scriptLines(p, p.dev && hostName(f.task, p.dev), x => rm(f.task, x)))); L.push(''); continue; }
      L.push(`# ${f.no}번`);
      if (it.host) L.push(`# 장비: ${rm(f.task, it.host)}`);
      const cmds = (it.cmds || []).length ? it.cmds : [];
      if (cmds.length) cmds.forEach(c => L.push(rm(f.task, c)));
      else if (it.placeholder && sec === 4) L.push('# .pka 자동채점 항목 — Activity Wizard → Assessment Items(진행률)에서 확인');
      else if (it.placeholder) L.push('# (명령 없음 — 직접 작성 필요)');
      else { // 원본 채점지가 화면 확인(웹 접속·통화·메일 수신 등) 항목 — 확인할 내용을 적는다
        const d = rm(f.task, String(it.detail || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3).join(' / '));
        L.push(`# 수동 확인(원본 채점지 화면 확인 항목): ${rm(f.task, it.title)}${d ? ' — ' + d : ''}`);
      }
      L.push('');
    }

    // ── 모범답안 초안 ──
    const r2 = G.rng(seedNum * 104729 + 71);
    const sol = data.solutions ? buildSolution({ taskText: JSON.stringify(T), sec, res, picks, mapped, flat, rm, topo, SOL: data.solutions, hostsTx, baseTask, backbone: data.backbone, extend: R ? (t, x) => extendRemap(R, r2, t, x) : null,
      // 연결표 과제: 절 안에서 이 과제에 없는 장비 부분을 빼려면 그 기출의 장비 전체 이름이 필요하다
      ...(SP ? { spec: SP, shared, answers: SP.answers, hostsTx: Object.fromEntries(Object.entries(SP.S).map(([t, ex]) => [t, ex.hosts.map(h => Object.assign({}, h, { name: hostName(t, h.name) }))])) } : {}) }) : null;

    // ── 출처 ──
    const specSource = O => {
      const cell = x => String(x).replace(/\|/g, '\\|').replace(/\n/g, '<br>');
      O.push('', '## 요구사항 ↔ 채점 연결 (data/spec)', '', '채점 항목은 그 항목이 쓰는 요구사항이 모두 이 과제에 있을 때만 넣었습니다(과제지에 없는 값은 채점하지 않음).');
      if (SP.log.length) { O.push('', '### 과제지에서 고치거나 덧붙인 문장', '', '| 기출 | 요구사항 | 구분 | 원래 | 바꾼 값 |', '|---|---|---|---|---|'); SP.log.forEach(([p, k, a, b]) => O.push(`| ${p.task} | ${cell(p.title)} | ${k} | ${cell(rm(p.task, a))} | ${cell(rm(p.task, b))} |`)); }
      const ch = flat.filter(f => f.src.changed); if (ch.length) { O.push('', '### 원본과 달라진 채점 명령', '', '| 번호 | 기출 | 이유 |', '|---|---|---|'); ch.forEach(f => O.push(`| ${f.no} | ${f.task} ${f.src.extra ? '(추가 작성)' : f.src.no + '번'} | ${cell(f.src.changed)} |`)); }
      const ex = flat.filter(f => f.src.extra); if (ex.length) O.push('', `- 원본 채점지에 없는 요구사항이라 새로 쓴 채점 항목: ${ex.map(f => `${f.no}번(${f.src.title})`).join(', ')}`);
      if (SP.ungraded.length) O.push('', `- 따로 채점하지 않는 요구사항(뒤 요구사항의 준비 단계): ${SP.ungraded.map(p => `${p.task} ${p.title}`).join(', ')}`);
      for (const [t, m] of Object.entries(U.own || {})) O.push('', `- ${t}는 도메인을 합치면 같은 이름이 두 번 생겨 따로 씀: ${Object.values(m).map(x => '`' + x + '`').join(', ')}`);
      const vy = SP.verify.filter(v => v.ok), vn = SP.verify.filter(v => !v.ok), how = [...new Set(vy.map(v => `${v.task} — ${v.when} ${v.how}`))];
      O.push('', '### 모범답안 실검증', '', '답안을 새 VM에 그대로 적용하고 채점해 본 요구사항인지 적은 것입니다(이 조합 그대로 돌려 본 것은 아님).', '', `- 확인함 ${vy.length}개${how.length ? ': ' + how.join(' / ') : ''}`, `- 아직 안 해 봄 ${vn.length}개${vn.length ? ': ' + vn.map(v => `${v.task} ${v.title}`).join(', ') : ''}`);
      if (SP.env.length) O.push('', '### 연습 환경', '', ...SP.env.map(e => `- ${rm(e.task, e.text)}`));
    };
    const O = [`# 출처 — 랜덤 조합 제${sec}과제 (seed ${res.seed})`, '', `- 기준 기출: ${baseTask} · 선택 연도: ${res.years.join(', ')}${res.skipped ? ` · 뺀 요구사항: ${res.skipped.join(', ')} (CLI --skip)` : ''}`, `- 변경 범위: 요구사항·채점 명령은 원문 그대로${sec === 4 ? ', 4과제는 원본 토폴로지·주소 그대로' : ', IP 대역만 새로 할당(아래 표), 토폴로지는 여러 기출 호스트를 합쳐 새로 구성'}`, '', '| # | 분류 | 출처 | 모듈 | 채점 항목(원본 번호 → 새 번호) |', '|---|---|---|---|---|'];
    picks.forEach((p, i) => O.push(`| ${i + 1} | ${p.cat} | ${p.task} | ${p.host ? p.host + ' › ' : ''}${p.title} | ${shared[i] ? shared[i].map(s => { const f = flat.find(x => x.pick === s.pick && x.src.no === s.no); return `${s.no}→${f ? f.no : '?'}(함께 채점)`; }).join(', ') : flat.filter(f => f.pick === i).map(f => (f.src.placeholder ? '없음' : f.src.no) + '→' + f.no).join(', ')} |`));
    if (R) {
      O.push('', '## IP 대역 변경', '', '| 기출 | 원래 대역 | 새 대역 |', '|---|---|---|');
      for (const [k, v] of Object.entries(R.map)) { const [t, g] = k.split('|'); O.push(`| ${t} | ${g}.x.x | ${v}.x.x |`); }
      for (const [k, v] of Object.entries(R.v6)) { const [t, g] = k.split('|'); O.push(`| ${t} | ${g}:: | ${v}:: |`); }
    }
    if (addrNotes.length) {
      O.push('', '## 주소·값 지정 문장 (과제지에 안 나오는 주소·이름·경로·계정을 채점이 써서 붙임 — data/module_grading.json addr, 자동 항목은 tools/module_defs.js)', '', '| # | 모듈 | 붙인 문장 | 근거 |', '|---|---|---|---|');
      addrNotes.forEach(({ i, a }) => O.push(`| ${i + 1} | ${picks[i].task} ${picks[i].title} | ${rm(picks[i].task, a.text)} | ${String(a.src).replace(/\|/g, '\\|')} |`));
    }
    if (R) O.push('', fixedIp ? '- IP 대역: 고정 목록 사용(사설 10.10 → 10.20 → …, 공인 211.100 → 211.110 → …, 구역 연결 200.200.200.0/24)' : '- IP 대역: seed 난수로 새 대역');
    if (vmWant) {
      if (SP) O.push('', `## VM 수: ${vmInfo.after}대 (목표 ${vmWant}대 이내)`, '', '- 요구사항·채점이 쓰는 장비와 그 사이를 잇는 라우터만 넣었고, 서로 다른 장비를 합치지 않았음');
      else O.push('', `## VM 수 지정: ${vmWant}대${sec === 3 ? ' (서버·PC만 — 라우터·스위치는 그대로)' : ''}`, '', `- 합치기 전 ${vmInfo.before}대 → 합친 뒤 ${vmInfo.after}대` + (vmInfo.min > vmWant ? ` (종류별로 1대씩은 남겨 최소 ${vmInfo.min}대)` : ''));
      if (vmInfo.stop && !SP) O.push(`- 목표 ${vmWant}대에 못 미침: ${vmInfo.stop}`);
      if (res.vmFit) O.push(`- 뽑기 단계에서 ${vmWant}대 안의 장비만 가리키는 요구사항을 골랐음: 요구사항 ${res.picks.length}개(목표 ${res.vmFit.wanted}개), 쓰는 장비 ${res.vmFit.hosts.map(k => k.replace('|', ' ')).join(', ') || '(기반 라우터만)'}`);
      if ((vmInfo.conflicts || []).length) { O.push('', '⚠ 한 요구사항이 가리키던 서로 다른 장비가 한 장비로 합쳐짐 — 이 요구사항은 손보거나 빼야 함', '', '| 기출 | 요구사항 | 원래 장비 | 합친 장비 |', '|---|---|---|---|'); vmInfo.conflicts.forEach(c => O.push(`| ${c.task} | ${c.title} | ${c.names.join(', ')} | ${c.to} |`)); }
      if (merges.length) { O.push((vmInfo.sameRole ? '- 덜 쓰인 장비를 같은 역할(라우터 / 방화벽 / ISP / 서버 / 클라이언트) 장비로 합침' : '- 덜 쓰인 장비를 같은 종류(라우터·방화벽·ISP / 서버 / 클라이언트) 장비로 합침') + '(이름·주소를 합친 장비 것으로 바꿈) → 같은 서비스가 겹치거나 역방향 레코드·포트가 부딪히는지 확인 필요', '', '| 기출 | 원래 장비 | 합친 장비 |', '|---|---|---|'); merges.forEach(([t, a, b]) => O.push(`| ${t} | ${a} | ${b} |`)); }
    }
    if (deb13.length) {
      O.push('', `## Debian 13.2에 맞게 바꾼 채점 명령 (data/grading_deb13.js — ${deb13[0].src.deb13Status || '실검증 전'})`, '', '원본 채점 명령이 옛 데비안(rsyslog 로그 파일·isc-dhcp 리스 파일)을 가정해 Debian 13.2 기본 설치에서는 빈 출력이 나오는 줄만 바꿈. 과제지 문장은 그대로.', '', '| 새 번호 | 출처 | 원본 명령 | 바꾼 명령 | 이유 |', '|---|---|---|---|---|');
      const cell = s => String(s).replace(/\|/g, '\\|');
      for (const f of deb13) for (const r of f.src.deb13) O.push(`| ${f.no} | ${f.task} ${f.src.no}번 | \`${cell(rm(f.task, r.from))}\` | ${r.to.length ? r.to.map(t => '`' + cell(rm(f.task, t)) + '`').join('<br>') : '(뺌)'} | ${cell(r.why)} |`);
    }
    O.push('', '## 시간·배점 균형 (추정)', '', `- 채점 항목 ${balance.items}개, ${sec === 4 ? `${baseTask} 원본 배점의 ${Math.round(balance.ratio * 100)}%를 담음` : `예상 소요 ${balance.estMin}분(경기시간의 ${Math.round(balance.ratio * 100)}%)`}, 항목당 ${balance.perItem}점 (${sec}과제 기출 평균 ${balance.avgPerItem}점)`, ...balance.warn.map(w => '- ⚠ ' + w));
    const mergedSet = new Set(merges.map(m => m[0] + '|' + m[1].toLowerCase()));
    if (Object.keys(RENAME).some(t => RENAME[t].some(x => !mergedSet.has(t + '|' + x[0].toLowerCase())))) { O.push('', '## 장비 이름 변경 (같은 이름이 여러 기출에 있어서)', '', '| 기출 | 원래 이름 | 새 이름 |', '|---|---|---|'); for (const [t, l] of Object.entries(RENAME)) for (const [a, b] of l.map(x => x.slice(0, 2))) if (!mergedSet.has(t + '|' + a.toLowerCase())) O.push(`| ${t} | ${a} | ${b} |`); }
    if (U) {
      const RN = { main: '대표 도메인', internal: '내부 도메인', isp: 'ISP·외부 망', other: '다른 조직' };
      O.push('', '## 이름·암호 통일 (data/identity.json)', '', `- 기준 도메인: ${['main', 'internal', 'isp', 'other'].filter(k => U.canon[k]).map(k => [k, U.canon[k]]).map(([k, v]) => `${RN[k]} \`${v}\``).join(', ')}`);
      const used = new Set(picks.map(p => p.task));
      const raw = {}; picks.forEach((p, i) => { raw[p.task] = (raw[p.task] || '') + '\n' + p.text + '\n' + tableText(p) + '\n' + mapped[i].map(it => `${it.host || ''} ${it.detail || ''} ${(it.cmds || []).join(' ')}`).join('\n'); });
      const rows = U.log.filter(x => used.has(x[0]) && x[4](raw[x[0]] || ''));
      const allRaw = Object.values(raw).join('\n'); const pwsUsed = U.pws.filter(x => allRaw.includes(x));
      if (rows.length) { O.push('', '| 기출 | 구분 | 원래 | 바꾼 값 |', '|---|---|---|---|'); rows.forEach(([t, k, a, b]) => O.push(`| ${t} | ${RN[k] || '계정'} | \`${a}\` | \`${b}\` |`)); }
      O.push('', pwsUsed.length ? `- 암호: ${pwsUsed.map(x => '`' + x + '`').join(', ')} → \`${U.PW}\` (기본 계정 통일 규칙)` : `- 암호: 섞은 기출이 모두 \`${U.PW}\` 사용`, '- 하위 도메인(www., mail., int. 등)·LDAP DN(dc=..)·대문자 표기(Kerberos 영역 등)는 형식을 유지한 채 바꿈');
    }
    if (SP) specSource(O);
    if (sol) O.push('', '## 모범답안 초안', '', `- 모범답안.md: 요구사항 ${picks.length}개 중 ${sol.linked}개에 기출솔루션 절을 연결, "(연결 구간 — 작성 필요)" ${sol.todo}곳`, '- 솔루션에만 나오는 주소 대역도 위 표에 함께 넣어 같은 규칙으로 바꿈');
    O.push('', '## 확인 필요', '','- NetBIOS 이름·인증서 주체(O=, OU=) 등 도메인에서 파생된 다른 이름은 자동으로 바꾸지 않음 → 출제 확정 전 확인',...(SP ? ['- 2022(채점지 없음)·2023(채점 명령이 그림) 채점 명령은 기출솔루션을 보고 다시 적은 것'] : ['- 채점 항목 연결은 분류·키워드 기반 자동 연결 → 채점기준표에서 누락·중복 확인', '- 2022(채점지 없음)·2023(채점 명령이 그림) 항목은 채점 명령을 직접 보완해야 함']));
    if (Object.keys(counts).some(t => t < '2020')) O.push(sec === 4 ? '- 2019 4과제: 원본 채점은 PT 완성도(%)뿐 → 채점 항목·배점·명령이 전부 역설계(실검증 전)' : '- 2018·2019: 채점 번호·제목·배점은 원본, 명령과 기대 출력은 원본이 그림이라 기출솔루션을 보고 다시 적음(data/grading_manual.js)');

    // 채점용 장비(data/module_grading.json graders): 과제지 구성에 없어도 되는 장비 — 채점스크립트 장비 줄 아래에 메모
    const graders = {}; for (const t of Object.keys(counts)) for (const [n, note] of Object.entries((data.graders || {})[t] || {})) graders[n.toLowerCase()] = note;
    const scriptOut = []; for (const l of L.join('\n').split('\n')) { scriptOut.push(l); const m = l.match(/^# 장비:\s*(.+?)\s*$/); if (m && graders[m[1].toLowerCase()]) scriptOut.push(`# (${graders[m[1].toLowerCase()]})`); }
    const title = `제${sec}과제_${res.seed}`;
    return {
      title, baseTask, spec: SP, flat, topo, merges, vmInfo, fixedIp, balance, graders: Object.keys(graders),
      // 지급 파일(연결표 files, 부록에 내용이 있는 것) — CLI 패키지가 '지급 재료' 폴더로 쓰고 풀이 랩 apply.ps1이 VM에 넣는다. 리눅스 경로(/…)는 모범답안이 직접 만든다
      files: SP ? SP.files.filter(f => !/^\//.test(f.name)).map(f => ({ name: f.name.replace(/\s*\(.*\)\s*$/, ''), text: rm(f.task, f.text) })) : [],
      taskMd: toMd(T), gradeMd: toMd(S), scriptTxt: scriptOut.join('\n'), sourceMd: O.join('\n'), solutionMd: sol ? sol.md : '', svg, topoImg, yaml: netParts.length ? NET.yaml(netParts, '2027 WSC ' + title) : '', net: netParts.length ? { links: netParts.flatMap(p => NET.linkRows(p.sel, p.name)), addrs: netParts.flatMap(p => NET.addrRows(p.sel, p.name, p.tx)) } : null,
      taskHtml: page('과제지_' + title, toHtml(T)), gradeHtml: page('채점기준표_' + title, toHtml(S)),
    };
  }

  // 기출(한글 문서 → PDF) 모양: 굴림체 12pt·줄 간격 155%, 제목 20pt 가운데, 표지 표 굵은 바깥선, 장 제목 16pt,
  // 표는 회색 머리 행 + 굵은 바깥선, 쪽 번호 "- N -"
  const CSS = `@page { size: A4; margin: 20mm 20mm 22mm 20mm; @bottom-center { content: "- " counter(page) " -"; font-family: 'GulimChe', '굴림체', monospace; font-size: 11pt; } }
* { box-sizing: border-box; }
body { font-family: 'GulimChe', '굴림체', 'Gulim', monospace; font-size: 12pt; line-height: 1.55; color: #000; margin: 0; word-break: keep-all; overflow-wrap: anywhere; }
h1 { font-size: 20pt; font-weight: normal; text-align: center; margin: 4mm 0 6mm; letter-spacing: 0.5pt; }
h2 { font-size: 16pt; font-weight: normal; margin: 9mm 0 1.5mm; } h1, h2, h3 { break-after: avoid; page-break-after: avoid; }
h2:first-of-type { margin-top: 10mm; }
h3 { font-size: 12pt; font-weight: normal; margin: 5mm 0 0.5mm; }
h2 + h3 { margin-top: 1mm; }
p { margin: 0; }
table { border-collapse: collapse; }
table.cover { width: 100%; border: 2.2px solid #000; font-size: 12pt; }
table.cover td { border: 1px solid #000; text-align: center; height: 11.5mm; padding: 0 0.8mm; line-height: 1.25; white-space: pre-line; }
table.cover td:nth-child(odd) { width: 13.5%; white-space: nowrap; } table.cover td:nth-child(2), table.cover td:nth-child(4) { width: 24%; } table.cover td:nth-child(6) { width: 11.5%; }
.tw { margin-top: 0.8mm; margin-bottom: 1.5mm; }
table.q { width: 100%; border: 1.8px solid #000; font-size: 11.5pt; line-height: 1.3; page-break-inside: auto; }
table.q th, table.q td { border: 1px solid #000; padding: 0.6mm 1.6mm; vertical-align: middle; }
table.q th { background: #d9d9d9; font-weight: normal; text-align: center; border-bottom: 1.6px solid #000; }
table.q td.r { text-align: right; white-space: nowrap; } table.q th { white-space: nowrap; } table.q td.c { text-align: center; }
table.q tr { page-break-inside: avoid; } table.q td:first-child, table.cover td { overflow-wrap: normal; }
table.keep { break-inside: avoid; page-break-inside: avoid; } thead { display: table-header-group; }
table.score { font-size: 11pt; } table.score td { height: 6.2mm; }
.topo { text-align: center; margin: 6mm 0 0; } .topo .cap { font-size: 10pt; margin-top: 1mm; } .topo svg, .topo img { max-width: 100%; max-height: 205mm; height: auto; }
.page-break { page-break-after: always; }
table.grade { width: 100%; border: 2.2px solid #000; font-size: 11pt; line-height: 1.22; }
table.grade th, table.grade td { border: 1px solid #000; font-weight: normal; }
table.grade thead th { padding: 1.5mm; border-bottom: 2px solid #000; }
table.grade td { vertical-align: top; padding: 1mm 2mm; } table.grade tr { page-break-inside: auto; }
table.grade .no { width: 15mm; text-align: center; vertical-align: middle; line-height: 1.25; }
table.grade .gd div { white-space: pre-wrap; word-break: break-all; }
table.grade .dev { color: #0000ff; margin-top: 2.5mm; } table.grade .gd .dev:first-child { margin-top: 0; }
table.grade .cmd { font-weight: bold; }
pre.file { font-family: 'GulimChe', '굴림체', monospace; font-size: 11pt; line-height: 1.3; border: 1px solid #000; padding: 2mm 3mm; margin: 1.5mm 0 3mm 8mm; white-space: pre-wrap; }
@media screen { body { max-width: 210mm; margin: 12px auto; padding: 20mm; background: #fff; box-shadow: 0 0 6px #999; } html { background: #ddd; } }
@media screen and (max-width: 640px) { body { padding: 14px 12px; margin: 0; font-size: 11pt; } h1 { font-size: 16pt; } h2 { font-size: 14pt; } .tw { margin-left: 0 !important; overflow-x: auto; } table.q { font-size: 10pt; } table.cover, table.cover tbody { display: block; } table.cover tr { display: grid; grid-template-columns: max-content 1fr; } table.cover td, table.cover td:nth-child(n) { width: auto; height: auto; padding: 1.5mm; } }`;
  const page = (title, body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;

  const mdToHtml = (title, md) => page(title, toHtml(fromMd(md)));
  // 학습용 실습(practice-core.js)이 같은 기출 양식으로 문서를 만들 때 쓰는 도구
  const docs = { toMd, toHtml, page, topoSvg, systemTable, SW, NOTICE, NOTICE_TAIL, GRADE_NOTICE };
  // VM 수 맞춤(gen-core generate의 opts.hostsOf)용: 모듈이 구성도에 끌어들이는 장비 — buildTopology와 같은 기준
  //  (제목·담당 장비·본문·표 + 연결된 기출 채점 항목의 장비·내용에 장비 이름/FQDN이 나오면). 3과제 라우터·스위치(CML)와 L2 장비는 빼고 센다
  function moduleRefs(data, sec) {
    const cache = new Map();
    return m => {
      if (cache.has(m.id)) return cache.get(m.id);
      // 2018·2019는 모듈마다 채점 번호를 정해 두었으므로(exact) 그대로 쓴다. 2020~2025는 예전처럼 제목으로 찾는다(같은 seed → 같은 뽑기)
      const its = (mapGrading([m], data.grading, data.hosts, undefined, undefined, m.year < 2020 ? data.exact : undefined)[0]) || [];
      const text = [m.title, m.host, m.text, tableText(m), ...its.map(it => `${it.host} ${it.detail}`)].join('\n'), low = text.toLowerCase();
      const out = new Set();
      for (const h of data.hosts[m.task] || []) {
        if (h.l2 || h.role === 'switch' || (h.uplink && h.uplink.length) || (sec === 3 && /router|firewall|isp/.test(h.role))) continue;
        if (nameRe(h.name).test(text) || (h.fqdn && low.includes(h.fqdn.toLowerCase()))) out.add(m.task + '|' + h.name);
      }
      out.graded = its.length > 0; // 기출 채점 항목이 연결되는 모듈인지(VM 수 맞춤 때 이쪽을 먼저 고른다)
      cache.set(m.id, out); return out;
    };
  }
  // 기본 목표 VM 수 = 같은 과제 기출(data/hosts.json)의 VM 수 맞춤 기준 장비 수 중 최대. 하드코딩하지 않고 hosts.json에서 계산
  //   1·2과제 = 전체 장비 수, 3과제 = 서버·PC 수(라우터·방화벽·ISP·스위치 제외), 중첩 VM(nested)은 모든 과제에서 제외 — buildPackage의 vmCountOf와 같은 기준, 4과제 = 0(맞춤 없음)
  //   random_task.js·화면 생성기·quality_report.js가 이 함수 하나를 쓴다
  function vmCountable(h, sec) { return !h.nested && (+sec !== 3 || !(h.l2 || h.role === 'switch' || /^(router|firewall|isp)$/.test(h.role))); }
  function defaultVmTarget(hosts, sec) {
    sec = +sec;
    if (!(sec >= 1 && sec <= 3)) return 0;
    const v = Object.keys(hosts || {}).filter(t => t.endsWith('-' + sec)).map(t => (hosts[t] || []).filter(h => vmCountable(h, sec)).length);
    return v.length ? Math.max(...v) : 0;
  }

  // 시간 균형 맞춰 뽑기: 요구사항 수를 정하지 않았으면(1~3과제) 기본 수에서 시작해 예상 소요가 경기시간의 80~95%에 들 때까지
  //   수를 바꿔 다시 뽑는다(같은 seed). 못 맞추면 가장 가까운 것. 반환 { res, count(요청한 수), ratio }
  // 뽑기: 고른 연도의 기출에 모두 연결표(data.spec)가 있으면 표대로(spec-core pick), 아니면 예전 방식(gen-core generate)
  const pick = (mods, gopts, data) => SPEC.usable(mods, gopts, data) ? SPEC.pick(mods, gopts, data) : G.generate(mods, gopts);
  function generateBalanced(mods, gopts, data, popts) {
    const sec = +gopts.section, base = +gopts.count || G.DEFAULT_COUNT[sec];
    if (gopts.seed == null || gopts.seed === '') gopts = Object.assign({}, gopts, { seed: Math.floor(Math.random() * 1e6) }); // 다시 뽑아도 같은 seed
    if (SPEC.usable(mods, gopts, data)) { const res = SPEC.pick(mods, gopts, data); return { res, count: gopts.count, ratio: buildPackage(res, data, popts).balance.ratio }; } // 시간에 맞추는 것까지 뽑기가 한다
    const run = c => { const res = G.generate(mods, Object.assign({}, gopts, { count: c })); const pk = buildPackage(res, data, popts); return { res, pk, c, r: pk.balance.ratio }; };
    if (sec === 4 || +gopts.count) { const o = run(base); return { res: o.res, count: base, ratio: o.r }; }
    const off = o => o.r < 0.8 ? 0.8 - o.r : o.r > 0.95 ? o.r - 0.95 : 0;
    // 수를 바꾸면 뽑히는 조합 자체가 달라져 비율이 단조롭지 않다 → 기본 수에서 가까운 순(±1, ±2 …, 위쪽 먼저)으로 시도해 처음 80~95%에 드는 것
    let best = run(base);
    for (let k = 1; off(best) && k <= 8; k++) for (const c of [base + k, base - k]) {
      if (c < 4 || c > 24) continue;
      const o = run(c); if (off(o) < off(best)) best = o;
      if (!off(best)) break;
    }
    return { res: best.res, count: best.c, ratio: best.r };
  }
  return { buildPackage, pick, generateBalanced, moduleRefs, defaultVmTarget, vmCountable, mapGrading, allocate, remapText, itemCat, CSS, fromMd, mdToHtml, docs };
});
