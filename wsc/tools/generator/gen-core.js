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
    ['인증기관(PKI)', /인증 ?기관|인증기관|\bCA\b|PKI|CES|Certificate/i],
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
  const DEFAULT_MAX_TASKS = { 1: 3, 2: 3, 3: 2, 4: 3 }; // 한 과제에 섞는 기출 수 최대(3과제는 기출 하나만으로도 장비가 많아 2개)
  const TOTAL = { 1: 30, 2: 30, 3: 33.5, 4: 5 };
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
  function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // opts: { section, years:[..], count, seed, core:true, exclude:[cat...], skip:[모듈 id...] }
  function generate(allModules, opts) {
    const section = +opts.section;
    const seed = opts.seed != null && opts.seed !== '' ? +opts.seed : Math.floor(Math.random() * 1e6);
    const r = rng(seed);
    const pool = prepare(allModules).filter(m => m.section === section && opts.years.map(Number).includes(m.year) && !(opts.exclude || []).includes(m.cat) && !(opts.skip || []).includes(m.id));
    const byCat = {};
    for (const m of pool) (byCat[m.cat] = byCat[m.cat] || []).push(m);
    const count = +opts.count || DEFAULT_COUNT[section];
    const chosenCats = [];
    if (opts.core !== false) for (const c of CORE[section]) if (byCat[c]) chosenCats.push(c);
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
      return alt.length ? pick(r, alt) : CORE[section].includes(p.cat) ? p : null;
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
    const per = Math.round((TOTAL[section] / Math.max(1, picks.length)) * 100) / 100;
    return {
      seed, section, years: opts.years.map(Number).sort(), count: picks.length,
      poolSize: pool.length, availableCats: Object.keys(byCat).sort(),
      picks: picks.map(p => ({ id: p.id, task: p.task, year: p.year, cat: p.cat, host: p.host, title: p.title, text: p.text, chars: p.chars, ...(p.tables ? { tables: p.tables } : {}) })),
      estPointsEach: per, total: TOTAL[section],
    };
  }

  const SECTION_NAME = { 1: 'Linux Environments', 2: 'Windows Environments', 3: 'Network Environments', 4: 'Secret Challenges' };
  function toRecipe(res) {
    const L = [];
    L.push(`# 랜덤 조합 레시피 — 제${res.section}과제 ${SECTION_NAME[res.section]}`, '');
    L.push(`- seed: \`${res.seed}\` · 선택 연도: ${res.years.join(', ')} · 모듈 ${res.count}개 (후보 ${res.poolSize}개)`);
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

  return { CATS, CORE, DEFAULT_COUNT, DEFAULT_MAX_TASKS, TOTAL, categorize, prepare, generate, toRecipe, SECTION_NAME, rng };
});
