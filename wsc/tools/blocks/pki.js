// 인증기관(PKI) 블록 (1과제 Linux, OpenSSL) — 하/중/상은 누적: 상 = 하 + 중 + 상
// 근거 기출(요구사항 형식만 따르고 이름·경로·값은 seed로 바꿈):
//   2021-1-m06 (CA 저장 위치·Common Name·국가 KR·CRL 배포), 2025-1-m07 (루트 인증기관 저장소·CN, 하위 인증기관을 루트가 발급, 서비스 인증서 발급),
//   2024-1-m06 (Country·Organization 속성, CDP x509 확장, 루트·하위 인증기관), 2023-1-m05 (루트·하위 인증기관, CRL 생성·배포),
//   2022-1-m05 (필요한 인증서 확장 값 — SAN·확장 키 사용)
// 블록 하나 = 요구사항 + 모범답안 파일·명령 + 채점 명령·기대 정규식. 값(조직·도메인·저장소·사용자)은 seed로 바뀐다.
// 자동 점검(tools/blocks_check.js) 통과. 이 PC(Windows Git Bash, OpenSSL 4.1)에서 모범답안 명령을 실제로 실행하고 채점해 정답 O·오답 X를 확인함(2026-12-12)
// — 데비안 13(OpenSSL 3.5) 실검증은 아님: tools/blocks_test.js pki를 친구가 debian:13 Docker에서 실행해야 함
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
