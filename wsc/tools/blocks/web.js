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
