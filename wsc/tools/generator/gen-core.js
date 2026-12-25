// 2027 WSC 랜덤 과제 조합기 — 공용 로직 (Node·브라우저 겸용)
// 선택한 섹션·연도의 기출 "요구사항 모듈"을 서비스 분류별로 하나씩 골라 조합(레시피)을 만든다.
// 같은 seed → 같은 결과. 출제 규칙(기출 문구 유지)에 맞게 모듈 원문을 그대로 싣는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WSCGen = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 서비스 분류 (위에서부터 먼저 맞는 것 하나)
  const CATS = [
    ['VoIP', /VoIP|CME|Voice|SCCP|CIPC|통화/i],
    ['무선', /무선|Wireless|WLC|Meraki/i],
    ['L2 스위칭', /VLAN|Trunk|스위칭|스위치|Spanning|STP|EtherChannel|VTP|Gi1\/0|Fa0|L1 및 L2|L1\/L2|포트/i],
    ['VPN', /VPN|openvpn|IPSEC|IKEv2|DMVPN|GRE|Tunnel|S2S|FlexVPN|PPPoE/i],
    ['방화벽·보안', /방화벽|Firewall|IPTABLES|nftables|보안|ASA|security|액세스 리스트|ACL|Bitlocker/i],
    ['NAT', /NAT|주소 변환|Address Translation/i],
    ['클라이언트', /client|CLIENT|-PC$|janes-pc|일반 구성|서비스 클라이언트|^REMOTE$|Office Users/i],
    ['라우팅', /Routing|라우팅|L3|EIGRP|OSPF|BGP|재분배|Frame-Relay|네트워크 설계|네트워크 인터페이스|라우터|네트워크 ?구성|네트워킹|기본 시스템|IP 할당|장비 (기본 )?구성|Networks|^ISP$|^INET$|-R$/i],
    ['이중화·HA', /HSRP|이중화|고가용성|클러스터|로드 ?밸런싱|NLB|Load/i],
    ['DNS', /DNS/i],
    ['DHCP', /DHCP/i],
    ['NTP', /NTP|시간/i],
    ['인증기관(PKI)', /인증 ?기관|인증기관|\bCA\b|PKI|\bCES\b|Certificate/i],
    ['디렉터리·인증', /LDAP|Active Directory|디렉터리|도메인 서비스|Kerberos|인증 서비스|AAA|Console Auth|NPS/i],
    ['메일', /메일|Mail|Email|Thunderbird|postfix/i],
    ['프록시', /프록시|Proxy|ARR/i],
    ['웹', /웹|WEB|Web|IIS|apache|nginx/i],
    ['파일·스토리지', /Samba|SAMBA|NFS|파일|공유|FTP|스토리지|iSCSI|RAID|LVM|DFS|Work Folders|FSRM/i],
    ['가상화·컨테이너', /가상화|컨테이너|Hyper-V|Docker|KVM|VDI|RDP|배포 서비스|WDS/i],
    ['모니터링·로깅', /모니터링|Monitoring|SNMP|로깅|syslog|성능/i],
    ['자동화·CI', /Ansible|자동화|CI\/CD|소스 코드|Git/i],
    ['백업', /백업|Backup|rsync/i],
    ['원격관리', /원격|SSH|RemoteApps|RDS/i],
    ['DB', /SQL|MYSQL|DB/i],
    ['GPO·정책', /그룹 ?정책|GPO|정책/i],
  ];
  // 섹션별 반드시 넣을 핵심 분류(기출에서 매년 나온 것)
  const CORE = {
    1: ['DNS', '인증기관(PKI)', '디렉터리·인증', '메일', '라우팅'],
    2: ['디렉터리·인증', 'DNS', 'DHCP', '인증기관(PKI)'],
    3: ['L2 스위칭', '라우팅', 'VPN', 'DHCP'],
    4: ['L2 스위칭', '라우팅', 'NAT', 'DHCP'],
  };
  const DEFAULT_COUNT = { 1: 12, 2: 12, 3: 11, 4: 9 };
  const DEFAULT_MAX_TASKS = { 1: 3, 2: 3, 3: 2, 4: 1 }; // 한 과제에 섞는 기출 수 최대(3과제는 기출 하나만으로도 장비가 많아 2개, 4과제는 .pka·구성도가 기출 하나 것이라 늘 1개)
  // VM(장비) 수 기본값 = 기출 대수 중앙값(data/hosts.json, 3과제는 서버·PC만): 1과제 8~13대, 2과제 7~16대, 3과제 5~9대
  //   지정하지 않으면 이 값으로 맞춘다(섞은 기출 장비를 다 담으면 기출의 2배 가까이 됨). 0 = 맞추지 않음
  const DEFAULT_VMS = { 1: 12, 2: 11, 3: 6 };
  const vmsOf = (section, v) => (v === undefined || v === null || String(v).trim() === '') ? (DEFAULT_VMS[+section] || 0) : Math.max(0, parseInt(v, 10) || 0);
  const TOTAL = { 1: 30, 2: 30, 3: 33.5, 4: 5 };
  const totalOf = (section, part) => Math.round(TOTAL[section] * (part || 1) * 2) / 2; // 짧은 과제(part 0.5 = 2시간)는 총점도 그만큼
  // 요구사항이 아닌 블록(머리말·표·안내) 제외
  const NOISE = /^(확\s*인|주의|과제\s*(설명|소개)|배포 자료|제 ?\d+회|설정 표|호스트 설정|IP Address|인터페이스 맵핑|Key Map|운영체제 설치|IT네트워크시스템|password|name:|security level|esp-|admin@|elect|korea|“|"|\/bin|기본\s*설정$|기본\s*구성$|공통 구성$|검증$)/i;

  function categorize(m) {
    const s = `${m.title} ${m.host || ''}`;
    for (const [name, re] of CATS) if (re.test(m.title)) return name;
    for (const [name, re] of CATS) if (re.test(s)) return name;
    return '기타';
  }

  function prepare(modules) {
    return modules
      .filter(m => m.chars >= 60 && !NOISE.test(m.title.trim()))
      .map(m => Object.assign({}, m, { cat: categorize(m) }));
  }

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  // seed는 0 이상의 정수만 — 글자를 넣으면 NaN이 되어 늘 같은 과제가 나왔다
  const seedOf = s => { if (s == null || String(s).trim() === '') return Math.floor(Math.random() * 1e6); if (!/^\d+$/.test(String(s).trim())) throw new Error(`seed는 0 이상의 정수로 넣어 주세요(받은 값: ${s})`); return +s; };
  function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // opts: { section, years:[..], count, seed, core:true, exclude:[cat...], focus:[cat...](먼저 담을 분류), skip:[모듈 id...] }
  function generate(allModules, opts) {
    const section = +opts.section;
    const seed = seedOf(opts.seed);
    const r = rng(seed);
    let pool = prepare(allModules).filter(m => m.section === section && opts.years.map(Number).includes(m.year) && !(opts.exclude || []).includes(m.cat) && !(opts.skip || []).includes(m.id));
    // 4과제는 원본 토폴로지(.pka) 하나로 푼다 — 다른 해 요구사항을 섞으면 없는 장비를 설정하라는 과제가 된다. 고른 연도 중 하나를 seed로 정한다
    if (section === 4 && pool.length) { const ts = [...new Set(pool.map(m => m.task))].sort(), t = pick(r, ts); pool = pool.filter(m => m.task === t); }
    const byCat = {};
    for (const m of pool) (byCat[m.cat] = byCat[m.cat] || []).push(m);
    const count = +opts.count || DEFAULT_COUNT[section];
    const chosenCats = [], focus = (opts.focus || []).filter(c => byCat[c]);
    for (const c of focus) chosenCats.push(c); // 집중 분류(먼저 담음) — 없으면 예전과 같다
    if (opts.core !== false) for (const c of CORE[section]) if (byCat[c] && !chosenCats.includes(c)) chosenCats.push(c);
    for (const c of shuffle(r, Object.keys(byCat).filter(c => c !== '기타' && !chosenCats.includes(c)))) {
      if (chosenCats.length >= count) break;
      chosenCats.push(c);
    }
    let picks = chosenCats.map(c => pick(r, byCat[c]));
    // 섞는 기출 수 제한(기본 3개): 기출이 많을수록 장비·구간이 불어나 구성도·주소표가 감당이 안 된다.
    //  모듈이 많이 뽑힌 기출부터 남기고, 나머지 기출의 모듈은 같은 분류의 남은 기출 모듈로 바꾼다(없으면 핵심 분류만 남김)
    const maxTasks = +opts.maxTasks || DEFAULT_MAX_TASKS[section];
    const tc = {}; picks.forEach(p => tc[p.task] = (tc[p.task] || 0) + 1);
    const ranked = shuffle(r, Object.keys(tc)).sort((a, b) => tc[b] - tc[a]);
    const kept = new Set(ranked.slice(0, maxTasks));
    picks = picks.map(p => {
      if (kept.has(p.task)) return p;
      const alt = byCat[p.cat].filter(m => kept.has(m.task));
      return alt.length ? pick(r, alt) : CORE[section].includes(p.cat) || focus.includes(p.cat) ? p : null;
    }).filter(Boolean);
    // 빠진 만큼 남긴 기출의 다른 분류로 채운다
    for (const c of shuffle(r, Object.keys(byCat).filter(c => c !== '기타' && !picks.some(p => p.cat === c)))) {
      if (picks.length >= count) break;
      const alt = byCat[c].filter(m => kept.has(m.task));
      if (alt.length) picks.push(pick(r, alt));
    }
    // 기출 연도 분포를 고르게: 같은 연도에서 너무 많이 나오면 같은 분류의 다른 (남긴) 기출로 교체 시도
    const nk = new Set(picks.map(p => p.task)).size;
    const limit = Math.max(2, Math.ceil(picks.length / Math.max(1, Math.min(nk, opts.years.length))) + 1);
    const yc = {};
    picks.forEach((p, i) => {
      yc[p.year] = (yc[p.year] || 0) + 1;
      if (yc[p.year] > limit) {
        const alt = byCat[p.cat].filter(m => m.year !== p.year && kept.has(m.task) && (yc[m.year] || 0) < limit);
        if (alt.length) { yc[p.year]--; picks[i] = pick(r, alt); yc[picks[i].year] = (yc[picks[i].year] || 0) + 1; }
      }
    });
    // VM(장비) 수 지정: 요구사항이 가리키는 장비가 그 대수 안에 들어오도록 모듈을 다시 고른다
    let vmFit = null;
    if (+opts.vmCount > 0 && opts.hosts) {
      const f = fitVm(r, section, pool, byCat, chosenCats, count, +opts.vmCount, opts.hosts, opts.core !== false, +opts.maxTasks || DEFAULT_MAX_TASKS[section], opts.hostsOf, opts.focus);
      picks = f.picks; vmFit = f.info;
    }
    const per = Math.round((TOTAL[section] / Math.max(1, picks.length)) * 100) / 100;
    return {
      seed, section, years: opts.years.map(Number).sort(), count: picks.length, ...(vmFit ? { vmFit } : {}),
      poolSize: pool.length, availableCats: Object.keys(byCat).sort(),
      picks: picks.map(p => ({ id: p.id, task: p.task, year: p.year, cat: p.cat, host: p.host, title: p.title, text: p.text, chars: p.chars, ...(p.tables ? { tables: p.tables } : {}) })),
      estPointsEach: per, total: TOTAL[section],
    };
  }

  // ── VM 수 맞춤 ──
  // 장비 종류: 3과제는 라우터·스위치가 CML 노드라 VM으로 세지 않는다(서버·PC만). 1·2과제는 모두 VM
  const hostKind = (h, sec) => (h.l2 || h.role === 'switch') ? 'infra' : /^(router|firewall|isp)$/.test(h.role) ? (sec === 3 ? 'infra' : 'router') : h.role === 'client' ? 'client' : 'server';
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tableStr = m => Object.values(m.tables || {}).flatMap(t => (t.rows || []).flat().filter(Boolean).map(c => c.t)).join('\n');
  // 모듈이 가리키는 장비(그 기출의 장비 이름이 담당 장비 칸·제목·본문·표에 나오면). 이름은 적힌 대소문자 그대로,
  // 숫자·하이픈이 있는 이름(web01, a-edge)은 소문자 표기도 인정 — "Windows Server" 같은 일반 단어에 걸리지 않게
  function moduleHosts(m, hostsOfTask, sec) {
    const s = `${m.host || ''}\n${m.title}\n${m.text || ''}\n${tableStr(m)}`, out = new Set();
    for (const h of hostsOfTask) {
      if (hostKind(h, sec) === 'infra') continue;
      const forms = [h.name]; if (/[\d-]/.test(h.name) && h.name !== h.name.toLowerCase()) forms.push(h.name.toLowerCase());
      if (h.fqdn) forms.push(h.fqdn.split('.')[0]);
      if (forms.some(f => f && new RegExp(`(^|[^A-Za-z0-9-])${reEsc(f)}(?![A-Za-z0-9-])`).test(s))) out.add(m.task + '|' + h.name);
    }
    return out;
  }
  // 고른 장비 집합이 실제로 차지하는 VM 수: 요구사항이 가리키는 장비 수
  //  + (1·2과제) 그 기출들에 라우터·방화벽·ISP가 있는데 하나도 안 골랐으면 1 — 구성도에 기반 라우터는 늘 남고, 패키지가 하나로 합친다
  function vmCost(K, tasks, hostsDB, sec) {
    const hostOf = k => { const [t, n] = k.split('|'); return (hostsDB[t] || []).find(x => x.name === n); };
    const n = [...K].filter(k => !(hostOf(k) || {}).nested).length; // 중첩 VM(다른 VM 안의 Hyper-V VM)은 VMware VM이 아님
    if (sec === 3) return n;
    const kindOf = k => { const h = hostOf(k); return h ? hostKind(h, sec) : 'server'; };
    const hasRouter = [...tasks].some(t => (hostsDB[t] || []).some(h => hostKind(h, sec) === 'router'));
    return n + (hasRouter && ![...K].some(k => kindOf(k) === 'router') ? 1 : 0);
  }
  // hostsOf: 모듈 → 장비 집합(package-core moduleRefs — 구성도와 같은 기준). 없으면 본문에서 직접 찾는다
  function fitVm(r, sec, pool, byCat, chosenCats, count, want, hostsDB, useCore, maxTasks, hostsOf, focus) {
    focus = (focus || []).filter(c => byCat[c]);
    const H = new Map(); for (const m of pool) H.set(m.id, hostsOf ? hostsOf(m) : moduleHosts(m, hostsDB[m.task] || [], sec));
    // 사이트 간 VPN(S2S·GRE)은 본문에 장비 이름이 없어도 라우터 두 대가 있어야 성립 → 그 기출의 라우터 2대(ISP 아닌 것 먼저)를 장비로 잡는다.
    // 라우터가 2대 안 되는 기출의 S2S 모듈은 쓰지 않는다(3과제는 라우터가 CML 장비라 해당 없음)
    const S2S = /S2S|site.?to.?site|사이트\s*간|\bGRE\b/i;
    if (sec !== 3) for (const m of pool) {
      if (!S2S.test(`${m.title}\n${m.text || ''}`)) continue;
      const rts = (hostsDB[m.task] || []).filter(h => hostKind(h, sec) === 'router').sort((a, b) => (a.role === 'isp') - (b.role === 'isp'));
      const have = [...H.get(m.id)].filter(k => rts.some(h => m.task + '|' + h.name === k));
      if (rts.length < 2) { H.set(m.id, null); continue; }
      const add = rts.filter(h => !have.includes(m.task + '|' + h.name)).slice(0, Math.max(0, 2 - have.length));
      const ns = new Set([...H.get(m.id), ...add.map(h => m.task + '|' + h.name)]); ns.graded = H.get(m.id).graded; H.set(m.id, ns);
    }
    const tasksOf = (K, extra) => new Set([...[...K].map(k => k.split('|')[0]), ...(extra || [])]);
    // 분류 순서: 집중 분류 → 핵심 분류 → 나머지(seed 순서)
    const cats = [...focus, ...(useCore ? CORE[sec].filter(c => byCat[c] && !focus.includes(c)) : []), ...chosenCats.filter(c => !focus.includes(c) && !(useCore && CORE[sec].includes(c))),
      ...shuffle(r, Object.keys(byCat).filter(c => c !== '기타' && !chosenCats.includes(c)))];
    const tries = [];
    // 기준 기출을 바꿔 가며 해 보고, 요구사항을 가장 많이 담은 조합에 가까운 것(1개 차이까지) 중에서 seed로 하나 고른다
    const starts = shuffle(r, [...new Set(pool.map(m => m.task))]);
    for (const start of starts) {
      const K = new Set(), tasks = new Set([start]), picks = [];
      for (const pass of [0, 1]) for (const c of cats) {
        if (picks.length >= count) break;
        if (picks.some(p => p.cat === c)) continue;
        // 장비를 하나도 안 가리키는 모듈은 장비를 내준 기출(또는 기준 기출)에서만 — 다른 기출 것은 어느 장비에 할지 알 수 없다
        const hostTasks = tasksOf(K, [start]);
        //  장비도 안 가리키고 기출 채점 항목도 없는 모듈은 어디에 하고 어떻게 채점할지 알 수 없어 뺀다
        let cand = byCat[c].filter(m => { const h = H.get(m.id); return h && (pass === 0 ? m.task === start : true) && !picks.includes(m) && (h.size || (hostTasks.has(m.task) && h.graded !== false)); });
        cand = cand.map(m => { const K2 = new Set([...K, ...H.get(m.id)]); const T2 = tasksOf(K2, [...tasks, m.task]); return { m, K2, T2, cost: vmCost(K2, T2, hostsDB, sec), add: K2.size - K.size }; })
          .filter(x => x.cost <= want && x.T2.size <= maxTasks);
        if (!cand.length) continue;
        // 기출 채점 항목이 연결되는 모듈 먼저(장비를 적게 가리키는 모듈을 고르다 보면 채점 항목 없는 모듈로 쏠림)
        // → 새로 늘어나는 장비가 가장 적은 것 → 그중 담당 장비가 드러나는 것(장비를 하나도 안 가리키는 모듈은 어디에 할지 모호) 우선
        const graded = cand.filter(x => H.get(x.m.id).graded);
        if (graded.length) cand = graded;
        const minAdd = Math.min(...cand.map(x => x.add));
        const tied = cand.filter(x => x.add === minAdd), named = tied.filter(x => H.get(x.m.id).size);
        const pick = shuffle(r, named.length ? named : tied)[0];
        picks.push(pick.m); for (const k of pick.K2) K.add(k); for (const t of pick.T2) tasks.add(t);
      }
      tries.push({ n: picks.length, picks, K, tasks: new Set(picks.map(p => p.task)) });
    }
    // 집중 분류가 있으면 그것을 가장 많이 담은 조합 안에서만 고른다
    const fN = t => focus.filter(c => t.picks.some(p => p.cat === c)).length, fTop = focus.length ? Math.max(...tries.map(fN)) : 0;
    const pool2 = focus.length ? tries.filter(t => fN(t) === fTop) : tries;
    const top = Math.max(...pool2.map(t => t.n));
    const best = shuffle(r, pool2.filter(t => t.n >= top - 1 && t.n > 0))[0] || pool2[0];
    const info = { want, hosts: [...best.K], tasks: [...best.tasks], cost: vmCost(best.K, best.tasks, hostsDB, sec), wanted: count };
    return { picks: best.picks, info };
  }

  const SECTION_NAME = { 1: 'Linux Environments', 2: 'Windows Environments', 3: 'Network Environments', 4: 'Secret Challenges' };
  function toRecipe(res) {
    const L = [];
    L.push(`# 랜덤 조합 레시피 — 제${res.section}과제 ${SECTION_NAME[res.section]}`, '');
    L.push(`- seed: \`${res.seed}\` · 선택 연도: ${res.years.join(', ')} · 모듈 ${res.count}개 (후보 ${res.poolSize}개)${res.skipped ? ` · 뺀 요구사항: ${res.skipped.join(', ')}` : ''}`);
    L.push(`- 배점 기준: 합계 ${res.total}점 (모듈당 약 ${res.estPointsEach}점 — 출제 시 조정)`);
    L.push(`- 출제 규칙: 아래 원문 문구는 거의 그대로 쓰고, 토폴로지 유형·IP 대역만 새로 설계한다. 기준 버전 Debian 13.2 / Windows Server 2025 + Windows 11, 계정 Administrator(root)/sysop, 암호 Skill39**. 도메인·시험용 사용자·장비 관리 계정·암호는 data/identity.json 규칙으로 하나로 통일(같은 역할 도메인 → 기준 기출 쪽, 사용자 userNN, 장비 관리 admin).`, '');
    L.push('| # | 분류 | 출처 | 모듈 |', '|---|---|---|---|');
    res.picks.forEach((p, i) => L.push(`| ${i + 1} | ${p.cat} | ${p.task} | ${p.host ? p.host + ' › ' : ''}${p.title} |`));
    L.push('', '## 모듈 원문', '');
    res.picks.forEach((p, i) => {
      L.push(`### ${i + 1}. [${p.cat}] ${p.title}  — ${p.task}${p.host ? ' / ' + p.host : ''}`, '', '```', p.text, '```', '');
    });
    L.push('## Claude에게 요청', '', '```', `/wsc-create 이 레시피로 제${res.section}과제 출제안을 만들어줘 (seed ${res.seed})`, '```');
    return L.join('\n');
  }

  return { CATS, CORE, DEFAULT_COUNT, DEFAULT_MAX_TASKS, DEFAULT_VMS, vmsOf, TOTAL, totalOf, categorize, prepare, generate, toRecipe, SECTION_NAME, rng, seedOf };
});
