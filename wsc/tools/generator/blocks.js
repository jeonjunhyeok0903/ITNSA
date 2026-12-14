// ── tools/blocks/dns.js ──
// DNS 블록 (1과제 Linux, BIND9) — 하/중/상은 누적: 상 = 하 + 중 + 상
// 블록 하나 = 요구사항 + 모범답안 파일 + 채점 명령·기대 정규식. 값(도메인·주소·호스트 이름)은 seed로 바뀐다.
// 브라우저(생성기 화면)와 Node 둘 다에서 읽히는 모양(UMD): Node = module.exports, 화면 = window.WSCBlocks.dns
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../blocks-core'));
  else (root.WSCBlocks = root.WSCBlocks || {}).dns = factory(root.WSCBlocksCore);
})(typeof self !== 'undefined' ? self : this, function (BC) { // eslint-disable-line no-unused-vars
'use strict';

const DOMAINS = ['skills39.org', 'wsc2027.local', 'korea-skills.com', 'hanbit.net', 'gwangju.local', 'netcamp.org'];
const NAMES = ['www', 'files', 'intra', 'portal', 'db', 'monitor', 'git', 'backup'];

function params(r, override) {
  const pick = a => a[Math.floor(r() * a.length)];
  const names = NAMES.slice();
  for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
  const net = (override && override.net) || pick([`10.${1 + Math.floor(r() * 200)}.${Math.floor(r() * 200)}`, `172.${16 + Math.floor(r() * 16)}.${Math.floor(r() * 200)}`, `192.168.${1 + Math.floor(r() * 200)}`]);
  const p = {
    domain: pick(DOMAINS), net,
    ns1: `${net}.${10 + Math.floor(r() * 10)}`, ns2: `${net}.${30 + Math.floor(r() * 10)}`, cli: `${net}.${200 + Math.floor(r() * 40)}`,
    hosts: names.slice(0, 3).map((n, i) => ({ name: n, ip: `${net}.${50 + i * 20 + Math.floor(r() * 10)}` })),
    mail: `${net}.${120 + Math.floor(r() * 20)}`, alias: names[3], prio: pick([5, 10, 20]),
    secret: BC.sha256b64('wsc' + r()), // 순수 JS SHA-256(blocks-core) — Node crypto와 같은 값, 화면에서도 동작
    ...(override || {}),
  };
  p.rev = p.ns1.split('.').slice(0, 3).reverse().join('.') + '.in-addr.arpa';
  return p;
}

const re = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const last = ip => ip.split('.')[3];

// level: 1=하, 2=중, 3=상
function build(p, level) {
  const D = p.domain, [h0, h1, h2] = p.hosts, secondary = level >= 2, secure = level >= 3;
  const key = `key "xfer-key" {\n    algorithm hmac-sha256;\n    secret "${p.secret}";\n};\n`;
  const options = 'options {\n    directory "/var/cache/bind";\n    recursion no;\n    allow-query { any; };\n    allow-transfer { none; };\n};\n';
  const f = (path, body) => `\`${path}\`\n\`\`\`\n${body}\`\`\``;
  const apt = pkg => `\`\`\`bash\nDEBIAN_FRONTEND=noninteractive apt-get install -y ${pkg}\n\`\`\``;
  const install = apt('bind9 bind9-dnsutils');
  const restart = '```bash\nnamed-checkconf\nsystemctl restart named\n```';
  const recordsAt = lv => [...p.hosts, { name: 'ns1', ip: p.ns1 }, ...(lv >= 2 ? [{ name: 'ns2', ip: p.ns2 }] : []), { name: 'mail', ip: p.mail }];

  // 그 단계(lv)까지 끝났을 때의 설정. 랩에서 가→나→다 순서로 적용하므로 단계마다 serial을 올린다(보조 서버가 다시 받도록)
  function configs(lv) {
    const soa = `$TTL 3600\n@ IN SOA ns1.${D}. admin.${D}. ( ${lv} 3600 600 86400 300 )\n@ IN NS ns1.${D}.\n` + (lv >= 2 ? `@ IN NS ns2.${D}.\n` : '');
    const records = recordsAt(lv);
    const forward = soa + `@ IN MX ${p.prio} mail.${D}.\n` + records.map(x => `${x.name} IN A ${x.ip}`).join('\n') + `\n${p.alias} IN CNAME ${h0.name}.${D}.\n`;
    const reverse = soa + records.map(x => `${last(x.ip)} IN PTR ${x.name}.${D}.`).join('\n') + '\n';
    const zones = [{ z: D, file: `db.${D}` }, ...(lv >= 2 ? [{ z: p.rev, file: `db.${p.net}` }] : [])];
    const primary = (lv >= 3 ? 'include "/etc/bind/xfer.key";\n' : '') + zones.map(({ z, file }) =>
      `zone "${z}" {\n    type primary;\n    file "/var/lib/bind/${file}";\n` +
      (lv >= 2 ? `    allow-transfer { ${lv >= 3 ? 'key xfer-key' : p.ns2}; };\n    also-notify { ${p.ns2}; };\n` : '') +
      (lv >= 3 && z === D ? '    dnssec-policy default;\n    inline-signing yes;\n' : '') + '};\n').join('');
    const secondaryConf = (lv >= 3 ? `include "/etc/bind/xfer.key";\nserver ${p.ns1} { keys { xfer-key; }; };\n` : '') + zones.map(({ z, file }) =>
      `zone "${z}" {\n    type secondary;\n    primaries { ${p.ns1}; };\n    file "/var/cache/bind/${file}";\n};\n`).join('');
    const ns1 = [...(lv >= 3 ? [f('/etc/bind/xfer.key', key)] : []), f(`/var/lib/bind/db.${D}`, forward),
      ...(lv >= 2 ? [f(`/var/lib/bind/db.${p.net}`, reverse)] : []), f('/etc/bind/named.conf.local', primary)];
    const ns2 = [...(lv >= 3 ? [f('/etc/bind/xfer.key', key)] : []), f('/etc/bind/named.conf.local', secondaryConf)];
    return { ns1, ns2 };
  }

  const sections = [];
  const q = (title, args, expect, pts, host = 'CLI') => ({ title, host, cmds: [`dig ${args}`], expect: [].concat(expect), pts });

  sections.push({
    title: 'DNS 기본 구성', minutes: 20,
    req: [`NS1에 BIND9 DNS 서비스를 구성하고 "${D}" 정방향 영역의 주 서버로 동작하도록 합니다.`,
      `다음 A 레코드를 등록합니다: ${recordsAt(1).map(x => `${x.name}.${D} → ${x.ip}`).join(', ')}`,
      `"${p.alias}.${D}"는 "${h0.name}.${D}"의 별칭(CNAME)으로 구성합니다.`,
      `"${D}"의 메일 서버(MX)는 우선순위 ${p.prio}의 "mail.${D}"입니다.`,
      'CLI에는 확인용 도구(bind9-dnsutils)를 설치합니다.'],
    answer: () => ['#### CLI', apt('bind9-dnsutils'), '#### NS1', install, f('/etc/bind/named.conf.options', options), ...configs(1).ns1, restart],
    checks: [
      q('A 레코드', `@${p.ns1} ${h0.name}.${D} A +short`, `^${re(h0.ip)}\\s*$`, 0.5),
      q('A 레코드(추가)', `@${p.ns1} ${h2.name}.${D} A +short`, `^${re(h2.ip)}\\s*$`, 0.5),
      q('CNAME 레코드', `@${p.ns1} ${p.alias}.${D} CNAME +short`, `^${re(h0.name + '.' + D)}\\.\\s*$`, 0.5),
      q('MX 레코드', `@${p.ns1} ${D} MX +short`, `^${p.prio} mail\\.${re(D)}\\.\\s*$`, 0.5),
    ],
  });

  if (secondary) sections.push({
    title: '역방향 영역 및 보조 서버', minutes: 25,
    req: [`NS1에 ${p.net}.0/24 대역의 역방향 영역을 구성하고, 위 A 레코드와 ns2의 PTR 레코드를 등록합니다.`,
      `NS2(${p.ns2})를 정방향·역방향 영역의 보조 서버로 구성합니다. "ns2.${D}"의 A 레코드와 NS 레코드를 등록합니다.`,
      '영역 전송은 NS2에게만 허용합니다.'],
    answer: () => ['#### NS1', ...configs(2).ns1, restart, '#### NS2', install, f('/etc/bind/named.conf.options', options), ...configs(2).ns2, restart],
    checks: [
      q('PTR 레코드', `@${p.ns1} -x ${h1.ip} +short`, `^${re(h1.name + '.' + D)}\\.\\s*$`, 0.5),
      q('보조 서버 정방향 응답', `@${p.ns2} ${h1.name}.${D} A +norecurse`, [`flags:[^;]* aa[ ;]`, `\\s${re(h1.ip)}\\s*$`], 1),
      q('보조 서버 역방향 응답', `@${p.ns2} -x ${h2.ip} +short`, `^${re(h2.name + '.' + D)}\\.\\s*$`, 0.5),
      // 거부만 보면 아무것도 안 해도 맞는다 → 보조 서버가 영역을 받아 왔는지도 함께 확인
      { title: '영역 전송 제한', host: 'CLI', cmds: [`dig @${p.ns1} ${D} AXFR`, `dig @${p.ns2} ${D} SOA +short`], expect: ['Transfer failed', `^ns1\\.${re(D)}\\. `], pts: 1 },
    ],
  });

  if (secure) sections.push({
    title: 'DNSSEC 및 TSIG', minutes: 30,
    req: [`"${D}" 영역을 DNSSEC(ECDSA P-256)으로 서명합니다. 보조 서버도 서명된 영역을 응답해야 합니다.`,
      'NS1과 NS2 사이의 영역 전송은 HMAC-SHA256 TSIG 키 "xfer-key"로 인증합니다. 키 파일은 두 서버의 /etc/bind/xfer.key 에 저장합니다.',
      '키가 없는 영역 전송은 어느 호스트에서 요청해도 거부합니다.'],
    answer: () => ['#### NS1', ...configs(3).ns1, restart, '#### NS2', ...configs(3).ns2, restart],
    checks: [
      q('NS1 서명 응답', `@${p.ns1} ${h0.name}.${D} A +dnssec`, `RRSIG\\s+A 13 `, 1),
      q('DNSKEY 게시', `@${p.ns1} ${D} DNSKEY +short`, '^257 3 13 ', 0.5),
      q('NS2 서명 응답', `@${p.ns2} ${h0.name}.${D} A +dnssec`, `RRSIG\\s+A 13 `, 1),
      q('키 없는 전송 거부', `@${p.ns1} ${D} AXFR`, 'Transfer failed', 0.5, 'NS2'),
      q('TSIG 키 전송', `@${p.ns1} ${D} AXFR -k /etc/bind/xfer.key`, [`^${re(h0.name + '.' + D)}\\.\\s+\\d+\\s+IN\\s+A\\s`, '^xfer-key\\.\\s+0\\s+ANY\\s+TSIG\\s+hmac-sha256'], 1, 'NS2'), // TSIG 줄까지 확인: 키 파일이 없으면 dig는 서명 없이 요청한다
    ],
  });

  const devices = [{ name: 'NS1', ip: p.ns1, svc: 'DNS(주)' }, ...(secondary ? [{ name: 'NS2', ip: p.ns2, svc: 'DNS(보조)' }] : []), { name: 'CLI', ip: p.cli, svc: 'Client' }];
  return { name: 'DNS', section: 1, devices, sections };
}

return { params, build };
});

