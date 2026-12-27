// 1과제 리눅스 랩을 학교 서버(KVM·libvirt)에 만들고 적용·채점한다 — VMware 랩(lab.ps1·apply.ps1·grade.ps1)의 리눅스 서버판
//   node tools/vmlab/kvm.js status                    서버 여유·랩 VM 보기
//   node tools/vmlab/kvm.js base [--force]            랩 이미지 만들기(처음 한 번 — 클라우드 이미지를 netinst에 가깝게 + 로컬 패키지 저장소)
//   node tools/vmlab/kvm.js up <과제 폴더> [--mem MB] [--only A,B]     VM 만들기 → '풀이 시작' 스냅샷 (vmlab/계획.json이 없으면 plan.js로 만듦)
//     --mem = 모든 장비를 그 크기로. 안 주면 장비당 1GB이고, 서버 여유가 모자라면 알아서 줄인다(practice도 같음)
//   node tools/vmlab/kvm.js practice <과제 폴더> [--mem MB]     직접 풀기: up 뒤에 이름·주소를 지워 설치 직후 상태로
//   node tools/vmlab/kvm.js console <과제 폴더> <장비>          장비의 콘솔에 접속(root / 과제 암호, 나가기 Ctrl+])
//   node tools/vmlab/kvm.js apply <과제 폴더> [--sec 가,나] [--answer 풀이.md]   모범답안(또는 같은 형식의 내 풀이) 적용
//   node tools/vmlab/kvm.js exec <과제 폴더> <장비> <스크립트.sh> [--time 초]   장비 하나에서 스크립트 실행 → 출력
//   node tools/vmlab/kvm.js grade <과제 폴더> [--items 1,3] [--attempt | --out 폴더]   채점 → 채점출력.txt·채점요약.txt
//   node tools/vmlab/kvm.js revert|snapshot|down <과제 폴더>            되돌리기 · '풀이 시작' 다시 찍기 · 랩 지우기
//   접속: config.local.json의 "kvm": { host, port, user, key } (저장소에 넣지 않음). 서버에 필요한 것: libvirt·virtinst·cloud-image-utils·python3-libvirt, 암호 없는 sudo
//   1과제 데비안 장비만 — Windows·CML·PT는 PC 랩. GUI 클라이언트도 화면 없는 데비안으로 만든다
'use strict';
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');
const { parse } = require('./answer.js');

