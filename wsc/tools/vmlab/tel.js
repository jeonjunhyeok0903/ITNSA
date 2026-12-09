// CML 장비 telnet 실행기 (관리망 192.168.254.x, 로그인 없음 — cml.js가 넣는 관리 블록 기준)
//   node tools/vmlab/tel.js <IP> "<명령1>" "<명령2>" ...     명령 안의 "|>답" = 질문 프롬프트에 보낼 답, "@wait 60" = 60초 기다림(장비에 안 보냄)
//   환경변수 IDLE(ms, 기본 8000) = 프롬프트가 안 보이고 출력도 없을 때 다음 명령으로(프롬프트가 보이면 0.4초 뒤 바로), MAX(ms, 기본 120000) = 전체 시간 제한
//   타이머는 timer 하나만 쓴다 — 따로 setTimeout(next)를 걸면 next가 두 번 불려 마지막 명령 출력 전에 끝난다
'use strict';
const net = require('net');
const [host, ...cmds] = process.argv.slice(2);
if (!host) { console.error('usage: tel.js <IP> "<cmd>" ...'); process.exit(1); }
const IDLE = +(process.env.IDLE || 8000), PORT = +(process.env.PORT || 23);
const sock = net.connect(PORT, host);
let buf = '', out = '', timer = null, waitUntil = 0; const queue = [];
for (const c of cmds) { const [cmd, ...answers] = c.split('|>'); queue.push(cmd); answers.forEach(a => queue.push(a)); }
const strip = s => s.replace(/\xff[\xfb-\xfe]./gs, '').replace(/\xff\xfa.*?\xff\xf0/gs, '');
function next() {
  clearTimeout(timer);
  if (!queue.length) { setTimeout(() => { process.stdout.write((out + buf).replace(/\r/g, '')); sock.end(); process.exit(0); }, 300); return; }
  out += buf; buf = '';
  const c = queue.shift(), w = /^@wait\s+(\d+)\s*$/i.exec(c);
  if (w) { out += `\n(@wait ${w[1]}초)\n`; waitUntil = Date.now() + +w[1] * 1000; timer = setTimeout(next, +w[1] * 1000); return; } // 장애 전환 등 기다리기 — 장비에 보내지 않음
  sock.write(c + '\r');
  arm();
}
function arm() { clearTimeout(timer); timer = setTimeout(next, IDLE); }
let started = false;
sock.on('data', d => {
  const b = Buffer.from(d); const reply = [];
  for (let i = 0; i < b.length; i++) if (b[i] === 255 && i + 2 < b.length) { const c = b[i + 1], o = b[i + 2]; if (c === 253) reply.push(255, 252, o); else if (c === 251) reply.push(255, 253, o); }
  if (reply.length) sock.write(Buffer.from(reply));
  buf += strip(d.toString('latin1'));
  if (Date.now() < waitUntil) return; // @wait 중에는 장비 로그가 와도 타이머를 건드리지 않음
  if (!started && /[>#]\s*$/.test(buf)) { started = true; sock.write('terminal length 0\r'); clearTimeout(timer); timer = setTimeout(next, 600); return; }
  if (started) { if (/(\S[>#]|\]:|\?|assword:)\s*$/.test(buf)) { clearTimeout(timer); timer = setTimeout(next, 400); } else arm(); }
});
sock.on('connect', () => { setTimeout(() => { if (!started) { started = true; sock.write('\r'); setTimeout(() => { sock.write('terminal length 0\r'); clearTimeout(timer); timer = setTimeout(next, 800); }, 800); } }, 2500); });
sock.on('error', e => { console.error('ERR', host, e.message); process.exit(1); });
setTimeout(() => { process.stdout.write((out + buf).replace(/\r/g, '') + '\n[timeout]'); process.exit(2); }, +(process.env.MAX || 120000) + queue.reduce((a, c) => a + (+((/^@wait\s+(\d+)/i.exec(c) || [])[1] || 0)) * 1000, 0));
