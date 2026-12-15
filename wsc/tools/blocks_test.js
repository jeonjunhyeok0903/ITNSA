#!/usr/bin/env node
// 서비스×난이도 블록 실행 검증: 모범답안대로 실제 서비스를 구성하고 채점스크립트를 그대로 실행해 '# 기대:'와 대조한다.
//   node tools/blocks_test.js [seed 개수=3] [--service dns,web,pki,mail]   (--service 없으면 dns — 예전과 같음)
//   node tools/blocks_test.js 3 --service pki --pki-base <빈 폴더>     (PKI만: 컨테이너 밖에서도 그 폴더 안에만 씀)
//   node tools/blocks_test.js 2 --service compose                      (복합 과제: named + openssl + apache2를 한 컨테이너에서)
//   node tools/blocks_test.js --dry-compose [seed] [하|중|상]          (실행하지 않고 바꾼 답안 명령·채점 명령만 출력 — 어디서나)
// 확인하는 것: ① 정답이면 전부 O ② 낮은 난이도 답안은 높은 난이도 항목에서 X ③ 서버가 없으면 전부 X ④ 설정 하나를 틀리면 그 항목이 X
// DNS (Linux에서 root, bind9·bind9-dnsutils·iproute2 필요): 모범답안의 설정 파일로 named 두 대를
// 127.0.0.2(NS1)·127.0.0.3(NS2)에 띄운다. 확인하지 않는 것: apt 설치·systemctl, Debian 13.2(BIND 9.20)와 VM 환경
// 실행 기록: 2026-12-13 임시 Debian 13.2 VM 한 대(커밋 2af6773, seed 3개) dns 13/13, web 15/15, pki 15/15, compose 13/14 — 실패 1건은 시험 결함(8174568에서 고침).
//   병합 뒤 tools/blocks_test.js 57/57(dns 13 · web 15 · pki 15 · compose 14, 팀 보고).
//   2026-12-14 학교 서버 KVM Debian 13.2 VM(클라우드 이미지에서 systemd-resolved·libnss-resolve를 뺀 스냅샷 clean-13.2-noresolved, 커밋 fe9d346) 57/57.
//   systemd-resolved가 켜진 클라우드 이미지 그대로면 compose 11건 실패 — curl(NSS)이 /etc/resolv.conf(→ NS1)를 안 따름. netinst 표준 설치엔 resolved가 없음.
//   그때 방법: WSC_BLOCKS_TEST_FORCE=1, TMPDIR=/var/cache/bind/wsc, 패키지 설치 직후 서비스 자동 시작 끔. Docker에서는 아직 안 돌림(명령은 tools/blocks_docker_README.md)
//   웹 = apache2·curl·openssl, WEB 127.0.0.2·CLI 127.0.0.4(curl --interface로 출발 주소 지정), systemctl 대신 apache2ctl.
//   /etc/apache2·/etc/ssl/web·Document root를 지우고 다시 쓰므로 컨테이너(/.dockerenv) 안에서만 돈다(WSC_BLOCKS_TEST_FORCE=1이면 강제)
//   PKI = openssl, 기본 경로 /etc/ssl/<기관>-RootCA·SubCA(컨테이너 안에서만) 또는 --pki-base 폴더
//   메일: 2026-12-15 PC VMware의 Debian 13.2 VM 한 대, seed 3개 → 26/26 (postfix 3.10.5 · dovecot 2.4.1 · curl 8.14.1). 학교 서버·여러 대 VM 랩은 아직
//   확인하지 않는 것: apt 설치·systemctl·여러 VM 사이 통신(한 컨테이너 안 루프백 주소로 대신함)
//   메일 = postfix·dovecot-imapd·curl·openssl. MAIL 10.255.39.25·CLI 10.255.39.200을 lo에 붙인다 — 127.0.0.x면 mynetworks(127.0.0.0/8)에 들어가
//   "외부 중계 차단"을 시험할 수 없다. /etc/postfix·/etc/dovecot·/etc/aliases·/etc/ssl/mail과 과제 사용자(minsu 등)를 지우고 다시 만든다(끝나면 설치 직후로 되돌림)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const render = require('./blocks');
const IPS = { ns1: '127.0.0.2', ns2: '127.0.0.3', cli: '127.0.0.4', net: '127.0.0' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 모범답안.md → 절(가, 나, …)마다 { NS1: { 경로: 내용 }, NS2: {...} }  (랩 도구 answer.js와 같은 표기)
function stagesOf(md) {
  return md.split(/^## /m).slice(1).map(sec => {
    const out = {}; let host = null;
    const re = /^#### (\w+)\s*$|^`(\/[^`]+)`\n```\n([\s\S]*?)^```$/gm;
    for (let m; (m = re.exec(sec));) { if (m[1]) host = m[1]; else (out[host] = out[host] || {})[m[2]] = m[3]; }
    return out;
  });
}