// 채점스크립트.txt → [{no, score, parts[{dev, cmds[], expect[], tmo}]}] — grade.ps1과 같은 규칙
function parseGrade(text) {
  const blocks = []; let cur = null;
  const part = dev => ({ dev, cmds: [], expect: [], tmo: 0 });
  for (const l of text.replace(/^﻿/, '').replace(/\r/g, '').split('\n')) {
    let m;
    if ((m = l.match(/^#\s*(\d+)번/))) { blocks.push(cur = { no: m[1], score: 1, parts: [] }); continue; }
    if (!cur) continue;
    const dv = (m = l.match(/^#\s*장비\s*:\s*(.+)$/)) ? m[1].split(/[,/ ]+/)[0].trim() : (m = l.match(/^##\s+([A-Za-z][\w.-]*)\s*$/)) ? m[1] : null;
    if (dv) {
      const lp = cur.parts[cur.parts.length - 1], d = dv;
      if (lp && !lp.dev && !lp.cmds.length) lp.dev = d; else cur.parts.push(part(d));
      continue;
    }
    if (!cur.parts.length) cur.parts.push(part(null));
    const pt = cur.parts[cur.parts.length - 1];
    if ((m = l.match(/^#\s*기대\s*:\s*(.+)$/))) { pt.expect.push(m[1].trim()); continue; }
    if ((m = l.match(/^#\s*배점\s*:\s*([\d.]+)/))) { cur.score = +m[1]; continue; }
    if ((m = l.match(/^#\s*시간\s*:\s*(\d+)/))) { pt.tmo = +m[1]; continue; }
    if (/^\s*#/.test(l) || !l.trim()) continue;
    const n = pt.cmds.length; // 줄이 , | ` 로 끝나거나 다음 줄이 | 로 시작하면 한 명령
    if (n && (/[,|`]\s*$/.test(pt.cmds[n - 1]) || /^\s*\|/.test(l))) pt.cmds[n - 1] = pt.cmds[n - 1].trimEnd().replace(/`+$/, '') + ' ' + l.trim();
    else pt.cmds.push(l);
  }
  return blocks;
}
// 장비 하나의 출력 → {r: O|X|-|수동, miss[]}. out === null = 그 장비 VM이 없음
function judge(pt, out) {
  if (!pt.cmds.length || out === null) return { r: '수동', miss: [] };
  if (!pt.expect.length) return { r: '-', miss: [] };
  const body = out.replace(/\r/g, '').split('\n').filter(l => !l.startsWith('$ ')).join('\n'); // 명령 메아리 줄은 빼고
  const seen = {}, miss = pt.expect.filter(e => (body.match(new RegExp(e, 'gim')) || []).length < (seen[e] = (seen[e] || 0) + 1));   // 같은 기대가 k번 적혀 있으면 k번 나와야 맞다(grade.ps1과 같음)
  return { r: miss.length ? 'X' : 'O', miss };
}
// 장비 찾기: 이름이 그대로 같은 것 → 없으면 첫 마디(fw ↔ fw.skill39.net)가 같은 것이 한 대일 때만. 두 대면(fw.skill39.net·fw.worldskills.org, SERVER·SERVER.KVM) 못 찾은 것으로 둔다
const findHost = (hosts, n) => {
  if (!n) return n;
  const lc = x => x.toLowerCase(), hit = hosts.find(h => lc(h.name) === lc(n)); if (hit) return hit;
  const near = hosts.filter(h => lc(h.name.split('.')[0]) === lc(n.split('.')[0])); return near.length === 1 ? near[0] : undefined;
};
const total = rs => rs.some(x => x.r === 'X') ? 'X' : rs.some(x => x.r === '수동') ? '수동' : rs.some(x => x.r === 'O') ? 'O' : '-';
// 모범답안 → 적용 단계(문서 순서). 이 랩에서 못 하는 단계(ps·ios 등)는 수동으로
// 랩(QEMU 게스트 에이전트로 실행)에서 그대로는 안 되는 명령을 같은 결과가 나게 고친다(2026-12-22):
//  - open-vm-tools는 VMware 전용이라 패키지 이름만 뺌
//  - timedatectl/localectl은 D-Bus·polkit이 없어 "Access denied" → 파일로 같은 설정(실패하면 대신)
//  - 모범답안이 /etc/network/interfaces를 새로 쓰면 랩이 만든 interfaces.d/wsc와 같은 주소가 겹쳐 networking이 실패 → 랩 파일 삭제
function labSh(text) {
  let t = String(text || '').split('\n').map(l => l.replace(/ open-vm-tools(?:-desktop)?(?=\s|$)/g, '')).filter(l => !/^\s*apt(?:-get)? install( -y)?\s*$/.test(l)).join('\n');
  t = t.replace(/^timedatectl set-timezone (\S+)\s*$/gm, 'timedatectl set-timezone $1 || ln -sf /usr/share/zoneinfo/$1 /etc/localtime')
    .replace(/^localectl set-locale LANG=(\S+)\s*$/gm, 'localectl set-locale LANG=$1 || { sed -i "s/^# *\\($1 UTF-8\\)/\\1/" /etc/locale.gen; locale-gen; echo LANG=$1 > /etc/default/locale; }') // 랩 이미지에는 로케일이 안 만들어져 있음(redis가 못 뜸)
    .replace(/^localectl set-keymap (\S+)\s*$/gm, 'localectl set-keymap $1 || { touch /etc/default/keyboard; sed -i "/^XKBLAYOUT=/d" /etc/default/keyboard; echo XKBLAYOUT=\\"$1\\" >> /etc/default/keyboard; }')
    .replace(/^(.*(?:\/etc\/gdm3\/|reconfigure gdm3).*)$/gm, '[ ! -e /etc/gdm3 ] || { $1; }'); // 랩의 GUI 클라이언트는 화면 없음
  if (/>\s*\/etc\/network\/interfaces(\s|$)/.test(t)) t = 'rm -f /etc/network/interfaces.d/wsc\n' + t.replace(/^ifup (\S+)[ \t]*$/gm, 'ip addr flush dev $1 scope global 2>/dev/null; ifup $1'); // 구역 연결 인터페이스: 랩이 넣은 같은 주소가 남아 "Address already assigned"(2026-12-26)
  // 답안이 설정 파일을 먼저 쓰고 패키지를 설치하면 dpkg가 '내 설정 유지?'를 물음 — 사람이 Enter(유지)를 누르는 것과 같게
  t = t.replace(/\bapt(?:-get)? install /g, '$&-o Dpkg::Options::=--force-confold ');
  // 'dpkg-reconfigure slapd' 대화 창에 사람이 넣는 값(주석)을 debconf에 미리 넣음 — 그대로 두면 관리자 암호가 아무 값이나 됨
  t = t.replace(/^dpkg-reconfigure slapd[ \t]*#.*?DNS 도메인 (\S+) → 조직 (\S+) → 관리자 암호 (\S+).*$/gm, (m, dom, org, pw) =>
    `printf 'slapd %s\\n' 'slapd/domain string ${dom}' 'shared/organization string ${org}' 'slapd/password1 password ${pw}' 'slapd/password2 password ${pw}' 'slapd/no_configuration boolean false' 'slapd/move_old_database boolean true' | debconf-set-selections && DEBIAN_FRONTEND=noninteractive dpkg-reconfigure slapd`);
  // 사람이 암호를 입력하는 명령은 랩이 대신 넣음(과제 공통 암호) — 학교 서버(kvm)와 PC(apply.ps1)가 같이 쓴다
  const pw = "'" + require('./config.js')().accounts.linux.password.replace(/'/g, "'\\''") + "'";
  t = t.replace(/^kdb5_ldap_util .*\bstashsrvpw\b.*$/gm, m => `printf '%s\\n%s\\n%s\\n' ${pw} ${pw} ${pw} | ${m}`)
    .replace(/^kdb5_ldap_util(?:.*\\\n)*.*$/gm, m => /\bcreate\b/.test(m) ? `printf '%s\\n%s\\n' ${pw} ${pw} | ${m}` : m) // create(여러 줄)는 마스터 키 암호를 두 번 물음
    .replace(/^smbpasswd -a (\S+).*$/gm, (m, u) => `printf '%s\\n%s\\n' ${pw} ${pw} | smbpasswd -s -a ${u}`)
    .replace(/^kadmin -p (\S+) -q /gm, (m, u) => `kadmin -p ${u} -w ${pw} -q `);
  // 랩에는 DVD가 없고 패키지는 로컬 저장소에서 받음
  t = t.replace(/^apt-cdrom add.*$/gm, 'true');
  // DVD만 있는 데비안에서는 apt update가 늘 오류로 끝나지만 설치는 된다(사람은 그냥 넘어감) → 단계가 멈추지 않게
  t = t.replace(/^(apt(?:-get)? update)[ \t]*$/gm, '$1 || true');
  // 랩이 이미 넣어 둔 주소가 남아 있으면 'Address already assigned'로 networking이 실패함
  t = t.replace(/systemctl restart networking/g, 'for i in $(awk \'/^iface/ && $2!="lo" {print $2}\' /etc/network/interfaces); do ip addr flush dev $i scope global 2>/dev/null; done; systemctl restart networking');
  return t;
}
// 'X && reboot'처럼 끝나는 단계는 X를 실행한 뒤 랩의 재부팅 단계로 (그대로 두면 게스트 에이전트가 끊겨 적용이 멈춤)
const REBOOT_END = /(^|\n|&&|;)[ \t]*reboot\s*$/;
function splitReboot(x) {
  if (x.type !== 'sh' || !REBOOT_END.test(x.text)) return [x];
  const head = x.text.replace(REBOOT_END, '').trim();
  return [...(head ? [{ ...x, text: head }] : []), { host: x.host, type: 'reboot' }];
}
function steps(md, hosts, secs) {
  // 답안의 '작업 순서' 표(rank)대로 — 절은 과제 번호순이라 문서 순서로 하면 뒤 절에서 만드는 것을 앞에서 씀
  const list = parse(md, hosts).filter(s => !secs || s.key === '0' || secs.includes(s.key)).flatMap(s => s.steps.map(x => ({ s, x }))).sort((a, b) => (a.x.rank || 0) - (b.x.rank || 0));
  return list.flatMap(({ s, x: step }) => splitReboot(step).map(x =>
    ['sh', 'file', 'reboot', 'manual'].includes(x.type) ? { ...x, ...(x.type === 'sh' ? { text: labSh(x.text) } : {}), title: s.title } : { host: x.host, type: 'manual', title: s.title, text: `${x.type} 단계는 이 랩에서 못 함 (${x.host})` }));
}
// 답안이 "지급 재료"를 쓰는 자리 → up·practice가 그 장비에 미리 넣는다(경기장에서 받는 것과 같게). 파일은 서버의 지급 재료 ISO 안의 것
function materials(list) {
  const M = {};
  for (const s of list) {
    if (!s.host || !s.text) continue;
    const m = M[s.host] || { files: new Set(), dvd: false };
    for (const f of s.text.matchAll(/\/root\/((?:(?:nginx|gitea|golang)\.docker|(?:zabbix|grafana)[\w{},*.+-]*\.deb))/g)) m.files.add(f[1]);
    if (s.text.includes('/var/lib/libvirt/images/debian.iso')) m.dvd = true;
    if (m.files.size || m.dvd) M[s.host] = m;
  }
  return Object.fromEntries(Object.entries(M).map(([h, m]) => [h, { files: [...m.files], dvd: m.dvd }]));
}
// 서버 여유에 맞춰 VM 메모리 나누기. 다 들어가면 원하는 값 그대로, 모자라면 모두를 '원하는 값'과 '최소' 사이에서 같은 비율로 줄인다
// 최소 = 랩에서 실제로 풀려 본 크기(2026-12-26·27): 가벼운 장비 256 · 무거운 서비스(도메인·DB·컨테이너) 832 · 안에서 VM을 만드는 장비 1536
const HEAVY = /samba-tool domain (provision|join)|gitea|jenkins|docker|kubeadm|k3s|clamav|mariadb|mysql/i;
// hosts [{name, mem, vhv, fixed}] · list = 답안 적용 단계 → [{want, floor}]. fixed(계획.json의 memMB)는 줄이지 않는다
function memNeeds(hosts, list) {
  const heavy = new Set(list.filter(s => HEAVY.test(s.text || '')).map(s => s.host));
  return hosts.map(h => ({ want: h.mem, floor: h.fixed ? h.mem : Math.min(h.mem, h.vhv ? 1536 : heavy.has(h.name) ? 832 : 256) }));
}
// → [MB] · 최소로도 max에 안 들어가면 null. budget = 여유를 두고 채우고 싶은 크기(최소치의 합이 이보다 크면 최소치 그대로)
function fitMem(needs, budget, max = budget) {
  const sum = k => needs.reduce((a, v) => a + v[k], 0), want = sum('want'), floor = sum('floor');
  if (want <= budget) return needs.map(v => v.want);
  if (floor > max) return null;
  const r = Math.max(0, budget - floor) / (want - floor);
  return needs.map(v => Math.max(v.floor, Math.floor((v.floor + (v.want - v.floor) * r) / 16) * 16));
}
module.exports = { parseGrade, judge, total, steps, findHost, labSh, splitReboot, materials, memNeeds, fitMem };
if (require.main === module) main().catch(e => die(e.message));

// ── 명령줄 ──
function die(m) { console.error('✗ ' + m); process.exit(1); }

async function main() {
  const cfg = require('./config.js')(), K = cfg.kvm || {};
  const args = process.argv.slice(2), cmd = args[0], VAL = ['--mem', '--only', '--sec', '--items', '--out', '--answer', '--time'];
  const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
  const list = k => { const v = opt(k); return v ? v.split(',').map(s => s.trim()).filter(Boolean) : null; };
  if (!['status', 'base', 'up', 'practice', 'console', 'apply', 'grade', 'exec', 'revert', 'snapshot', 'down'].includes(cmd)) die('사용법: node tools/vmlab/kvm.js status | base | up|practice|console|apply|grade|exec|revert|snapshot|down <과제 폴더>  (파일 머리말 참고)');
  if (!K.host) die('학교 서버 접속 정보가 없음 — tools/vmlab/config.local.json에 "kvm": { host, port, user, key } (config.local.example.json 참고)');

  const sshArgs = () => ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', ...(K.key ? ['-i', K.key] : []), ...(K.port ? ['-p', String(K.port)] : []), `${K.user || 'ubuntu'}@${K.host}`];
  const remote = async job => {
    const payload = JSON.stringify({ code: fs.readFileSync(path.join(__dirname, 'kvm_host.py'), 'utf8').replace(/\r/g, ''), job: { dir: K.dir, baseName: K.baseName, password: cfg.accounts.linux.password, ...job } });
    const py = "import sys,json; j=json.load(sys.stdin); exec(compile(j['code'],'kvm_host.py','exec'),{'JOB':j['job'],'__name__':'__main__'})";
    const ssh = sshArgs();
    const run = (script, input, onData, err) => new Promise((ok, no) => {
      const p = spawn('ssh', [...ssh, `sudo -n bash -c ${q(script)}`], { stdio: ['pipe', 'pipe', err || 'inherit'] });
      p.stdout.on('data', onData || (() => {})); p.stdin.on('error', () => {}); p.on('error', no); p.on('close', ok);
      p.stdin.end(input || '');
    });
    const q = s => "'" + s.replace(/'/g, "'\\''") + "'", wait = s => new Promise(r => setTimeout(r, s * 1000));
    // 작업은 서버에서 따로 돌린다(연결이 끊겨도 계속) — 출력은 파일로 남기고, 끊기면 다시 붙어 받은 데부터 이어 읽는다
    const d = '/run/wsc-job-' + require('crypto').randomBytes(6).toString('hex');
    const start = `umask 077; [ -e ${d} ] && exit 0; mkdir ${d}.t && cat > ${d}.t/in && [ "$(stat -c %s ${d}.t/in)" = ${Buffer.byteLength(payload)} ] || { rm -rf ${d}.t; exit 9; }; mv ${d}.t ${d}; cd ${d}; : > out; `
      + `setsid bash -c ${q(`umask 022; env PYTHONIOENCODING=utf-8 python3 -c ${q(py)} < in > out 2>&1 & echo $! > pid; rm -f in; wait $!; echo $? > rc.t; mv rc.t rc`)} > /dev/null 2>&1 < /dev/null &`;
    const TRY = 40; let c = 255;
    for (let n = 0; n < 5 && c === 255; n++) { if (n) await wait(5); c = await run(start, payload); }
    if (c) throw new Error(`서버에서 작업을 시작하지 못함(코드 ${c})`);
    process.once('SIGINT', async () => { console.error('\n중단 — 서버 작업도 멈춤'); await run(`[ -f ${d}/pid ] && kill $(cat ${d}/pid); sleep 1; rm -rf ${d}`); process.exit(130); });
    let got = 0, buf = Buffer.alloc(0), res = null, rc = null, fail = 0;
    const line = l => l.startsWith('@@RESULT ') ? res = JSON.parse(l.slice(9)) : console.log(l);
    const feed = x => { got += x.length; fail = 0; buf = Buffer.concat([buf, x]); let i; while ((i = buf.indexOf(10)) >= 0) { line(buf.subarray(0, i).toString('utf8')); buf = buf.subarray(i + 1); } };
    while (rc === null) {
      // 끝(rc 파일)까지 이어 읽고 0으로 나옴. 중간에 끊기면 ssh가 255
      const s = await run(`cd ${d} || exit 8; (while [ ! -e rc ]; do sleep 1; done) & tail -s 0.5 --pid=$! -c +${got + 1} -f out`, '', feed, 'ignore');
      if (s === 8) throw new Error('서버에 작업 기록이 없음(서버가 다시 켜졌을 수 있음)');
      if (s === 0) { let o = ''; if (await run(`cat ${d}/rc`, '', x => { o += x; }, 'ignore') === 0 && o.trim()) { rc = +o; break; } }
      if (++fail > TRY) throw new Error(`서버에 다시 붙지 못함 — 작업은 서버에서 계속 돌고 있을 수 있음(${d})`);
      if (fail === 1) console.error('  … 서버 연결이 끊겨 다시 붙는 중(작업은 서버에서 계속 됨)');
      await wait(Math.min(5 * fail, 20));
    }
    // 마지막 조각까지 받았는지 확인하고 정리
    await run(`tail -c +${got + 1} ${d}/out; rm -rf ${d}`, '', feed, 'ignore');
    if (buf.length) line(buf.toString('utf8'));
    if (rc) throw new Error(`서버 작업 실패(코드 ${rc})`);
    return res;
  };
  if (cmd === 'status') return remote({ cmd });
  if (cmd === 'base') return remote({ cmd, cloudImage: K.cloudImage, packages: K.packages, force: args.includes('--force') });

  const pos = args.filter((a, i) => i > 0 && !a.startsWith('--') && !VAL.includes(args[i - 1])), dirArg = pos[0] || die('과제 폴더를 적으세요');
  const dir = path.resolve(dirArg), planF = path.join(dir, 'vmlab', '계획.json');
  // 과제를 같은 폴더에 다시 만들면 옛 계획(장비·인터페이스)이 남는다 → 과제지가 더 새 것이면 계획을 다시 만든다(옛 것은 계획.이전.json)
  const taskF = path.join(dir, '과제지.md');
  if (fs.existsSync(planF) && fs.existsSync(taskF) && fs.statSync(taskF).mtimeMs > fs.statSync(planF).mtimeMs) {
    fs.renameSync(planF, path.join(dir, 'vmlab', '계획.이전.json'));
    console.log('⚠ 과제지가 랩 계획보다 새 것이라 계획을 다시 만듭니다(옛 것: vmlab/계획.이전.json). 이미 만든 VM의 구성이 다르면 down 뒤 다시 올리세요');
  }
  if (!fs.existsSync(planF)) process.stdout.write(execFileSync(process.execPath, [path.join(__dirname, 'plan.js'), dir], { encoding: 'utf8' }));
  const P = JSON.parse(fs.readFileSync(planF, 'utf8'));
  if (P.section !== 1) die(`제${P.section}과제 — 학교 서버 랩은 1과제(리눅스)만. PC 랩(run.ps1)을 쓰세요`);
  const only = list('only'), hosts = P.hosts.filter(h => h.template !== 'skip' && (!only || only.includes(h.name)));
  const odd = hosts.filter(h => !/^debian-/.test(h.template));
  if (odd.length) die('데비안이 아닌 장비: ' + odd.map(h => `${h.name}(${h.template})`).join(', ') + ' — 계획.json에서 skip으로 바꾸거나 PC 랩을 쓰세요');
  const loose = hosts.filter(h => h.nics.some(n => !n.segment));
  if (loose.length) die('구간을 모르는 장비: ' + loose.map(h => h.name).join(', ') + ' — 계획.json의 segment를 채우세요');
  const job = { cmd, task: P.task, segments: P.segments.map(s => s.name), hosts: hosts.map(h => ({ name: h.name, gui: h.template === 'debian-gui', nics: h.nics, mem: Math.max(+(opt('mem') || h.memMB || K.memMB), h.vhv && !h.memMB ? 2048 : 0), // 안에서 VM을 만드는 장비(1GB VM)는 2GB 아래로 주지 않는다
    disks: h.disks || 0, diskGB: h.diskGB || 1 })) };
  const read = (re, what) => { const f = fs.readdirSync(dir).find(x => re.test(x)); return f ? fs.readFileSync(path.join(dir, f), 'utf8') : die(what + ' 없음: ' + dir); };

  if (cmd === 'exec') {
    const h = findHost(P.hosts, pos[1] || '') || die('장비를 적으세요: ' + P.hosts.map(h => h.name).join(', '));
    const r = await remote({ ...job, host: h.name, text: fs.readFileSync(pos[2] || die('스크립트 파일을 적으세요'), 'utf8').replace(/\r/g, ''), tmo: +(opt('time') || 300) });
    process.exitCode = r.code; return;
  }
  if (cmd === 'console') {
    const h = findHost(P.hosts, pos[1] || '') || die('장비를 적으세요: ' + P.hosts.map(h => h.name).join(', '));
    // 직렬 콘솔은 80×24로 잡혀 vim 화면이 깨진다 → 지금 터미널 크기를 알려 둔다.
    // 로그인하면 크기가 초기화되므로 로그인 때 읽는 파일(profile.d)에도 적는다(이미 로그인돼 있으면 stty가 바로 적용).
    const size = `cols ${process.stdout.columns || 120} rows ${process.stdout.rows || 30}`;
    await remote({ ...job, cmd: 'exec', host: h.name, tmo: 20, text: `echo 'if [ "$(tty)" = /dev/ttyS0 ]; then stty ${size}; export TERM=xterm-256color; fi' > /etc/profile.d/wsc-console.sh; stty -F /dev/ttyS0 ${size} 2>/dev/null || true` });
    console.log(`${h.name} 콘솔 — 로그인 root / ${cfg.accounts.linux.password} · 화면이 비어 있으면 Enter · 나가기 Ctrl+]`);
    const dom = `wsc-lab-${P.task}-${h.name}`.replace(/'/g, '');
    process.exitCode = await new Promise((ok, no) => spawn('ssh', ['-t', ...sshArgs(), `sudo -n virsh -c qemu:///system console --force '${dom}'`], { stdio: 'inherit' }).on('error', no).on('close', ok));
    return;
  }
  if (cmd === 'apply') {
    const S = steps(opt('answer') ? fs.readFileSync(opt('answer'), 'utf8') : read(/^모범답안.*\.md$/, '모범답안.md'), P.hosts.map(h => h.name), list('sec'));
    if (!S.length) die('적용할 단계가 없음');
    const r = await remote({ ...job, steps: S }), man = S.filter(s => s.type === 'manual').length;
    console.log(`적용 끝: 단계 ${r.steps}개, 실패 ${r.fail.length}개${man ? `, 수동 ${man}개` : ''}`);
    fs.writeFileSync(path.join(dir, 'vmlab', '적용결과.json'), JSON.stringify(r, null, 1));
    if (r.fail.length) process.exitCode = 1;
    return;
  }
  if (cmd === 'up' || cmd === 'practice') {
    const ans = fs.readdirSync(dir).find(x => /^모범답안.*\.md$/.test(x));
    const S = ans ? steps(fs.readFileSync(path.join(dir, ans), 'utf8'), P.hosts.map(h => h.name)) : [];
    job.materials = materials(S);
    job.packages = K.packages; // 랩 이미지가 지금 패키지 목록보다 옛것이면 알린다
    if (!opt('mem')) { // --mem을 직접 주면 그대로
      const s = await remote({ ...job, cmd: 'mem' });
      const news = job.hosts.filter(h => !s.have.includes(h.name)); // 이미 만든 VM의 크기는 그대로
      const of = n => hosts.find(h => h.name === n);
      const needs = memNeeds(news.map(h => ({ name: h.name, mem: h.mem, vhv: of(h.name).vhv, fixed: of(h.name).memMB })), S);
      // QEMU는 VM마다 정한 크기보다 100~200MB를 더 쓴다(12대를 꽉 채우면 여유가 0.5GB까지 내려감) → 그 몫을 빼고 나눈다.
      // 그래도 최소치로 들어가면 최소치로 만든다(한도 = 서버 몫 512MB(kvm_host.py) + 그사이 오르내리는 몫을 뺀 것)
      const fit = fitMem(needs, s.avail - 512 - 128 * news.length, s.avail - 640);
      if (!fit) die(`메모리 부족: 새 VM ${news.length}대는 가장 작게 잡아도 ${needs.reduce((a, v) => a + v.floor, 0)}MB 필요, 서버 여유 ${s.avail}MB — 다른 랩을 down 하거나 --only로 장비를 줄이세요`);
      const cut = news.map((h, i) => [h, fit[i]]).filter(([h, m]) => m < h.mem);
      cut.forEach(([h, m]) => { h.mem = m; });
      if (cut.length) console.log(`서버 여유 ${s.avail}MB에 맞춰 메모리를 줄임 (합 ${fit.reduce((a, m) => a + m, 0)}MB): ${cut.map(([h, m]) => h.name + ' ' + m).join(' · ')}`);
    }
  }
  if (cmd === 'practice') {
    await remote({ ...job, cmd: 'up', blank: true });
    const given = Object.entries(job.materials).map(([h, m]) => `${h}: ${[...m.files.map(f => '/root/' + f), ...(m.dvd ? ['/var/lib/libvirt/images/debian.iso'] : [])].join(' ')}`);
    const at = `node tools/vmlab/kvm.js`, d = `"${dirArg}"`, gui = hosts.filter(h => h.template === 'debian-gui').map(h => h.name);
    console.log([`\n✓ 풀이 준비 끝 — 과제지: ${path.join(dirArg, '과제지.md')}`,
      `  접속    ${at} console ${d} <장비>      장비: ${hosts.map(h => h.name).join(', ')}`,
      `  채점    ${at} grade ${d} --attempt`,
      `  처음부터 ${at} revert ${d}      끝나면  ${at} down ${d}`,
      ...(given.length ? [`  지급 재료(미리 넣어 둠) — ${given.join(' · ')}`] : []),
      ...(gui.length ? [`  GUI 장비(${gui.join(', ')})는 화면 없이 콘솔만 됩니다 — 브라우저·메일 앱 항목은 채점에서 직접 확인으로 남습니다.`] : [])].join('\n'));
    return;
  }
  if (cmd !== 'grade') return remote(job);

  const items = list('items'), B = parseGrade(read(/^채점스크립트.*\.txt$/, '채점스크립트.txt')).filter(b => !items || items.includes(b.no));
  const { out } = await remote({ ...job, parts: B.flatMap(b => b.parts.map(p => ({ no: b.no, dev: (findHost(P.hosts, p.dev) || {}).name, cmds: p.cmds, tmo: p.tmo || 20 }))) });
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace('T', ' ');
  const rep = [`# ${P.task} 채점 출력 (${now}, 학교 서버 KVM)`];
  const sum = [`# ${P.task} 채점 요약 (${now}, 학교 서버 KVM)  O=맞음 X=틀림 -=판정 없음(출력만) 수동=직접 확인`];
  let i = 0, got = 0, all = 0, left = 0, nO = 0;
  for (const b of B) {
    const rs = b.parts.map(p => {
      const o = out[i++], j = judge(p, o);
      rep.push('', `===== ${b.no}번 · 장비: ${p.dev || '?'} =====`, o === null ? '(VM 없음 — 수동 확인)\n' + p.cmds.map(c => '  $ ' + c).join('\n') : o.trimEnd(),
        `[판정] ${j.r}${j.miss.length ? '  (안 맞음: ' + j.miss.join(' / ') + ')' : ''}`);
      return { ...j, dev: p.dev };
    });
    const r = rs.length ? total(rs) : '수동';
    all += b.score; if (r === 'O') { got += b.score; nO++; } if (r === '-' || r === '수동') left++;
    sum.push(`${b.no.padStart(4)}번  ${r}  ${[...new Set(rs.map(x => x.dev))].join(',').padEnd(10)} ${String(b.score).padStart(4)}점  ${rs.flatMap(x => x.miss.map(m => x.dev + ': ' + m)).join(' / ')}`.trimEnd());
  }
  sum.push(`합계(자동 판정): ${nO}/${B.length}항목 · ${got} / ${all}점   (판정 없음·수동 ${left}개)`);
  let dst = opt('out');
  if (!dst && args.includes('--attempt')) {
    const sol = path.join(__dirname, '..', '..', 'solutions', path.basename(dir)); let n = 1;
    while (fs.existsSync(dst = path.join(sol, `시도-${String(n).padStart(2, '0')}`))) n++;
  }
  if (!dst) dst = path.join(dir, 'vmlab', '채점-' + now.replace(/[-:]/g, '').replace(' ', '-'));
  fs.mkdirSync(dst, { recursive: true });
  fs.writeFileSync(path.join(dst, '채점출력.txt'), rep.join('\n') + '\n');
  fs.writeFileSync(path.join(dst, '채점요약.txt'), sum.join('\n') + '\n');
  console.log('\n' + sum.join('\n') + '\n저장: ' + dst);
}