// ── tools/blocks/pki.js ──
// 인증기관(PKI) 블록 (1과제 Linux, OpenSSL) — 하/중/상은 누적: 상 = 하 + 중 + 상
// 근거 기출(요구사항 형식만 따르고 이름·경로·값은 seed로 바꿈):
//   2021-1-m06 (CA 저장 위치·Common Name·국가 KR·CRL 배포), 2025-1-m07 (루트 인증기관 저장소·CN, 하위 인증기관을 루트가 발급, 서비스 인증서 발급),
//   2024-1-m06 (Country·Organization 속성, CDP x509 확장, 루트·하위 인증기관), 2023-1-m05 (루트·하위 인증기관, CRL 생성·배포),
//   2022-1-m05 (필요한 인증서 확장 값 — SAN·확장 키 사용)
// 블록 하나 = 요구사항 + 모범답안 파일·명령 + 채점 명령·기대 정규식. 값(조직·도메인·저장소·사용자)은 seed로 바뀐다.
// 자동 점검(tools/blocks_check.js) 통과. 이 PC(Windows Git Bash, OpenSSL 4.1)에서 모범답안 명령을 실제로 실행하고 채점해 정답 O·오답 X를 확인함(2026-12-12)
// + Debian 13.2 VM 한 대에서 tools/blocks_test.js 15/15(2026-12-13). 실제 VM 랩·Docker는 확인 안 함
// 브라우저(생성기 화면)와 Node 둘 다에서 읽히는 모양(UMD): Node = module.exports, 화면 = window.WSCBlocks.pki
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../blocks-core'));
  else (root.WSCBlocks = root.WSCBlocks || {}).pki = factory(root.WSCBlocksCore);
})(typeof self !== 'undefined' ? self : this, function (BC) { // eslint-disable-line no-unused-vars
'use strict';

const DOMAINS = ['skills39.org', 'wsc2027.local', 'korea-skills.com', 'hanbit.net', 'gwangju.local', 'netcamp.org'];
const ORGS = ['skill39', 'wsc2027', 'hanbit', 'gwangju', 'netcamp', 'koreaskills'];
const HOSTS = ['www', 'portal', 'intra', 'mail', 'vpn', 'files'];
const USERS = ['user01', 'user07', 'staff01', 'guest01'];

function params(r, override) {
  const pick = a => a[Math.floor(r() * a.length)];
  const net = (override && override.net) || pick([`10.${1 + Math.floor(r() * 200)}.${Math.floor(r() * 200)}`, `172.${16 + Math.floor(r() * 16)}.${Math.floor(r() * 200)}`, `192.168.${1 + Math.floor(r() * 200)}`]);
  const org = pick(ORGS), domain = pick(DOMAINS), hosts = HOSTS.slice();
  for (let i = hosts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [hosts[i], hosts[j]] = [hosts[j], hosts[i]]; }
  const p = {
    net, org, ORG: org.toUpperCase(), domain, host: hosts[0], fqdn: `${hosts[0]}.${domain}`, alt: `${hosts[1]}.${domain}`,
    ca: `${net}.${10 + Math.floor(r() * 40)}`, user: pick(USERS),
    base: '/etc/ssl', // blocks_test.js가 임시 폴더로 바꿔서 실행
    ...(override || {}),
  };
  p.R = `${p.base}/${p.org}-RootCA`; p.S = `${p.base}/${p.org}-SubCA`;
  p.cdp = `http://crl.${p.domain}/${p.org}-RootCA.crl`;
  return p;
}

const re = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// level: 1=하, 2=중, 3=상
function build(p, level) {
  const { R, S, org, ORG, host, fqdn, alt, user } = p, server = level >= 2, sub = level >= 3;
  const f = (path, body) => `\`${path}\`\n\`\`\`\n${body}\`\`\``;
  const sh = body => `\`\`\`bash\n${body}\n\`\`\``;
  const x = (file, opt) => `openssl x509 -in ${file} -noout ${opt}`;
  const crl = `${S}/crl/${org}-SubCA.crl`;
  const sections = [];
  const c = (title, cmds, expect, pts) => ({ title, host: 'CA', cmds: [].concat(cmds), expect: [].concat(expect), pts });

  sections.push({
    title: '루트 인증기관', minutes: 20,
    req: [`CA에 OpenSSL을 이용한 루트 인증기관을 구성합니다. 인증기관 저장소는 "${R}"입니다.`,
      `루트 인증기관의 Common Name은 "${org}-RootCA", 국가(C)는 "KR", 조직(O)은 "${ORG}"로 설정합니다.`,
      `루트 인증서는 "${R}/certs/ca.crt", 개인 키는 "${R}/private/ca.key"에 저장하며 유효 기간은 3650일입니다. 루트 인증서는 인증기관 인증서(basicConstraints CA:TRUE)여야 합니다.`,
      'CA에 openssl 패키지를 설치합니다.'],
    answer: () => ['#### CA', sh(`DEBIAN_FRONTEND=noninteractive apt-get install -y openssl\nmkdir -p ${R}/certs ${R}/private\nchmod 700 ${R}/private`),
      f(`${R}/ca.ext`, 'basicConstraints = critical, CA:TRUE\nkeyUsage = critical, keyCertSign, cRLSign\nsubjectKeyIdentifier = hash\n'),
      sh(`openssl req -new -newkey rsa:4096 -nodes -keyout ${R}/private/ca.key -out ${R}/ca.csr -subj "/C=KR/O=${ORG}/CN=${org}-RootCA"\n` +
        `openssl x509 -req -in ${R}/ca.csr -key ${R}/private/ca.key -days 3650 -sha256 -extfile ${R}/ca.ext -out ${R}/certs/ca.crt`)],
    checks: [
      c('루트 인증기관 CN', x(`${R}/certs/ca.crt`, '-subject'), `CN\\s*=\\s*${re(org)}-RootCA\\s*$`, 0.5),
      c('국가·조직 속성', x(`${R}/certs/ca.crt`, '-subject -nameopt multiline'), ['countryName\\s*=\\s*KR\\s*$', `organizationName\\s*=\\s*${re(ORG)}\\s*$`], 0.5),
      c('인증기관 인증서', x(`${R}/certs/ca.crt`, '-ext basicConstraints'), 'CA:TRUE', 0.5),
      c('개인 키 일치', `${x(`${R}/certs/ca.crt`, '-pubkey')} -out /tmp/wsc-ca.pub; openssl pkey -in ${R}/private/ca.key -pubout -out /tmp/wsc-key.pub; cmp -s /tmp/wsc-ca.pub /tmp/wsc-key.pub && echo KEY-MATCH`, '^KEY-MATCH$', 0.5), // 한 줄: 채점기가 줄마다 따로 실행해도 되게
    ],
  });

  if (server) sections.push({
    title: '서버 인증서 발급', minutes: 20,
    req: [`루트 인증기관에서 "${fqdn}" 웹 서버용 인증서를 발급합니다. 인증서는 "${R}/certs/${host}.crt", 개인 키는 "${R}/private/${host}.key"에 저장합니다.`,
      `인증서에는 주체 대체 이름(SAN) "${fqdn}"·"${alt}"와 확장 키 사용(서버 인증, serverAuth)이 있어야 합니다.`,
      `루트 인증기관에서 인증서 발급 시 CRL 배포 지점(CDP) "${p.cdp}" x509 확장 속성이 추가되어야 합니다.`],
    answer: () => ['#### CA',
      f(`${R}/${host}.ext`, `basicConstraints = CA:FALSE\nsubjectAltName = DNS:${fqdn}, DNS:${alt}\nextendedKeyUsage = serverAuth\ncrlDistributionPoints = URI:${p.cdp}\n`),
      sh(`openssl req -new -newkey rsa:2048 -nodes -keyout ${R}/private/${host}.key -out ${R}/${host}.csr -subj "/C=KR/O=${ORG}/CN=${fqdn}"\n` +
        `openssl x509 -req -in ${R}/${host}.csr -CA ${R}/certs/ca.crt -CAkey ${R}/private/ca.key -CAcreateserial -days 365 -sha256 -extfile ${R}/${host}.ext -out ${R}/certs/${host}.crt`)],
    checks: [
      c('루트 인증기관으로 검증', `openssl verify -CAfile ${R}/certs/ca.crt ${R}/certs/${host}.crt`, `${re(host)}\\.crt: OK\\s*$`, 1),
      c('주체 대체 이름', x(`${R}/certs/${host}.crt`, '-ext subjectAltName'), [`DNS:${re(fqdn)}`, `DNS:${re(alt)}`], 0.5),
      c('확장 키 사용', x(`${R}/certs/${host}.crt`, '-ext extendedKeyUsage'), 'TLS Web Server Authentication', 0.5),
      c('CRL 배포 지점', x(`${R}/certs/${host}.crt`, '-ext crlDistributionPoints'), `URI:${re(p.cdp)}\\s*$`, 1),
    ],
  });

  if (sub) sections.push({
    title: '하위 인증기관 및 인증서 폐기', minutes: 35,
    req: [`CA에 하위 인증기관을 구성합니다. 저장소는 "${S}", Common Name은 "${org}-SubCA"이며 루트 인증기관이 발급합니다. 하위 인증기관 인증서는 "${S}/certs/subca.crt", 개인 키는 "${S}/private/subca.key"입니다.`,
      `하위 인증기관은 그 아래에 다른 인증기관을 둘 수 없도록(pathlen 0) 구성하고, 하위·루트 인증서를 차례로 이은 체인 파일 "${S}/certs/chain.crt"를 만듭니다.`,
      `하위 인증기관에서 사용자 "${user}"의 클라이언트 인증서를 "${S}/certs/${user}.crt"로 발급한 뒤 폐기하고, CRL을 "${crl}"에 게시합니다.`],
    answer: () => ['#### CA',
      sh(`mkdir -p ${S}/certs ${S}/private ${S}/crl ${S}/newcerts\nchmod 700 ${S}/private\ntouch ${S}/index.txt\necho 1000 > ${S}/serial\necho 1000 > ${S}/crlnumber`),
      f(`${S}/subca.ext`, 'basicConstraints = critical, CA:TRUE, pathlen:0\nkeyUsage = critical, keyCertSign, cRLSign\nsubjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid\n'),
      f(`${S}/openssl.cnf`, `[ ca ]\ndefault_ca = SubCA\n\n[ SubCA ]\ndir = ${S}\ndatabase = $dir/index.txt\nnew_certs_dir = $dir/newcerts\ncertificate = $dir/certs/subca.crt\nprivate_key = $dir/private/subca.key\nserial = $dir/serial\ncrlnumber = $dir/crlnumber\ndefault_md = sha256\ndefault_days = 365\ndefault_crl_days = 30\npolicy = policy_any\n\n[ policy_any ]\ncommonName = supplied\n\n[ usr_cert ]\nbasicConstraints = CA:FALSE\nextendedKeyUsage = clientAuth\n`),
      sh(`openssl req -new -newkey rsa:2048 -nodes -keyout ${S}/private/subca.key -out ${S}/subca.csr -subj "/C=KR/O=${ORG}/CN=${org}-SubCA"\n` +
        `openssl x509 -req -in ${S}/subca.csr -CA ${R}/certs/ca.crt -CAkey ${R}/private/ca.key -CAcreateserial -days 1825 -sha256 -extfile ${S}/subca.ext -out ${S}/certs/subca.crt\n` +
        `cat ${S}/certs/subca.crt ${R}/certs/ca.crt > ${S}/certs/chain.crt\n` +
        `openssl req -new -newkey rsa:2048 -nodes -keyout ${S}/private/${user}.key -out ${S}/${user}.csr -subj "/CN=${user}"\n` +
        `openssl ca -batch -notext -config ${S}/openssl.cnf -extensions usr_cert -in ${S}/${user}.csr -out ${S}/certs/${user}.crt\n` +
        `openssl ca -batch -config ${S}/openssl.cnf -revoke ${S}/certs/${user}.crt\n` +
        `openssl ca -batch -config ${S}/openssl.cnf -gencrl -out ${crl}`)],
    checks: [
      c('하위 인증기관 검증', `openssl verify -CAfile ${R}/certs/ca.crt ${S}/certs/subca.crt`, 'subca\\.crt: OK\\s*$', 1),
      c('pathlen 0', x(`${S}/certs/subca.crt`, '-ext basicConstraints'), 'CA:TRUE, pathlen:0', 0.5),
      c('CRL에 폐기 인증서', `SN=$(${x(`${S}/certs/${user}.crt`, '-serial')} | cut -d= -f2); openssl crl -in ${crl} -noout -text | grep -qi "Serial Number: $SN" && echo REVOKED`, '^REVOKED$', 1), // 한 줄(변수 SN)
      // 폐기만 보면 인증서가 없어도 grep이 실패해 X → 발급·체인·CRL이 모두 있어야 "revoked"가 나온다
      c('폐기된 인증서 검증 실패', `openssl verify -crl_check -CAfile ${S}/certs/chain.crt -CRLfile ${crl} ${S}/certs/${user}.crt 2>&1`, 'certificate revoked', 1), // 2>&1: 검증 오류는 stderr로 나옴(stdout만 읽는 채점기 대비)
    ],
  });

  const devices = [{ name: 'CA', ip: p.ca, svc: sub ? 'PKI(루트·하위 인증기관)' : 'PKI(루트 인증기관)' }];
  return { name: '인증기관(PKI)', section: 1, devices, sections };
}

return { params, build };
});

