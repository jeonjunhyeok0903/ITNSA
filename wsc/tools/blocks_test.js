#!/usr/bin/env node
// DNS 블록 자체 검증 (Linux에서 root, bind9·bind9-dnsutils 필요): 모범답안의 설정 파일로 named 두 대를
// 127.0.0.2(NS1)·127.0.0.3(NS2)에 띄우고 채점스크립트를 그대로 실행해 '# 기대:'와 대조한다.
//   node tools/blocks_test.js [seed 개수=3]
// 확인하는 것: ① 정답이면 전부 O ② 낮은 난이도 답안은 높은 난이도 항목에서 X ③ 서버가 없으면 전부 X ④ 설정 하나를 틀리면 그 항목이 X
// 확인하지 않는 것: apt 설치·systemctl, Debian 13.2(BIND 9.20)와 VM 환경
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

(async () => {
  const seeds = +(process.argv[2] || 3);
  // named는 인터페이스에 있는 주소에서만 듣는다 → 시험용 주소를 루프백에 추가(이미 있으면 무시, 재부팅하면 사라짐)
  for (const ip of [IPS.ns1, IPS.ns2, IPS.cli]) spawnSync('ip', ['addr', 'add', `${ip}/8`, 'dev', 'lo']);
  let fail = 0;
  const check = (name, cond, detail) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) { fail++; if (detail) console.log(detail); } };
  const mark = r => r.map(x => x.ok ? 'O' : 'X').join('');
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
  console.log(fail ? `\n실패 ${fail}건` : '\n전부 통과');
  process.exit(fail ? 1 : 0);
})();
