// CML 장비 telnet 실행기 (관리망 192.168.254.x, 로그인 없음 — cml.js가 넣는 관리 블록 기준)
//   node tools/vmlab/tel.js <IP> "<명령1>" "<명령2>" ...     명령 안의 "|>답" = 질문 프롬프트에 보낼 답, "@wait 60" = 60초 기다림(장비에 안 보냄)
//   관리용 vty(rotary 1 = TCP 3001, cml.js가 넣음)로 먼저 붙고, 없으면 23번(ASA는 PORT=23으로 바로)
//   환경변수 IDLE(ms, 기본 8000) = 프롬프트가 안 보이고 출력도 없을 때 다음 명령으로(프롬프트가 보이면 0.4초 뒤 바로), MAX(ms, 기본 120000) = 전체 시간 제한
//   AUTO=1 = 장비가 되묻는 것(인증서 받아들이기·일련번호·요청서 보이기·암호·[confirm] 등)에 사람처럼 답한다(cml.js apply). 명령 안의 줄바꿈 = 여러 줄 붙여넣기(인증서)
//   타이머는 timer 하나만 쓴다 — 따로 setTimeout(next)를 걸면 next가 두 번 불려 마지막 명령 출력 전에 끝난다
'use strict';
const net = require('net');
const [host, ...cmds] = process.argv.slice(2);
if (!host) { console.error('usage: tel.js <IP> "<cmd>" ...'); process.exit(1); }
const IDLE = +(process.env.IDLE || 8000), PORTS = (process.env.PORT || '3001,23').split(',').map(Number);
let sock = null, last = '';
let buf = '', out = '', timer = null, waitUntil = 0; const queue = [];
for (const c of cmds) { const [cmd, ...answers] = c.split('|>'); queue.push(cmd); answers.forEach(a => queue.push(a)); }
const AUTO = process.env.AUTO === '1' && [
  [/serial number in the subject name\?\s*\[yes\/no\]:?\s*$/i, 'no'], [/IP address in the subject name\?\s*\[(?:yes\/)?no\]:?\s*$/i, 'no'], [/Display Certificate Request to terminal\?\s*\[yes\/no\]:?\s*$/i, 'yes'],
  [/Redisplay enrollment request\?\s*\[yes\/no\]:?\s*$/i, 'no'], [/(Address or name of remote host|Source filename|Destination filename)[^\n]*\?\s*$/i, ''], [/\[confirm\]\s*$/i, ''],
  [/(?:Re-enter |Verify )?pass(?:word|phrase)[^\n]*:\s*$/i, null], [/\[yes\/no(?:\/cancel)?\]:?\s*$/i, 'yes'], [/\[(?:yes|Y)\/n(?:o)?\]\s*\??:?\s*$/i, 'yes'],
];
const strip = s => s.replace(/\xff[\xfb-\xfe]./gs, '').replace(/\xff\xfa.*?\xff\xf0/gs, '');
function next() {
  clearTimeout(timer);
  if (!queue.length) { setTimeout(() => { process.stdout.write((out + buf).replace(/\r/g, '')); sock.end(); process.exit(0); }, 300); return; }
  out += buf; buf = '';
  const c = queue.shift(), w = /^@wait\s+(\d+)\s*$/i.exec(c);
  if (w) { out += `\n(@wait ${w[1]}초)\n`; waitUntil = Date.now() + +w[1] * 1000; timer = setTimeout(next, +w[1] * 1000); return; } // 장애 전환 등 기다리기 — 장비에 보내지 않음
  if (c.includes('\n')) { last = 'crypto'; const L = c.split('\n'); L.forEach((l, i) => setTimeout(() => { sock.write(l + '\r'); arm(); }, i * 60)); arm(); return; }   // 한꺼번에 보내면 콘솔이 글자를 흘린다
  last = c; sock.write(c + '\r');
  arm();
}
// 열쇠 만들기·인증서 받기처럼 오래 조용한 명령은 프롬프트가 보일 때까지 더 기다린다(먼저 보낸 다음 명령이 암호 물음의 답으로 들어가지 않게)
const idle = () => AUTO && /^\s*(do\s+)?(crypto|no shut|write|copy|wr\b|redundancy|license|failover)/i.test(last) ? Math.max(IDLE, 90000) : IDLE;
function arm() { clearTimeout(timer); timer = setTimeout(next, idle()); }
const done = (code, tail) => { process.stdout.write((out + buf).replace(/\r/g, '') + (tail || '')); process.exit(code); };
let started = false, asa = false; const names = ['wsc', 'admin', 'user'];
const onData = d => {
  const b = Buffer.from(d); const reply = [];
  for (let i = 0; i < b.length; i++) if (b[i] === 255 && i + 2 < b.length) { const c = b[i + 1], o = b[i + 2]; if (c === 253) reply.push(255, 252, o); else if (c === 251) reply.push(255, 253, o); }
  if (reply.length) sock.write(Buffer.from(reply));
  buf += strip(d.toString('latin1'));
  if (Date.now() < waitUntil) return; // @wait 중에는 장비 로그가 와도 타이머를 건드리지 않음
  // ASAv는 telnet·enable 암호를 묻는다 → 랩 공통 암호로 들어가 enable까지(IOS 장비는 로그인이 없어 여기 안 옴)
  if (!started && /sername:\s*$/.test(buf)) { asa = true; buf = ''; sock.write((names.length > 1 ? names.shift() : names[0]) + '\r'); return; } // 관리 계정이 안 되면 답안의 admin(enable을 RADIUS로 묻게 바꾼 ASA)
  if (!started && /assword:\s*$/.test(buf)) { asa = true; buf = ''; sock.write(require('./config.js')().accounts.linux.password + '\r'); return; }
  if (!started && asa && />\s*$/.test(buf)) { buf = ''; sock.write('enable\r'); return; }
  if (!started && asa && /#\s*$/.test(buf)) { started = true; buf = ''; sock.write('terminal pager 0\r'); clearTimeout(timer); timer = setTimeout(next, 600); return; }
  if (!started && /[>#]\s*$/.test(buf)) { started = true; sock.write('terminal length 0\r'); clearTimeout(timer); timer = setTimeout(next, 600); return; }
  if (started && AUTO) { const q = AUTO.find(([re]) => re.test(buf)); if (q) { out += buf; buf = ''; const a = q[1] === null ? require('./config.js')().accounts.linux.password : q[1]; setTimeout(() => { sock.write(a + '\r'); arm(); }, 150); arm(); return; } }
  if (started) { if (/(\S[>#]|\]:|\?|assword:)\s*$/.test(buf) || (AUTO && /(End with (?:a blank line or )?(?:the word )?"quit" on a line by itself\.?|Enter TEXT message[^\n]*)\s*$/i.test(buf))) { clearTimeout(timer); timer = setTimeout(next, AUTO ? 120 : 400); } else arm(); }
};
const onConnect = () => { setTimeout(() => { if (!started && !asa) { started = true; sock.write('\r'); setTimeout(() => { sock.write('terminal length 0\r'); clearTimeout(timer); timer = setTimeout(next, 800); }, 800); } }, 2500); };
(function dial(k) {
  let up = false, moved = false, t = null; const s = net.connect(PORTS[k], host), more = k + 1 < PORTS.length;
  const move = () => { if (up || moved) return; moved = true; clearTimeout(t); s.destroy(); dial(k + 1); };
  if (more) t = setTimeout(move, 6000);
  s.on('connect', () => { up = true; clearTimeout(t); sock = s; onConnect(); });
  s.on('data', onData);
  s.on('error', e => { if (up || moved) return; if (more) { move(); return; } console.error('ERR', host, e.message); process.exit(1); });
  s.on('close', () => { if (up) done(started ? 0 : 1, '\n(장비가 연결을 끊음)'); });   // reload·장애 조치 동기화 등
})(0);
setTimeout(() => { process.stdout.write((out + buf).replace(/\r/g, '') + '\n[timeout]'); process.exit(2); }, +(process.env.MAX || 120000) + queue.reduce((a, c) => a + (+((/^@wait\s+(\d+)/i.exec(c) || [])[1] || 0)) * 1000, 0));
