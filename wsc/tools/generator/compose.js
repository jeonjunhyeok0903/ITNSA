// 복합 과제 모드 — 서비스×난이도 블록 dns·pki·web을 한 네트워크(같은 도메인·/24 대역·장비)로 묶은 1과제(Linux) 과제
//   render(난이도 이름, seed, override, rng) → { block, total, minutes, files: { 과제지.md, 모범답안.md, 채점스크립트.txt, 채점기준표.md }, deps, shared }
//   seed 하나로 모든 값을 정한다: rng 순서 = dns params → web params → pki params (블록 파일의 params를 그대로 부르고 공유 값만 덮음)
//   서비스 순서 가 DNS → 나 인증기관(PKI) → 다 웹, 채점 번호는 1부터 이어 붙임, 같은 이름 장비는 구성표에 한 번
//   검증 수준: 자동 점검(tools/blocks_check.js) 통과 + Debian 13.2 VM 한 대 단일 장비 시험 tools/blocks_test.js compose 14/14(병합 뒤 57/57, 팀 보고).
//   PR #1 병합 뒤 복합 과제 상 seed 1의 모범답안을 VMware VM 5대(NS1·NS2·CA·WEB·CLI)에서 채점해 37/37·26/26점(팀 보고 — 저장소에 실행 기록 없음, 인증서를 옮긴 방법도 기록 없음). 다른 난이도·seed는 VM 랩 기록 없음, Docker 미실행
// 브라우저(생성기 화면)와 Node 둘 다에서 읽히는 모양(UMD): Node = module.exports, 화면 = window.WSCCompose
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./blocks-core'), { dns: require('./blocks/dns'), pki: require('./blocks/pki'), web: require('./blocks/web') }, require('./cmd-help'));
  else root.WSCCompose = factory(root.WSCBlocksCore, root.WSCBlocks, root.WSCCmdHelp);
})(typeof self !== 'undefined' ? self : this, function (BC, BK, CH) {
'use strict';
const ORDER = [{ k: 'dns', ga: '가', name: 'DNS' }, { k: 'pki', ga: '나', name: '인증기관(PKI)' }, { k: 'web', ga: '다', name: '웹' }];
const DEV_ORDER = ['NS1', 'NS2', 'CA', 'WEB', 'CLI'];
// 도메인 → 기관 이름(PKI 조직·웹 표시 문구를 도메인과 맞춤). 블록 파일의 DOMAINS 6개 전부
const ORG_OF = { 'skills39.org': 'Skill39', 'wsc2027.local': 'WSC2027', 'korea-skills.com': 'KoreaSkills', 'hanbit.net': 'Hanbit', 'gwangju.local': 'Gwangju', 'netcamp.org': 'NetCamp' };

// 공유 값. override(시험용) = { net, ns1, ns2, cli, web, ca, base } — 주소를 바꿔도 rng 순서는 그대로
function params(r, ov) {
  ov = ov || {};
  const dnsOv = {}; for (const k of ['net', 'ns1', 'ns2', 'cli']) if (ov[k]) dnsOv[k] = ov[k];
  const dp = BK.dns.params(r, Object.keys(dnsOv).length ? dnsOv : undefined);
  const D = dp.domain, net = dp.net;
  const wp0 = BK.web.params(r, { net }); // 사이트 이름·Document root·문구·계정·tag
  const site = wp0.site;
  // 주소: 블록마다 범위가 겹쳐서(web·ca 10~49) DNS 호스트 주소 칸을 씀 — WEB = hosts[0](50~59), CA = hosts[1](70~79)
  const web = ov.web || dp.hosts[0].ip, ca = ov.ca || dp.hosts[1].ip;
  // DNS 이름: 웹 사이트·ca를 A 레코드로, 남은 DNS 이름 중 사이트와 다른 것 2개 = 기타 호스트·별칭
  // 사이트 이름과 앞부분이 겹치는 이름(intra ↔ intranet)은 헷갈려서 뺌 — 표본 점검(seed 42)에서 찾음. 남는 이름이 2개 미만이면 겹침만 빼고 씀
  const cand = [...dp.hosts.map(h => h.name), dp.alias].filter(n => n !== site);
  const clear = cand.filter(n => !site.startsWith(n) && !n.startsWith(site));
  const rest = clear.length >= 2 ? clear : cand;
  const dns = { ...dp, hosts: [{ name: site, ip: web }, { name: 'ca', ip: ca }, { name: rest[0], ip: dp.hosts[2].ip }], alias: rest[1] };
  const fqdn = `${site}.${D}`;
  const Org = ORG_OF[D] || 'Skill39';
  const webP = { ...wp0, domain: D, fqdn, web, cli: dns.cli, content: `${Org} web service` };
  const pkiOv = { net, domain: D, org: Org.toLowerCase(), ORG: Org.toUpperCase(), host: site, fqdn, alt: `${dns.alias}.${D}`, ca };
  if (ov.base) pkiOv.base = ov.base;
  const pki = BK.pki.params(r, pkiOv);
  // 웹 블록 복합 분기(web.js p.compose): DNS 이름 풀이·CA 발급 인증서·CLI 신뢰 저장소
  webP.compose = { ns1: dns.ns1, R: pki.R, host: site, org: pki.org, cliCa: `/usr/local/share/ca-certificates/${pki.org}-RootCA.crt` };
  return { domain: D, net, fqdn, site, web, ca, cli: dns.cli, ns1: dns.ns1, ns2: dns.ns2, dns, pki, webP };
}

function render(levelName, seed, override, rng) {
  const level = BC.LEVELS[levelName];
  if (!level) throw new Error('--level 은 하, 중, 상 중 하나');
  const S = params(rng(seed), override);
  const P = { dns: S.dns, pki: S.pki, web: S.webP };
  const built = ORDER.map(o => ({ ...o, b: BK[o.k].build(P[o.k], level) }));
  // DNS → 웹 의존: CLI가 NS1을 DNS 서버로 써야 웹 채점(이름으로 접속)이 된다 — DNS 첫 절에 요구사항·답안 덧붙임(dns.js는 그대로)
  const d0 = built[0].b.sections[0], a0 = d0.answer;
  // NS1은 재귀 질의를 안 하므로(recursion no) CLI 패키지(다. 웹에서 쓰는 curl·openssl·ca-certificates)는 DNS 서버를 바꾸기 전에 설치 — 표본 점검에서 찾은 순서 모순
  // 구성표에 장비가 없는 DNS 이름(기타 호스트·mail)은 레코드만 등록한다고 밝힘
  const other = S.dns.hosts[2].name;
  // 중 이상: CA → CLI 인증서 복사(scp)를 받으려면 CLI에 openssh-server가 필요 — DNS 서버를 바꾸기 전에 같이 설치(2026-12-14)
  const cliPkgs = ['curl', 'openssl', 'ca-certificates', ...(level >= 2 ? ['openssh-server'] : [])];
  built[0].b.sections[0] = { ...d0, req: [...d0.req,
    `"${other}.${S.domain}"·"mail.${S.domain}"은 구성표에 장비가 없는 이름이며 DNS 레코드만 등록합니다.`,
    `CLI의 DNS 서버(/etc/resolv.conf)는 NS1(${S.ns1}) 하나로 설정합니다. 다. 웹의 일부 채점은 CLI가 이 설정으로 "${S.fqdn}"을 풀어 접속합니다. NS1은 외부 이름을 풀지 않으므로 CLI에 필요한 패키지(bind9-dnsutils, ${cliPkgs.join(', ')})는 DNS 서버를 바꾸기 전에 설치합니다.`],
    answer: () => [...a0(), '#### CLI', '```bash\n# NS1은 재귀 질의를 하지 않으므로 다. 웹에서 쓸 도구를 먼저 설치\nDEBIAN_FRONTEND=noninteractive apt-get install -y ' + cliPkgs.join(' ') + '\n```',
      '`/etc/resolv.conf`\n```\nnameserver ' + S.ns1 + '\n```'] };

  // 장비 합치기: 같은 이름은 한 번(서비스 칸은 처음 것, CLI = Client)
  const devMap = new Map();
  for (const x of built) for (const d of x.b.devices) if (!devMap.has(d.name)) devMap.set(d.name, { ...d });
  const devices = [...devMap.values()].sort((a, b) => DEV_ORDER.indexOf(a.name) - DEV_ORDER.indexOf(b.name));

  // 절 펼치기(서비스 순서) + 채점 번호 매기기
  const sections = [];
  let no = 0;
  const numOf = {}; // "서비스|항목 제목" → 번호(의존 표시용)
  for (const x of built) x.b.sections.forEach((s, i) => {
    const sec = { ...s, svc: x.k, svcName: x.name, label: `${x.ga}-${i + 1}`, nums: [] };
    for (const c of s.checks) { no++; sec.nums.push(no); numOf[x.k + '|' + c.title] = numOf[x.k + '|' + c.title] || no; }
    sections.push(sec);
  });
  // 의존: 항목의 dep = [{ svc, title }] → 앞 서비스 채점 번호
  const deps = {};
  sections.forEach(s => s.checks.forEach((c, j) => { if (c.dep && c.dep.length) deps[s.nums[j]] = c.dep.map(d => numOf[d.svc + '|' + d.title]).filter(Boolean); }));

  const total = sections.reduce((a, s) => a + s.checks.reduce((p, c) => p + c.pts, 0), 0);
  const minutes = sections.reduce((a, s) => a + s.minutes, 0);
  const title = `복합 과제 — DNS · 인증기관(PKI) · 웹 (난이도 ${levelName}, seed ${seed})`;
  const cover = '<table class="cover keep"><tbody><tr><td>직 종 명</td><td>IT네트워크시스템</td><td>과 제 명</td><td>Linux Environments</td><td>과제번호</td><td>제1과제</td></tr></tbody></table>';
  const unverified = '> 검증 수준: 상 seed 1 모범답안은 VMware VM 5대에서 37/37(PR #1 병합 뒤 팀 보고). 다른 난이도·seed는 Debian 13.2 VM 한 대에서 장비를 루프백 주소로 흉내 낸 시험(tools/blocks_test.js)만 함 — 여러 대 VM 랩 기록 없음';
  const depText = n => (deps[n] || []).join(', ');

  const task = [`# ${title}`, '', cover, '', `- 예상 소요: ${minutes}분 · 배점: ${total}점 · Debian 13.2`, '- 관리자 "root", 기본 사용자 "sysop", 암호 "Skill39\\*\\*"',
    `- 모든 장비는 ${S.net}.0/24 대역, 도메인 "${S.domain}"을 함께 씁니다.`, '', '## 2. 과제 요구사항', ''];
  if (Object.keys(deps).length) task.push(...dependencyText(S, sections, deps, level), '');
  const answer = [`# ${title} — 모범답안`, '', unverified, ''];
  const script = [`# ${title} 채점 스크립트`, '# 검증 수준: 상 seed 1은 VM 5대 37/37(팀 보고) · 다른 난이도·seed는 단일 장비 시험만', ''];
  const grade = [`# ${title} — 채점기준표`, '', unverified, '', '| 번호 | 서비스 | 항목 | 장비 | 명령 | 기대 출력(정규식) | 의존 | 배점 |', '|---|---|---|---|---|---|---|---|'];
  const cell = x => x.replace(/\|/g, '\\|');
  let cur = null;
  for (const s of sections) {
    if (s.svc !== cur) {
      cur = s.svc;
      const o = ORDER.find(x => x.k === s.svc), b = built.find(x => x.k === s.svc).b;
      task.push(`### ${o.ga}. ${o.name} — ${b.devices.map(d => d.name).join('·')}`, '');
    }
    task.push(`#### ${s.label.split('-')[1]}) ${s.title}`, '', ...s.req.map(r => `- ${r}`), '');
    s.checks.forEach((c, j) => {
      const n = s.nums[j];
      script.push(`# ${n}번`, `# 장비: ${c.host}`, ...c.expect.map(e => `# 기대: ${e}`), `# 배점: ${c.pts}`, ...(deps[n] ? [`# 의존: ${depText(n)}번이 맞아야 함`] : []), ...c.cmds, '');
      grade.push(`| ${n} | ${s.svcName} | ${c.title} | ${c.host} | \`${cell(c.cmds.join(' ; '))}\` | \`${cell(c.expect.join('  &  '))}\` | ${deps[n] ? depText(n) : '—'} | ${c.pts} |`);
    });
    const dl = s.nums.filter(n => deps[n]).map(n => `${n}번 ← ${depText(n)}번`);
    answer.push(`## ${s.label}. ${s.svcName} — ${s.title}  ${s.nums.map(n => `[${n}]`).join(' ')}`, '', ...(dl.length ? [`> 의존: ${dl.join(', ')} (앞 서비스 항목이 틀리면 이 항목도 틀릴 수 있음)`, ''] : []), ...(body => [...body.flatMap(x => [x, '']), ...CH.notes(body.join('\n'), s.checks.map((c, j) => ({ no: s.nums[j], title: c.title, parts: [{ dev: c.host, cmds: c.cmds, expect: c.expect }] })))])(s.answer()));
  }
  task.push('## 3. 부록', '', '### 가. 시스템 구성표', '', '<table><thead><tr><th>Device</th><th>IP Address</th><th>Services</th><th>Note</th></tr></thead><tbody>',
    ...devices.map(d => `<tr><td>${d.name}</td><td>${d.ip}/24</td><td>${svcOf(d.name, built)}</td><td></td></tr>`), '</tbody></table>', '');
  const block = { name: '복합(DNS·PKI·웹)', section: 1, devices: devices.map(d => ({ ...d, svc: svcOf(d.name, built) })), sections };
  return { block, total, minutes, deps, shared: S, files: { '과제지.md': task.join('\n'), '모범답안.md': answer.join('\n'), '채점스크립트.txt': script.join('\n'), '채점기준표.md': grade.join('\n') + '\n' } };
}

// 구성표 서비스 칸: 같은 장비가 여러 서비스에 나오면 이어 씀(CLI는 Client 한 번)
function svcOf(name, built) {
  const s = [...new Set(built.flatMap(x => x.b.devices.filter(d => d.name === name).map(d => d.svc)))];
  return s.join(', ');
}

// 과제지 "※ 서비스 간 의존" — 순서와 무엇이 무엇에 기대는지(채점 번호는 과제지에 안 씀 — 채점기준표·모범답안에 씀)
function dependencyText(S, sections, deps, level) {
  const t = ['### ※ 서비스 간 의존 (구성 순서: 가. DNS → 나. 인증기관 → 다. 웹)', '',
    `- 세 서비스는 같은 도메인 "${S.domain}"과 대역 ${S.net}.0/24를 쓰며 채점이 서로 이어져 있습니다. 앞 서비스가 틀리면 뒤 서비스 항목도 함께 틀릴 수 있으므로 가 → 나 → 다 순서로 구성하는 것을 권장합니다.`,
    `- 다. 웹의 "사이트 컨텐츠"${level >= 2 ? '·"HTTPS 응답"' : ''} 채점은 CLI가 가. DNS(NS1)로 "${S.fqdn}"을 풀어 접속합니다 — 가. DNS 1)의 A 레코드와 CLI의 DNS 서버 설정이 맞아야 합니다.`];
  if (level >= 2) t.push(`- 다. 웹의 HTTPS 인증서는 나. 인증기관 2)에서 루트 인증기관이 발급한 "${S.fqdn}" 서버 인증서입니다. CLI가 그 루트 인증서를 신뢰해야 "HTTPS 응답"·"인증기관 발급 인증서" 채점이 통과합니다.`);
  return t;
}

const slug = (levelName, seed) => `C-L${BC.LEVELS[levelName]}-${seed}`;
return { ORDER, params, render, slug };
});