async function start(root, host, ip, files) {
  const dir = path.join(root, host);
  for (const d of ['etc/bind', 'var/lib/bind', 'var/cache/bind']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const local = s => s.replace(/"\/(etc|var)\//g, `"${dir}/$1/`);
  for (const [p, body] of Object.entries(files)) {
    let b = local(body);
    if (p.endsWith('named.conf.options')) b = b.replace('options {', `options {\n    listen-on { ${ip}; };\n    listen-on-v6 { none; };\n    pid-file "${dir}/named.pid";\n    session-keyfile "${dir}/session.key";\n    key-directory "${dir}/var/cache/bind";\n    notify-source ${ip};\n    transfer-source ${ip};\n    dnssec-validation no;`);
    fs.writeFileSync(path.join(dir, p), b);
  }
  const conf = path.join(dir, 'named.conf');
  fs.writeFileSync(conf, `include "${dir}/etc/bind/named.conf.options";\ncontrols { };\ninclude "${dir}/etc/bind/named.conf.local";\n`);
  const chk = spawnSync('named-checkconf', [conf], { encoding: 'utf8' });
  if (chk.status !== 0) throw new Error(`${host} named-checkconf 실패:\n${chk.stdout}${chk.stderr}`);
  const proc = spawn('named', ['-g', '-c', conf, '-u', 'root'], { stdio: ['ignore', 'ignore', 'pipe'] });
  proc.log = ''; proc.stderr.on('data', d => proc.log += d);
  return proc;
}

function grade(script, root) {
  return script.split(/^# \d+번$/m).slice(1).map(block => {
    const lines = block.trim().split('\n');
    const host = lines.find(l => l.startsWith('# 장비:')).split(':')[1].trim();
    const expect = lines.filter(l => l.startsWith('# 기대:')).map(l => l.slice('# 기대:'.length).trim());
    const out = lines.filter(l => !l.startsWith('#') && l.trim()).map(c => {
      const cmd = c.replace('/etc/bind/', `${root}/${host}/etc/bind/`) + ` +tries=1 +time=2 -b ${IPS[host.toLowerCase()]}`; // -b: 그 장비에서 질의한 것처럼
      return spawnSync('bash', ['-c', cmd], { encoding: 'utf8', timeout: 10000 }).stdout;
    }).join('\n');
    return { ok: expect.every(e => new RegExp(e, 'im').test(out)), out, expect };
  });
}

// 랩에서 하듯 절 순서대로 파일을 덮어쓰고 named를 다시 시작한다. 같은 폴더를 계속 써서 이전 단계의 영역 파일이 남는다
async function run(answerMd, script, mutate) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wsc-dns-'));
  const procs = {}, files = {};
  const stop = async () => { for (const p of Object.values(procs)) p.kill('SIGKILL'); await sleep(300); };
  try {
    const stages = answerMd ? stagesOf(answerMd) : [];
    for (let k = 0; k < stages.length; k++) {
      await stop();
      for (const [host, f] of Object.entries(stages[k])) files[host] = { ...files[host], ...f };
      for (const [host, f] of Object.entries(files)) {
        const body = { ...f };
        if (mutate) for (const p of Object.keys(body)) body[p] = mutate(host, p, body[p]);
        procs[host] = await start(root, host, IPS[host.toLowerCase()], body);
      }
      if (k < stages.length - 1) await sleep(1500);
    }
    const up = stages.length > 0;
    let result;
    for (let i = 0; i < 25; i++) { // 영역 전송·서명이 끝날 때까지
      await sleep(up ? 700 : 0);
      result = grade(script, root);
      if (result.every(r => r.ok) || !up || (mutate && i >= 6)) break;
    }
    result.logs = Object.values(procs).map(p => p.log);
    return result;
  } finally {
    await stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const mark = r => r.map(x => x.ok ? 'O' : 'X').join('');

async function testDns(seeds, check) {
  // named는 인터페이스에 있는 주소에서만 듣는다 → 시험용 주소를 루프백에 추가(이미 있으면 무시, 재부팅하면 사라짐)
  for (const ip of [IPS.ns1, IPS.ns2, IPS.cli]) spawnSync('ip', ['addr', 'add', `${ip}/8`, 'dev', 'lo']);
  const why = r => r.map((x, i) => x.ok ? '' : `--- ${i + 1}번 기대 ${x.expect}\n${x.out}`).join('') + r.logs.join('\n').split('\n').filter(l => /error|fail|denied/i.test(l)).slice(0, 8).join('\n');

  for (let seed = 1; seed <= seeds; seed++) for (const level of ['하', '중', '상']) {
    const p = render('dns', level, seed, IPS).files;
    const r = await run(p['모범답안.md'], p['채점스크립트.txt']);
    check(`seed ${seed} 난이도 ${level}: 정답 → ${mark(r)}`, r.every(x => x.ok), why(r));
  }
  const [lo, mid, hi] = ['하', '중', '상'].map(l => render('dns', l, 1, IPS).files);
  let r = await run(null, hi['채점스크립트.txt']);
  check(`서버 없음 → ${mark(r)} (전부 X여야 함)`, r.every(x => !x.ok));
  r = await run(lo['모범답안.md'], mid['채점스크립트.txt']);
  check(`'하' 답안으로 '중' 채점 → ${mark(r)} (1~4 O, 5~8 X)`, mark(r) === 'OOOOXXXX');
  r = await run(mid['모범답안.md'], hi['채점스크립트.txt']);
  check(`'중' 답안으로 '상' 채점 → ${mark(r)} (1~8 O, 9~13 X)`, mark(r) === 'OOOOOOOOXXXXX', why(r));
  r = await run(mid['모범답안.md'], mid['채점스크립트.txt'], (h, f, body) => body.replace(/allow-transfer \{ 127\.0\.0\.3; \};/g, 'allow-transfer { any; };'));
  check(`영역 전송을 모두에게 허용한 오답 → ${mark(r)} (8번만 X)`, mark(r) === 'OOOOOOOX', why(r));
}

// ── 웹·PKI 공통 ── (Debian 13.2 VM 한 대에서 실행됨, 2026-12-13)
const sh = (cmd, timeout = 30000) => spawnSync('bash', ['-c', cmd], { encoding: 'utf8', timeout, env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const inContainer = () => fs.existsSync('/.dockerenv') || process.env.WSC_BLOCKS_TEST_FORCE === '1';

// 모범답안.md를 절·장비 순서 그대로: ```bash 블록은 실행, `경로` + ``` 블록은 그 경로에 파일로 쓴다.
// apt-get 줄은 뺀다(이미지에 미리 설치). fix = 컨테이너용 바꿈(systemctl 등), mutate(경로 또는 'sh', 내용) = 일부러 틀린 답안
function applyAnswer(md, { fix, mutate } = {}) {
  const errs = [];
  const re = /^```bash\n([\s\S]*?)^```$|^`((?:[A-Za-z]:)?\/[^`]+)`\n```\n([\s\S]*?)^```$/gm; // C:/… = --pki-base를 Windows 폴더로 줬을 때
  for (const m of md.matchAll(re)) {
    if (m[1] != null) {
      let b = m[1].split('\n').filter(l => !/^DEBIAN_FRONTEND=|^apt-get /.test(l)).join('\n');
      if (fix) b = fix(b);
      if (mutate) b = mutate('sh', b);
      if (!b.trim()) continue;
      const r = sh(b, 120000);
      if (r.status !== 0) errs.push(`[답안 명령 오류] ${b.split('\n')[0]} … ${(r.stderr || '').trim().split('\n').filter(l => !/^[.+*]+$/.test(l)).slice(-3).join(' / ')}`);
    } else {
      let body = m[3];
      if (mutate) body = mutate(m[2], body);
      fs.mkdirSync(path.dirname(m[2]), { recursive: true });
      fs.writeFileSync(m[2], body);
    }
  }
  return errs;
}

// 채점스크립트를 번호마다 실행(표준 출력만 — 랩 채점처럼). hostFix(장비, 명령) = 장비마다 명령 바꿈
function gradeLocal(script, hostFix) {
  return script.split(/^# \d+번$/m).slice(1).map(block => {
    const lines = block.trim().split('\n');
    const host = (lines.find(l => l.startsWith('# 장비:')) || '# 장비: ?').split(':')[1].trim();
    const expect = lines.filter(l => l.startsWith('# 기대:')).map(l => l.slice('# 기대:'.length).trim());
    const out = lines.filter(l => !l.startsWith('#') && l.trim()).map(c => sh(hostFix ? hostFix(host, c) : c).stdout || '').join('\n');
    return { ok: expect.every(e => new RegExp(e, 'im').test(out)), out, expect };
  });
}
const whyLocal = r => r.map((x, i) => x.ok ? '' : `--- ${i + 1}번 기대 ${x.expect}\n${x.out.slice(0, 400)}\n`).join('') + (r.errs || []).slice(0, 6).join('\n');

// ── 웹(Apache2) ── WEB·CLI를 한 컨테이너의 루프백 주소 두 개로 대신한다
const WIPS = { net: '127.0.0', web: '127.0.0.2', cli: '127.0.0.4' };
const APACHE_ORIG = '/root/wsc-apache2.orig';
// 컨테이너에는 systemd가 없다 → systemctl reload/restart apache2를 apache2ctl 정지·시작으로
const apacheFix = b => b.replace(/^systemctl (reload|restart) apache2$/gm, () =>
  'apache2ctl -k stop >/dev/null 2>&1; for i in $(seq 20); do pgrep -x apache2 >/dev/null || break; sleep 0.5; done; apache2ctl -k start');
// 채점 장비에서 보낸 것처럼 curl 출발 주소를 그 장비 주소로(4번의 status 허용 주소 시험에 필요)
const webHost = (host, c) => c.replace(/\bcurl /g, `curl --interface ${host === 'WEB' ? WIPS.web : WIPS.cli} `);

function webReset(md) {
  sh('apache2ctl -k stop >/dev/null 2>&1; pkill -x apache2; sleep 1');
  if (!fs.existsSync(APACHE_ORIG)) sh(`cp -a /etc/apache2 ${APACHE_ORIG}`); // 첫 호출 = 설치 직후 상태
  const roots = [...new Set([...md.matchAll(/DocumentRoot (\/\S+)/g)].map(m => m[1]))];
  sh(`rm -rf /etc/apache2 && cp -a ${APACHE_ORIG} /etc/apache2; rm -rf /etc/ssl/web ${roots.join(' ')}; rm -f /var/log/apache2/*.log`);
}

async function testWeb(seeds, check) {
  if (!inContainer()) { check('웹: 컨테이너 안에서만 실행(/etc/apache2를 지우고 다시 씀) — tools/blocks_docker_README.md', false); return; }
  const run = (seed, ansLv, gradeLv, mutate) => {
    const g = render('web', gradeLv, seed, WIPS).files, a = ansLv && render('web', ansLv, seed, WIPS).files;
    webReset(g['모범답안.md']);
    const errs = a ? applyAnswer(a['모범답안.md'], { fix: apacheFix, mutate }) : [];
    sh('sleep 1');
    const r = gradeLocal(g['채점스크립트.txt'], webHost);
    r.errs = errs;
    return r;
  };
  for (let seed = 1; seed <= seeds; seed++) for (const level of ['하', '중', '상']) {
    const r = run(seed, level, level);
    check(`웹 seed ${seed} 난이도 ${level}: 정답 → ${mark(r)}`, r.every(x => x.ok), whyLocal(r));
  }
  let r = run(1, null, '상');
  check(`웹 서버 없음 → ${mark(r)} (전부 X여야 함)`, r.every(x => !x.ok), whyLocal(r));
  r = run(1, '하', '중');
  check(`웹 '하' 답안으로 '중' 채점 → ${mark(r)} (1~4 O, 5~8 X)`, mark(r) === 'OOOOXXXX', whyLocal(r));
  r = run(1, '중', '상');
  check(`웹 '중' 답안으로 '상' 채점 → ${mark(r)} (1~8 O, 9~12 X)`, mark(r) === 'OOOOOOOOXXXX', whyLocal(r));
  r = run(1, '하', '하', (k, b) => k.endsWith('wsc-security.conf') ? b.replace(/^ServerSignature Off\n/m, '') : b);
  check(`웹 ServerSignature Off 빠진 오답 → ${mark(r)} (4번만 X)`, mark(r) === 'OOOX', whyLocal(r));
  r = run(1, '중', '중', (k, b) => k === 'sh' ? b.replace(/^(htpasswd -bc \S+) \S+/m, (_, h) => `${h} wsc-wrong`) : b);
  check(`웹 인증 사용자 이름이 틀린 오답 → ${mark(r)} (8번만 X)`, mark(r) === 'OOOOOOOX', whyLocal(r));
  r = run(1, '상', '상', (k, b) => k.startsWith('/etc/apache2/sites-available/') ? b.replace(/Require ip \S+/, 'Require all granted') : b);
  check(`웹 상태 페이지를 모두에게 연 오답 → ${mark(r)} (11번만 X)`, mark(r) === 'OOOOOOOOOOXO', whyLocal(r));
  webReset(render('web', '상', 1, WIPS).files['모범답안.md']);
}

// ── 인증기관(OpenSSL PKI) ── 장비 하나(CA)에서 openssl만 쓴다
async function testPki(seeds, check, pkiBase) {
  if (!pkiBase && !inContainer()) { check('PKI: /etc/ssl에 쓰므로 컨테이너 안에서만(밖에서는 --pki-base <빈 폴더>)', false); return; }
  const ov = pkiBase ? { base: pkiBase } : undefined;
  const base = pkiBase || '/etc/ssl';
  // --pki-base(컨테이너 밖)이면 채점 명령의 /tmp/도 그 폴더 안으로 — Windows Git Bash에서는 openssl.exe와 cmp가 /tmp를 다르게 읽음
  const tmp = pkiBase ? `${pkiBase}/tmp` : '/tmp';
  if (pkiBase) fs.mkdirSync(tmp, { recursive: true });
  const tmpFix = pkiBase ? (h, c) => c.split('/tmp/').join(`${tmp}/`) : undefined;
  const reset = md => { // <기관>-RootCA·<기관>-SubCA 폴더(기본 /etc/ssl 아래)와 채점이 쓰는 임시 파일
    const dirs = [...new Set(md.match(/[A-Za-z0-9]+-(?:Root|Sub)CA\b/g) || [])].map(d => `"${base}/${d}"`);
    sh(`rm -rf ${dirs.join(' ')} ${tmp}/wsc-ca.pub ${tmp}/wsc-key.pub`);
  };
  const run = (seed, ansLv, gradeLv, mutate) => {
    const g = render('pki', gradeLv, seed, ov).files, a = ansLv && render('pki', ansLv, seed, ov).files;
    reset(g['모범답안.md']);
    const errs = a ? applyAnswer(a['모범답안.md'], { mutate }) : [];
    const r = gradeLocal(g['채점스크립트.txt'], tmpFix);
    r.errs = errs;
    return r;
  };
  for (let seed = 1; seed <= seeds; seed++) for (const level of ['하', '중', '상']) {
    const r = run(seed, level, level);
    check(`PKI seed ${seed} 난이도 ${level}: 정답 → ${mark(r)}`, r.every(x => x.ok), whyLocal(r));
  }
  let r = run(1, null, '상');
  check(`PKI 답안 없음 → ${mark(r)} (전부 X여야 함)`, r.every(x => !x.ok), whyLocal(r));
  r = run(1, '하', '중');
  check(`PKI '하' 답안으로 '중' 채점 → ${mark(r)} (1~4 O, 5~8 X)`, mark(r) === 'OOOOXXXX', whyLocal(r));
  r = run(1, '중', '상');
  check(`PKI '중' 답안으로 '상' 채점 → ${mark(r)} (1~8 O, 9~12 X)`, mark(r) === 'OOOOOOOOXXXX', whyLocal(r));
  r = run(1, '상', '상', (k, b) => k === 'sh' ? b.replace(/^openssl ca -batch -config \S+ -revoke .*$/m, '') : b);
  check(`PKI 폐기 안 한 오답 → ${mark(r)} (11·12번만 X)`, mark(r) === 'OOOOOOOOOOXX', whyLocal(r));
  r = run(1, '상', '상', (k, b) => k.endsWith('subca.ext') ? b.replace(', pathlen:0', '') : b);
  check(`PKI pathlen 빠진 오답 → ${mark(r)} (10번만 X)`, mark(r) === 'OOOOOOOOOXOO', whyLocal(r));
  r = run(1, '중', '중', (k, b) => k.endsWith('.ext') && !k.endsWith('ca.ext') ? b.replace(/^crlDistributionPoints.*\n/m, '') : b);
  check(`PKI CDP 빠진 오답 → ${mark(r)} (8번만 X)`, mark(r) === 'OOOOOOOX', whyLocal(r));
  reset(render('pki', '상', 1, ov).files['모범답안.md']);
}

// ── 메일(Postfix + Dovecot) ── MAIL·CLI를 lo에 붙인 주소 두 개로 대신한다
const MIPS = { net: '10.255.39', mail: '10.255.39.25', cli: '10.255.39.200' };
const MAIL_ORIG = '/root/wsc-mail.orig';
const MAIL_STOP = 'systemctl stop postfix dovecot 2>/dev/null || { postfix stop; doveadm stop; } >/dev/null 2>&1; true';
// 짧은 시간에 여러 번 다시 시작하므로 systemd 시작 횟수 제한을 풀고, systemd가 없으면(컨테이너) 직접 띄운다. 뜰 때까지 잠깐 기다림
const mailFix = b => b.replace(/^systemctl restart (postfix(?: dovecot)?)$/gm, (_, s) =>
  `if [ -d /run/systemd/system ]; then systemctl reset-failed ${s}; systemctl restart ${s}; else postfix stop; postfix start; ${/dovecot/.test(s) ? 'doveadm stop; sleep 1; dovecot' : 'true'}; fi; sleep 1`);
const mailHost = (host, c) => c.replace(/\bcurl /g, `curl --interface ${host === 'MAIL' ? MIPS.mail : MIPS.cli} `);
function mailReset(md) {
  sh(MAIL_STOP);
  if (!fs.existsSync(MAIL_ORIG)) sh(`mkdir ${MAIL_ORIG} && cp -a /etc/postfix /etc/dovecot /etc/aliases ${MAIL_ORIG}/`); // 첫 호출 = 설치 직후 상태
  const users = [...new Set([...md.matchAll(/^useradd .* (\S+)$/gm)].map(m => m[1]))], bins = [...new Set(md.match(/\/usr\/local\/bin\/\w+-reply\.sh/g) || [])];
  sh(`rm -rf /etc/postfix /etc/dovecot /etc/ssl/mail ${bins.join(' ')}; cp -a ${MAIL_ORIG}/postfix ${MAIL_ORIG}/dovecot ${MAIL_ORIG}/aliases /etc/; newaliases; postsuper -d ALL; for u in ${users.join(' ')}; do userdel -r $u; rm -f /var/mail/$u; done`, 60000);
}
async function testMail(seeds, check) {
  if (!inContainer()) { check('메일: 컨테이너 안에서만 실행(/etc/postfix·/etc/dovecot를 지우고 다시 씀) — tools/blocks_docker_README.md', false); return; }
  for (const ip of [MIPS.mail, MIPS.cli]) spawnSync('ip', ['addr', 'add', `${ip}/32`, 'dev', 'lo']);
  const L = n => ({ name: n, files: s => render('mail', n, s, MIPS).files });
  // installed = 답안 없이 패키지 기본 설정으로 서비스만 켠 상태(기본값만으로 점수가 나는 항목이 없는지)
  const run = (seed, ansLv, gradeLv, mutate, installed) => {
    const g = L(gradeLv).files(seed), a = ansLv && L(ansLv).files(seed);
    mailReset(g['모범답안.md']);
    if (installed) sh(mailFix('systemctl restart postfix dovecot'));
    const errs = a ? applyAnswer(a['모범답안.md'], { fix: mailFix, mutate }) : [];
    const r = gradeLocal(g['채점스크립트.txt'], mailHost);
    r.errs = errs;
    return r;
  };
  const N = 12, only = (...xs) => Array.from({ length: N }, (_, i) => (xs.includes(i + 1) ? 'X' : 'O')).join('');
  try {
    for (let seed = 1; seed <= seeds; seed++) for (const level of ['하', '중', '상']) {
      const r = run(seed, level, level);
      check(`메일 seed ${seed} 난이도 ${level}: 정답 → ${mark(r)}`, r.every(x => x.ok), whyLocal(r));
    }
    let r = run(1, null, '상');
    check(`메일 서버 꺼짐 → ${mark(r)} (전부 X여야 함)`, r.every(x => !x.ok), whyLocal(r));
    r = run(1, null, '상', null, true);
    check(`메일 설치만 하고 기본 설정 → ${mark(r)} (전부 X여야 함)`, r.every(x => !x.ok), whyLocal(r));
    r = run(1, '하', '상');
    check(`메일 '하' 답안으로 '상' 채점 → ${mark(r)} (1~4 O, 나머지 X)`, mark(r) === 'OOOOXXXXXXXX', whyLocal(r));
    r = run(1, '중', '상');
    check(`메일 '중' 답안으로 '상' 채점 → ${mark(r)} (1~8 O, 9~12 X)`, mark(r) === 'OOOOOOOOXXXX', whyLocal(r));
    // 하나씩 틀린 답안(난이도 상): [이름, 파일 경로 또는 'sh', 바꿀 곳, 바꾼 글자, X가 될 번호]
    const wrong = [
      ['서버 이름이 틀린', 'main.cf', /^myhostname = .*$/m, 'myhostname = other.example.org', [1]],
      ['Maildir를 안 쓴(mbox)', 'main.cf', /^home_mailbox = .*\n/m, '', [2, 3, 6, 9, 12]],
      ['중계를 연', 'main.cf', /^mynetworks = .*$/m, `mynetworks = 127.0.0.0/8 ${MIPS.net}.0/24`, [4]],
      ['SMTP가 기본 인증서를 쓴', 'main.cf', /^smtpd_tls_cert_file = .*\nsmtpd_tls_key_file = .*$/m, 'smtpd_tls_cert_file = /etc/ssl/certs/ssl-cert-snakeoil.pem\nsmtpd_tls_key_file = /etc/ssl/private/ssl-cert-snakeoil.key', [5]],
      ['587 암호화를 강제 안 한', 'sh', /smtpd_tls_security_level=encrypt/, 'smtpd_tls_security_level=may', [7]],
      ['587을 may + 평문 로그인 금지로 막은(다른 방법의 정답)', 'sh', /smtpd_tls_security_level=encrypt/, "smtpd_tls_security_level=may' 'submission/inet/smtpd_tls_auth_only=yes", []],
      ['587 인증을 안 본', 'sh', /smtpd_relay_restrictions=permit_sasl_authenticated,reject'\n(.*)smtpd_recipient_restrictions=permit_sasl_authenticated,reject'/, "smtpd_relay_restrictions=reject_unauth_destination'\n$1smtpd_recipient_restrictions=permit'", [7]],
      ['IMAP이 기본 인증서를 쓴', 'dovecot.conf', /cert_file = .*\n {2}key_file = .*$/m, 'cert_file = /etc/dovecot/private/dovecot.pem\n  key_file = /etc/dovecot/private/dovecot.key', [8]],
      ['IMAP 평문 로그인을 허용한', 'dovecot.conf', /^ssl_server \{$/m, 'auth_allow_cleartext = yes\nssl = yes\nssl_server {', [8]],
      ['별칭에 한 명만 넣은', 'aliases', /^(\w+: \w+), \w+$/m, '$1', [9]],
      ['크기 제한이 없는', 'main.cf', /^message_size_limit = .*\n/m, '', [10]],
      ['제목 차단이 없는', 'main.cf', /^header_checks = .*\n/m, '', [11]],
      ['자동 회신 제목에 Re:가 없는', '-reply.sh', /Subject: Re: /, 'Subject: ', [12]],
    ];
    for (const [name, file, from, to, xs] of wrong) {
      let hit = 0; // 바꿀 곳을 못 찾으면 정답을 그대로 시험하는 셈이 되므로 실패로 본다
      r = run(1, '상', '상', (k, b) => ((file === 'sh' ? k === 'sh' : k.endsWith(file)) && from.test(b) ? (hit++, b.replace(from, to)) : b));
      check(`메일 ${name} ${xs.length ? '오답' : '답안'} → ${mark(r)} (${xs.length ? xs.join('·') + '번만 X' : '전부 O여야 함'})`, hit > 0 && mark(r) === only(...xs), whyLocal(r));
    }
  } finally {
    mailReset(L('상').files(1)['모범답안.md']);
    for (const ip of [MIPS.mail, MIPS.cli]) spawnSync('ip', ['addr', 'del', `${ip}/32`, 'dev', 'lo']);
  }
}

// ── 복합 과제(tools/compose.js) ── Debian 13.2 VM 한 대에서 13/14(2026-12-13) → 시험 결함 고친 뒤 병합 뒤 14/14(팀 보고)
// 장비를 한 컨테이너의 루프백 주소로: NS1 .2 · NS2 .3 · CLI .4 · WEB .5 · CA .6 (named는 DNS 시험처럼 장비별 폴더에서 띄움)
// 모범답안 "## 가-…"(DNS) = 파일만 모아 named 두 대 + CLI /etc/resolv.conf, "## 나-…·다-…"(PKI·웹) = 실제 경로에 적용(scp → cp, systemctl → apache2ctl)
const COMPOSE = require('./compose');
const { rng } = require('./gen-core');
const CIPS = { net: '127.0.0', ns1: '127.0.0.2', ns2: '127.0.0.3', cli: '127.0.0.4', web: '127.0.0.5', ca: '127.0.0.6' };
const HIP = { NS1: CIPS.ns1, NS2: CIPS.ns2, CLI: CIPS.cli, WEB: CIPS.web, CA: CIPS.ca };
const RESOLV_ORIG = '/root/wsc-resolv.conf.orig';
const composeFix = b => apacheFix(b).replace(/^scp (.+) sysop@\S+:(\S+)$/gm, (_, src, dst) => `cp ${src} ${dst}`);
// 채점 장비에서 보낸 것처럼: curl은 출발 주소, dig는 출발 주소 + TSIG 키 파일을 그 장비 폴더에서(DNS 시험과 같은 방식)
// --connect-timeout: 응답 없는 주소로 간 접속이 채점을 오래 붙잡지 않게(시험 하네스에서만 — 채점스크립트는 그대로)
const composeHost = root => (host, c) => {
  let x = c.replace(/\bcurl /g, `curl --connect-timeout 5 --interface ${HIP[host] || CIPS.cli} `);
  if (/^dig /.test(x)) x = x.replace('/etc/bind/', `${root}/${host}/etc/bind/`) + ` +tries=1 +time=2 -b ${HIP[host]}`;
  return x;
};
const splitAnswer = md => {
  const parts = md.split(/^(?=## )/m);
  return { dns: parts.filter(p => /^## 가-/.test(p)).join(''), rest: parts.filter(p => /^## [나다]-/.test(p)).join('') };
};
function composeReset(md, procs) {
  for (const p of Object.values(procs)) p.kill('SIGKILL');
  for (const k of Object.keys(procs)) delete procs[k];
  webReset(md);
  const ca = [...new Set(md.match(/[A-Za-z0-9]+-(?:Root|Sub)CA\b/g) || [])].map(d => `/etc/ssl/${d}`);
  sh(`rm -rf ${ca.join(' ')} /tmp/wsc-ca.pub /tmp/wsc-key.pub /tmp/*.crt /tmp/*.key; rm -f /usr/local/share/ca-certificates/*-RootCA.crt; update-ca-certificates --fresh >/dev/null 2>&1`);
  if (!fs.existsSync(RESOLV_ORIG) && fs.existsSync('/etc/resolv.conf')) fs.copyFileSync('/etc/resolv.conf', RESOLV_ORIG);
  if (fs.existsSync(RESOLV_ORIG)) fs.writeFileSync('/etc/resolv.conf', fs.readFileSync(RESOLV_ORIG));
}
// 시험 하네스에서만: Apache가 WEB 주소(127.0.0.5)에만 듣게 한다(ports.conf "Listen 80/443" → "Listen 127.0.0.5:80/443").
// 한 호스트 루프백이라 기본 "Listen 80"이면 다른 주소(오답의 127.0.0.9)로 온 접속에도 Apache가 응답해, "웹 사이트 A 레코드가 틀린 오답"에서
// 17·21번이 O로 나왔다(임시 Debian 13.2 VM 실행, 2026-12-13 — 기대 1·17·21번 X, 실제 1번만 X). 모범답안·채점스크립트·compose.js는 그대로
const bindApacheToWeb = () => {
  const p = '/etc/apache2/ports.conf';
  if (fs.existsSync(p)) fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/^(\s*)Listen (80|443)\s*$/gm, (_, sp, port) => `${sp}Listen ${CIPS.web}:${port}`));
};
async function composeRun(seed, ansLv, gradeLv, mutate, procs) {
  const g = COMPOSE.render(gradeLv, seed, CIPS, rng), a = ansLv && COMPOSE.render(ansLv, seed, CIPS, rng);
  composeReset(g.files['모범답안.md'], procs); // ports.conf도 설치 직후 상태로 돌아감(webReset)
  bindApacheToWeb();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wsc-cmp-'));
  let errs = [];
  try {
    if (a) {
      const { dns, rest } = splitAnswer(a.files['모범답안.md']);
      const files = {};
      for (const st of stagesOf(dns)) for (const [h, fl] of Object.entries(st)) files[h] = { ...files[h], ...fl };
      if (mutate) for (const h of Object.keys(files)) for (const p of Object.keys(files[h])) files[h][p] = mutate(p, files[h][p]);
      if (files.CLI && files.CLI['/etc/resolv.conf'] != null) fs.writeFileSync('/etc/resolv.conf', files.CLI['/etc/resolv.conf']);
      for (const h of ['NS1', 'NS2']) if (files[h]) procs[h] = await start(root, h, HIP[h], files[h]);
      errs = applyAnswer(rest, { fix: composeFix, mutate });
    }
    let r;
    for (let i = 0; i < 25; i++) { // 영역 전송·서명·apache 시작이 끝날 때까지
      await sleep(a ? 700 : 0);
      r = gradeLocal(g.files['채점스크립트.txt'], composeHost(root));
      if (r.every(x => x.ok) || !a || (mutate && i >= 8)) break;
    }
    r.errs = errs; r.deps = g.deps; r.block = g.block; r.shared = g.shared;
    return r;
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
// 기대 O·X 줄: 번호 집합이 X, 나머지 O
const expectX = (n, xs) => Array.from({ length: n }, (_, i) => (xs.has(i + 1) ? 'X' : 'O')).join('');
const numOf = (r, svc, title) => { let n = 0; for (const s of r.block.sections) for (const c of s.checks) { n++; if (s.svc === svc && c.title === title) return n; } return 0; };

async function testCompose(seeds, check) {
  if (!inContainer()) { check('복합: 컨테이너 안에서만 실행(/etc/apache2·/etc/ssl·/etc/resolv.conf를 바꿈) — tools/blocks_docker_README.md', false); return; }
  for (const ip of Object.values(HIP)) spawnSync('ip', ['addr', 'add', `${ip}/8`, 'dev', 'lo']);
  const procs = {};
  try {
    for (let seed = 1; seed <= seeds; seed++) for (const level of ['하', '중', '상']) {
      const r = await composeRun(seed, level, level, null, procs);
      check(`복합 seed ${seed} 난이도 ${level}: 정답 → ${mark(r)}`, r.every(x => x.ok), whyLocal(r));
    }
    let r = await composeRun(1, null, '상', null, procs);
    check(`복합 답안 없음 → ${mark(r)} (전부 X여야 함)`, r.every(x => !x.ok), whyLocal(r));
    // 의존 끊김: 앞 서비스 하나만 틀리게 → 그 항목과 그 항목에 기대는 뒤 항목만 X
    r = await composeRun(1, '중', '중', (k, b) => (k === '/etc/resolv.conf' ? 'nameserver 127.0.0.9\n' : b), procs);
    let xs = new Set(Object.entries(r.deps).filter(([, d]) => d.includes(1)).map(([n]) => +n));
    check(`복합 CLI DNS 서버가 틀린 오답 → ${mark(r)} (${[...xs].join('·')}번만 X)`, mark(r) === expectX(r.length, xs), whyLocal(r));
    r = await composeRun(1, '중', '중', (k, b) => (k.startsWith('/var/lib/bind/db.') && !/db\.127\.0\.0$/.test(k) ? b.replace(/^(\S+ IN A) 127\.0\.0\.5$/m, '$1 127.0.0.9') : b), procs);
    xs = new Set([1, ...Object.entries(r.deps).filter(([, d]) => d.includes(1)).map(([n]) => +n)]);
    check(`복합 웹 사이트 A 레코드가 틀린 오답 → ${mark(r)} (${[...xs].join('·')}번만 X)`, mark(r) === expectX(r.length, xs), whyLocal(r));
    r = await composeRun(1, '중', '중', (k, b) => (k === 'sh' ? b.replace(/^update-ca-certificates$/m, '') : b), procs);
    xs = new Set([numOf(r, 'web', 'HTTPS 응답')]);
    check(`복합 CLI가 루트 인증서를 신뢰하지 않은 오답 → ${mark(r)} (${[...xs].join('·')}번만 X)`, mark(r) === expectX(r.length, xs), whyLocal(r));
    const S = r.shared;
    r = await composeRun(1, '중', '중', (k, b) => (k === 'sh' ? b.replace(/^install -m 644 \/tmp\/\S+\.crt (\S+)\ninstall -m 600 \/tmp\/\S+\.key (\S+)$/m, (_, crt, key) => `openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout ${key} -out ${crt} -subj "/CN=${S.fqdn}" -addext "subjectAltName=DNS:${S.fqdn}"`) : b), procs);
    xs = new Set([numOf(r, 'web', 'HTTPS 응답'), numOf(r, 'web', '인증기관 발급 인증서')]);
    check(`복합 웹이 CA 발급 대신 자체 서명 인증서를 쓴 오답 → ${mark(r)} (${[...xs].join('·')}번만 X)`, mark(r) === expectX(r.length, xs), whyLocal(r));
  } finally { composeReset(COMPOSE.render('상', 1, CIPS, rng).files['모범답안.md'], procs); }
}

// --dry-compose: 실행 없이 시험이 쓸 명령(바꾼 답안·채점 명령)만 보여 줌 — Docker 없는 곳에서 바꿈 규칙 확인용
function dryCompose(seed, level) {
  const r = COMPOSE.render(level, seed, CIPS, rng), { dns, rest } = splitAnswer(r.files['모범답안.md']);
  const files = {}; for (const st of stagesOf(dns)) for (const [h, fl] of Object.entries(st)) files[h] = { ...files[h], ...fl };
  console.log(`# 복합 seed ${seed} ${level} — DNS 파일(장비별 폴더): ${Object.entries(files).map(([h, fl]) => h + ' ' + Object.keys(fl).join(',')).join(' / ')}`);
  console.log(`# 시험 하네스: /etc/apache2/ports.conf "Listen 80" → "Listen ${CIPS.web}:80", "Listen 443" → "Listen ${CIPS.web}:443" (Apache가 WEB 주소에만 응답)`);
  console.log('# 웹 사이트 A 레코드 오답: db.<도메인>의 "<사이트> IN A 127.0.0.5" → "127.0.0.9" — 그 주소엔 아무것도 듣지 않음');
  console.log('# PKI·웹 답안 명령(바꾼 뒤):');
  for (const m of rest.matchAll(/^```bash\n([\s\S]*?)^```$/gm)) console.log(composeFix(m[1].split('\n').filter(l => !/^DEBIAN_FRONTEND=|^apt-get /.test(l)).join('\n')).trim());
  console.log('# 채점 명령(바꾼 뒤):');
  const fix = composeHost('/tmp/wsc-cmp-ROOT');
  for (const b of r.files['채점스크립트.txt'].split(/^# \d+번$/m).slice(1)) {
    const L = b.trim().split('\n'), host = L.find(l => l.startsWith('# 장비:')).split(':')[1].trim();
    for (const c of L.filter(l => !l.startsWith('#') && l.trim())) console.log(`[${host}] ${fix(host, c)}`);
  }
  console.log('# 의존:', JSON.stringify(r.deps));
}

(async () => {
  const args = process.argv.slice(2);
  if (args[0] === '--dry-compose') { dryCompose(+(args[1] || 1), args[2] || '상'); return; }
  const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const seeds = +(args.find((a, i) => /^\d+$/.test(a) && !/^--/.test(args[i - 1] || '')) || 3);
  const services = (opt('--service') || 'dns').split(',').map(s => s.trim()).filter(Boolean);
  const pkiBase = opt('--pki-base');
  let fail = 0;
  const check = (name, cond, detail) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) { fail++; if (detail) console.log(detail); } };
  const T = { dns: testDns, web: testWeb, mail: testMail, compose: testCompose, pki: (n, c) => testPki(n, c, pkiBase && path.resolve(pkiBase).replace(/\\/g, '/')) };
  for (const s of services) {
    if (!T[s]) { check(`알 수 없는 서비스 ${s} (dns·web·pki·mail·compose)`, false); continue; }
    console.log(`\n== ${s} ==`);
    await T[s](seeds, check);
  }
  console.log(fail ? `\n실패 ${fail}건` : '\n전부 통과');
  process.exit(fail ? 1 : 0);
})();
