// 메일 블록 (1과제 Linux, Postfix + Dovecot 2.4) — 하/중/상은 누적: 상 = 하 + 중 + 상
// 근거 기출(요구사항 형식만 따르고 이름·주소·값은 seed로 바꿈):
//   2018-1-m04 (Maildir, submission 587, IMAP TLS), 2020-1-m18·m32 (송수신, IMAP, STARTTLS, echo 자동 회신),
//   2022-1-m08 (STARTTLS, Dovecot SASL), 2023-1-m07 (특정 문자 제목 차단, 크기 제한), 2025-1-m09 (587·993, 자동 회신 "Re: 제목" + 정해진 본문)
// 채점은 메일 프로그램 없이 curl(smtp://·imap://·imaps://)로 보내고 받은 편지함에서 찾는다. 제목에 실행 시각을 붙여 다시 채점해도 앞 메일과 섞이지 않는다.
//   풀이 랩은 출력에 "$ 명령" 줄도 남긴다 → 기대 정규식은 줄 처음(^)부터 적어 명령 글자와 맞지 않게 한다
//   이 블록에는 DNS가 없다 → 채점은 주소로 접속하고, 바깥 발신 주소(check@example.org)는 과제지에 밝힌다
// Dovecot 2.4 기본값(패키지 기본 인증서로 993 열림, 암호화 없는 로그인 거부)만으로 점수가 나지 않게 8번은 만든 인증서까지 같이 본다
// 자동 점검 tools/blocks_check.js, 실행 시험 tools/blocks_test.js --service mail (결과는 그 파일 머리말). 브라우저·Node 둘 다(UMD): 화면 = window.WSCBlocks.mail
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../blocks-core'));
  else (root.WSCBlocks = root.WSCBlocks || {}).mail = factory(root.WSCBlocksCore);
})(typeof self !== 'undefined' ? self : this, function (BC) { // eslint-disable-line no-unused-vars
'use strict';

const DOMAINS = ['skills39.org', 'wsc2027.local', 'korea-skills.com', 'hanbit.net', 'gwangju.local', 'netcamp.org'];
const HOSTS = ['mail', 'mx', 'post', 'smtp'];
const USERS = ['minsu', 'jiyoon', 'hana', 'dohyun', 'sora', 'junho'];
const ALIASES = ['support', 'info', 'sales', 'notice'];
const ROBOTS = ['echo', 'auto', 'reply', 'bot'];
const ORGS = ['Skill39', 'WSC2027', 'Hanbit', 'Gwangju', 'NetCamp', 'KoreaSkills'];
const MARKS = ['^', '~', '#', '$'];
const SIZES = [5, 15, 20, 25]; // MB. Postfix 기본값(10240000바이트)과 겹치는 10은 뺌

function params(r, override) {
  const pick = a => a[Math.floor(r() * a.length)];
  const net = (override && override.net) || pick([`10.${1 + Math.floor(r() * 200)}.${Math.floor(r() * 200)}`, `172.${16 + Math.floor(r() * 16)}.${Math.floor(r() * 200)}`, `192.168.${1 + Math.floor(r() * 200)}`]);
  const domain = pick(DOMAINS), host = pick(HOSTS);
  const i = Math.floor(r() * USERS.length), j = (i + 1 + Math.floor(r() * (USERS.length - 1))) % USERS.length; // 서로 다른 두 사람
  return {
    net, domain, host, fqdn: `${host}.${domain}`,
    mail: `${net}.${10 + Math.floor(r() * 40)}`, cli: `${net}.${200 + Math.floor(r() * 40)}`,
    u1: USERS[i], u2: USERS[j], alias: pick(ALIASES), robot: pick(ROBOTS), phrase: `${pick(ORGS)} mail service`,
    mark: pick(MARKS), mb: pick(SIZES), tag: `wsc${1000 + Math.floor(r() * 9000)}`,
    ...(override || {}),
  };
}

const re = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PW = 'Skill39**', OUT = 'check@example.org', OUT2 = 'check@example.net';

// level: 1=하, 2=중, 3=상
function build(p, level) {
  const { domain, fqdn, u1, u2 } = p, tls = level >= 2, ops = level >= 3;
  const f = (path, body) => `\`${path}\`\n\`\`\`\n${body}\`\`\``;
  const sh = body => `\`\`\`bash\n${body}\n\`\`\``;
  const crt = `/etc/ssl/mail/${p.host}.crt`, key = `/etc/ssl/mail/${p.host}.key`, robotSh = `/usr/local/bin/${p.robot}-reply.sh`;
  const bytes = p.mb * 1048576, big = p.mb + 2;

  // 그 단계(lv)까지 끝났을 때의 설정 파일
  const mainCf = lv => `compatibility_level = 3.9
myhostname = ${fqdn}
mydomain = ${domain}
myorigin = $mydomain
mydestination = $myhostname, $mydomain, localhost
mynetworks = 127.0.0.0/8
inet_interfaces = all
inet_protocols = ipv4
home_mailbox = Maildir/
alias_maps = hash:/etc/aliases
alias_database = hash:/etc/aliases
smtpd_relay_restrictions = permit_mynetworks, reject_unauth_destination
` + (lv >= 2 ? `smtpd_tls_cert_file = ${crt}
smtpd_tls_key_file = ${key}
smtpd_tls_security_level = may
smtpd_sasl_type = dovecot
smtpd_sasl_path = private/auth
` : '') + (lv >= 3 ? `message_size_limit = ${bytes}
header_checks = regexp:/etc/postfix/header_checks
` : '');
  const dovecot = lv => `dovecot_config_version = 2.4.1
dovecot_storage_version = 2.4.1
protocols = imap
mail_driver = maildir
mail_path = ~/Maildir
namespace inbox {
  inbox = yes
}
passdb pam {
}
userdb passwd {
}
ssl_server {
  cert_file = ${lv >= 2 ? crt : '/etc/dovecot/private/dovecot.pem'}
  key_file = ${lv >= 2 ? key : '/etc/dovecot/private/dovecot.key'}
}
` + (lv >= 2 ? `service auth {
  unix_listener /var/spool/postfix/private/auth {
    mode = 0660
    user = postfix
    group = postfix
  }
}
` : '');
  const restart = sh('postfix check\ndoveconf -n > /dev/null\nsystemctl restart postfix dovecot');

  // 채점 명령 조각. T = 실행할 때마다 다른 제목
  const T = `T=${p.tag}-$(date +%s%N)`;
  const msg = (from, to) => `printf 'From: ${from}\\nTo: ${to}\\nSubject: %s\\n\\ntest\\n' "$T"`;
  const send = (port, from, to, opt = '') => `curl -s --crlf -m 60 ${opt}smtp://${p.mail}:${port} --mail-from ${from} --mail-rcpt ${to} -T -`;
  const auth = u => `-k --ssl-reqd -u '${u}:${PW}' `;
  const at = u => `${u}@${domain}`;
  const certOf = opt => `echo | openssl s_client -connect ${p.mail}:${opt} 2>/dev/null | openssl x509 -noout -subject -ext subjectAltName`;
  const CERT = [`CN\\s*=\\s*${re(fqdn)}\\s*$`, `^\\s*DNS:${re(fqdn)}\\s*$`];

  const sections = [];
  sections.push({
    title: '메일 서비스 기본 구성', minutes: 20,
    req: [`MAIL에 Postfix와 Dovecot(IMAP)을 설치하고 "${domain}" 도메인의 메일 서비스를 구성합니다. 메일 서버 이름은 "${fqdn}"이며 SMTP(25) 접속 인사말에 이 이름이 표시되도록 합니다.`,
      `MAIL에 사용자 "${u1}", "${u2}"(암호 ${PW})를 만듭니다. 받은 메일은 각 사용자 홈 디렉터리의 "Maildir"에 Maildir 형식으로 저장합니다(예: "/home/${u1}/Maildir").`,
      '사용자는 IMAP(143)으로 자신의 메일함에 접근할 수 있어야 하며 암호가 틀리면 거부되어야 합니다. 접속은 STARTTLS로 하고, 인증서는 패키지가 만든 기본 인증서를 사용해도 됩니다.',
      `외부에서 "${domain}" 사용자에게 보내는 메일은 받고, 인증하지 않은 외부 접속이 다른 도메인으로 보내는 메일은 거부(중계 차단)합니다.`,
      `MAIL과 CLI에는 확인용 도구(curl, openssl)를 설치합니다. 이 과제에는 DNS 서버가 없습니다. 채점은 MAIL의 주소로 접속하고 외부 주소 "${OUT}"에서 보낸 메일을 사용하므로, 발신 도메인을 DNS로 조회해 거부하지 않도록 합니다.`],
    answer: () => ['#### CLI', sh('DEBIAN_FRONTEND=noninteractive apt-get install -y curl openssl'),
      '#### MAIL', sh(`DEBIAN_FRONTEND=noninteractive apt-get install -y postfix dovecot-imapd curl openssl\nuseradd -m -s /bin/bash ${u1}\nuseradd -m -s /bin/bash ${u2}\necho '${u1}:${PW}' | chpasswd\necho '${u2}:${PW}' | chpasswd`),
      f('/etc/postfix/main.cf', mainCf(1)), f('/etc/dovecot/dovecot.conf', dovecot(1)), restart],
    checks: [
      { title: 'SMTP 서버 이름', host: 'CLI', cmds: [`curl -sv -m 10 smtp://${p.mail}:25 2>&1 | grep '^< 220'`], expect: [`^< 220 ${re(fqdn)} ESMTP`], pts: 0.5 },
      { title: '메일 수신·Maildir 저장', host: 'MAIL', cmds: [`${T}; ${msg(OUT, at(u1))} | ${send(25, OUT, at(u1))} -w 'send %{response_code}\\n'; sleep 3; echo "maildir $(grep -rl "Subject: $T" /home/${u1}/Maildir | wc -l)"`], expect: ['^send 250$', '^maildir [1-9]'], pts: 0.5 },
      // 틀린 암호 거부(curl 종료 코드 67 = 로그인 거부)만 보면 서버가 꺼져 있어도 비슷해 보일 수 있다 → 맞는 암호로 방금 보낸 메일을 찾는 것과 함께
      { title: 'IMAP 메일함 접근', host: 'CLI', cmds: [`${T}; ${msg(OUT, at(u2))} | ${send(25, OUT, at(u2))}; sleep 3; curl -s -m 20 ${auth(u2)}"imap://${p.mail}/INBOX?SUBJECT%20$T"`, `curl -sk -m 20 --ssl-reqd -u '${u2}:wrong' imap://${p.mail}/; echo "wrong $?"`], expect: ['^\\* SEARCH \\d+', '^wrong 67$'], pts: 0.5 },
      { title: '외부 중계 차단', host: 'CLI', cmds: [[['local', at(u1)], ['relay', OUT2]].map(([n, to]) => `${T}; ${msg(OUT, to)} | ${send(25, OUT, to)} -o /dev/null -w '${n} %{response_code}\\n'`).join('; ')], expect: ['^local 250$', '^relay [45]5\\d$'], pts: 0.5 },
    ],
  });

  if (tls) sections.push({
    title: '보안 전송 및 사용자 인증', minutes: 25,
    req: [`CN과 주체 대체 이름(SAN)이 "${fqdn}"인 자체 서명 인증서를 "${crt}"(개인 키 "${key}")에 만들어 Postfix와 Dovecot이 모두 사용하도록 합니다.`,
      '메일 제출 포트(587)를 구성합니다. STARTTLS로 암호화한 접속에서 Dovecot SASL로 인증한 사용자만 메일을 보낼 수 있으며, 암호화하지 않았거나 인증하지 않은 접속은 거부합니다.',
      'IMAPS(993)로 메일함에 접근할 수 있도록 하고, IMAP(143)에서 암호화하지 않은 로그인은 거부합니다.'],
    answer: () => ['#### MAIL', sh(`mkdir -p /etc/ssl/mail\nopenssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout ${key} -out ${crt} -subj "/CN=${fqdn}" -addext "subjectAltName=DNS:${fqdn}"\nchmod 600 ${key}`),
      f('/etc/postfix/main.cf', mainCf(2)),
      sh(`postconf -Me 'submission/inet=submission inet n - y - - smtpd'\npostconf -Pe 'submission/inet/syslog_name=postfix/submission'\npostconf -Pe 'submission/inet/smtpd_tls_security_level=encrypt'\npostconf -Pe 'submission/inet/smtpd_sasl_auth_enable=yes'\npostconf -Pe 'submission/inet/smtpd_relay_restrictions=permit_sasl_authenticated,reject'\npostconf -Pe 'submission/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject'`),
      f('/etc/dovecot/dovecot.conf', dovecot(2)), restart],
    checks: [
      { title: 'SMTP(587) 인증서 CN·SAN', host: 'CLI', cmds: [certOf('587 -starttls smtp')], expect: CERT, pts: 0.5 },
      { title: '587 인증 발송·수신', host: 'CLI', cmds: [`${T}; ${msg(at(u1), at(u2))} | ${send(587, at(u1), at(u2), auth(u1))} -w 'send %{response_code}\\n'; sleep 3; curl -sk -m 20 -u '${u2}:${PW}' "imaps://${p.mail}/INBOX?SUBJECT%20$T"`], expect: ['^send 250$', '^\\* SEARCH \\d+'], pts: 1 },
      { title: '587 암호화·인증 강제', host: 'CLI', cmds: [[['plain', `-u '${u1}:${PW}' `], ['noauth', '-k --ssl-reqd ']].map(([n, o]) => `${T}; ${msg(at(u1), at(u2))} | ${send(587, at(u1), at(u2), o)} -o /dev/null -w '${n} %{response_code}\\n'`).join('; ')], expect: ['^plain 5\\d\\d$', '^noauth 5\\d\\d$'], pts: 1 },
      { title: 'IMAPS 인증서·평문 로그인 거부', host: 'CLI', cmds: [certOf('993'), `curl -sk -m 20 -o /dev/null -u '${u1}:${PW}' imaps://${p.mail}/; echo "imaps $?"`, `curl -s -m 20 -o /dev/null -u '${u1}:${PW}' imap://${p.mail}/; echo "plain $?"`], expect: [...CERT, '^imaps 0$', '^plain 67$'], pts: 0.5 },
    ],
  });

  if (ops) sections.push({
    title: '별칭·수신 제한·자동 회신', minutes: 30,
    req: [`"${at(p.alias)}" 주소로 온 메일은 "${u1}", "${u2}" 두 사용자 모두에게 배달되도록 합니다.`,
      `메일 한 통의 최대 크기를 ${p.mb}MB(${bytes}바이트)로 제한합니다.`,
      `제목에 "${p.mark}" 문자가 들어 있는 메일은 수신을 거부합니다.`,
      `"${at(p.robot)}" 주소로 메일이 오면 보낸 사람에게 자동으로 회신합니다. 회신 제목은 "Re: {받은 메일 제목}", 본문은 "${p.phrase}"입니다.`],
    answer: () => ['#### MAIL', f('/etc/postfix/main.cf', mainCf(3)),
      f('/etc/postfix/header_checks', `/^Subject:.*${re(p.mark)}/ REJECT subject not allowed\n`),
      f(robotSh, `#!/bin/bash
# 받은 메일을 표준 입력으로 읽어 보낸 사람에게 회신
msg=$(cat)
hdr=$(printf '%s\\n' "$msg" | sed '/^$/q')
from=$(printf '%s\\n' "$hdr" | grep -i -m1 '^From:' | grep -oE '[[:alnum:]._%+-]+@[[:alnum:].-]+' | head -1)
subj=$(printf '%s\\n' "$hdr" | grep -i -m1 '^Subject:' | sed -E 's/^Subject:[[:space:]]*//I')
[ -z "$from" ] && exit 0
[ "$from" = "${at(p.robot)}" ] && exit 0
printf 'From: ${at(p.robot)}\\nTo: %s\\nSubject: Re: %s\\n\\n${p.phrase}\\n' "$from" "$subj" | /usr/sbin/sendmail -f ${at(p.robot)} "$from"
`),
      f('/etc/aliases', `postmaster: root\n${p.alias}: ${u1}, ${u2}\n${p.robot}: "|${robotSh}"\n`),
      sh(`chmod 755 ${robotSh}\nnewaliases\npostfix check\nsystemctl restart postfix`)],
    checks: [
      { title: '별칭 배달', host: 'CLI', cmds: [`${T}; ${msg(OUT, at(p.alias))} | ${send(25, OUT, at(p.alias))}; sleep 3; for u in ${u1} ${u2}; do echo "$u $(curl -sk -m 20 -u "$u:${PW}" "imaps://${p.mail}/INBOX?SUBJECT%20$T")"; done`], expect: [u1, u2].map(u => `^${u} \\* SEARCH \\d+`), pts: 0.5 },
      { title: '메일 크기 제한', host: 'CLI', cmds: [`curl -sv -m 10 smtp://${p.mail}:25 2>&1 | grep -o 'SIZE [0-9]*'`,
        `for n in 1 ${big}; do { echo 'Subject: size'; echo; yes wsc-mail-size-test-wsc-mail-size-test | head -c $((n*1048576)); } | ${send(25, OUT, at(u1))} -o /dev/null -w "$n MB %{response_code}\\n"; done`], expect: [`^SIZE ${bytes}$`, '^1 MB 250$', `^${big} MB 552$`], pts: 1 },
      { title: '제목 문자 차단', host: 'CLI', cmds: [[['normal', 'hello'], ['blocked', `he${p.mark}llo`]].map(([n, s]) => `T='${s}'; ${msg(OUT, at(u1))} | ${send(25, OUT, at(u1))} -o /dev/null -w '${n} %{response_code}\\n'`).join('; ')], expect: ['^normal 250$', '^blocked 55\\d$'], pts: 1 },
      { title: '자동 회신', host: 'CLI', cmds: [`${T}; ${msg(at(u1), at(p.robot))} | ${send(587, at(u1), at(p.robot), auth(u1))}; sleep 5; curl -sk -m 20 -u '${u1}:${PW}' "imaps://${p.mail}/INBOX" -X "SEARCH HEADER Subject \\"Re: $T\\" BODY \\"${p.phrase}\\""`], expect: ['^\\* SEARCH \\d+'], pts: 1 },
    ],
  });

  const devices = [{ name: 'MAIL', ip: p.mail, svc: tls ? 'Mail(SMTP·Submission·IMAP·IMAPS)' : 'Mail(SMTP·IMAP)' }, { name: 'CLI', ip: p.cli, svc: 'Client' }];
  return { name: '메일', section: 1, devices, sections };
}

return { params, build };
});