// ── tools/blocks/web.js ──
// 웹 블록 (1과제 Linux, Apache2) — 하/중/상은 누적: 상 = 하 + 중 + 상
// 근거 기출(요구사항 형식만 따르고 이름·주소·값은 seed로 바꿈):
//   2020-1-m20 (사이트 제공 + Document root 지정), 2020-1-m29 (HTTP 헤더·꼬리말 민감 정보 숨김),
//   2023-1-m13 (접근 시 "… web service" 표시, /status 상태 페이지), 2025-1-m15 (컨텐츠 출력, 404 시 지정 컨텐츠),
//   2024-1-m08 (HTTPS·인증), 2022-1-m09 (접속 로그 확인)
// 블록 하나 = 요구사항 + 모범답안 파일 + 채점 명령·기대 정규식. 값(도메인·사이트·경로·문구·계정·주소)은 seed로 바뀐다.
// 자동 점검(tools/blocks_check.js) 통과 + Debian 13.2 VM 한 대에서 tools/blocks_test.js(장비를 루프백 주소로 흉내, scp는 cp로 대신) 15/15(2026-12-13). 실제 여러 대 VM 랩·Docker는 확인 안 함
// 브라우저(생성기 화면)와 Node 둘 다에서 읽히는 모양(UMD): Node = module.exports, 화면 = window.WSCBlocks.web
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../blocks-core'));
  else (root.WSCBlocks = root.WSCBlocks || {}).web = factory(root.WSCBlocksCore);
})(typeof self !== 'undefined' ? self : this, function (BC) { // eslint-disable-line no-unused-vars
'use strict';

const DOMAINS = ['skills39.org', 'wsc2027.local', 'korea-skills.com', 'hanbit.net', 'gwangju.local', 'netcamp.org'];
const SITES = ['intranet', 'portal', 'shop', 'news', 'board', 'wiki'];
const ORGS = ['Skill39', 'WSC2027', 'Hanbit', 'Gwangju', 'NetCamp', 'KoreaSkills'];
const NOTFOUND = ['Contents Unavailable', 'Page Not Available', 'Nothing Here'];
const USERS = ['webadmin', 'manager', 'operator', 'staff'];

function params(r, override) {
  const pick = a => a[Math.floor(r() * a.length)];
  const net = (override && override.net) || pick([`10.${1 + Math.floor(r() * 200)}.${Math.floor(r() * 200)}`, `172.${16 + Math.floor(r() * 16)}.${Math.floor(r() * 200)}`, `192.168.${1 + Math.floor(r() * 200)}`]);
  const site = pick(SITES), domain = pick(DOMAINS);
  const p = {
    net, site, domain, fqdn: `${site}.${domain}`,
    web: `${net}.${10 + Math.floor(r() * 40)}`, cli: `${net}.${200 + Math.floor(r() * 40)}`,
    root: pick([`/var/www/${site}`, `/srv/www/${site}`, `/www/${site}`]),
    content: `${pick(ORGS)} web service`, notfound: pick(NOTFOUND), user: pick(USERS),
    tag: `wsc${1000 + Math.floor(r() * 9000)}`,
    ...(override || {}),
  };
  return p;
}

const re = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// level: 1=하, 2=중, 3=상
// p.compose(복합 과제 모드 tools/compose.js만 넣음) = { ns1, R, host, org, cliCa } — 있으면 DNS 이름 풀이·CA 발급 인증서로 서비스끼리 잇는다.
// 없으면(단일 웹 블록) 출력이 전과 같다(blocks 900개 비교로 확인)
function build(p, level) {
  const { fqdn, root, site } = p, tls = level >= 2, ops = level >= 3, C = p.compose;
  const dep = (o, d) => (C ? Object.assign(o, { dep: d }) : o); // 복합: 앞 서비스 항목(서비스·항목 제목) 의존
  const DNS_A = { svc: 'dns', title: 'A 레코드' }, PKI_SRV = { svc: 'pki', title: '루트 인증기관으로 검증' };
  const f = (path, body) => `\`${path}\`\n\`\`\`\n${body}\`\`\``;
  const sh = body => `\`\`\`bash\n${body}\n\`\`\``;
  const conf = `/etc/apache2/sites-available/${site}.conf`, crt = `/etc/ssl/web/${site}.crt`, key = `/etc/ssl/web/${site}.key`, log = `/var/log/apache2/${site}_access.log`;
  const R80 = `--resolve ${fqdn}:80:${p.web}`, R443 = `--resolve ${fqdn}:443:${p.web}`;

  // 그 단계(lv)까지 끝났을 때의 사이트 설정 파일
  function siteConf(lv) {
    const dir = `    <Directory ${root}>\n        Require all granted\n    </Directory>\n`;
    if (lv < 2) return `<VirtualHost *:80>\n    ServerName ${fqdn}\n    DocumentRoot ${root}\n${dir}</VirtualHost>\n`;
    return `<VirtualHost *:80>\n    ServerName ${fqdn}\n    Redirect permanent / https://${fqdn}/\n</VirtualHost>\n` +
      `<VirtualHost *:443>\n    ServerName ${fqdn}\n    DocumentRoot ${root}\n    SSLEngine on\n    SSLCertificateFile ${crt}\n    SSLCertificateKeyFile ${key}\n${dir}` +
      `    <Location /admin>\n        AuthType Basic\n        AuthName "admin"\n        AuthUserFile /etc/apache2/.htpasswd\n        Require valid-user\n    </Location>\n` +
      (lv >= 3 ? `    ErrorDocument 404 /errors/404.html\n    CustomLog ${log} combined\n    <Location /status>\n        SetHandler server-status\n        Require ip ${p.cli}\n    </Location>\n` : '') +
      '</VirtualHost>\n';
  }
  const reload = lv => sh(`apache2ctl configtest\nsystemctl ${lv >= 2 ? 'restart' : 'reload'} apache2`);

  const sections = [];
  const curl = (title, args, expect, pts, host = 'CLI') => ({ title, host, cmds: [`curl ${args}`], expect: [].concat(expect), pts });

  sections.push({
    title: '웹 서비스 기본 구성', minutes: 20,
    req: [`WEB에 Apache2 웹 서비스를 설치하고 사이트 "${fqdn}"를 제공합니다. Document root로 "${root}"를 사용합니다.`,
      `웹 서비스 접근 시 "${p.content}"가 표시되도록 합니다. 첫 페이지는 Document root의 "index.html" 파일로 작성합니다.`,
      '기본 보안 설정으로, HTTP 헤더(Server)와 오류 페이지 꼬리말에 웹 서버 버전 등 민감한 정보가 출력되지 않도록 합니다.',
      'WEB과 CLI에는 확인용 도구(curl, openssl)를 설치합니다.'],
    answer: () => ['#### CLI', sh('DEBIAN_FRONTEND=noninteractive apt-get install -y curl openssl'),
      '#### WEB', sh(`DEBIAN_FRONTEND=noninteractive apt-get install -y apache2 curl openssl\nmkdir -p ${root}`),
      f('/etc/apache2/conf-available/wsc-security.conf', 'ServerTokens Prod\nServerSignature Off\n'),
      f(`${root}/index.html`, `${p.content}\n`), f(conf, siteConf(1)),
      sh(`a2enconf wsc-security\na2dissite 000-default\na2ensite ${site}`), reload(1)],
    checks: [
      // 복합: --resolve 없이 CLI가 DNS(NS1)로 이름을 풀어 접속
      C ? dep(curl('사이트 컨텐츠', `-skL http://${fqdn}/`, re(p.content), 0.5), [DNS_A]) : curl('사이트 컨텐츠', `-skL ${R80} ${R443} http://${fqdn}/`, re(p.content), 0.5),
      { title: 'Document root', host: 'WEB', cmds: [`cat ${root}/index.html`], expect: [re(p.content)], pts: 0.5 },
      curl('Server 헤더 버전 숨김', `-sI ${R80} http://${fqdn}/`, '^Server: Apache\\s*$', 0.5),
      // 첫 줄(응답 코드)이 없으면 서버가 꺼져 있어도 grep -c가 0을 내 점수가 나간다 → 서버가 응답(3xx·4xx)한 것도 같이 본다
      { title: '오류 페이지 꼬리말 숨김', host: 'CLI', cmds: [`curl -s -o /dev/null -w 'code %{http_code}\\n' ${R80} http://${fqdn}/no-such-${p.tag}`, `curl -s ${R80} http://${fqdn}/no-such-${p.tag} | grep -c "Server at"`], expect: ['^code [34]\\d\\d$', '^0$'], pts: 0.5 },
    ],
  });

  // 복합: 자체 서명 대신 나. 인증기관의 루트 인증기관이 발급한 서버 인증서를 WEB으로 복사해 쓰고, CLI는 루트 인증서를 신뢰한다
  const tlsReq = C ? [`"${fqdn}"는 HTTPS로 서비스합니다. 인증서는 나. 인증기관의 루트 인증기관이 발급한 서버 인증서("${C.R}/certs/${C.host}.crt", 개인 키 "${C.R}/private/${C.host}.key")를 WEB의 "${crt}"(개인 키 "${key}")로 복사해 사용합니다.`,
    `CLI는 루트 인증서("${C.R}/certs/ca.crt")를 "${C.cliCa}"로 복사하고 update-ca-certificates로 신뢰하는 인증기관에 등록합니다(ca-certificates 패키지).`,
    // 파일을 옮기는 방법이 과제지에 없으면 막힐 수 있어 전제 조건을 밝힘(복합만, 2026-12-14)
    'CA에서 WEB·CLI로 인증서 파일을 옮길 수 있도록 WEB·CLI에 openssh-server를 설치하고 sysop 계정으로 scp 접속을 허용합니다(CA에는 openssh-client). 다른 방법으로 옮겨도 됩니다.']
    : [`"${fqdn}"는 HTTPS로 서비스합니다. 인증서는 CN과 주체 대체 이름(SAN)이 "${fqdn}"인 자체 서명 인증서를 "${crt}"(개인 키 "${key}")에 만들어 사용합니다.`];
  const tlsAnswer = C ? ['#### WEB', sh('DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server'), '#### CA',
    sh(`DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-client\n# 파일 복사 예시(scp — CLI의 openssh-server는 가. DNS에서 DNS 서버를 바꾸기 전에 설치. 다른 방법으로 옮겨도 됨)\nscp ${C.R}/certs/${C.host}.crt ${C.R}/private/${C.host}.key sysop@${p.web}:/tmp/\nscp ${C.R}/certs/ca.crt sysop@${p.cli}:/tmp/${C.org}-RootCA.crt`),
    '#### WEB', sh(`mkdir -p /etc/ssl/web ${root}/admin\ninstall -m 644 /tmp/${C.host}.crt ${crt}\ninstall -m 600 /tmp/${C.host}.key ${key}\nrm -f /tmp/${C.host}.key\na2enmod ssl\nhtpasswd -bc /etc/apache2/.htpasswd ${p.user} 'Skill39**'`),
    '#### CLI', sh(`DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates\ninstall -m 644 /tmp/${C.org}-RootCA.crt ${C.cliCa}\nupdate-ca-certificates`), '#### WEB']
    : ['#### WEB', sh(`mkdir -p /etc/ssl/web ${root}/admin\nopenssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout ${key} -out ${crt} -subj "/CN=${fqdn}" -addext "subjectAltName=DNS:${fqdn}"\na2enmod ssl\nhtpasswd -bc /etc/apache2/.htpasswd ${p.user} 'Skill39**'`)];
  if (tls) sections.push({
    title: 'HTTPS 및 접근 제어', minutes: 25,
    req: [...tlsReq,
      `HTTP(80)로 접근하면 같은 주소의 HTTPS로 영구 이동(301)되도록 합니다.`,
      `"/admin" 경로는 기본 인증(Basic)으로 보호하며 사용자 "${p.user}"(암호 Skill39**)만 접근할 수 있도록 합니다. 암호 파일은 "/etc/apache2/.htpasswd"를 사용합니다.`],
    answer: () => [...tlsAnswer,
      f(`${root}/admin/index.html`, 'admin\n'), f(conf, siteConf(2)), reload(2)],
    checks: [
      // 복합: -k·--resolve 없이 — DNS 이름 풀이 + CLI가 신뢰하는 루트 인증기관 발급 인증서 + 웹 HTTPS가 모두 맞아야 200
      C ? dep(curl('HTTPS 응답', `-s -o /dev/null -w '%{http_code}\\n' https://${fqdn}/`, '^200$', 0.5), [DNS_A, PKI_SRV]) : curl('HTTPS 응답', `-sk -o /dev/null -w '%{http_code}\\n' ${R443} https://${fqdn}/`, '^200$', 0.5),
      C ? dep({ title: '인증기관 발급 인증서', host: 'CLI', cmds: [`echo | openssl s_client -connect ${p.web}:443 -servername ${fqdn} -CAfile ${C.cliCa} 2>/dev/null | grep "Verify return code"`, `echo | openssl s_client -connect ${p.web}:443 -servername ${fqdn} 2>/dev/null | openssl x509 -noout -issuer -ext subjectAltName`], expect: ['Verify return code: 0 \\(ok\\)', `CN\\s*=\\s*${re(C.org)}-RootCA\\s*$`, `DNS:${re(fqdn)}`], pts: 0.5 }, [PKI_SRV])
        : { title: '인증서 CN·SAN', host: 'CLI', cmds: [`echo | openssl s_client -connect ${p.web}:443 -servername ${fqdn} 2>/dev/null | openssl x509 -noout -subject -ext subjectAltName`], expect: [`CN\\s*=\\s*${re(fqdn)}\\s*$`, `DNS:${re(fqdn)}`], pts: 0.5 },
      curl('HTTP → HTTPS 영구 이동', `-sI ${R80} http://${fqdn}/`, ['^HTTP/1\\.1 301', `^Location: https://${re(fqdn)}/\\s*$`], 1),
      { title: '/admin 기본 인증', host: 'CLI', cmds: [`curl -sk -o /dev/null -w 'anon %{http_code}\\n' ${R443} https://${fqdn}/admin/`, `curl -sk -o /dev/null -w 'auth %{http_code}\\n' -u ${p.user}:'Skill39**' ${R443} https://${fqdn}/admin/`], expect: ['^anon 401$', '^auth 200$'], pts: 1 }, // 거부만 보면 아무것도 안 해도 맞을 수 있다 → 인증하면 열리는지도 함께
    ],
  });

  if (ops) sections.push({
    title: '오류 페이지·상태 페이지·접속 로그', minutes: 30,
    req: [`웹 서버에서 404 Not Found 오류를 반환해야 하는 경우 "${p.notfound}" 컨텐츠가 반환되도록 합니다(상태 코드는 404 유지).`,
      `"https://${fqdn}/status" 주소로 접속 시 Apache 상태를 나타내는 페이지가 나타나도록 구성합니다. 상태 페이지는 CLI(${p.cli})에서만 접근할 수 있도록 합니다.`,
      `"${fqdn}" 사이트의 접속 로그는 "${log}" 파일에 따로 기록합니다.`],
    answer: () => ['#### WEB', sh(`mkdir -p ${root}/errors`), f(`${root}/errors/404.html`, `${p.notfound}\n`), f(conf, siteConf(3)), reload(3)],
    checks: [
      curl('404 오류 컨텐츠', `-sk -w '\\ncode %{http_code}\\n' ${R443} https://${fqdn}/no-such-${p.tag}`, [re(p.notfound), '^code 404$'], 1),
      curl('상태 페이지', `-sk ${R443} "https://${fqdn}/status?auto"`, '^BusyWorkers: \\d+', 1),
      { title: '상태 페이지 접근 제한', host: 'WEB', cmds: [`curl -sk -o /dev/null -w '%{http_code}\\n' ${R443} https://${fqdn}/status`], expect: ['^403$'], pts: 0.5 },
      { title: '사이트 접속 로그', host: 'WEB', cmds: [`curl -sk -o /dev/null ${R443} https://${fqdn}/${p.tag}-log; sleep 1; tail -n 5 ${log}`], expect: [`"GET /${re(p.tag)}-log HTTP`], pts: 1 },
    ],
  });

  const devices = [{ name: 'WEB', ip: p.web, svc: tls ? 'Web(HTTP·HTTPS)' : 'Web(HTTP)' }, { name: 'CLI', ip: p.cli, svc: 'Client' }];
  return { name: '웹', section: 1, devices, sections };
}

return { params, build };
});
