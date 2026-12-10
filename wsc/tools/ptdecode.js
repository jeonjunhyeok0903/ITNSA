#!/usr/bin/env node
// Cisco Packet Tracer (.pkt / .pka, PT 7.x~8.x) → XML 해독기  (무료: twofish JS + Node zlib)
// 알고리즘(공개 분석 자료 pka2xml과 동일):
//   1) 역순 + XOR(len - i*len)  2) Twofish-EAX 복호(key=0x89×16, nonce=0x10×16, 태그 16바이트)
//   3) XOR(len - i)             4) 앞 4바이트(BE 길이) 뒤 zlib 압축 해제
// 사용법:
//   node tools/ptdecode.js <파일.pkt> [출력.xml]          → XML 저장
//   node tools/ptdecode.js <파일.pkt> --configs <폴더>     → 장비별 running-config 텍스트 추출
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const TF = require('twofish').twofish();

const KEY = new Array(16).fill(0x89);
const NONCE = new Array(16).fill(0x10);
const E = arr => TF.encrypt(KEY, arr); // ECB (여러 블록 한 번에)

function dbl(b) { // GF(2^128) 2배 (CMAC 서브키)
  const o = new Array(16); let carry = 0;
  for (let i = 15; i >= 0; i--) { const v = (b[i] << 1) | carry; o[i] = v & 0xff; carry = (b[i] >> 7) & 1; }
  if (b[0] & 0x80) o[15] ^= 0x87;
  return o;
}

function eaxNonce() { // N = OMAC^0(nonce) = CMAC(K, 0^16 || nonce)
  const L = E(new Array(16).fill(0));
  const K1 = dbl(L);
  const X1 = E(new Array(16).fill(0));
  const last = NONCE.map((v, i) => v ^ X1[i] ^ K1[i]);
  return E(last);
}

function decode(buf) {
  const n = buf.length;
  const s1 = Buffer.alloc(n);
  for (let i = 0; i < n; i++) s1[i] = buf[n - 1 - i] ^ ((((n - i * n) % 256) + 256) % 256);
  const ct = s1.subarray(0, n - 16); // 마지막 16바이트 = EAX 태그
  const N = eaxNonce();
  const blocks = Math.ceil(ct.length / 16);
  const ctr = new Array(blocks * 16);
  const c = N.slice();
  for (let b = 0; b < blocks; b++) {
    for (let k = 0; k < 16; k++) ctr[b * 16 + k] = c[k];
    for (let k = 15; k >= 0; k--) { c[k] = (c[k] + 1) & 0xff; if (c[k] !== 0) break; } // 128비트 BE 증가
  }
  const ks = E(ctr);
  const m = ct.length;
  const pt = Buffer.alloc(m);
  for (let i = 0; i < m; i++) pt[i] = ct[i] ^ ks[i] ^ ((((m - i) % 256) + 256) % 256);
  const size = pt.readUInt32BE(0);
  const xml = zlib.inflateSync(pt.subarray(4));
  if (xml.length !== size) process.stderr.write(`경고: 길이 불일치 ${xml.length} != ${size}\n`);
  return xml.toString('utf8');
}

// XML에서 장비별 이름·모델·running-config 추출
function configs(xml) {
  const out = [];
  const devRe = /<DEVICE>([\s\S]*?)<\/DEVICE>/g;
  let d;
  while ((d = devRe.exec(xml))) {
    const body = d[1];
    const name = (body.match(/<NAME[^>]*>([^<]*)<\/NAME>/) || [])[1] || '?';
    const model = (body.match(/<TYPE[^>]*model="([^"]*)"/) || body.match(/<TYPE[^>]*>([^<]*)<\/TYPE>/) || [])[1] || '';
    const rc = (body.match(/<RUNNINGCONFIG>([\s\S]*?)<\/RUNNINGCONFIG>/) || [])[1];
    const lines = rc ? [...rc.matchAll(/<LINE>([\s\S]*?)<\/LINE>/g)].map(m => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')) : [];
    // VLAN 이름·VTP는 running-config가 아니라 vlan.dat(XML의 VLANS·VTP)에 있다 → 채점용으로 따로 붙인다
    const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    const ex = [];
    //   flash 파일 안(FILE_CONTENT)의 vlan.dat 사본이 아니라 장비 엔진의 VLANS(= show vlan)를 쓴다 — 둘이 다를 수 있음
    const live = body.replace(/<FILE_CONTENT\b[^>]*>[\s\S]*?<\/FILE_CONTENT>/g, '');
    const vl = (live.match(/<VLANS>([\s\S]*?)<\/VLANS>/) || body.match(/<VLANS>([\s\S]*?)<\/VLANS>/) || [])[1];
    if (vl) for (const m of vl.matchAll(/<VLAN\b([^>]*)\/?>/g)) { const at = k => (m[1].match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1]; const n = at('number'); if (n && !/^(1|100[2-5])$/.test(n)) ex.push(`vlan ${n} name ${un(at('name') || '')}`); }
    const vt = (body.match(/<VTP>([\s\S]*?)<\/VTP>/) || [])[1];
    if (vt) { const g = k => un((vt.match(new RegExp(`<${k}>([^<]*)</${k}>`)) || [])[1] || ''); ex.push(`vtp domain ${g('DOMAIN_NAME')}`, `vtp mode-code ${g('MODE')}`, `vtp password ${g('PASSWORD')}`, `vtp version ${g('VERSION')}`); }
    for (const [tag, nm] of [['SYSLOG_SERVER', 'syslog-server'], ['NTP_SERVER', 'ntp-server']]) { const m = body.match(new RegExp(`<${tag}>[\\s\\S]*?<ENABLED>(\\d)</ENABLED>`)); if (m) ex.push(`${nm} enabled ${m[1]}`); }
    out.push({ name, model, config: lines.join('\n'), extra: ex.length ? '! [vlan.dat]\n' + ex.join('\n') : '' });
  }
  return out;
}

if (require.main === module) {
  const [, , file, opt, dir] = process.argv;
  if (!file) { console.error('usage: ptdecode.js <file.pkt> [out.xml | --configs dir]'); process.exit(1); }
  const xml = decode(fs.readFileSync(file));
  if (opt === '--configs') {
    fs.mkdirSync(dir, { recursive: true });
    const cs = configs(xml);
    for (const c of cs) if (c.config) fs.writeFileSync(path.join(dir, `${c.name.replace(/[\\/:*?"<>|]/g, '_')}.txt`), `! ${c.name} (${c.model})\n${c.config}\n`, 'utf8');
    console.log(cs.map(c => `${c.name}\t${c.model}\t${c.config ? c.config.split('\n').length + '줄' : '(설정 없음)'}`).join('\n'));
  } else {
    const out = opt || file.replace(/\.(pkt|pka)$/i, '.xml');
    fs.writeFileSync(out, xml, 'utf8');
    console.log(`XML ${xml.length}자 → ${out}`);
  }
}
module.exports = { decode, configs };
